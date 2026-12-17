#include <winsock2.h>
#include <ws2tcpip.h>
#include "hd_stream.h"
#include "json_util.h"
#include "remote_input.h"

#include <bcrypt.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mftransform.h>
#include <mferror.h>
#include <codecapi.h>
#include <strmif.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <dwmapi.h>
#include <objidl.h>
#include <gdiplus.h>
#include <winhttp.h>

#include <algorithm>
#include <cmath>
#include <condition_variable>
#include <cstring>
#include <vector>

#ifdef min
#undef min
#endif
#ifdef max
#undef max
#endif

#ifndef PW_RENDERFULLCONTENT
#define PW_RENDERFULLCONTENT 0x00000002
#endif

namespace tc {

namespace {

std::string base64EncodeBytes(const uint8_t* data, size_t len) {
    static const char* kB64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string out;
    out.reserve(((len + 2) / 3) * 4);
    int val = 0;
    int valb = -6;
    for (size_t i = 0; i < len; ++i) {
        val = (val << 8) + data[i];
        valb += 8;
        while (valb >= 0) {
            out.push_back(kB64[(val >> valb) & 0x3f]);
            valb -= 6;
        }
    }
    if (valb > -6) out.push_back(kB64[((val << 8) >> (valb + 8)) & 0x3f]);
    while (out.size() % 4) out.push_back('=');
    return out;
}

std::string base64Encode(const std::string& in) {
    return base64EncodeBytes(reinterpret_cast<const uint8_t*>(in.data()), in.size());
}

int getEncoderClsid(const WCHAR* mime, CLSID* pClsid) {
    UINT num = 0, size = 0;
    Gdiplus::GetImageEncodersSize(&num, &size);
    if (size == 0) return -1;
    std::vector<uint8_t> buf(size);
    auto* info = reinterpret_cast<Gdiplus::ImageCodecInfo*>(buf.data());
    Gdiplus::GetImageEncoders(num, size, info);
    for (UINT j = 0; j < num; ++j) {
        if (wcscmp(info[j].MimeType, mime) == 0) {
            *pClsid = info[j].Clsid;
            return static_cast<int>(j);
        }
    }
    return -1;
}

std::string encodeHBitmapToJpegDataUrl(HBITMAP hBmp) {
    if (!hBmp) return {};
    Gdiplus::Bitmap bmp(hBmp, nullptr);
    CLSID jpgClsid{};
    if (getEncoderClsid(L"image/jpeg", &jpgClsid) < 0) return {};

    IStream* istm = nullptr;
    if (FAILED(CreateStreamOnHGlobal(nullptr, TRUE, &istm)) || !istm) return {};

    Gdiplus::EncoderParameters ep{};
    ep.Count = 1;
    ep.Parameter[0].Guid = Gdiplus::EncoderQuality;
    ep.Parameter[0].Type = Gdiplus::EncoderParameterValueTypeLong;
    ep.Parameter[0].NumberOfValues = 1;
    ULONG quality = 58;
    ep.Parameter[0].Value = &quality;

    std::string dataUrl;
    if (bmp.Save(istm, &jpgClsid, &ep) == Gdiplus::Ok) {
        STATSTG st{};
        if (SUCCEEDED(istm->Stat(&st, STATFLAG_NONAME)) && st.cbSize.QuadPart > 0 && st.cbSize.QuadPart < 256 * 1024) {
            HGLOBAL hMem = nullptr;
            if (SUCCEEDED(GetHGlobalFromStream(istm, &hMem)) && hMem) {
                void* p = GlobalLock(hMem);
                if (p) {
                    dataUrl = "data:image/jpeg;base64," +
                              base64EncodeBytes(static_cast<const uint8_t*>(p), static_cast<size_t>(st.cbSize.QuadPart));
                    GlobalUnlock(hMem);
                }
            }
        }
    }
    istm->Release();
    return dataUrl;
}

struct MonEntry {
    HMONITOR hMon = nullptr;
    RECT rc{};
    bool primary = false;
    int idx = 0;
};

BOOL CALLBACK enumMonProc(HMONITOR hMon, HDC, LPRECT, LPARAM lp) {
    auto* list = reinterpret_cast<std::vector<MonEntry>*>(lp);
    MONITORINFO mi{};
    mi.cbSize = sizeof(mi);
    if (GetMonitorInfoW(hMon, &mi)) {
        MonEntry e;
        e.hMon = hMon;
        e.rc = mi.rcMonitor;
        e.primary = (mi.dwFlags & MONITORINFOF_PRIMARY) != 0;
        e.idx = static_cast<int>(list->size());
        list->push_back(e);
    }
    return TRUE;
}

struct WinEnumList {
    DWORD excludePid1 = 0;
    DWORD excludePid2 = 0;
    std::vector<HWND> hwnds;
};

BOOL CALLBACK enumSrcWinProc(HWND h, LPARAM lp) {
    auto* ctx = reinterpret_cast<WinEnumList*>(lp);
    if (!IsWindowVisible(h) || IsIconic(h)) return TRUE;
    if (GetWindow(h, GW_OWNER) != nullptr) return TRUE;

    LONG_PTR ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
    if ((ex & WS_EX_TOOLWINDOW) != 0) return TRUE;

    DWORD cloaked = 0;
    if (SUCCEEDED(DwmGetWindowAttribute(h, DWMWA_CLOAKED, &cloaked, sizeof(cloaked))) && cloaked != 0) {
        return TRUE;
    }

    DWORD pid = 0;
    GetWindowThreadProcessId(h, &pid);
    if (pid == ctx->excludePid1 || pid == ctx->excludePid2) return TRUE;

    RECT rc{};
    if (!GetWindowRect(h, &rc)) return TRUE;
    if ((rc.right - rc.left) < 160 || (rc.bottom - rc.top) < 120) return TRUE;

    wchar_t title[256]{};
    if (GetWindowTextW(h, title, 255) <= 0) return TRUE;
    ctx->hwnds.push_back(h);
    return TRUE;
}

std::string captureMonitorThumb(const RECT& rc) {
    int sw = rc.right - rc.left;
    int sh = rc.bottom - rc.top;
    if (sw <= 0 || sh <= 0) return {};
    int tw = 192;
    int th = std::max(64, (sh * tw) / sw);

    HDC scr = GetDC(nullptr);
    HDC mem = CreateCompatibleDC(scr);
    HBITMAP bmp = CreateCompatibleBitmap(scr, tw, th);
    HGDIOBJ old = SelectObject(mem, bmp);
    SetStretchBltMode(mem, HALFTONE);
    SetBrushOrgEx(mem, 0, 0, nullptr);
    StretchBlt(mem, 0, 0, tw, th, scr, rc.left, rc.top, sw, sh, SRCCOPY | CAPTUREBLT);
    SelectObject(mem, old);
    std::string out = encodeHBitmapToJpegDataUrl(bmp);
    DeleteObject(bmp);
    DeleteDC(mem);
    ReleaseDC(nullptr, scr);
    return out;
}

std::string captureWindowThumb(HWND h) {
    RECT rc{};
    if (!GetWindowRect(h, &rc)) return {};
    int sw = rc.right - rc.left;
    int sh = rc.bottom - rc.top;
    if (sw <= 0 || sh <= 0) return {};

    HDC scr = GetDC(nullptr);
    HDC fullDc = CreateCompatibleDC(scr);
    HBITMAP fullBmp = CreateCompatibleBitmap(scr, sw, sh);
    HGDIOBJ oldFull = SelectObject(fullDc, fullBmp);
    BOOL printed = PrintWindow(h, fullDc, PW_RENDERFULLCONTENT);
    if (!printed) printed = PrintWindow(h, fullDc, 0);
    if (!printed) {
        BitBlt(fullDc, 0, 0, sw, sh, scr, rc.left, rc.top, SRCCOPY);
    }

    int tw = 192;
    int th = std::max(64, (sh * tw) / sw);
    HDC thumbDc = CreateCompatibleDC(scr);
    HBITMAP thumbBmp = CreateCompatibleBitmap(scr, tw, th);
    HGDIOBJ oldThumb = SelectObject(thumbDc, thumbBmp);
    SetStretchBltMode(thumbDc, HALFTONE);
    SetBrushOrgEx(thumbDc, 0, 0, nullptr);
    StretchBlt(thumbDc, 0, 0, tw, th, fullDc, 0, 0, sw, sh, SRCCOPY);

    SelectObject(thumbDc, oldThumb);
    SelectObject(fullDc, oldFull);
    std::string out = encodeHBitmapToJpegDataUrl(thumbBmp);
    DeleteObject(thumbBmp);
    DeleteDC(thumbDc);
    DeleteObject(fullBmp);
    DeleteDC(fullDc);
    ReleaseDC(nullptr, scr);
    return out;
}

struct CursorPatchBackup {
    bool valid = false;
    int x = 0;
    int y = 0;
    int w = 0;
    int h = 0;
    int strideBytes = 0;
    std::vector<uint8_t> saved;
};

void restoreCursorPatch(uint8_t* bgra, CursorPatchBackup& bkp) {
    if (!bkp.valid || !bgra) return;
    size_t rowBytes = static_cast<size_t>(bkp.w) * 4;
    for (int r = 0; r < bkp.h; ++r) {
        std::memcpy(bgra + static_cast<size_t>(bkp.y + r) * bkp.strideBytes + static_cast<size_t>(bkp.x) * 4,
                    bkp.saved.data() + static_cast<size_t>(r) * rowBytes,
                    rowBytes);
    }
    bkp.valid = false;
}

struct CursorDrawer {
    HDC scrDc = nullptr;
    HDC dcB = nullptr;
    HDC dcW = nullptr;
    HBITMAP bmpB = nullptr;
    HBITMAP bmpW = nullptr;
    void* pBlack = nullptr;
    void* pWhite = nullptr;
    bool ready = false;

    void release() {
        if (bmpB) { DeleteObject(bmpB); bmpB = nullptr; }
        if (bmpW) { DeleteObject(bmpW); bmpW = nullptr; }
        if (dcB) { DeleteDC(dcB); dcB = nullptr; }
        if (dcW) { DeleteDC(dcW); dcW = nullptr; }
        if (scrDc) { ReleaseDC(nullptr, scrDc); scrDc = nullptr; }
        pBlack = pWhite = nullptr;
        ready = false;
    }

    ~CursorDrawer() { release(); }

    bool ensure() {
        if (ready) return true;
        scrDc = GetDC(nullptr);
        dcB = CreateCompatibleDC(scrDc);
        dcW = CreateCompatibleDC(scrDc);
        BITMAPINFO bmi{};
        bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
        bmi.bmiHeader.biWidth = 64;
        bmi.bmiHeader.biHeight = -64;
        bmi.bmiHeader.biPlanes = 1;
        bmi.bmiHeader.biBitCount = 32;
        bmi.bmiHeader.biCompression = BI_RGB;
        bmpB = CreateDIBSection(scrDc, &bmi, DIB_RGB_COLORS, &pBlack, nullptr, 0);
        bmpW = CreateDIBSection(scrDc, &bmi, DIB_RGB_COLORS, &pWhite, nullptr, 0);
        ready = (dcB && dcW && bmpB && bmpW && pBlack && pWhite);
        if (!ready) release();
        return ready;
    }
};

void compositeCursorBgra(uint8_t* bgra, int w, int h, int originX, int originY, CursorPatchBackup* outBackup = nullptr, CursorDrawer* cache = nullptr) {
    CURSORINFO ci{};
    ci.cbSize = sizeof(ci);
    if (!GetCursorInfo(&ci) || (ci.flags & CURSOR_SHOWING) == 0 || !ci.hCursor) return;

    ICONINFO ii{};
    if (!GetIconInfo(ci.hCursor, &ii)) return;

    int cx = ci.ptScreenPos.x - originX - static_cast<int>(ii.xHotspot);
    int cy = ci.ptScreenPos.y - originY - static_cast<int>(ii.yHotspot);
    int cw = 32, ch = 32;
    BITMAP bm{};
    if (ii.hbmColor && GetObjectW(ii.hbmColor, sizeof(bm), &bm)) {
        cw = std::min(64, std::max(1, static_cast<int>(bm.bmWidth)));
        ch = std::min(64, std::max(1, static_cast<int>(bm.bmHeight)));
    } else if (ii.hbmMask && GetObjectW(ii.hbmMask, sizeof(bm), &bm)) {
        cw = std::min(64, std::max(1, static_cast<int>(bm.bmWidth)));
        ch = std::min(64, std::max(1, static_cast<int>(bm.bmHeight / 2)));
    }
    if (ii.hbmMask) DeleteObject(ii.hbmMask);
    if (ii.hbmColor) DeleteObject(ii.hbmColor);

    if (cx + cw <= 0 || cy + ch <= 0 || cx >= w || cy >= h) return;

    if (outBackup) {
        int bx0 = std::max(0, cx);
        int by0 = std::max(0, cy);
        int bx1 = std::min(w, cx + cw);
        int by1 = std::min(h, cy + ch);
        int bw = bx1 - bx0;
        int bh = by1 - by0;
        if (bw > 0 && bh > 0) {
            outBackup->x = bx0;
            outBackup->y = by0;
            outBackup->w = bw;
            outBackup->h = bh;
            outBackup->strideBytes = w * 4;
            size_t rowBytes = static_cast<size_t>(bw) * 4;
            outBackup->saved.resize(rowBytes * bh);
            for (int r = 0; r < bh; ++r) {
                std::memcpy(outBackup->saved.data() + static_cast<size_t>(r) * rowBytes,
                            bgra + static_cast<size_t>(by0 + r) * (w * 4) + static_cast<size_t>(bx0) * 4,
                            rowBytes);
            }
            outBackup->valid = true;
        }
    }

    CursorDrawer localDrawer;
    CursorDrawer& cd = cache ? *cache : localDrawer;
    if (!cd.ensure()) return;

    HGDIOBJ ob = SelectObject(cd.dcB, cd.bmpB);
    HGDIOBJ ow = SelectObject(cd.dcW, cd.bmpW);
    RECT rc{0, 0, cw, ch};
    FillRect(cd.dcB, &rc, static_cast<HBRUSH>(GetStockObject(BLACK_BRUSH)));
    FillRect(cd.dcW, &rc, static_cast<HBRUSH>(GetStockObject(WHITE_BRUSH)));
    DrawIconEx(cd.dcB, 0, 0, ci.hCursor, cw, ch, 0, nullptr, DI_NORMAL);
    DrawIconEx(cd.dcW, 0, 0, ci.hCursor, cw, ch, 0, nullptr, DI_NORMAL);
    GdiFlush();

    const auto* pb = static_cast<const uint8_t*>(cd.pBlack);
    const auto* pw = static_cast<const uint8_t*>(cd.pWhite);
    for (int y = 0; y < ch; ++y) {
        int dy = cy + y;
        if (dy < 0 || dy >= h) continue;
        for (int x = 0; x < cw; ++x) {
            int dx = cx + x;
            if (dx < 0 || dx >= w) continue;
            int si = (y * 64 + x) * 4;
            int di = (dy * w + dx) * 4;
            int db = pw[si + 0] - pb[si + 0];
            int dg = pw[si + 1] - pb[si + 1];
            int dr = pw[si + 2] - pb[si + 2];
            int bgCov = (db + dg + dr) / 3;
            int a = std::clamp(255 - bgCov, 0, 255);
            if (a == 0) continue;
            if (a >= 250) {
                bgra[di + 0] = pb[si + 0];
                bgra[di + 1] = pb[si + 1];
                bgra[di + 2] = pb[si + 2];
            } else {
                int inv = 255 - a;
                bgra[di + 0] = static_cast<uint8_t>((pb[si + 0] * 255 + bgra[di + 0] * inv) / 255);
                bgra[di + 1] = static_cast<uint8_t>((pb[si + 1] * 255 + bgra[di + 1] * inv) / 255);
                bgra[di + 2] = static_cast<uint8_t>((pb[si + 2] * 255 + bgra[di + 2] * inv) / 255);
            }
        }
    }
    SelectObject(cd.dcB, ob);
    SelectObject(cd.dcW, ow);
}

void scaleBgraToNv12Slice(const uint8_t* src, int sw, int sh, int srcStride, uint8_t* nv12, int dw, int dh, int yStart, int yEnd) {
    uint8_t* yPlane = nv12;
    uint8_t* uvPlane = nv12 + static_cast<size_t>(dw) * dh;
    const bool bt709 = (dh >= 720);

    auto rgbToY = [bt709](int r, int g, int b) -> uint8_t {
        if (bt709) return static_cast<uint8_t>(((47 * r + 157 * g + 16 * b + 128) >> 8) + 16);
        return static_cast<uint8_t>(((66 * r + 129 * g + 25 * b + 128) >> 8) + 16);
    };
    auto rgbToUv = [bt709](int r, int g, int b, uint8_t& u, uint8_t& v) {
        if (bt709) {
            u = static_cast<uint8_t>(((-26 * r - 86 * g + 112 * b + 128) >> 8) + 128);
            v = static_cast<uint8_t>(((112 * r - 102 * g - 10 * b + 128) >> 8) + 128);
        } else {
            u = static_cast<uint8_t>(((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128);
            v = static_cast<uint8_t>(((112 * r - 94 * g - 18 * b + 128) >> 8) + 128);
        }
    };

    if (sw == dw && sh == dh) {
        // Fast direct 1:1 path with true 2x2 chroma averaging
        for (int y = yStart; y < yEnd; ++y) {
            const uint8_t* row0 = src + static_cast<size_t>(y) * srcStride;
            uint8_t* yRow = yPlane + static_cast<size_t>(y) * dw;
            if ((y & 1) == 0) {
                const uint8_t* row1 = src + static_cast<size_t>(std::min(sh - 1, y + 1)) * srcStride;
                uint8_t* uvRow = uvPlane + static_cast<size_t>(y >> 1) * dw;
                for (int x = 0; x < dw; x += 2) {
                    const uint8_t* p00 = row0 + x * 4;
                    const uint8_t* p10 = p00 + 4;
                    const uint8_t* p01 = row1 + x * 4;
                    const uint8_t* p11 = p01 + 4;
                    yRow[x]     = rgbToY(p00[2], p00[1], p00[0]);
                    yRow[x + 1] = rgbToY(p10[2], p10[1], p10[0]);
                    int rAvg = (p00[2] + p10[2] + p01[2] + p11[2] + 2) >> 2;
                    int gAvg = (p00[1] + p10[1] + p01[1] + p11[1] + 2) >> 2;
                    int bAvg = (p00[0] + p10[0] + p01[0] + p11[0] + 2) >> 2;
                    rgbToUv(rAvg, gAvg, bAvg, uvRow[x], uvRow[x + 1]);
                }
            } else {
                for (int x = 0; x < dw; ++x) {
                    const uint8_t* p = row0 + x * 4;
                    yRow[x] = rgbToY(p[2], p[1], p[0]);
                }
            }
        }
        return;
    }

    // Bilinear scaling + full 2x2 chroma averaging for crisp UI text when scaling
    const uint32_t stepX = (static_cast<uint32_t>(sw) << 16) / static_cast<uint32_t>(dw);
    const uint32_t stepY = (static_cast<uint32_t>(sh) << 16) / static_cast<uint32_t>(dh);
    auto sampleBilerp = [&](const uint8_t* rA, const uint8_t* rB, int wy, uint32_t fx, int& r, int& g, int& b) {
        int sx0 = std::min(sw - 1, static_cast<int>(fx >> 16));
        int sx1 = std::min(sw - 1, sx0 + 1);
        int wx = static_cast<int>((fx >> 8) & 0xFF);
        int iwx = 256 - wx;
        int iwy = 256 - wy;
        const uint8_t* p00 = rA + sx0 * 4;
        const uint8_t* p10 = rA + sx1 * 4;
        const uint8_t* p01 = rB + sx0 * 4;
        const uint8_t* p11 = rB + sx1 * 4;
        int w00 = iwx * iwy;
        int w10 = wx * iwy;
        int w01 = iwx * wy;
        int w11 = wx * wy;
        b = (p00[0] * w00 + p10[0] * w10 + p01[0] * w01 + p11[0] * w11 + 32768) >> 16;
        g = (p00[1] * w00 + p10[1] * w10 + p01[1] * w01 + p11[1] * w11 + 32768) >> 16;
        r = (p00[2] * w00 + p10[2] * w10 + p01[2] * w01 + p11[2] * w11 + 32768) >> 16;
    };

    uint32_t fy = static_cast<uint32_t>(yStart) * stepY;
    for (int y = yStart; y < yEnd; ++y, fy += stepY) {
        int sy0 = std::min(sh - 1, static_cast<int>(fy >> 16));
        int sy1 = std::min(sh - 1, sy0 + 1);
        int wy = static_cast<int>((fy >> 8) & 0xFF);
        const uint8_t* rowA = src + static_cast<size_t>(sy0) * srcStride;
        const uint8_t* rowB = src + static_cast<size_t>(sy1) * srcStride;
        uint8_t* yRow = yPlane + static_cast<size_t>(y) * dw;
        uint32_t fx = 0;
        if ((y & 1) == 0) {
            uint32_t fyNext = fy + stepY;
            int nsy0 = std::min(sh - 1, static_cast<int>(fyNext >> 16));
            int nsy1 = std::min(sh - 1, nsy0 + 1);
            int nwy = static_cast<int>((fyNext >> 8) & 0xFF);
            const uint8_t* nrowA = src + static_cast<size_t>(nsy0) * srcStride;
            const uint8_t* nrowB = src + static_cast<size_t>(nsy1) * srcStride;
            uint8_t* uvRow = uvPlane + static_cast<size_t>(y >> 1) * dw;
            for (int x = 0; x < dw; x += 2) {
                int r0, g0, b0, r1, g1, b1, r2, g2, b2, r3, g3, b3;
                sampleBilerp(rowA, rowB, wy, fx, r0, g0, b0);
                sampleBilerp(nrowA, nrowB, nwy, fx, r2, g2, b2);
                fx += stepX;
                sampleBilerp(rowA, rowB, wy, fx, r1, g1, b1);
                sampleBilerp(nrowA, nrowB, nwy, fx, r3, g3, b3);
                fx += stepX;

                yRow[x]     = rgbToY(r0, g0, b0);
                yRow[x + 1] = rgbToY(r1, g1, b1);

                int rAvg = (r0 + r1 + r2 + r3 + 2) >> 2;
                int gAvg = (g0 + g1 + g2 + g3 + 2) >> 2;
                int bAvg = (b0 + b1 + b2 + b3 + 2) >> 2;
                rgbToUv(rAvg, gAvg, bAvg, uvRow[x], uvRow[x + 1]);
            }
        } else {
            for (int x = 0; x < dw; ++x, fx += stepX) {
                int r, g, b;
                sampleBilerp(rowA, rowB, wy, fx, r, g, b);
                yRow[x] = rgbToY(r, g, b);
            }
        }
    }
}

class ParallelScalerPool {
public:
    ParallelScalerPool() {
        for (int i = 0; i < 3; ++i) {
            workers_[i] = std::thread([this, i]() { loop(i); });
        }
    }
    ~ParallelScalerPool() {
        {
            std::lock_guard<std::mutex> lk(mtx_);
            stop_ = true;
            ++gen_;
        }
        cvStart_.notify_all();
        for (auto& w : workers_) {
            if (w.joinable()) w.join();
        }
    }
    void scale(const uint8_t* src, int sw, int sh, int srcStride, uint8_t* nv12, int dw, int dh) {
        if (dh < 240) {
            scaleBgraToNv12Slice(src, sw, sh, srcStride, nv12, dw, dh, 0, dh);
            return;
        }
        int q1 = (dh / 4) & ~1;
        int q2 = (dh / 2) & ~1;
        int q3 = ((dh * 3) / 4) & ~1;
        {
            std::lock_guard<std::mutex> lk(mtx_);
            src_ = src; sw_ = sw; sh_ = sh; stride_ = srcStride; nv12_ = nv12; dw_ = dw; dh_ = dh;
            slices_[0][0] = q1; slices_[0][1] = q2;
            slices_[1][0] = q2; slices_[1][1] = q3;
            slices_[2][0] = q3; slices_[2][1] = dh;
            pending_ = 3;
            ++gen_;
        }
        cvStart_.notify_all();
        scaleBgraToNv12Slice(src, sw, sh, srcStride, nv12, dw, dh, 0, q1);
        std::unique_lock<std::mutex> lk(mtx_);
        cvDone_.wait(lk, [&]() { return pending_ == 0; });
    }
private:
    void loop(int idx) {
        uint64_t myGen = 0;
        while (true) {
            int y0 = 0, y1 = 0;
            const uint8_t* s = nullptr;
            uint8_t* d = nullptr;
            int sw = 0, sh = 0, st = 0, dw = 0, dh = 0;
            {
                std::unique_lock<std::mutex> lk(mtx_);
                cvStart_.wait(lk, [&]() { return gen_ != myGen || stop_; });
                if (stop_) return;
                myGen = gen_;
                s = src_; d = nv12_; sw = sw_; sh = sh_; st = stride_; dw = dw_; dh = dh_;
                y0 = slices_[idx][0]; y1 = slices_[idx][1];
            }
            scaleBgraToNv12Slice(s, sw, sh, st, d, dw, dh, y0, y1);
            std::lock_guard<std::mutex> lk(mtx_);
            if (--pending_ == 0) cvDone_.notify_one();
        }
    }
    std::mutex mtx_;
    std::condition_variable cvStart_, cvDone_;
    std::thread workers_[3];
    bool stop_ = false;
    uint64_t gen_ = 0;
    int pending_ = 0;
    const uint8_t* src_ = nullptr;
    uint8_t* nv12_ = nullptr;
    int sw_ = 0, sh_ = 0, stride_ = 0, dw_ = 0, dh_ = 0;
    int slices_[3][2]{};
};

void computeOutputDims(int sw, int sh, int reqW, int reqH, int& outW, int& outH) {
    if (sw <= 0 || sh <= 0) {
        outW = 1280;
        outH = 720;
        return;
    }
    if (reqW <= 0 || reqH <= 0) {
        // Native mode: preserve exact source resolution (clamped only to extreme 8K sanity bounds)
        outW = std::min(7680, sw);
        outH = std::min(4320, sh);
        if (sw > outW || sh > outH) {
            double sc = std::min(static_cast<double>(outW) / sw, static_cast<double>(outH) / sh);
            outW = static_cast<int>(std::floor(sw * sc));
            outH = static_cast<int>(std::floor(sh * sc));
        }
    } else {
        double sc = std::min(static_cast<double>(reqW) / sw, static_cast<double>(reqH) / sh);
        if (sc > 1.0) sc = 1.0; // don't upscale needlessly above native res
        outW = static_cast<int>(std::floor(sw * sc));
        outH = static_cast<int>(std::floor(sh * sc));
    }
    outW = std::max(64, outW & ~1);
    outH = std::max(64, outH & ~1);
}

struct AnnexBInfo {
    bool isKey = false;
    std::vector<uint8_t> spsPps;
};

AnnexBInfo inspectAnnexB(const uint8_t* data, size_t len) {
    AnnexBInfo info{};
    size_t i = 0;
    std::vector<size_t> starts;
    std::vector<size_t> scLens;
    while (i + 3 < len) {
        if (data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 1) {
            starts.push_back(i);
            scLens.push_back(3);
            i += 3;
        } else if (i + 4 < len && data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 0 && data[i + 3] == 1) {
            starts.push_back(i);
            scLens.push_back(4);
            i += 4;
        } else {
            ++i;
        }
    }
    for (size_t k = 0; k < starts.size(); ++k) {
        size_t nalStart = starts[k] + scLens[k];
        if (nalStart >= len) continue;
        size_t nalEnd = (k + 1 < starts.size()) ? starts[k + 1] : len;
        uint8_t ntype = data[nalStart] & 0x1F;
        if (ntype == 5) info.isKey = true;
        if (ntype == 7 || ntype == 8) {
            info.spsPps.insert(info.spsPps.end(), data + starts[k], data + nalEnd);
        }
    }
    return info;
}

class DxgiDup {
public:
    ~DxgiDup() { release(); }

    bool init(HMONITOR targetMon) {
        release();
        IDXGIFactory1* factory = nullptr;
        if (FAILED(CreateDXGIFactory1(__uuidof(IDXGIFactory1), reinterpret_cast<void**>(&factory))) || !factory) {
            return false;
        }

        IDXGIAdapter1* chosenAdapter = nullptr;
        IDXGIOutput* chosenOutput = nullptr;
        for (UINT aIdx = 0;; ++aIdx) {
            IDXGIAdapter1* ad = nullptr;
            if (factory->EnumAdapters1(aIdx, &ad) == DXGI_ERROR_NOT_FOUND) break;
            for (UINT oIdx = 0;; ++oIdx) {
                IDXGIOutput* out = nullptr;
                if (ad->EnumOutputs(oIdx, &out) == DXGI_ERROR_NOT_FOUND) break;
                DXGI_OUTPUT_DESC od{};
                if (SUCCEEDED(out->GetDesc(&od))) {
                    if (!chosenOutput) {
                        chosenAdapter = ad;
                        chosenAdapter->AddRef();
                        chosenOutput = out;
                    } else if (targetMon && od.Monitor == targetMon) {
                        if (chosenAdapter) chosenAdapter->Release();
                        if (chosenOutput) chosenOutput->Release();
                        chosenAdapter = ad;
                        chosenAdapter->AddRef();
                        chosenOutput = out;
                        break;
                    } else {
                        out->Release();
                    }
                } else {
                    out->Release();
                }
            }
            ad->Release();
            if (chosenOutput && targetMon) {
                DXGI_OUTPUT_DESC cd{};
                if (SUCCEEDED(chosenOutput->GetDesc(&cd)) && cd.Monitor == targetMon) break;
            }
        }
        factory->Release();

        if (!chosenAdapter || !chosenOutput) {
            if (chosenAdapter) chosenAdapter->Release();
            if (chosenOutput) chosenOutput->Release();
            release();
            return false;
        }

        D3D_FEATURE_LEVEL fl{};
        HRESULT hr = D3D11CreateDevice(chosenAdapter, D3D_DRIVER_TYPE_UNKNOWN, nullptr, 0, nullptr, 0,
                                       D3D11_SDK_VERSION, &dev_, &fl, &ctx_);
        chosenAdapter->Release();
        if (FAILED(hr) || !dev_ || !ctx_) {
            chosenOutput->Release();
            release();
            return false;
        }

        IDXGIOutput1* out1 = nullptr;
        hr = chosenOutput->QueryInterface(__uuidof(IDXGIOutput1), reinterpret_cast<void**>(&out1));
        DXGI_OUTPUT_DESC od{};
        chosenOutput->GetDesc(&od);
        chosenOutput->Release();
        if (FAILED(hr) || !out1) {
            release();
            return false;
        }

        hr = out1->DuplicateOutput(dev_, &dup_);
        out1->Release();
        if (FAILED(hr) || !dup_) {
            release();
            return false;
        }

        DXGI_OUTDUPL_DESC dd{};
        dup_->GetDesc(&dd);
        width_ = static_cast<int>(dd.ModeDesc.Width);
        height_ = static_cast<int>(dd.ModeDesc.Height);
        if (width_ <= 0 || height_ <= 0) {
            width_ = od.DesktopCoordinates.right - od.DesktopCoordinates.left;
            height_ = od.DesktopCoordinates.bottom - od.DesktopCoordinates.top;
        }

        D3D11_TEXTURE2D_DESC td{};
        td.Width = static_cast<UINT>(width_);
        td.Height = static_cast<UINT>(height_);
        td.MipLevels = 1;
        td.ArraySize = 1;
        td.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
        td.SampleDesc.Count = 1;
        td.Usage = D3D11_USAGE_STAGING;
        td.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
        if (FAILED(dev_->CreateTexture2D(&td, nullptr, &staging_)) || !staging_) {
            release();
            return false;
        }
        frameBuf_.resize(static_cast<size_t>(width_) * height_ * 4);
        return true;
    }

    // Returns: 1 = new frame, 0 = timeout (reuse frameBuf_), -1 = lost/error
    int acquire(uint8_t*& outPtr, int& outW, int& outH) {
        if (!dup_ || !staging_) return -1;
        outW = width_;
        outH = height_;
        DXGI_OUTDUPL_FRAME_INFO fi{};
        IDXGIResource* res = nullptr;
        HRESULT hr = dup_->AcquireNextFrame(hasFirst_ ? 4 : 40, &fi, &res);
        if (hr == DXGI_ERROR_WAIT_TIMEOUT) {
            if (!hasFirst_) return 0;
            outPtr = frameBuf_.data();
            return 0;
        }
        if (FAILED(hr)) {
            if (res) res->Release();
            return -1;
        }
        if (fi.LastPresentTime.QuadPart == 0 && fi.AccumulatedFrames == 0) {
            if (res) res->Release();
            dup_->ReleaseFrame();
            if (!hasFirst_) return 0;
            outPtr = frameBuf_.data();
            return 0;
        }
        ID3D11Texture2D* tex = nullptr;
        if (res && SUCCEEDED(res->QueryInterface(__uuidof(ID3D11Texture2D), reinterpret_cast<void**>(&tex))) && tex) {
            ctx_->CopyResource(staging_, tex);
            tex->Release();
        }
        if (res) res->Release();
        dup_->ReleaseFrame();

        D3D11_MAPPED_SUBRESOURCE mapped{};
        if (SUCCEEDED(ctx_->Map(staging_, 0, D3D11_MAP_READ, 0, &mapped))) {
            size_t rowBytes = static_cast<size_t>(width_) * 4;
            const auto* src = static_cast<const uint8_t*>(mapped.pData);
            for (int y = 0; y < height_; ++y) {
                std::memcpy(frameBuf_.data() + static_cast<size_t>(y) * rowBytes,
                            src + static_cast<size_t>(y) * mapped.RowPitch,
                            rowBytes);
            }
            ctx_->Unmap(staging_, 0);
            hasFirst_ = true;
            outPtr = frameBuf_.data();
            return 1;
        }
        return -1;
    }

    void release() {
        if (staging_) { staging_->Release(); staging_ = nullptr; }
        if (dup_) { dup_->Release(); dup_ = nullptr; }
        if (ctx_) { ctx_->Release(); ctx_ = nullptr; }
        if (dev_) { dev_->Release(); dev_ = nullptr; }
        width_ = height_ = 0;
        hasFirst_ = false;
        frameBuf_.clear();
    }

    int width() const { return width_; }
    int height() const { return height_; }
    bool ok() const { return dup_ != nullptr; }

private:
    ID3D11Device* dev_ = nullptr;
    ID3D11DeviceContext* ctx_ = nullptr;
    IDXGIOutputDuplication* dup_ = nullptr;
    ID3D11Texture2D* staging_ = nullptr;
    int width_ = 0;
    int height_ = 0;
    bool hasFirst_ = false;
    std::vector<uint8_t> frameBuf_;
};

class MfH264Encoder {
public:
    ~MfH264Encoder() { release(); }

    bool isAsync() const { return isAsync_; }

    bool init(int w, int h, int fps, int bitrateBps, bool nativeQuality = false, bool allowAsync = true) {
        release();
        if (FAILED(MFStartup(MF_VERSION, MFSTARTUP_NOSOCKET))) return false;
        mfStarted_ = true;

        MFT_REGISTER_TYPE_INFO inInfo{MFMediaType_Video, MFVideoFormat_NV12};
        MFT_REGISTER_TYPE_INFO outInfo{MFMediaType_Video, MFVideoFormat_H264};

        auto tryEnumFlags = [&](UINT32 enumFlags, bool tryAsync) -> bool {
            IMFActivate** acts = nullptr;
            UINT32 actCount = 0;
            HRESULT hr = MFTEnumEx(MFT_CATEGORY_VIDEO_ENCODER, enumFlags, &inInfo, &outInfo, &acts, &actCount);
            if (FAILED(hr) || actCount == 0) return false;

            auto shutdownCand = [](IMFTransform* c) {
                if (!c) return;
                IMFShutdown* sd = nullptr;
                if (SUCCEEDED(c->QueryInterface(__uuidof(IMFShutdown), reinterpret_cast<void**>(&sd))) && sd) {
                    sd->Shutdown();
                    sd->Release();
                }
            };

            for (UINT32 i = 0; i < actCount; ++i) {
                IMFTransform* cand = nullptr;
                if (SUCCEEDED(acts[i]->ActivateObject(__uuidof(IMFTransform), reinterpret_cast<void**>(&cand))) && cand) {
                    IMFMediaEventGenerator* evGen = nullptr;
                    bool isAsyncCand = false;
                    IMFAttributes* attrs = nullptr;
                    if (SUCCEEDED(cand->GetAttributes(&attrs)) && attrs) {
                        UINT32 asyncFlag = 0;
                        if (SUCCEEDED(attrs->GetUINT32(MF_TRANSFORM_ASYNC, &asyncFlag)) && asyncFlag != 0) {
                            if (!tryAsync) {
                                attrs->Release();
                                shutdownCand(cand);
                                cand->Release();
                                acts[i]->ShutdownObject();
                                continue;
                            }
                            if (FAILED(attrs->SetUINT32(MF_TRANSFORM_ASYNC_UNLOCK, TRUE))) {
                                attrs->Release();
                                shutdownCand(cand);
                                cand->Release();
                                acts[i]->ShutdownObject();
                                continue;
                            }
                            isAsyncCand = true;
                        }
                        attrs->Release();
                    }
                    if (isAsyncCand) {
                        if (FAILED(cand->QueryInterface(__uuidof(IMFMediaEventGenerator), reinterpret_cast<void**>(&evGen))) || !evGen) {
                            shutdownCand(cand);
                            cand->Release();
                            acts[i]->ShutdownObject();
                            continue;
                        }
                    }

                    ICodecAPI* api = nullptr;
                    if (SUCCEEDED(cand->QueryInterface(__uuidof(ICodecAPI), reinterpret_cast<void**>(&api))) && api) {
                        VARIANT vLowLat{};
                        vLowLat.vt = VT_BOOL;
                        vLowLat.boolVal = nativeQuality ? VARIANT_FALSE : VARIANT_TRUE;
                        api->SetValue(&CODECAPI_AVLowLatencyMode, &vLowLat);

                        int clampedBps = std::clamp(bitrateBps, 2000000, 80000000);
                        int maxBps = std::clamp(static_cast<int>(static_cast<int64_t>(clampedBps) * 5 / 4), 2500000, 100000000);

                        VARIANT vRc{};
                        vRc.vt = VT_UI4;
                        vRc.ulVal = nativeQuality ? eAVEncCommonRateControlMode_PeakConstrainedVBR : eAVEncCommonRateControlMode_CBR;
                        if (FAILED(api->SetValue(&CODECAPI_AVEncCommonRateControlMode, &vRc)) && nativeQuality) {
                            vRc.ulVal = eAVEncCommonRateControlMode_CBR;
                            api->SetValue(&CODECAPI_AVEncCommonRateControlMode, &vRc);
                        }

                        VARIANT vBr{};
                        vBr.vt = VT_UI4;
                        vBr.ulVal = static_cast<ULONG>(clampedBps);
                        api->SetValue(&CODECAPI_AVEncCommonMeanBitRate, &vBr);

                        VARIANT vMaxBr{};
                        vMaxBr.vt = VT_UI4;
                        vMaxBr.ulVal = static_cast<ULONG>(maxBps);
                        api->SetValue(&CODECAPI_AVEncCommonMaxBitRate, &vMaxBr);

                        VARIANT vQual{};
                        vQual.vt = VT_UI4;
                        vQual.ulVal = nativeQuality ? 95 : 85;
                        api->SetValue(&CODECAPI_AVEncCommonQuality, &vQual);

                        VARIANT vBFrames{};
                        vBFrames.vt = VT_UI4;
                        vBFrames.ulVal = 0;
                        api->SetValue(&CODECAPI_AVEncMPVDefaultBPictureCount, &vBFrames);

                        VARIANT vRefFrames{};
                        vRefFrames.vt = VT_UI4;
                        vRefFrames.ulVal = nativeQuality ? 2 : 1;
                        api->SetValue(&CODECAPI_AVEncVideoMaxNumRefFrame, &vRefFrames);

                        VARIANT vQvS{};
                        vQvS.vt = VT_UI4;
                        vQvS.ulVal = nativeQuality ? 90 : 25;
                        api->SetValue(&CODECAPI_AVEncCommonQualityVsSpeed, &vQvS);

                        VARIANT vGop{};
                        vGop.vt = VT_UI4;
                        vGop.ulVal = static_cast<ULONG>(nativeQuality ? (std::max)(60, fps * 2) : (std::max)(24, fps));
                        api->SetValue(&CODECAPI_AVEncMPVGOPSize, &vGop);
                    }

                    UINT32 h264Level = (w > 2560 || h > 1440 || (static_cast<int64_t>(w) * h * fps > 2560LL * 1440 * 30))
                        ? eAVEncH264VLevel5_2
                        : ((w > 1920 || h > 1080 || (static_cast<int64_t>(w) * h * fps > 1920LL * 1080 * 30))
                            ? eAVEncH264VLevel5_1
                            : eAVEncH264VLevel4_2);
                    const UINT32 profiles[] = { eAVEncH264VProfile_High, eAVEncH264VProfile_Main, eAVEncH264VProfile_Base };
                    UINT32 avgBitrate = static_cast<UINT32>(std::clamp(bitrateBps, 2000000, 80000000));
                    bool outOk = false;
                    for (UINT32 prof : profiles) {
                        IMFMediaType* outType = nullptr;
                        if (FAILED(MFCreateMediaType(&outType)) || !outType) continue;
                        outType->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
                        outType->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_H264);
                        outType->SetUINT32(MF_MT_AVG_BITRATE, avgBitrate);
                        MFSetAttributeSize(outType, MF_MT_FRAME_SIZE, static_cast<UINT32>(w), static_cast<UINT32>(h));
                        MFSetAttributeRatio(outType, MF_MT_FRAME_RATE, static_cast<UINT32>(fps), 1);
                        outType->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
                        outType->SetUINT32(MF_MT_MPEG2_PROFILE, prof);
                        outType->SetUINT32(MF_MT_MPEG2_LEVEL, h264Level);
                        HRESULT hrOut = cand->SetOutputType(0, outType, 0);
                        outType->Release();
                        if (SUCCEEDED(hrOut)) {
                            outOk = true;
                            break;
                        }
                    }

                    bool inOk = false;
                    if (outOk) {
                        IMFMediaType* inType = nullptr;
                        if (SUCCEEDED(MFCreateMediaType(&inType)) && inType) {
                            inType->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
                            inType->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_NV12);
                            MFSetAttributeSize(inType, MF_MT_FRAME_SIZE, static_cast<UINT32>(w), static_cast<UINT32>(h));
                            MFSetAttributeRatio(inType, MF_MT_FRAME_RATE, static_cast<UINT32>(fps), 1);
                            inType->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
                            inOk = SUCCEEDED(cand->SetInputType(0, inType, 0));
                            inType->Release();
                        }
                    }

                    if (outOk && inOk) {
                        mft_ = cand;
                        codecApi_ = api;
                        evGen_ = evGen;
                        isAsync_ = isAsyncCand;
                        for (UINT32 j = i + 1; j < actCount; ++j) acts[j]->Release();
                        acts[i]->Release();
                        break;
                    }
                    if (api) api->Release();
                    if (evGen) evGen->Release();
                    shutdownCand(cand);
                    cand->Release();
                }
                acts[i]->ShutdownObject();
                acts[i]->Release();
            }
            CoTaskMemFree(acts);
            return mft_ != nullptr;
        };

        bool ok = false;
        if (allowAsync) {
            ok = tryEnumFlags(MFT_ENUM_FLAG_HARDWARE | MFT_ENUM_FLAG_ASYNCMFT | MFT_ENUM_FLAG_SORTANDFILTER, true);
        }
        if (!ok) {
            ok = tryEnumFlags(MFT_ENUM_FLAG_SYNCMFT | MFT_ENUM_FLAG_LOCALMFT | MFT_ENUM_FLAG_SORTANDFILTER, false);
        }
        if (!ok) {
            release();
            return false;
        }

        mft_->GetOutputStreamInfo(0, &outStreamInfo_);
        mft_->ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0);
        mft_->ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0);
        asyncPendingInputs_ = 0;
        w_ = w;
        h_ = h;
        fps_ = fps;
        return true;
    }

    bool encodeFrame(const uint8_t* nv12, size_t nv12Size, LONGLONG ptsHns, bool forceKey, std::vector<uint8_t>& outAu, bool& outIsKey) {
        if (!mft_) return false;
        outAu.clear();
        outIsKey = false;

        if (isAsync_ && evGen_) {
            ULONGLONG waitStart = GetTickCount64();
            while (asyncPendingInputs_ == 0 && (GetTickCount64() - waitStart) < 250ULL) {
                IMFMediaEvent* ev = nullptr;
                HRESULT hre = evGen_->GetEvent(MF_EVENT_FLAG_NO_WAIT, &ev);
                if (hre == MF_E_NO_EVENTS_AVAILABLE) {
                    Sleep(1);
                    continue;
                }
                if (FAILED(hre) || !ev) break;
                MediaEventType met = MEUnknown;
                ev->GetType(&met);
                ev->Release();
                if (met == METransformNeedInput) {
                    ++asyncPendingInputs_;
                    break;
                }
            }
            if (asyncPendingInputs_ == 0) return false;
            --asyncPendingInputs_;
        }

        if (forceKey && codecApi_) {
            VARIANT vForce{};
            vForce.vt = VT_UI4;
            vForce.ulVal = 1;
            codecApi_->SetValue(&CODECAPI_AVEncVideoForceKeyFrame, &vForce);
        }

        IMFMediaBuffer* inBuf = nullptr;
        if (FAILED(MFCreateMemoryBuffer(static_cast<DWORD>(nv12Size), &inBuf)) || !inBuf) return false;
        BYTE* dst = nullptr;
        if (FAILED(inBuf->Lock(&dst, nullptr, nullptr)) || !dst) {
            inBuf->Release();
            return false;
        }
        std::memcpy(dst, nv12, nv12Size);
        inBuf->Unlock();
        inBuf->SetCurrentLength(static_cast<DWORD>(nv12Size));

        IMFSample* inSample = nullptr;
        if (FAILED(MFCreateSample(&inSample)) || !inSample) {
            inBuf->Release();
            return false;
        }
        inSample->AddBuffer(inBuf);
        inBuf->Release();
        inSample->SetSampleTime(ptsHns);
        inSample->SetSampleDuration(10000000LL / std::max(1, fps_));

        HRESULT hr = mft_->ProcessInput(0, inSample, 0);
        inSample->Release();
        if (FAILED(hr)) return false;

        bool providesSamples = (outStreamInfo_.dwFlags & MFT_OUTPUT_STREAM_PROVIDES_SAMPLES) != 0;
        if (isAsync_ && evGen_) {
            ULONGLONG outWaitStart = GetTickCount64();
            while (outAu.empty() && (GetTickCount64() - outWaitStart) < 250ULL) {
                IMFMediaEvent* ev = nullptr;
                HRESULT hre = evGen_->GetEvent(MF_EVENT_FLAG_NO_WAIT, &ev);
                if (hre == MF_E_NO_EVENTS_AVAILABLE) {
                    Sleep(1);
                    continue;
                }
                if (FAILED(hre) || !ev) break;
                MediaEventType met = MEUnknown;
                ev->GetType(&met);
                ev->Release();
                if (met == METransformNeedInput) {
                    ++asyncPendingInputs_;
                } else if (met == METransformHaveOutput) {
                    MFT_OUTPUT_DATA_BUFFER odb{};
                    odb.dwStreamID = 0;
                    IMFSample* allocSample = nullptr;
                    if (!providesSamples) {
                        IMFMediaBuffer* ob = nullptr;
                        DWORD sz = std::max<DWORD>(outStreamInfo_.cbSize, 1024 * 1024);
                        if (SUCCEEDED(MFCreateSample(&allocSample)) && SUCCEEDED(MFCreateMemoryBuffer(sz, &ob))) {
                            allocSample->AddBuffer(ob);
                            ob->Release();
                        } else {
                            if (allocSample) allocSample->Release();
                            break;
                        }
                        odb.pSample = allocSample;
                    }
                    DWORD status = 0;
                    HRESULT hro = mft_->ProcessOutput(0, 1, &odb, &status);
                    if (odb.pEvents) odb.pEvents->Release();
                    if (hro == MF_E_TRANSFORM_STREAM_CHANGE) {
                        if (allocSample) allocSample->Release();
                        IMFMediaType* nt = nullptr;
                        if (SUCCEEDED(mft_->GetOutputAvailableType(0, 0, &nt)) && nt) {
                            mft_->SetOutputType(0, nt, 0);
                            nt->Release();
                            mft_->GetOutputStreamInfo(0, &outStreamInfo_);
                        }
                    } else if (SUCCEEDED(hro) && odb.pSample) {
                        IMFMediaBuffer* contiguous = nullptr;
                        if (SUCCEEDED(odb.pSample->ConvertToContiguousBuffer(&contiguous)) && contiguous) {
                            BYTE* p = nullptr;
                            DWORD len = 0;
                            if (SUCCEEDED(contiguous->Lock(&p, nullptr, &len)) && p && len > 0) {
                                outAu.insert(outAu.end(), p, p + len);
                                contiguous->Unlock();
                            }
                            contiguous->Release();
                        }
                        odb.pSample->Release();
                    } else if (allocSample) {
                        allocSample->Release();
                    }
                }
            }
        } else {
            while (true) {
                MFT_OUTPUT_DATA_BUFFER odb{};
                odb.dwStreamID = 0;
                IMFSample* allocSample = nullptr;
                if (!providesSamples) {
                    IMFMediaBuffer* ob = nullptr;
                    DWORD sz = std::max<DWORD>(outStreamInfo_.cbSize, 1024 * 1024);
                    if (SUCCEEDED(MFCreateSample(&allocSample)) && SUCCEEDED(MFCreateMemoryBuffer(sz, &ob))) {
                        allocSample->AddBuffer(ob);
                        ob->Release();
                    } else {
                        if (allocSample) allocSample->Release();
                        break;
                    }
                    odb.pSample = allocSample;
                }
                DWORD status = 0;
                hr = mft_->ProcessOutput(0, 1, &odb, &status);
                if (odb.pEvents) odb.pEvents->Release();
                if (hr == MF_E_TRANSFORM_NEED_MORE_INPUT) {
                    if (allocSample) allocSample->Release();
                    break;
                }
                if (hr == MF_E_TRANSFORM_STREAM_CHANGE) {
                    if (allocSample) allocSample->Release();
                    IMFMediaType* nt = nullptr;
                    if (SUCCEEDED(mft_->GetOutputAvailableType(0, 0, &nt)) && nt) {
                        mft_->SetOutputType(0, nt, 0);
                        nt->Release();
                        mft_->GetOutputStreamInfo(0, &outStreamInfo_);
                    }
                    continue;
                }
                if (SUCCEEDED(hr) && odb.pSample) {
                    IMFMediaBuffer* contiguous = nullptr;
                    if (SUCCEEDED(odb.pSample->ConvertToContiguousBuffer(&contiguous)) && contiguous) {
                        BYTE* p = nullptr;
                        DWORD len = 0;
                        if (SUCCEEDED(contiguous->Lock(&p, nullptr, &len)) && p && len > 0) {
                            outAu.insert(outAu.end(), p, p + len);
                            contiguous->Unlock();
                        }
                        contiguous->Release();
                    }
                    odb.pSample->Release();
                } else {
                    if (allocSample) allocSample->Release();
                    break;
                }
            }
        }

        if (outAu.empty()) return false;
        auto info = inspectAnnexB(outAu.data(), outAu.size());
        if (!info.spsPps.empty()) {
            cachedSpsPps_ = std::move(info.spsPps);
        }
        outIsKey = info.isKey;
        if (outIsKey && info.spsPps.empty() && !cachedSpsPps_.empty()) {
            std::vector<uint8_t> combined;
            combined.reserve(cachedSpsPps_.size() + outAu.size());
            combined.insert(combined.end(), cachedSpsPps_.begin(), cachedSpsPps_.end());
            combined.insert(combined.end(), outAu.begin(), outAu.end());
            outAu = std::move(combined);
        }
        return true;
    }

    void release() {
        if (evGen_) { evGen_->Release(); evGen_ = nullptr; }
        if (codecApi_) { codecApi_->Release(); codecApi_ = nullptr; }
        if (mft_) {
            mft_->ProcessMessage(MFT_MESSAGE_NOTIFY_END_OF_STREAM, 0);
            IMFShutdown* sd = nullptr;
            if (SUCCEEDED(mft_->QueryInterface(__uuidof(IMFShutdown), reinterpret_cast<void**>(&sd))) && sd) {
                sd->Shutdown();
                sd->Release();
            }
            mft_->Release();
            mft_ = nullptr;
        }
        isAsync_ = false;
        asyncPendingInputs_ = 0;
        if (mfStarted_) { MFShutdown(); mfStarted_ = false; }
        cachedSpsPps_.clear();
    }

private:
    bool mfStarted_ = false;
    bool isAsync_ = false;
    int asyncPendingInputs_ = 0;
    IMFTransform* mft_ = nullptr;
    ICodecAPI* codecApi_ = nullptr;
    IMFMediaEventGenerator* evGen_ = nullptr;
    MFT_OUTPUT_STREAM_INFO outStreamInfo_{};
    std::vector<uint8_t> cachedSpsPps_;
    int w_ = 0, h_ = 0, fps_ = 60;
};

std::string computeWsAccept(const std::string& clientKey) {
    std::string combined = clientKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    UCHAR digest[20]{};
    BCRYPT_ALG_HANDLE hAlg = nullptr;
    BCRYPT_HASH_HANDLE hHash = nullptr;
    if (BCryptOpenAlgorithmProvider(&hAlg, BCRYPT_SHA1_ALGORITHM, nullptr, 0) == 0) {
        DWORD objLen = 0, dataLen = 0;
        if (BCryptGetProperty(hAlg, BCRYPT_OBJECT_LENGTH, reinterpret_cast<PUCHAR>(&objLen), sizeof(objLen), &dataLen, 0) == 0 && objLen > 0) {
            std::vector<UCHAR> obj(objLen);
            if (BCryptCreateHash(hAlg, &hHash, obj.data(), objLen, nullptr, 0, 0) == 0) {
                BCryptHashData(hHash, reinterpret_cast<PUCHAR>(const_cast<char*>(combined.data())), static_cast<ULONG>(combined.size()), 0);
                BCryptFinishHash(hHash, digest, sizeof(digest), 0);
                BCryptDestroyHash(hHash);
            }
        }
        BCryptCloseAlgorithmProvider(hAlg, 0);
    }
    return base64EncodeBytes(digest, sizeof(digest));
}

bool sendAllSock(SOCKET s, const uint8_t* data, size_t len) {
    size_t sent = 0;
    while (sent < len) {
        int n = send(s, reinterpret_cast<const char*>(data + sent), static_cast<int>(std::min<size_t>(len - sent, 1 << 20)), 0);
        if (n <= 0) return false;
        sent += static_cast<size_t>(n);
    }
    return true;
}

bool isBlockedSsrfHost(std::wstring hostW) {
    if (hostW.empty()) return true;
    CharLowerBuffW(&hostW[0], static_cast<DWORD>(hostW.size()));
    std::string h = wideToUtf8(hostW);
    if (h == "localhost" || h == "0.0.0.0" || h == "::1" || h == "[::1]" || h == "localhost.localdomain") return true;
    if (h.size() >= 6 && h.compare(h.size() - 6, 6, ".local") == 0) return true;
    if (h.size() >= 9 && h.compare(h.size() - 9, 9, ".internal") == 0) return true;
    int a = -1, b = -1, c = -1, d = -1;
    if (std::sscanf(h.c_str(), "%d.%d.%d.%d", &a, &b, &c, &d) == 4) {
        if (a == 127 || a == 10 || a == 0) return true;
        if (a == 192 && b == 168) return true;
        if (a == 169 && b == 254) return true;
        if (a == 172 && b >= 16 && b <= 31) return true;
        if (a == 100 && b >= 64 && b <= 127) return true;
    }
    return false;
}

} // namespace

HdStreamManager::~HdStreamManager() {
    stop();
}

void HdStreamManager::start(HICON) {
    managerRunning_.store(true);
}

void HdStreamManager::setEvalCallback(std::function<void(const std::string&)> fn) {
    std::lock_guard<std::mutex> lk(evalCbMtx_);
    evalCallback_ = std::move(fn);
}

void HdStreamManager::setRemoteInput(RemoteInputInjector* ri) {
    remoteInput_ = ri;
}

void HdStreamManager::stop() {
    managerRunning_.store(false);
    stopCapture();
}

std::string HdStreamManager::listSourcesJson(DWORD excludePid) {
    ULONG_PTR gdiToken = 0;
    Gdiplus::GdiplusStartupInput gsi;
    bool gdiOk = (Gdiplus::GdiplusStartup(&gdiToken, &gsi, nullptr) == Gdiplus::Ok);

    std::vector<MonEntry> mons;
    EnumDisplayMonitors(nullptr, nullptr, &enumMonProc, reinterpret_cast<LPARAM>(&mons));

    WinEnumList wlist;
    wlist.excludePid1 = excludePid;
    wlist.excludePid2 = GetCurrentProcessId();
    EnumWindows(&enumSrcWinProc, reinterpret_cast<LPARAM>(&wlist));

    std::string out = "{\"ok\":true,\"sources\":[";
    bool first = true;

    for (const auto& m : mons) {
        if (!first) out.push_back(',');
        first = false;
        int w = m.rc.right - m.rc.left;
        int h = m.rc.bottom - m.rc.top;
        std::string name = "Экран " + std::to_string(m.idx + 1) + (m.primary ? " (Основной)" : "") +
                           " • " + std::to_string(w) + "x" + std::to_string(h);
        std::string thumb = gdiOk ? captureMonitorThumb(m.rc) : "";
        out += "{\"id\":" + jsonEscape("mon:" + std::to_string(m.idx)) +
               ",\"kind\":\"monitor\"" +
               ",\"name\":" + jsonEscape(name) +
               ",\"width\":" + std::to_string(w) +
               ",\"height\":" + std::to_string(h) +
               ",\"primary\":" + (m.primary ? "true" : "false") +
               ",\"thumb\":" + jsonEscape(thumb) + "}";
    }

    int winCount = 0;
    for (HWND hWnd : wlist.hwnds) {
        if (winCount >= 10) break;
        wchar_t wTitle[256]{};
        GetWindowTextW(hWnd, wTitle, 255);
        std::string title = wideToUtf8(wTitle);
        if (title.empty()) continue;

        RECT rc{};
        GetWindowRect(hWnd, &rc);
        int w = rc.right - rc.left;
        int h = rc.bottom - rc.top;
        std::string thumb = gdiOk ? captureWindowThumb(hWnd) : "";
        if (thumb.empty()) continue;

        if (!first) out.push_back(',');
        first = false;
        ++winCount;
        unsigned long long hv = reinterpret_cast<unsigned long long>(hWnd);
        out += "{\"id\":" + jsonEscape("win:" + std::to_string(hv)) +
               ",\"kind\":\"window\"" +
               ",\"name\":" + jsonEscape(title) +
               ",\"width\":" + std::to_string(w) +
               ",\"height\":" + std::to_string(h) +
               ",\"primary\":false" +
               ",\"thumb\":" + jsonEscape(thumb) + "}";
    }

    if (gdiOk) Gdiplus::GdiplusShutdown(gdiToken);
    out += "]}";
    return out;
}

std::string HdStreamManager::listMonitorsJson() {
    std::vector<MonEntry> mons;
    EnumDisplayMonitors(nullptr, nullptr, &enumMonProc, reinterpret_cast<LPARAM>(&mons));
    std::string out = "{\"ok\":true,\"monitors\":[";
    for (size_t i = 0; i < mons.size(); ++i) {
        const auto& m = mons[i];
        int w = m.rc.right - m.rc.left;
        int h = m.rc.bottom - m.rc.top;
        std::string name = "Монитор " + std::to_string(m.idx + 1) + (m.primary ? " (Основной)" : "") +
                           " • " + std::to_string(w) + "x" + std::to_string(h);
        if (i > 0) out.push_back(',');
        out += "{\"id\":" + jsonEscape("mon:" + std::to_string(m.idx)) +
               ",\"name\":" + jsonEscape(name) +
               ",\"width\":" + std::to_string(w) +
               ",\"height\":" + std::to_string(h) +
               ",\"primary\":" + (m.primary ? "true" : "false") + "}";
    }
    out += "]}";
    return out;
}

bool HdStreamManager::switchSource(const std::string& sourceId) {
    if (!capturing_.load() || sourceId.empty()) return false;
    {
        std::lock_guard<std::mutex> lk(switchMtx_);
        pendingSwitchSource_ = sourceId;
    }
    sourceSwitchPending_.store(true);
    return true;
}

bool HdStreamManager::pushJsFast(const std::string& expr) {
    std::function<void(const std::string&)> cb;
    {
        std::lock_guard<std::mutex> lk(evalCbMtx_);
        cb = evalCallback_;
    }
    if (cb) {
        cb(expr);
        return true;
    }
    return false;
}

bool HdStreamManager::hasBinaryClient() {
    return binWsHasClient_.load();
}

bool HdStreamManager::sendBinaryStreamFrame(uint8_t type, int64_t tsUs, uint8_t flags, uint16_t a, uint16_t b, const uint8_t* payload, size_t payloadLen) {
    std::lock_guard<std::mutex> lk(binWsMtx_);
    SOCKET cs = static_cast<SOCKET>(binClientSock_);
    if (cs == INVALID_SOCKET) {
        binWsHasClient_.store(false);
        return false;
    }
    const size_t totalPayload = 14 + payloadLen;
    uint8_t wsHdr[10]{};
    size_t wsHdrLen = 0;
    wsHdr[0] = 0x82; // FIN + Binary frame
    if (totalPayload <= 125) {
        wsHdr[1] = static_cast<uint8_t>(totalPayload);
        wsHdrLen = 2;
    } else if (totalPayload <= 65535) {
        wsHdr[1] = 126;
        wsHdr[2] = static_cast<uint8_t>((totalPayload >> 8) & 0xFF);
        wsHdr[3] = static_cast<uint8_t>(totalPayload & 0xFF);
        wsHdrLen = 4;
    } else {
        wsHdr[1] = 127;
        uint64_t l64 = static_cast<uint64_t>(totalPayload);
        for (int i = 0; i < 8; ++i) wsHdr[2 + i] = static_cast<uint8_t>((l64 >> ((7 - i) * 8)) & 0xFF);
        wsHdrLen = 10;
    }

    uint8_t pktHdr[14]{};
    pktHdr[0] = type;
    std::memcpy(pktHdr + 1, &tsUs, 8);
    pktHdr[9] = flags;
    std::memcpy(pktHdr + 10, &a, 2);
    std::memcpy(pktHdr + 12, &b, 2);

    bool ok = sendAllSock(cs, wsHdr, wsHdrLen) &&
              sendAllSock(cs, pktHdr, sizeof(pktHdr)) &&
              (payloadLen == 0 || sendAllSock(cs, payload, payloadLen));
    if (!ok) {
        closesocket(cs);
        binClientSock_ = static_cast<uintptr_t>(INVALID_SOCKET);
        abortClientSock_.store(static_cast<uintptr_t>(INVALID_SOCKET));
        binWsHasClient_.store(false);
    }
    return ok;
}

void HdStreamManager::binWsAcceptLoop() {
    std::vector<uint8_t> rxBuf;
    rxBuf.reserve(8192);
    while (capturing_.load()) {
        SOCKET ls = static_cast<SOCKET>(binListenSock_);
        if (ls == INVALID_SOCKET) break;
        SOCKET curCs = INVALID_SOCKET;
        {
            std::lock_guard<std::mutex> lk(binWsMtx_);
            curCs = static_cast<SOCKET>(binClientSock_);
        }
        fd_set fds;
        FD_ZERO(&fds);
        FD_SET(ls, &fds);
        if (curCs != INVALID_SOCKET) FD_SET(curCs, &fds);
        timeval tv{0, 100000};
        int sel = select(0, &fds, nullptr, nullptr, &tv);
        if (sel <= 0 || !capturing_.load()) continue;

        if (curCs != INVALID_SOCKET && FD_ISSET(curCs, &fds)) {
            uint8_t cbuf[4096];
            int n = recv(curCs, reinterpret_cast<char*>(cbuf), sizeof(cbuf), 0);
            if (n <= 0) {
                rxBuf.clear();
                std::lock_guard<std::mutex> lk(binWsMtx_);
                if (static_cast<SOCKET>(binClientSock_) == curCs) {
                    closesocket(curCs);
                    binClientSock_ = static_cast<uintptr_t>(INVALID_SOCKET);
                    abortClientSock_.store(static_cast<uintptr_t>(INVALID_SOCKET));
                    binWsHasClient_.store(false);
                }
            } else {
                rxBuf.insert(rxBuf.end(), cbuf, cbuf + n);
                if (rxBuf.size() > 512 * 1024) rxBuf.clear();
                size_t pos = 0;
                while (pos + 2 <= rxBuf.size()) {
                    uint8_t b0 = rxBuf[pos];
                    uint8_t b1 = rxBuf[pos + 1];
                    uint8_t opcode = b0 & 0x0F;
                    bool masked = (b1 & 0x80) != 0;
                    uint64_t plen = (b1 & 0x7F);
                    size_t hdrLen = 2;
                    if (plen == 126) {
                        if (pos + 4 > rxBuf.size()) break;
                        plen = (static_cast<uint64_t>(rxBuf[pos + 2]) << 8) | rxBuf[pos + 3];
                        hdrLen = 4;
                    } else if (plen == 127) {
                        if (pos + 10 > rxBuf.size()) break;
                        plen = 0;
                        for (int k = 0; k < 8; ++k) plen = (plen << 8) | rxBuf[pos + 2 + k];
                        hdrLen = 10;
                    }
                    if (plen > 65536) {
                        rxBuf.clear();
                        break;
                    }
                    size_t maskLen = masked ? 4 : 0;
                    if (pos + hdrLen + maskLen + plen > rxBuf.size()) break;
                    const uint8_t* mask = masked ? (rxBuf.data() + pos + hdrLen) : nullptr;
                    uint8_t* payload = rxBuf.data() + pos + hdrLen + maskLen;
                    if (masked) {
                        for (size_t i = 0; i < plen; ++i) payload[i] ^= mask[i & 3];
                    }
                    if (opcode == 0x8) {
                        std::lock_guard<std::mutex> lk(binWsMtx_);
                        if (static_cast<SOCKET>(binClientSock_) == curCs) {
                            const uint8_t closeReply[2] = {0x88, 0x00};
                            send(curCs, reinterpret_cast<const char*>(closeReply), 2, 0);
                            closesocket(curCs);
                            binClientSock_ = static_cast<uintptr_t>(INVALID_SOCKET);
                            abortClientSock_.store(static_cast<uintptr_t>(INVALID_SOCKET));
                            binWsHasClient_.store(false);
                        }
                        rxBuf.clear();
                        pos = 0;
                        break;
                    } else if (opcode == 0x9) {
                        std::lock_guard<std::mutex> lk(binWsMtx_);
                        if (static_cast<SOCKET>(binClientSock_) == curCs) {
                            const uint8_t pong[2] = {0x8A, 0x00};
                            send(curCs, reinterpret_cast<const char*>(pong), 2, 0);
                        }
                    } else if (opcode == 0x2 && remoteInput_ && plen >= 17) {
                        uint8_t pktType = payload[0];
                        float nx = 0.5f, ny = 0.5f;
                        int32_t p1 = 0, p2 = 0;
                        std::memcpy(&nx, payload + 1, 4);
                        std::memcpy(&ny, payload + 5, 4);
                        std::memcpy(&p1, payload + 9, 4);
                        std::memcpy(&p2, payload + 13, 4);
                        remoteInput_->injectFast(pktType, nx, ny, p1, p2);
                    }
                    pos += hdrLen + maskLen + static_cast<size_t>(plen);
                }
                if (pos > 0 && !rxBuf.empty()) {
                    rxBuf.erase(rxBuf.begin(), rxBuf.begin() + static_cast<ptrdiff_t>(pos));
                }
            }
        }

        if (!FD_ISSET(ls, &fds)) continue;

        SOCKET cs = accept(ls, nullptr, nullptr);
        if (cs == INVALID_SOCKET) continue;

        BOOL nodelay = TRUE;
        setsockopt(cs, IPPROTO_TCP, TCP_NODELAY, reinterpret_cast<const char*>(&nodelay), sizeof(nodelay));
        int sndBuf = 2 * 1024 * 1024;
        setsockopt(cs, SOL_SOCKET, SO_SNDBUF, reinterpret_cast<const char*>(&sndBuf), sizeof(sndBuf));
        DWORD sndTo = 1500;
        setsockopt(cs, SOL_SOCKET, SO_SNDTIMEO, reinterpret_cast<const char*>(&sndTo), sizeof(sndTo));
        DWORD rcvTo = 1500;
        setsockopt(cs, SOL_SOCKET, SO_RCVTIMEO, reinterpret_cast<const char*>(&rcvTo), sizeof(rcvTo));

        std::string req;
        char buf[2048];
        DWORD start = GetTickCount();
        while (capturing_.load() && GetTickCount() - start < 1500) {
            int n = recv(cs, buf, sizeof(buf), 0);
            if (n <= 0) break;
            req.append(buf, n);
            if (req.find("\r\n\r\n") != std::string::npos || req.size() > 8192) break;
        }
        if (!capturing_.load()) {
            closesocket(cs);
            continue;
        }

        std::string key;
        size_t kp = req.find("Sec-WebSocket-Key:");
        if (kp == std::string::npos) kp = req.find("sec-websocket-key:");
        if (kp != std::string::npos) {
            size_t vs = kp + 18;
            while (vs < req.size() && (req[vs] == ' ' || req[vs] == '\t')) ++vs;
            size_t ve = req.find("\r\n", vs);
            if (ve != std::string::npos) key = req.substr(vs, ve - vs);
            while (!key.empty() && (key.back() == ' ' || key.back() == '\r')) key.pop_back();
        }
        if (key.empty()) {
            closesocket(cs);
            continue;
        }

        std::string resp =
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            "Sec-WebSocket-Accept: " + computeWsAccept(key) + "\r\n\r\n";
        if (!sendAllSock(cs, reinterpret_cast<const uint8_t*>(resp.data()), resp.size())) {
            closesocket(cs);
            continue;
        }

        rxBuf.clear();
        {
            std::lock_guard<std::mutex> lk(binWsMtx_);
            if (static_cast<SOCKET>(binClientSock_) != INVALID_SOCKET) {
                closesocket(static_cast<SOCKET>(binClientSock_));
            }
            binClientSock_ = static_cast<uintptr_t>(cs);
            abortClientSock_.store(static_cast<uintptr_t>(cs));
            binWsHasClient_.store(true);
        }
        keyframeRequested_.store(true);
    }
}

void HdStreamManager::stopBinaryWsServer() {
    // Signal abort BEFORE acquiring binWsMtx_ so blocked sendAllSock() unblocks immediately
    SOCKET ac = static_cast<SOCKET>(abortClientSock_.exchange(static_cast<uintptr_t>(INVALID_SOCKET)));
    if (ac != INVALID_SOCKET) {
        shutdown(ac, SD_BOTH);
    }
    SOCKET al = static_cast<SOCKET>(abortListenSock_.exchange(static_cast<uintptr_t>(INVALID_SOCKET)));
    if (al != INVALID_SOCKET) {
        shutdown(al, SD_BOTH);
    }
    {
        std::lock_guard<std::mutex> lk(binWsMtx_);
        if (static_cast<SOCKET>(binClientSock_) != INVALID_SOCKET) {
            closesocket(static_cast<SOCKET>(binClientSock_));
            binClientSock_ = static_cast<uintptr_t>(INVALID_SOCKET);
        }
        if (static_cast<SOCKET>(binListenSock_) != INVALID_SOCKET) {
            closesocket(static_cast<SOCKET>(binListenSock_));
            binListenSock_ = static_cast<uintptr_t>(INVALID_SOCKET);
        }
        binWsPort_.store(0);
        binWsHasClient_.store(false);
    }
    if (binWsAcceptThread_.joinable()) binWsAcceptThread_.join();
}

std::string HdStreamManager::startCapture(const HdCaptureConfig& cfg, int cdpPort, const std::string& wsUrl) {
    stopCapture();

    int wsPort = 0;
    {
        SOCKET ls = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
        if (ls != INVALID_SOCKET) {
            sockaddr_in addr{};
            addr.sin_family = AF_INET;
            addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
            addr.sin_port = 0;
            if (bind(ls, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) == 0 && listen(ls, 4) == 0) {
                int len = sizeof(addr);
                if (getsockname(ls, reinterpret_cast<sockaddr*>(&addr), &len) == 0) {
                    wsPort = ntohs(addr.sin_port);
                    std::lock_guard<std::mutex> lk(binWsMtx_);
                    binListenSock_ = static_cast<uintptr_t>(ls);
                    abortListenSock_.store(static_cast<uintptr_t>(ls));
                    binWsPort_.store(wsPort);
                } else {
                    closesocket(ls);
                }
            } else {
                closesocket(ls);
            }
        }
    }

    if (wsPort == 0 && (cdpPort <= 0 || wsUrl.empty())) {
        return R"({"ok":false,"active":false,"encoderOk":false,"error":"cdp_not_ready"})";
    }

    {
        std::lock_guard<std::mutex> lk(cfgMtx_);
        activeCfg_ = cfg;
        actualW_ = 0;
        actualH_ = 0;
        captureMode_.clear();
        lastError_.clear();
        lastThumbDataUrl_.clear();
    }
    framesSent_.store(0);
    audioChunksSent_.store(0);
    encoderOk_.store(false);
    initFinished_.store(false);
    keyframeRequested_.store(true);
    capturing_.store(true);

    if (wsPort > 0) {
        binWsAcceptThread_ = std::thread(&HdStreamManager::binWsAcceptLoop, this);
    }
    videoThread_ = std::thread(&HdStreamManager::videoCaptureLoop, this, cfg, cdpPort, wsUrl);
    if (cfg.audio) {
        audioThread_ = std::thread(&HdStreamManager::audioCaptureLoop, this);
    }

    for (int i = 0; i < 150 && !initFinished_.load(); ++i) {
        Sleep(20);
    }

    if (initFinished_.load() && (!encoderOk_.load() || !capturing_.load())) {
        std::string errMsg;
        {
            std::lock_guard<std::mutex> lk(cfgMtx_);
            errMsg = lastError_.empty() ? "encoder_init_failed" : lastError_;
        }
        stopCapture();
        return std::string("{\"ok\":false,\"active\":false,\"encoderOk\":false,\"error\":") + jsonEscape(errMsg) + "}";
    }

    int wOut = 0, hOut = 0, fpsOut = cfg.fps;
    {
        std::lock_guard<std::mutex> lk(cfgMtx_);
        wOut = actualW_;
        hOut = actualH_;
        fpsOut = activeCfg_.fps;
    }
    return std::string("{\"ok\":true,\"active\":true,\"encoderOk\":") + (encoderOk_.load() ? "true" : "false") +
           ",\"wsPort\":" + std::to_string(wsPort) +
           ",\"width\":" + std::to_string(wOut) +
           ",\"height\":" + std::to_string(hOut) +
           ",\"fps\":" + std::to_string(fpsOut) + "}";
}

bool HdStreamManager::testEncoderInit(int w, int h, int fps, int bitrateBps) {
    HRESULT hrCo = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    MfH264Encoder enc;
    bool ok = false;
    if (enc.init(w, h, fps, bitrateBps)) {
        std::vector<uint8_t> nv12(static_cast<size_t>(w) * h * 3 / 2, 16);
        std::vector<uint8_t> au;
        bool isKey = false;
        ok = enc.encodeFrame(nv12.data(), nv12.size(), 0, true, au, isKey) && !au.empty();
        enc.release();
    }
    if (SUCCEEDED(hrCo)) CoUninitialize();
    return ok;
}

std::string HdStreamManager::stopCapture() {
    capturing_.store(false);
    stopBinaryWsServer();
    if (audioThread_.joinable()) audioThread_.join();
    if (videoThread_.joinable()) videoThread_.join();
    encoderOk_.store(false);
    initFinished_.store(false);
    return R"({"ok":true,"active":false})";
}

void HdStreamManager::requestKeyframe() {
    keyframeRequested_.store(true);
}

std::string HdStreamManager::getStatusJson() {
    std::lock_guard<std::mutex> lk(cfgMtx_);
    return std::string("{\"ok\":true,\"active\":") + (capturing_.load() ? "true" : "false") +
           ",\"encoderOk\":" + (encoderOk_.load() ? "true" : "false") +
           ",\"sourceId\":" + jsonEscape(activeCfg_.sourceId) +
           ",\"captureMode\":" + jsonEscape(captureMode_) +
           ",\"lastError\":" + jsonEscape(lastError_) +
           ",\"previewThumb\":" + jsonEscape(lastThumbDataUrl_) +
           ",\"width\":" + std::to_string(actualW_) +
           ",\"height\":" + std::to_string(actualH_) +
           ",\"fps\":" + std::to_string(activeCfg_.fps) +
           ",\"framesSent\":" + std::to_string(framesSent_.load()) +
           ",\"audioChunksSent\":" + std::to_string(audioChunksSent_.load()) + "}";
}

void HdStreamManager::videoCaptureLoop(HdCaptureConfig cfg, int /*cdpPort*/, std::string /*wsUrl*/) {
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);

    bool hasEvalCb = false;
    {
        std::lock_guard<std::mutex> lk(evalCbMtx_);
        hasEvalCb = static_cast<bool>(evalCallback_);
    }
    if (binWsPort_.load() <= 0 && !hasEvalCb) {
        {
            std::lock_guard<std::mutex> lk(cfgMtx_);
            lastError_ = "no_transport";
        }
        initFinished_.store(true);
        capturing_.store(false);
        CoUninitialize();
        return;
    }

    bool isWin = false;
    HWND targetHwnd = nullptr;
    HMONITOR targetHMon = nullptr;
    RECT monRect{0, 0, GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN)};
    int srcW = monRect.right - monRect.left;
    int srcH = monRect.bottom - monRect.top;
    DxgiDup dxgi;
    bool useDxgi = false;

    auto resolveCaptureSource = [&](const std::string& sId) {
        dxgi.release();
        useDxgi = false;
        isWin = (sId.rfind("win:", 0) == 0);
        targetHwnd = nullptr;
        targetHMon = nullptr;
        if (isWin) {
            unsigned long long hv = 0;
            try { hv = std::stoull(sId.substr(4)); } catch (...) {}
            targetHwnd = reinterpret_cast<HWND>(hv);
            if (!targetHwnd || !IsWindow(targetHwnd)) isWin = false;
        }
        if (!isWin) {
            int wantIdx = 0;
            if (sId.rfind("mon:", 0) == 0) {
                try { wantIdx = std::stoi(sId.substr(4)); } catch (...) {}
            }
            std::vector<MonEntry> mons;
            EnumDisplayMonitors(nullptr, nullptr, &enumMonProc, reinterpret_cast<LPARAM>(&mons));
            if (!mons.empty()) {
                int i = (wantIdx >= 0 && wantIdx < static_cast<int>(mons.size())) ? wantIdx : 0;
                targetHMon = mons[i].hMon;
                monRect = mons[i].rc;
            } else {
                monRect = {0, 0, (std::max)(640, GetSystemMetrics(SM_CXSCREEN)), (std::max)(480, GetSystemMetrics(SM_CYSCREEN))};
            }
            srcW = monRect.right - monRect.left;
            srcH = monRect.bottom - monRect.top;
            useDxgi = dxgi.init(targetHMon);
            if (useDxgi && dxgi.width() > 0 && dxgi.height() > 0) {
                srcW = dxgi.width();
                srcH = dxgi.height();
            }
        } else if (targetHwnd) {
            RECT wr{};
            if (GetWindowRect(targetHwnd, &wr)) {
                srcW = std::max(64, static_cast<int>(wr.right - wr.left));
                srcH = std::max(64, static_cast<int>(wr.bottom - wr.top));
            }
        }
    };

    sourceSwitchPending_.store(false);
    resolveCaptureSource(cfg.sourceId);

    const bool nativeQual = cfg.nativeQuality || (cfg.qualityMode == "native");
    int fps = std::clamp(cfg.fps, 15, 60);
    int outW = 0, outH = 0;
    computeOutputDims(srcW, srcH, cfg.width, cfg.height, outW, outH);

    MfH264Encoder enc;
    int mfBitrate = std::clamp(cfg.bitrateKbps, 2000, 80000) * 1000;
    bool encReady = enc.init(outW, outH, fps, mfBitrate, nativeQual, true);
    if (!encReady && (outW > 1920 || outH > 1080)) {
        computeOutputDims(srcW, srcH, 1920, 1080, outW, outH);
        encReady = enc.init(outW, outH, fps, mfBitrate, nativeQual, true);
    }
    if (!encReady) {
        fps = 30;
        computeOutputDims(srcW, srcH, 1920, 1080, outW, outH);
        encReady = enc.init(outW, outH, fps, mfBitrate, nativeQual, true);
    }
    if (!encReady) {
        fps = 30;
        computeOutputDims(srcW, srcH, 1280, 720, outW, outH);
        encReady = enc.init(outW, outH, fps, std::min(mfBitrate, 10000000), false, false);
    }
    if (!encReady) {
        {
            std::lock_guard<std::mutex> lk(cfgMtx_);
            lastError_ = "h264_encoder_init_failed";
        }
        initFinished_.store(true);
        dxgi.release();
        capturing_.store(false);
        CoUninitialize();
        return;
    }
    {
        std::lock_guard<std::mutex> lk(cfgMtx_);
        actualW_ = outW;
        actualH_ = outH;
        activeCfg_.fps = fps;
        captureMode_ = isWin ? "PrintWindow" : (useDxgi ? "DXGI" : "BitBlt");
        lastError_.clear();
    }
    encoderOk_.store(true);
    initFinished_.store(true);

    // GDI scratch buffer for BitBlt / PrintWindow fallback or window capture
    HDC scrDc = GetDC(nullptr);
    HDC memDc = CreateCompatibleDC(scrDc);
    HBITMAP dibBmp = nullptr;
    void* dibBits = nullptr;
    int dibW = 0, dibH = 0;
    auto ensureDib = [&](int w, int h) -> bool {
        if (dibBmp && dibW == w && dibH == h && dibBits) return true;
        if (dibBmp) { DeleteObject(dibBmp); dibBmp = nullptr; }
        BITMAPINFO bmi{};
        bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
        bmi.bmiHeader.biWidth = w;
        bmi.bmiHeader.biHeight = -h;
        bmi.bmiHeader.biPlanes = 1;
        bmi.bmiHeader.biBitCount = 32;
        bmi.bmiHeader.biCompression = BI_RGB;
        dibBmp = CreateDIBSection(scrDc, &bmi, DIB_RGB_COLORS, &dibBits, nullptr, 0);
        dibW = w;
        dibH = h;
        return dibBmp != nullptr && dibBits != nullptr;
    };

    ParallelScalerPool scalerPool;
    CursorDrawer cursorDrawer;
    std::vector<uint8_t> bgraBuf;
    std::vector<uint8_t> nv12Buf(static_cast<size_t>(outW) * outH * 3 / 2);
    std::vector<uint8_t> auBuf;
    bool hasValidNv12 = false;
    int consecutiveEncFails = 0;
    int encReinitAttempts = 0;
    DWORD lastDxgiRetryTick = 0;
    DWORD lastThumbTick = 0;
    ULONG_PTR gdiLoopToken = 0;
    Gdiplus::GdiplusStartupInput gdiLoopSi;
    bool gdiLoopOk = (Gdiplus::GdiplusStartup(&gdiLoopToken, &gdiLoopSi, nullptr) == Gdiplus::Ok);
    CLSID jpgClsidLoop{};
    if (gdiLoopOk && getEncoderClsid(L"image/jpeg", &jpgClsidLoop) < 0) {
        gdiLoopOk = false;
        Gdiplus::GdiplusShutdown(gdiLoopToken);
    }

    LARGE_INTEGER freq{}, tStart{}, tNow{};
    QueryPerformanceFrequency(&freq);
    QueryPerformanceCounter(&tStart);
    const double frameDurUs = 1000000.0 / fps;
    int64_t frameIdx = 0;

    while (capturing_.load()) {
        if (sourceSwitchPending_.exchange(false)) {
            std::string nextSrc;
            {
                std::lock_guard<std::mutex> lk(switchMtx_);
                nextSrc = pendingSwitchSource_;
            }
            if (!nextSrc.empty()) {
                cfg.sourceId = nextSrc;
                resolveCaptureSource(nextSrc);
                int newOutW = 0, newOutH = 0;
                computeOutputDims(srcW, srcH, cfg.width, cfg.height, newOutW, newOutH);
                if (newOutW != outW || newOutH != outH) {
                    outW = newOutW;
                    outH = newOutH;
                    nv12Buf.resize(static_cast<size_t>(outW) * outH * 3 / 2);
                    enc.init(outW, outH, fps, mfBitrate, nativeQual, true);
                }
                {
                    std::lock_guard<std::mutex> lk(cfgMtx_);
                    activeCfg_.sourceId = nextSrc;
                    actualW_ = outW;
                    actualH_ = outH;
                    captureMode_ = isWin ? "PrintWindow" : (useDxgi ? "DXGI" : "BitBlt");
                }
                hasValidNv12 = false;
                keyframeRequested_.store(true);
            }
        }
        int capW = srcW, capH = srcH;
        uint8_t* framePtr = nullptr;
        bool reuseLastNv12 = false;
        CursorPatchBackup cursorBkp{};

        if (isWin) {
            if (!IsWindow(targetHwnd)) break;
            RECT wr{};
            GetWindowRect(targetHwnd, &wr);
            int rawW = static_cast<int>(wr.right - wr.left);
            int rawH = static_cast<int>(wr.bottom - wr.top);
            if (IsIconic(targetHwnd) || rawW < 16 || rawH < 16) {
                reuseLastNv12 = hasValidNv12;
            } else {
                capW = std::max(64, rawW);
                capH = std::max(64, rawH);
                if (ensureDib(capW, capH)) {
                    HGDIOBJ old = SelectObject(memDc, dibBmp);
                    BOOL ok = PrintWindow(targetHwnd, memDc, PW_RENDERFULLCONTENT);
                    if (!ok) ok = PrintWindow(targetHwnd, memDc, 0);
                    if (!ok) BitBlt(memDc, 0, 0, capW, capH, scrDc, wr.left, wr.top, SRCCOPY);
                    GdiFlush();
                    SelectObject(memDc, old);
                    bgraBuf.resize(static_cast<size_t>(capW) * capH * 4);
                    std::memcpy(bgraBuf.data(), dibBits, bgraBuf.size());
                    if (cfg.showCursor) compositeCursorBgra(bgraBuf.data(), capW, capH, wr.left, wr.top, nullptr, &cursorDrawer);
                    framePtr = bgraBuf.data();
                }
            }
            if (!framePtr && !reuseLastNv12 && hasValidNv12) {
                reuseLastNv12 = true;
            }
        } else {
            if (!useDxgi) {
                DWORD nowTick = GetTickCount();
                if (nowTick - lastDxgiRetryTick >= 3000) {
                    lastDxgiRetryTick = nowTick;
                    if (targetHMon) {
                        MONITORINFO mi{};
                        mi.cbSize = sizeof(mi);
                        if (GetMonitorInfoW(targetHMon, &mi)) monRect = mi.rcMonitor;
                    }
                    if (dxgi.init(targetHMon)) {
                        useDxgi = true;
                        std::lock_guard<std::mutex> lk(cfgMtx_);
                        captureMode_ = "DXGI";
                    }
                }
            }
            if (useDxgi) {
                int ar = dxgi.acquire(framePtr, capW, capH);
                if (ar < 0) {
                    dxgi.release();
                    useDxgi = false;
                    framePtr = nullptr;
                    if (targetHMon) {
                        MONITORINFO mi{};
                        mi.cbSize = sizeof(mi);
                        if (GetMonitorInfoW(targetHMon, &mi)) monRect = mi.rcMonitor;
                    }
                    DWORD nowTick = GetTickCount();
                    if (nowTick - lastDxgiRetryTick >= 500) {
                        lastDxgiRetryTick = nowTick;
                        useDxgi = dxgi.init(targetHMon);
                    }
                    {
                        std::lock_guard<std::mutex> lk(cfgMtx_);
                        captureMode_ = useDxgi ? "DXGI" : "BitBlt";
                    }
                } else if (framePtr && capW > 0 && capH > 0) {
                    if (cfg.showCursor) compositeCursorBgra(framePtr, capW, capH, monRect.left, monRect.top, &cursorBkp, &cursorDrawer);
                }
            }
        }

        if (!framePtr && !isWin) {
            capW = monRect.right - monRect.left;
            capH = monRect.bottom - monRect.top;
            if (ensureDib(capW, capH)) {
                HGDIOBJ old = SelectObject(memDc, dibBmp);
                BitBlt(memDc, 0, 0, capW, capH, scrDc, monRect.left, monRect.top, SRCCOPY | CAPTUREBLT);
                GdiFlush();
                SelectObject(memDc, old);
                bgraBuf.resize(static_cast<size_t>(capW) * capH * 4);
                std::memcpy(bgraBuf.data(), dibBits, bgraBuf.size());
                if (cfg.showCursor) compositeCursorBgra(bgraBuf.data(), capW, capH, monRect.left, monRect.top, nullptr, &cursorDrawer);
                framePtr = bgraBuf.data();
            }
        }

        if ((framePtr && capW > 0 && capH > 0) || reuseLastNv12) {
            if (framePtr && capW > 0 && capH > 0) {
                DWORD nowThumbTick = GetTickCount();
                if (gdiLoopOk && (lastThumbTick == 0 || nowThumbTick - lastThumbTick >= 9000)) {
                    lastThumbTick = nowThumbTick;
                    auto makeCompactThumb = [&](int tw, int th, ULONG q) -> std::string {
                        std::vector<uint8_t> tb(static_cast<size_t>(tw) * th * 4);
                        for (int y = 0; y < th; ++y) {
                            int sy = std::min(capH - 1, (y * capH) / th);
                            const uint8_t* sr = framePtr + static_cast<size_t>(sy) * (capW * 4);
                            uint8_t* dr = tb.data() + static_cast<size_t>(y) * (tw * 4);
                            for (int x = 0; x < tw; ++x) {
                                int sx = std::min(capW - 1, (x * capW) / tw);
                                dr[x * 4 + 0] = sr[sx * 4 + 0];
                                dr[x * 4 + 1] = sr[sx * 4 + 1];
                                dr[x * 4 + 2] = sr[sx * 4 + 2];
                                dr[x * 4 + 3] = 255;
                            }
                        }
                        Gdiplus::Bitmap bmp(tw, th, tw * 4, PixelFormat32bppARGB, tb.data());
                        IStream* istm = nullptr;
                        if (FAILED(CreateStreamOnHGlobal(nullptr, TRUE, &istm)) || !istm) return {};
                        Gdiplus::EncoderParameters ep{};
                        ep.Count = 1;
                        ep.Parameter[0].Guid = Gdiplus::EncoderQuality;
                        ep.Parameter[0].Type = Gdiplus::EncoderParameterValueTypeLong;
                        ep.Parameter[0].NumberOfValues = 1;
                        ep.Parameter[0].Value = &q;
                        std::string out;
                        if (bmp.Save(istm, &jpgClsidLoop, &ep) == Gdiplus::Ok) {
                            STATSTG st{};
                            if (SUCCEEDED(istm->Stat(&st, STATFLAG_NONAME)) && st.cbSize.QuadPart > 0 && st.cbSize.QuadPart < 4096) {
                                HGLOBAL hMem = nullptr;
                                if (SUCCEEDED(GetHGlobalFromStream(istm, &hMem)) && hMem) {
                                    void* p = GlobalLock(hMem);
                                    if (p) {
                                        out = "data:image/jpeg;base64," + base64EncodeBytes(static_cast<const uint8_t*>(p), static_cast<size_t>(st.cbSize.QuadPart));
                                        GlobalUnlock(hMem);
                                    }
                                }
                            }
                        }
                        istm->Release();
                        return out;
                    };
                    std::string thumbUrl = makeCompactThumb(192, 108, 36);
                    if (thumbUrl.empty() || thumbUrl.size() > 2800) {
                        thumbUrl = makeCompactThumb(160, 90, 24);
                    }
                    if (!thumbUrl.empty() && thumbUrl.size() <= 2800) {
                        std::lock_guard<std::mutex> lk(cfgMtx_);
                        lastThumbDataUrl_ = std::move(thumbUrl);
                    }
                }
                scalerPool.scale(framePtr, capW, capH, capW * 4, nv12Buf.data(), outW, outH);
                restoreCursorPatch(framePtr, cursorBkp);
                hasValidNv12 = true;
            }
            QueryPerformanceCounter(&tNow);
            int64_t tsUs = ((tNow.QuadPart - tStart.QuadPart) * 1000000LL) / freq.QuadPart;
            LONGLONG ptsHns = tsUs * 10LL;
            bool forceKey = keyframeRequested_.exchange(false) || (frameIdx % (fps * 3) == 0);
            bool isKey = false;
            if (enc.encodeFrame(nv12Buf.data(), nv12Buf.size(), ptsHns, forceKey, auBuf, isKey)) {
                consecutiveEncFails = 0;
                encReinitAttempts = 0;
                bool sent = false;
                if (hasBinaryClient()) {
                    sent = sendBinaryStreamFrame(1, tsUs, isKey ? 1 : 0, static_cast<uint16_t>(outW), static_cast<uint16_t>(outH), auBuf.data(), auBuf.size());
                } else if (binWsPort_.load() <= 0 && tsUs > 1500000LL) {
                    // Fallback over CDP only if binary WebSocket server could not bind
                    std::string b64 = base64EncodeBytes(auBuf.data(), auBuf.size());
                    std::string js = "window.__tcHdOnVideo&&window.__tcHdOnVideo(\"" + b64 + "\"," +
                                     std::to_string(tsUs) + "," + (isKey ? "true" : "false") + "," +
                                     std::to_string(outW) + "," + std::to_string(outH) + ")";
                    sent = pushJsFast(js);
                }
                if (sent) framesSent_.fetch_add(1);
            } else {
                if (enc.isAsync() && framesSent_.load() == 0) {
                    // Immediate fallback to synchronous MFT if HW async MFT fails on first frame
                    enc.release();
                    if (enc.init(outW, outH, fps, mfBitrate, nativeQual, false)) {
                        consecutiveEncFails = 0;
                        keyframeRequested_.store(true);
                        continue;
                    }
                }
                ++consecutiveEncFails;
                if (consecutiveEncFails >= 12) {
                    ++encReinitAttempts;
                    if (encReinitAttempts > 3) {
                        std::lock_guard<std::mutex> lk(cfgMtx_);
                        lastError_ = "encoder_lost";
                        encoderOk_.store(false);
                        break;
                    }
                    enc.release();
                    Sleep(50 * encReinitAttempts);
                    if (enc.init(outW, outH, fps, mfBitrate, nativeQual, false)) {
                        consecutiveEncFails = 0;
                        keyframeRequested_.store(true);
                    } else {
                        consecutiveEncFails = 0;
                    }
                }
            }
        }

        ++frameIdx;
        double targetElapsedUs = frameIdx * frameDurUs;
        QueryPerformanceCounter(&tNow);
        double actualElapsedUs = ((tNow.QuadPart - tStart.QuadPart) * 1000000.0) / freq.QuadPart;
        double waitMs = (targetElapsedUs - actualElapsedUs) / 1000.0;
        if (waitMs > 1.0 && capturing_.load()) {
            Sleep(static_cast<DWORD>(std::min(waitMs, 40.0)));
        } else if (actualElapsedUs - targetElapsedUs > frameDurUs * 4.0) {
            frameIdx = static_cast<int64_t>(actualElapsedUs / frameDurUs);
        }
    }

    if (dibBmp) DeleteObject(dibBmp);
    DeleteDC(memDc);
    ReleaseDC(nullptr, scrDc);
    if (gdiLoopOk) Gdiplus::GdiplusShutdown(gdiLoopToken);
    enc.release();
    dxgi.release();
    encoderOk_.store(false);
    capturing_.store(false);
    CoUninitialize();
}

void HdStreamManager::audioCaptureLoop() {
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);

    uint64_t totalAudioFramesSent = 0;
    const size_t chunkSamples = 960 * 2; // 20ms @ 48kHz stereo

    while (capturing_.load()) {
        IMMDeviceEnumerator* en = nullptr;
        IMMDevice* dev = nullptr;
        IAudioClient* ac = nullptr;
        IAudioCaptureClient* cap = nullptr;
        WAVEFORMATEX* pwfx = nullptr;

        bool ready =
            SUCCEEDED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL,
                                       __uuidof(IMMDeviceEnumerator), reinterpret_cast<void**>(&en))) && en &&
            SUCCEEDED(en->GetDefaultAudioEndpoint(eRender, eConsole, &dev)) && dev &&
            SUCCEEDED(dev->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, reinterpret_cast<void**>(&ac))) && ac &&
            SUCCEEDED(ac->GetMixFormat(&pwfx)) && pwfx;

        REFERENCE_TIME dur = 400000; // 40ms buffer
        if (ready) {
            ready = SUCCEEDED(ac->Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, dur, 0, pwfx, nullptr)) &&
                    SUCCEEDED(ac->GetService(__uuidof(IAudioCaptureClient), reinterpret_cast<void**>(&cap))) && cap;
        }

        if (!ready) {
            if (cap) cap->Release();
            if (pwfx) CoTaskMemFree(pwfx);
            if (ac) ac->Release();
            if (dev) dev->Release();
            if (en) en->Release();
            Sleep(500);
            continue;
        }

        int inRate = static_cast<int>(pwfx->nSamplesPerSec);
        int inCh = static_cast<int>(pwfx->nChannels);
        bool isFloat = (pwfx->wFormatTag == WAVE_FORMAT_IEEE_FLOAT);
        if (pwfx->wFormatTag == WAVE_FORMAT_EXTENSIBLE && pwfx->cbSize >= 22) {
            auto* ex = reinterpret_cast<WAVEFORMATEXTENSIBLE*>(pwfx);
            if (ex->SubFormat == KSDATAFORMAT_SUBTYPE_IEEE_FLOAT) isFloat = true;
        }

        ac->Start();

        std::vector<int16_t> outPcm;
        outPcm.reserve(960 * 2 * 2);
        bool deviceLost = false;

        while (capturing_.load() && !deviceLost) {
            Sleep(10);
            UINT32 pktLen = 0;
            HRESULT hrNext = cap->GetNextPacketSize(&pktLen);
            if (FAILED(hrNext)) {
                deviceLost = true;
                break;
            }
            while (capturing_.load() && pktLen > 0) {
                BYTE* data = nullptr;
                UINT32 frames = 0;
                DWORD flags = 0;
                HRESULT hrBuf = cap->GetBuffer(&data, &frames, &flags, nullptr, nullptr);
                if (FAILED(hrBuf)) {
                    deviceLost = true;
                    break;
                }

                bool silent = (flags & AUDCLNT_BUFFERFLAGS_SILENT) != 0 || !data;
                auto readSample = [&](UINT32 f, int c) -> float {
                    if (silent || inCh <= 0) return 0.0f;
                    int ch = std::min(c, inCh - 1);
                    if (isFloat) {
                        const float* pf = reinterpret_cast<const float*>(data);
                        return std::clamp(pf[f * inCh + ch], -1.0f, 1.0f);
                    }
                    const int16_t* pi = reinterpret_cast<const int16_t*>(data);
                    return static_cast<float>(pi[f * inCh + ch]) / 32768.0f;
                };

                if (inRate == 48000) {
                    for (UINT32 f = 0; f < frames; ++f) {
                        float l = readSample(f, 0);
                        float r = (inCh > 1) ? readSample(f, 1) : l;
                        outPcm.push_back(static_cast<int16_t>(l * 32767.0f));
                        outPcm.push_back(static_cast<int16_t>(r * 32767.0f));
                    }
                } else if (frames > 0) {
                    uint32_t outFrames = std::max<uint32_t>(1, static_cast<uint32_t>((static_cast<uint64_t>(frames) * 48000ULL) / inRate));
                    for (uint32_t of = 0; of < outFrames; ++of) {
                        double srcPos = (static_cast<double>(of) * inRate) / 48000.0;
                        UINT32 f0 = std::min(frames - 1, static_cast<UINT32>(srcPos));
                        UINT32 f1 = std::min(frames - 1, f0 + 1);
                        float t = static_cast<float>(srcPos - f0);
                        float l = readSample(f0, 0) * (1.0f - t) + readSample(f1, 0) * t;
                        float r = (inCh > 1) ? (readSample(f0, 1) * (1.0f - t) + readSample(f1, 1) * t) : l;
                        outPcm.push_back(static_cast<int16_t>(l * 32767.0f));
                        outPcm.push_back(static_cast<int16_t>(r * 32767.0f));
                    }
                }

                cap->ReleaseBuffer(frames);

                while (outPcm.size() >= chunkSamples && capturing_.load()) {
                    int64_t tsUs = static_cast<int64_t>((totalAudioFramesSent * 1000000ULL) / 48000ULL);
                    bool sent = false;
                    if (hasBinaryClient()) {
                        sent = sendBinaryStreamFrame(
                            2,
                            tsUs,
                            0,
                            2,
                            48000,
                            reinterpret_cast<const uint8_t*>(outPcm.data()),
                            chunkSamples * sizeof(int16_t)
                        );
                    } else if (binWsPort_.load() <= 0 && tsUs > 1500000LL) {
                        std::string b64 = base64EncodeBytes(reinterpret_cast<const uint8_t*>(outPcm.data()), chunkSamples * sizeof(int16_t));
                        std::string js = "window.__tcHdOnAudio&&window.__tcHdOnAudio(\"" + b64 + "\"," +
                                         std::to_string(tsUs) + ",48000,2)";
                        sent = pushJsFast(js);
                    }
                    totalAudioFramesSent += 960ULL;
                    if (sent) audioChunksSent_.fetch_add(1);
                    outPcm.erase(outPcm.begin(), outPcm.begin() + chunkSamples);
                }
                if (FAILED(cap->GetNextPacketSize(&pktLen))) {
                    deviceLost = true;
                    break;
                }
            }
        }

        ac->Stop();
        cap->Release();
        CoTaskMemFree(pwfx);
        ac->Release();
        dev->Release();
        en->Release();
        if (deviceLost && capturing_.load()) Sleep(300);
    }

    CoUninitialize();
}

std::string fetchUrlAsImageDataUrlJson(const std::string& url) {
    if (url.rfind("https://", 0) != 0 && url.rfind("http://", 0) != 0) {
        return R"({"ok":false,"error":"invalid_scheme"})";
    }
    std::wstring wurl = utf8ToWide(url);
    URL_COMPONENTSW uc{};
    uc.dwStructSize = sizeof(uc);
    wchar_t host[256]{};
    wchar_t path[1536]{};
    uc.lpszHostName = host;
    uc.dwHostNameLength = 255;
    uc.lpszUrlPath = path;
    uc.dwUrlPathLength = 1535;
    if (!WinHttpCrackUrl(wurl.c_str(), static_cast<DWORD>(wurl.size()), 0, &uc)) {
        return R"({"ok":false,"error":"invalid_url"})";
    }
    if (isBlockedSsrfHost(host)) {
        return R"({"ok":false,"error":"blocked_host"})";
    }

    std::string bytes;
    std::string mime = "image/jpeg";
    DWORD statusCode = 0;

    HINTERNET hSess = WinHttpOpen(L"Kimerra/1.0", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, nullptr, nullptr, 0);
    if (hSess) {
        WinHttpSetTimeouts(hSess, 4000, 4000, 5000, 5000);
        HINTERNET hConn = WinHttpConnect(hSess, host, uc.nPort, 0);
        if (hConn) {
            DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
            HINTERNET hReq = WinHttpOpenRequest(hConn, L"GET", path, nullptr, nullptr, nullptr, flags);
            if (hReq) {
                DWORD pol = WINHTTP_OPTION_REDIRECT_POLICY_ALWAYS;
                WinHttpSetOption(hReq, WINHTTP_OPTION_REDIRECT_POLICY, &pol, sizeof(pol));
                if (WinHttpSendRequest(hReq, L"Accept: image/*,*/*;q=0.8\r\n", -1L, nullptr, 0, 0, 0) &&
                    WinHttpReceiveResponse(hReq, nullptr)) {
                    DWORD scLen = sizeof(statusCode);
                    WinHttpQueryHeaders(hReq, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &statusCode, &scLen, nullptr);
                    wchar_t ctBuf[128]{};
                    DWORD ctLen = sizeof(ctBuf);
                    if (WinHttpQueryHeaders(hReq, WINHTTP_QUERY_CONTENT_TYPE, nullptr, ctBuf, &ctLen, nullptr)) {
                        std::string ct = wideToUtf8(ctBuf);
                        size_t sc = ct.find(';');
                        if (sc != std::string::npos) ct = ct.substr(0, sc);
                        if (ct.rfind("image/", 0) == 0) mime = ct;
                    }
                    DWORD avail = 0;
                    while (WinHttpQueryDataAvailable(hReq, &avail) && avail > 0 && bytes.size() < 2 * 1024 * 1024) {
                        std::vector<char> buf(avail);
                        DWORD read = 0;
                        if (WinHttpReadData(hReq, buf.data(), avail, &read) && read > 0) {
                            bytes.append(buf.data(), read);
                        } else break;
                    }
                }
                WinHttpCloseHandle(hReq);
            }
            WinHttpCloseHandle(hConn);
        }
        WinHttpCloseHandle(hSess);
    }

    if (statusCode < 200 || statusCode >= 400 || bytes.empty()) {
        return std::string("{\"ok\":false,\"error\":\"http_") + std::to_string(statusCode) + "\"}";
    }
    std::string dataUrl = "data:" + mime + ";base64," + base64Encode(bytes);
    return std::string("{\"ok\":true,\"dataUrl\":") + jsonEscape(dataUrl) + "}";
}

} // namespace tc
