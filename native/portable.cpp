#include "portable.h"
#include "portable_format.h"
#include "portable_archive.h"
#include "json_util.h"
#include "../res/resource.h"

#include <objidl.h>
#include <gdiplus.h>
#include <shlobj.h>
#include <algorithm>
#include <atomic>
#include <cstring>
#include <mutex>
#include <thread>
#include <vector>

namespace tc {

namespace {

struct SplashState {
    std::atomic<bool> running{false};
    std::atomic<int> percent{0};
    std::mutex mtx;
    std::wstring status = L"\u041f\u043e\u0434\u0433\u043e\u0442\u043e\u0432\u043a\u0430 Portable \u0441\u0440\u0435\u0434\u044b...";
    HWND hwnd = nullptr;
    DWORD tid = 0;
    std::thread th;
};

constexpr UINT WM_SPLASH_REDRAW = WM_APP + 55;

void drawSplash(SplashState* st) {
    HWND hwnd = st->hwnd;
    if (!hwnd || !IsWindow(hwnd)) return;

    int pct = st->percent.load();
    std::wstring status;
    {
        std::lock_guard<std::mutex> lk(st->mtx);
        status = st->status;
    }

    const int W = 420, H = 156;
    HDC sdc = GetDC(nullptr);
    HDC mdc = CreateCompatibleDC(sdc);
    BITMAPINFO bmi{};
    bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
    bmi.bmiHeader.biWidth = W;
    bmi.bmiHeader.biHeight = -H;
    bmi.bmiHeader.biPlanes = 1;
    bmi.bmiHeader.biBitCount = 32;
    bmi.bmiHeader.biCompression = BI_RGB;
    void* bits = nullptr;
    HBITMAP hBmp = CreateDIBSection(sdc, &bmi, DIB_RGB_COLORS, &bits, nullptr, 0);
    HGDIOBJ old = SelectObject(mdc, hBmp);
    if (bits) std::memset(bits, 0, static_cast<size_t>(W) * H * 4);

    {
        Gdiplus::Graphics g(mdc);
        g.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
        g.SetTextRenderingHint(Gdiplus::TextRenderingHintAntiAliasGridFit);

        auto roundRect = [](Gdiplus::GraphicsPath& p, float x, float y, float w, float h, float r) {
            float d = r * 2.0f;
            p.AddArc(x, y, d, d, 180.0f, 90.0f);
            p.AddArc(x + w - d, y, d, d, 270.0f, 90.0f);
            p.AddArc(x + w - d, y + h - d, d, d, 0.0f, 90.0f);
            p.AddArc(x, y + h - d, d, d, 90.0f, 90.0f);
            p.CloseFigure();
        };

        Gdiplus::GraphicsPath bg;
        roundRect(bg, 2.0f, 2.0f, static_cast<float>(W - 4), static_cast<float>(H - 4), 14.0f);
        Gdiplus::SolidBrush fill(Gdiplus::Color(246, 22, 23, 28));
        g.FillPath(&fill, &bg);
        Gdiplus::Pen border(Gdiplus::Color(150, 78, 242, 137), 1.4f);
        g.DrawPath(&border, &bg);

        float titleX = 24.0f;
        HMODULE mod = GetModuleHandleW(nullptr);
        HRSRC hr = FindResourceW(mod, MAKEINTRESOURCEW(IDR_LOGO_PNG), RT_RCDATA);
        if (hr) {
            HGLOBAL hg = LoadResource(mod, hr);
            DWORD sz = hg ? SizeofResource(mod, hr) : 0;
            const void* ptr = hg ? LockResource(hg) : nullptr;
            if (ptr && sz > 0) {
                HGLOBAL hMem = GlobalAlloc(GMEM_MOVEABLE, sz);
                if (hMem) {
                    void* dst = GlobalLock(hMem);
                    if (dst) {
                        std::memcpy(dst, ptr, sz);
                        GlobalUnlock(hMem);
                        IStream* stm = nullptr;
                        if (SUCCEEDED(CreateStreamOnHGlobal(hMem, TRUE, &stm)) && stm) {
                            Gdiplus::Bitmap* bmp = Gdiplus::Bitmap::FromStream(stm);
                            if (bmp && bmp->GetLastStatus() == Gdiplus::Ok) {
                                g.SetInterpolationMode(Gdiplus::InterpolationModeHighQualityBicubic);
                                g.DrawImage(bmp, 22.0f, 20.0f, 52.0f, 52.0f);
                                titleX = 86.0f;
                            }
                            delete bmp;
                            stm->Release();
                        } else {
                            GlobalFree(hMem);
                        }
                    } else {
                        GlobalFree(hMem);
                    }
                }
            }
        }

        Gdiplus::FontFamily ff(L"Segoe UI");
        Gdiplus::Font fTitle(&ff, 20.0f, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);
        Gdiplus::Font fSub(&ff, 12.5f, Gdiplus::FontStyleRegular, Gdiplus::UnitPixel);
        Gdiplus::Font fPct(&ff, 12.0f, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);

        Gdiplus::SolidBrush wb(Gdiplus::Color(255, 255, 255, 255));
        Gdiplus::SolidBrush sb(Gdiplus::Color(255, 178, 186, 198));
        Gdiplus::SolidBrush acc(Gdiplus::Color(255, 78, 242, 137));

        g.DrawString(L"Kimerra Portable", -1, &fTitle, Gdiplus::PointF(titleX, 20.0f), &wb);
        g.DrawString(L"Zero-Trace Standalone Edition", -1, &fSub, Gdiplus::PointF(titleX + 1.0f, 47.0f), &acc);

        Gdiplus::RectF stRect(24.0f, 84.0f, static_cast<float>(W - 110), 22.0f);
        g.DrawString(status.c_str(), -1, &fSub, stRect, nullptr, &sb);

        std::wstring pctTxt = std::to_wstring(pct) + L"%";
        Gdiplus::StringFormat rsf;
        rsf.SetAlignment(Gdiplus::StringAlignmentFar);
        Gdiplus::RectF pctRect(static_cast<float>(W - 100), 84.0f, 76.0f, 22.0f);
        g.DrawString(pctTxt.c_str(), -1, &fPct, pctRect, &rsf, &wb);

        Gdiplus::GraphicsPath track;
        roundRect(track, 24.0f, 114.0f, static_cast<float>(W - 48), 10.0f, 5.0f);
        Gdiplus::SolidBrush tb(Gdiplus::Color(255, 43, 46, 56));
        g.FillPath(&tb, &track);

        float barW = (std::max)(8.0f, (static_cast<float>(W - 48) * (std::max)(0, (std::min)(100, pct))) / 100.0f);
        if (pct > 0) {
            Gdiplus::GraphicsPath bar;
            roundRect(bar, 24.0f, 114.0f, barW, 10.0f, 5.0f);
            Gdiplus::LinearGradientBrush bb(
                Gdiplus::PointF(24.0f, 114.0f),
                Gdiplus::PointF(24.0f + barW, 114.0f),
                Gdiplus::Color(255, 88, 85, 246),
                Gdiplus::Color(255, 78, 242, 137)
            );
            g.FillPath(&bb, &bar);
        }
    }

    RECT wa{};
    SystemParametersInfoW(SPI_GETWORKAREA, 0, &wa, 0);
    POINT pt{wa.left + ((wa.right - wa.left) - W) / 2, wa.top + ((wa.bottom - wa.top) - H) / 2};
    SIZE sz{W, H};
    POINT src{0, 0};
    BLENDFUNCTION bf{AC_SRC_OVER, 0, 255, AC_SRC_ALPHA};
    UpdateLayeredWindow(hwnd, sdc, &pt, &sz, mdc, &src, 0, &bf, ULW_ALPHA);
    if (!IsWindowVisible(hwnd)) ShowWindow(hwnd, SW_SHOW);

    SelectObject(mdc, old);
    DeleteObject(hBmp);
    DeleteDC(mdc);
    ReleaseDC(nullptr, sdc);
}

LRESULT CALLBACK splashProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    auto* st = reinterpret_cast<SplashState*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
    if (msg == WM_NCCREATE) {
        auto* cs = reinterpret_cast<CREATESTRUCTW*>(lParam);
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(cs->lpCreateParams));
        return TRUE;
    }
    if (msg == WM_SPLASH_REDRAW && st) {
        drawSplash(st);
        return 0;
    }
    return DefWindowProcW(hwnd, msg, wParam, lParam);
}

void startSplash(SplashState& st) {
    st.running.store(true);
    st.th = std::thread([&st]() {
        Gdiplus::GdiplusStartupInput gi;
        ULONG_PTR tok = 0;
        Gdiplus::GdiplusStartup(&tok, &gi, nullptr);
        WNDCLASSEXW wc{};
        wc.cbSize = sizeof(wc);
        wc.lpfnWndProc = splashProc;
        wc.hInstance = GetModuleHandleW(nullptr);
        wc.lpszClassName = L"KimerraPortableSplash";
        RegisterClassExW(&wc);
        st.hwnd = CreateWindowExW(WS_EX_TOPMOST | WS_EX_LAYERED | WS_EX_TOOLWINDOW,
                                  wc.lpszClassName, L"Kimerra Portable", WS_POPUP,
                                  0, 0, 420, 156, nullptr, nullptr, wc.hInstance, &st);
        st.tid = GetCurrentThreadId();
        drawSplash(&st);
        MSG msg{};
        while (st.running.load() && GetMessageW(&msg, nullptr, 0, 0) > 0) {
            if (msg.message == WM_SPLASH_REDRAW) drawSplash(&st);
            else { TranslateMessage(&msg); DispatchMessageW(&msg); }
        }
        if (st.hwnd) { DestroyWindow(st.hwnd); st.hwnd = nullptr; }
        UnregisterClassW(wc.lpszClassName, wc.hInstance);
        if (tok) Gdiplus::GdiplusShutdown(tok);
    });
}

void updateSplash(SplashState& st, int pct, const std::wstring& txt) {
    st.percent.store(pct);
    {
        std::lock_guard<std::mutex> lk(st.mtx);
        st.status = txt;
    }
    if (st.hwnd) PostMessageW(st.hwnd, WM_SPLASH_REDRAW, 0, 0);
}

void stopSplash(SplashState& st) {
    st.running.store(false);
    if (st.tid) PostThreadMessageW(st.tid, WM_QUIT, 0, 0);
    if (st.th.joinable()) st.th.join();
}

struct JunctionMapping {
    std::wstring junctionPath;
    std::wstring targetPath;
    std::wstring backupPath;
    std::wstring parentDir;
    bool parentCreated = false;
};

struct PortableInternal {
    std::wstring selfExe;
    std::wstring sandboxDir;
    std::wstring hostRegBackup;
    std::string hostRunVal = "<ABSENT>";
    prt::PortableFooter footer{};
    std::vector<JunctionMapping> junctions;
};

PortableInternal g_pi;

std::string readRunKeyValue() {
    HKEY hRun = nullptr;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, KEY_READ, &hRun) != ERROR_SUCCESS) {
        return "<ABSENT>";
    }
    wchar_t buf[1024]{};
    DWORD sz = sizeof(buf);
    DWORD type = 0;
    LSTATUS st = RegQueryValueExW(hRun, L"Yandex.Telemost", nullptr, &type, reinterpret_cast<BYTE*>(buf), &sz);
    RegCloseKey(hRun);
    if (st != ERROR_SUCCESS || (type != REG_SZ && type != REG_EXPAND_SZ)) return "<ABSENT>";
    return wideToUtf8(buf);
}

void restoreRunKeyValue(const std::string& val) {
    HKEY hRun = nullptr;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, KEY_WRITE, &hRun) != ERROR_SUCCESS) {
        return;
    }
    if (val == "<ABSENT>") {
        RegDeleteValueW(hRun, L"Yandex.Telemost");
    } else {
        std::wstring wv = utf8ToWide(val);
        RegSetValueExW(hRun, L"Yandex.Telemost", 0, REG_SZ,
                       reinterpret_cast<const BYTE*>(wv.c_str()),
                       static_cast<DWORD>((wv.size() + 1) * sizeof(wchar_t)));
    }
    RegCloseKey(hRun);
}

void seedPortableTelemostRegistry() {
    HKEY hKey = nullptr;
    if (RegCreateKeyExW(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", 0, nullptr, 0, KEY_WRITE, nullptr, &hKey, nullptr) == ERROR_SUCCESS) {
        auto setStr = [&](const wchar_t* name, const wchar_t* val) {
            RegSetValueExW(hKey, name, 0, REG_SZ, reinterpret_cast<const BYTE*>(val),
                           static_cast<DWORD>((wcslen(val) + 1) * sizeof(wchar_t)));
        };
        setStr(L"AutoUpdate", L"false");
        setStr(L"AutostartMode", L"Off");
        setStr(L"AutostartInitialized", L"true");
        setStr(L"CloseAction", L"Quit");
        RegCloseKey(hKey);
    }
}

bool shouldIncludeProfileFile(const std::string& relLower) {
    auto containsSeg = [&](const std::string& s) {
        return relLower.find("\\" + s + "\\") != std::string::npos || relLower.find(s + "\\") == 0;
    };
    if (containsSeg("cache") || containsSeg("gpucache") || containsSeg("code cache") ||
        containsSeg("dawncache") || containsSeg("graphitedawncache") ||
        containsSeg("cachestorage") || containsSeg("dumps") || containsSeg("log") ||
        containsSeg(".sentry-native") || containsSeg("crashpad")) {
        return false;
    }
    if (relLower.size() >= 4 && relLower.substr(relLower.size() - 4) == ".log") return false;
    return true;
}

bool extractFlushExeAndLaunch(const std::wstring& cfgPath) {
    HMODULE mod = GetModuleHandleW(nullptr);
    HRSRC hr = FindResourceW(mod, MAKEINTRESOURCEW(IDR_FLUSH_EXE), RT_RCDATA);
    if (!hr) return false;
    HGLOBAL hg = LoadResource(mod, hr);
    if (!hg) return false;
    DWORD sz = SizeofResource(mod, hr);
    const void* ptr = LockResource(hg);
    if (!ptr || sz == 0) return false;

    wchar_t tempDir[MAX_PATH]{};
    GetTempPathW(MAX_PATH, tempDir);
    std::wstring flushPath = std::wstring(tempDir) + L"ytc_flush_" + std::to_wstring(GetCurrentProcessId()) + L".exe";
    HANDLE hf = CreateFileW(flushPath.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf == INVALID_HANDLE_VALUE) return false;
    DWORD wr = 0;
    BOOL ok = WriteFile(hf, ptr, sz, &wr, nullptr) && wr == sz;
    CloseHandle(hf);
    if (!ok) { DeleteFileW(flushPath.c_str()); return false; }

    STARTUPINFOW si{};
    si.cb = sizeof(si);
    PROCESS_INFORMATION pi{};
    std::wstring cl = L"\"" + flushPath + L"\" \"" + cfgPath + L"\"";
    if (CreateProcessW(flushPath.c_str(), cl.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr, tempDir, &si, &pi)) {
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
        return true;
    }
    return false;
}

} // namespace

bool initPortableRuntime(HINSTANCE, HICON, PortableSession& session, std::string& outErr) {
    wchar_t selfPath[MAX_PATH]{};
    GetModuleFileNameW(nullptr, selfPath, MAX_PATH);
    g_pi.selfExe = selfPath;

    HANDLE hSelf = CreateFileW(selfPath, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hSelf == INVALID_HANDLE_VALUE) {
        outErr = "Cannot open self executable";
        return false;
    }
    LARGE_INTEGER exeSz{};
    GetFileSizeEx(hSelf, &exeSz);
    if (!prt::readFooterFromFile(hSelf, static_cast<uint64_t>(exeSz.QuadPart), g_pi.footer)) {
        CloseHandle(hSelf);
        outErr = "Portable runtime payload footer not found inside executable";
        return false;
    }

    wchar_t tempBase[MAX_PATH]{};
    GetTempPathW(MAX_PATH, tempBase);
    DWORD pid = GetCurrentProcessId();
    std::wstring sandbox = std::wstring(tempBase) + L"YTC_" + std::to_wstring(pid);
    prt::deleteDirRecursiveSafe(sandbox);
    prt::ensureDirectoryTree(sandbox);
    g_pi.sandboxDir = sandbox;

    session.active = true;
    session.sandboxDir = sandbox;
    session.appDir = sandbox + L"\\app";
    session.profileDir = sandbox + L"\\profile";
    session.telemostExePath = session.appDir + L"\\YandexTelemost.exe";

    SplashState splash;
    startSplash(splash);
    updateSplash(splash, 3, L"\u0420\u0430\u0441\u043f\u0430\u043a\u043e\u0432\u043a\u0430 Yandex Telemost Runtime...");

    bool exOk = prt::extractChunkedArchiveFromHandle(
        hSelf,
        g_pi.footer.runtimeOffset,
        g_pi.footer.runtimeSize,
        g_pi.footer.runtimeCrc,
        session.appDir,
        [&](int pct) {
            updateSplash(splash, (std::min)(82, (pct * 82) / 100), L"\u0420\u0430\u0441\u043f\u0430\u043a\u043e\u0432\u043a\u0430 Yandex Telemost Runtime...");
        }
    );

    if (!exOk || !prt::pathExistsAny(session.telemostExePath)) {
        CloseHandle(hSelf);
        stopSplash(splash);
        prt::deleteDirRecursiveSafe(sandbox);
        outErr = "Failed to extract embedded Telemost runtime";
        return false;
    }

    prt::ensureDirectoryTree(session.profileDir + L"\\local_yt");
    prt::ensureDirectoryTree(session.profileDir + L"\\local_tm");
    prt::ensureDirectoryTree(session.profileDir + L"\\roaming_tm");

    if (g_pi.footer.profileSize > 16) {
        updateSplash(splash, 86, L"\u0412\u043e\u0441\u0441\u0442\u0430\u043d\u043e\u0432\u043b\u0435\u043d\u0438\u0435 \u0432\u0430\u0448\u0438\u0445 \u043d\u0430\u0441\u0442\u0440\u043e\u0435\u043a \u0438 \u0430\u043a\u043a\u0430\u0443\u043d\u0442\u0430...");
        prt::extractChunkedArchiveFromHandle(
            hSelf,
            g_pi.footer.profileOffset,
            g_pi.footer.profileSize,
            g_pi.footer.profileCrc,
            session.profileDir,
            nullptr
        );
    }
    CloseHandle(hSelf);

    updateSplash(splash, 92, L"\u0418\u0437\u043e\u043b\u044f\u0446\u0438\u044f \u043e\u043a\u0440\u0443\u0436\u0435\u043d\u0438\u044f (Zero-Trace)...");

    // Snapshot host registry & prepare isolated portable registry
    g_pi.hostRegBackup = sandbox + L"\\host_reg.bin";
    prt::saveRegistryTreeToFile(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", g_pi.hostRegBackup);
    g_pi.hostRunVal = readRunKeyValue();
    RegDeleteTreeW(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost");

    std::wstring savedPortReg = session.profileDir + L"\\reg_tm.bin";
    if (prt::pathExistsAny(savedPortReg)) {
        prt::restoreRegistryTreeFromFile(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", savedPortReg);
    }
    seedPortableTelemostRegistry();

    // Setup zero-trace NTFS junctions for SHGetKnownFolderPath targets
    wchar_t localApp[MAX_PATH]{}, roamApp[MAX_PATH]{};
    SHGetFolderPathW(nullptr, CSIDL_LOCAL_APPDATA, nullptr, SHGFP_TYPE_CURRENT, localApp);
    SHGetFolderPathW(nullptr, CSIDL_APPDATA, nullptr, SHGFP_TYPE_CURRENT, roamApp);

    std::wstring localYandexParent = std::wstring(localApp) + L"\\Yandex";
    std::wstring roamYandexParent = std::wstring(roamApp) + L"\\Yandex";
    bool localParentExisted = prt::pathExistsAny(localYandexParent);
    bool roamParentExisted = prt::pathExistsAny(roamYandexParent);
    if (!localParentExisted) prt::ensureDirectoryTree(localYandexParent);
    if (!roamParentExisted) prt::ensureDirectoryTree(roamYandexParent);

    g_pi.junctions.clear();
    g_pi.junctions.push_back({localYandexParent + L"\\Yandex.Telemost", session.profileDir + L"\\local_yt", L"", localYandexParent, !localParentExisted});
    g_pi.junctions.push_back({localYandexParent + L"\\Telemost",        session.profileDir + L"\\local_tm", L"", localYandexParent, !localParentExisted});
    g_pi.junctions.push_back({roamYandexParent  + L"\\Telemost",        session.profileDir + L"\\roaming_tm", L"", roamYandexParent, !roamParentExisted});

    for (size_t i = 0; i < g_pi.junctions.size(); ++i) {
        auto& jm = g_pi.junctions[i];
        if (prt::pathExistsAny(jm.junctionPath)) {
            if (prt::isPathReparsePoint(jm.junctionPath)) {
                prt::removeNtfsJunction(jm.junctionPath);
            } else {
                std::wstring bak = jm.junctionPath + L".ytc_bak_" + std::to_wstring(pid);
                if (MoveFileW(jm.junctionPath.c_str(), bak.c_str())) {
                    jm.backupPath = bak;
                }
            }
        }
        if (!prt::createNtfsJunction(jm.junctionPath, jm.targetPath)) {
            // Rollback cleanly including current index i
            for (size_t j = 0; j <= i; ++j) {
                prt::removeNtfsJunction(g_pi.junctions[j].junctionPath);
                if (!g_pi.junctions[j].backupPath.empty()) {
                    MoveFileW(g_pi.junctions[j].backupPath.c_str(), g_pi.junctions[j].junctionPath.c_str());
                } else if (g_pi.junctions[j].parentCreated && !g_pi.junctions[j].parentDir.empty()) {
                    RemoveDirectoryW(g_pi.junctions[j].parentDir.c_str());
                }
            }
            prt::restoreRegistryTreeFromFile(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", g_pi.hostRegBackup);
            restoreRunKeyValue(g_pi.hostRunVal);
            stopSplash(splash);
            prt::deleteDirRecursiveSafe(sandbox);
            outErr = "Failed creating NTFS isolation junction (requires NTFS AppData volume)";
            return false;
        }
    }

    // Write watchdog manifest & spawn ytc_flush watchdog so even Task Manager termination restores host completely
    std::wstring cfgPath = sandbox + L"\\watchdog.cfg";
    {
        std::string j = "{\"parentPid\":" + std::to_string(pid) +
                        ",\"portableExe\":" + jsonEscape(wideToUtf8(g_pi.selfExe)) +
                        ",\"sandboxDir\":" + jsonEscape(wideToUtf8(sandbox)) +
                        ",\"regBackup\":" + jsonEscape(wideToUtf8(g_pi.hostRegBackup)) +
                        ",\"runVal\":" + jsonEscape(g_pi.hostRunVal) +
                        ",\"runtimeOffset\":" + jsonEscape(std::to_string(g_pi.footer.runtimeOffset)) +
                        ",\"runtimeSize\":" + jsonEscape(std::to_string(g_pi.footer.runtimeSize)) +
                        ",\"runtimeCrc\":" + jsonEscape(std::to_string(g_pi.footer.runtimeCrc));
        for (size_t i = 0; i < g_pi.junctions.size(); ++i) {
            std::string k = std::to_string(i);
            j += ",\"j" + k + "\":" + jsonEscape(wideToUtf8(g_pi.junctions[i].junctionPath));
            j += ",\"b" + k + "\":" + jsonEscape(wideToUtf8(g_pi.junctions[i].backupPath));
            j += ",\"p" + k + "\":" + jsonEscape(wideToUtf8(g_pi.junctions[i].parentDir));
            j += ",\"c" + k + "\":" + (g_pi.junctions[i].parentCreated ? "1" : "0");
        }
        j += "}";
        HANDLE hf = CreateFileW(cfgPath.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (hf != INVALID_HANDLE_VALUE) {
            DWORD wr = 0;
            WriteFile(hf, j.data(), static_cast<DWORD>(j.size()), &wr, nullptr);
            CloseHandle(hf);
        }
    }
    extractFlushExeAndLaunch(cfgPath);

    updateSplash(splash, 100, L"\u0417\u0430\u043f\u0443\u0441\u043a Kimerra...");
    Sleep(220);
    stopSplash(splash);
    return true;
}

void notifyPortableTelemostPid(const PortableSession&, DWORD) {
}

bool exportPortableProfileForUpdate(PortableSession& session, const std::wstring& targetNewPortableExe) {
    if (!session.active || session.sandboxDir.empty()) return false;
    session.skipTrailerFlush = true;

    std::wstring flag = session.sandboxDir + L"\\skip_flush.flag";
    HANDLE hf = CreateFileW(flag.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf != INVALID_HANDLE_VALUE) CloseHandle(hf);

    std::wstring savedPortReg = session.profileDir + L"\\reg_tm.bin";
    prt::saveRegistryTreeToFile(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", savedPortReg);

    std::vector<uint8_t> profArch;
    uint32_t profCrc = 0, fc = 0;
    uint64_t raw = 0;
    if (!prt::writeChunkedArchive(session.profileDir, shouldIncludeProfileFile, profArch, profCrc, raw, fc) || profArch.empty()) {
        return false;
    }

    HANDLE hNew = CreateFileW(targetNewPortableExe.c_str(), GENERIC_READ | GENERIC_WRITE, 0, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hNew == INVALID_HANDLE_VALUE) return false;
    LARGE_INTEGER sz{};
    GetFileSizeEx(hNew, &sz);
    prt::PortableFooter nf{};
    if (!prt::readFooterFromFile(hNew, static_cast<uint64_t>(sz.QuadPart), nf)) {
        CloseHandle(hNew);
        return false;
    }
    uint64_t pOff = nf.runtimeOffset + nf.runtimeSize;
    LARGE_INTEGER seekPos{};
    seekPos.QuadPart = static_cast<LONGLONG>(pOff);
    SetFilePointerEx(hNew, seekPos, nullptr, FILE_BEGIN);
    DWORD wr = 0;
    WriteFile(hNew, profArch.data(), static_cast<DWORD>(profArch.size()), &wr, nullptr);
    nf.profileOffset = pOff;
    nf.profileSize = profArch.size();
    nf.profileCrc = profCrc;
    WriteFile(hNew, &nf, sizeof(nf), &wr, nullptr);
    SetEndOfFile(hNew);
    CloseHandle(hNew);
    return true;
}

void finalizePortableRuntime(PortableSession& session) {
    if (!session.active) return;

    // 1. Export portable Telemost registry into portable profile (unless update already exported it)
    if (!session.skipTrailerFlush) {
        std::wstring savedPortReg = session.profileDir + L"\\reg_tm.bin";
        prt::saveRegistryTreeToFile(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", savedPortReg);
    }

    // 2. Restore host registry + Run key completely
    prt::restoreRegistryTreeFromFile(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", g_pi.hostRegBackup);
    restoreRunKeyValue(g_pi.hostRunVal);

    // 3. Remove junctions and restore host AppData folders + clean empty Yandex dirs
    for (const auto& jm : g_pi.junctions) {
        prt::removeNtfsJunction(jm.junctionPath);
        if (!jm.backupPath.empty() && prt::pathExistsAny(jm.backupPath)) {
            MoveFileW(jm.backupPath.c_str(), jm.junctionPath.c_str());
        } else if (jm.parentCreated && !jm.parentDir.empty()) {
            RemoveDirectoryW(jm.parentDir.c_str());
        }
    }

    // 4. Pack portable profile for fast trailer flush by ytc_flush watchdog
    if (!session.skipTrailerFlush) {
        std::vector<uint8_t> profArch;
        uint32_t profCrc = 0, fc = 0;
        uint64_t raw = 0;
        if (prt::writeChunkedArchive(session.profileDir, shouldIncludeProfileFile, profArch, profCrc, raw, fc) && !profArch.empty()) {
            std::wstring profBin = session.sandboxDir + L"\\new_profile.bin";
            HANDLE hf = CreateFileW(profBin.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
            if (hf != INVALID_HANDLE_VALUE) {
                const uint8_t* p = profArch.data();
                size_t rem = profArch.size();
                while (rem > 0) {
                    DWORD chunk = static_cast<DWORD>((std::min<size_t>)(rem, 4 * 1024 * 1024));
                    DWORD wr = 0;
                    if (!WriteFile(hf, p, chunk, &wr, nullptr) || wr != chunk) break;
                    p += wr;
                    rem -= wr;
                }
                CloseHandle(hf);
            }
        }
    }

    // 5. Mark clean restoration complete (ytc_flush.exe finishes writing trailer and deletes %TEMP%\YTC_<pid>)
    std::wstring cleanFlag = session.sandboxDir + L"\\clean_done.flag";
    HANDLE hf = CreateFileW(cleanFlag.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf != INVALID_HANDLE_VALUE) CloseHandle(hf);
    session.active = false;
}

} // namespace tc
