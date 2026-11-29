#include "overlay.h"
#include "json_util.h"
#include <objidl.h>
#include <gdiplus.h>
#include <winhttp.h>
#include <algorithm>
#include <cstdio>

namespace tc {

static constexpr UINT WM_TC_OVERLAY_REDRAW = WM_APP + 21;

OverlayManager::~OverlayManager() {
    stop();
}

void OverlayManager::start() {
    if (running_.load()) return;
    running_.store(true);
    worker_ = std::thread(&OverlayManager::threadLoop, this);
}

void OverlayManager::stop() {
    if (!running_.exchange(false)) return;
    DWORD tid = threadId_.load();
    if (tid != 0) {
        PostThreadMessageW(tid, WM_QUIT, 0, 0);
    }
    if (worker_.joinable()) worker_.join();
}

void OverlayManager::toggleEnabled() {
    {
        std::lock_guard<std::mutex> lk(mtx_);
        cfg_.enabled = !cfg_.enabled;
    }
    HWND h = hwnd_.load();
    if (h) PostMessageW(h, WM_TC_OVERLAY_REDRAW, 0, 0);
}

void OverlayManager::toggleLocked() {
    {
        std::lock_guard<std::mutex> lk(mtx_);
        cfg_.locked = !cfg_.locked;
    }
    HWND h = hwnd_.load();
    if (h) PostMessageW(h, WM_TC_OVERLAY_REDRAW, 0, 0);
}

std::string OverlayManager::getStatusJson() {
    OverlayConfig c;
    {
        std::lock_guard<std::mutex> lk(mtx_);
        c = cfg_;
    }
    HWND h = hwnd_.load();
    bool vis = visible_.load();
    bool clickThrough = true;
    if (h && IsWindow(h)) {
        clickThrough = (GetWindowLongPtrW(h, GWL_EXSTYLE) & WS_EX_TRANSPARENT) != 0;
    }
    return std::string("{\"ok\":true,\"hwndCreated\":") + (h ? "true" : "false") +
           ",\"visible\":" + (vis ? "true" : "false") +
           ",\"clickThrough\":" + (clickThrough ? "true" : "false") +
           ",\"enabled\":" + (c.enabled ? "true" : "false") +
           ",\"onlyInCall\":" + (c.onlyInCall ? "true" : "false") +
           ",\"locked\":" + (c.locked ? "true" : "false") +
           ",\"preview\":" + (c.preview ? "true" : "false") +
           ",\"corner\":" + jsonEscape(c.corner) +
           ",\"customX\":" + std::to_string(c.customX) +
           ",\"customY\":" + std::to_string(c.customY) +
           ",\"displayMode\":" + jsonEscape(c.displayMode) +
           ",\"avatarSize\":" + jsonEscape(c.avatarSize) +
           ",\"opacity\":" + std::to_string(c.opacity) +
           ",\"showBackground\":" + (c.showBackground ? "true" : "false") +
           ",\"showHeader\":" + (c.showHeader ? "true" : "false") +
           ",\"showStatusDot\":" + (c.showStatusDot ? "true" : "false") +
           ",\"showIcons\":" + (c.showIcons ? "true" : "false") +
           ",\"showRoleTag\":" + (c.showRoleTag ? "true" : "false") + "}";
}

void OverlayManager::setConfigFromJson(const std::string& json) {
    {
        std::lock_guard<std::mutex> lk(mtx_);
        if (json.find("\"enabled\"") != std::string::npos) cfg_.enabled = extractJsonBool(json, "enabled", cfg_.enabled);
        if (json.find("\"onlyInCall\"") != std::string::npos) cfg_.onlyInCall = extractJsonBool(json, "onlyInCall", cfg_.onlyInCall);
        if (json.find("\"locked\"") != std::string::npos) cfg_.locked = extractJsonBool(json, "locked", cfg_.locked);
        if (json.find("\"preview\"") != std::string::npos) cfg_.preview = extractJsonBool(json, "preview", cfg_.preview);
        if (json.find("\"corner\"") != std::string::npos) {
            std::string cn = extractJsonString(json, "corner");
            if (!cn.empty()) cfg_.corner = cn;
        }
        if (json.find("\"customX\"") != std::string::npos) cfg_.customX = extractJsonInt(json, "customX", cfg_.customX);
        if (json.find("\"customY\"") != std::string::npos) cfg_.customY = extractJsonInt(json, "customY", cfg_.customY);
        if (json.find("\"displayMode\"") != std::string::npos) {
            std::string dm = extractJsonString(json, "displayMode");
            if (!dm.empty()) cfg_.displayMode = dm;
        }
        if (json.find("\"avatarSize\"") != std::string::npos) {
            std::string as = extractJsonString(json, "avatarSize");
            if (!as.empty()) cfg_.avatarSize = as;
        }
        if (json.find("\"opacity\"") != std::string::npos) {
            cfg_.opacity = (std::max)(30, (std::min)(100, extractJsonInt(json, "opacity", cfg_.opacity)));
        }
        if (json.find("\"showBackground\"") != std::string::npos) cfg_.showBackground = extractJsonBool(json, "showBackground", cfg_.showBackground);
        if (json.find("\"showHeader\"") != std::string::npos) cfg_.showHeader = extractJsonBool(json, "showHeader", cfg_.showHeader);
        if (json.find("\"showStatusDot\"") != std::string::npos) cfg_.showStatusDot = extractJsonBool(json, "showStatusDot", cfg_.showStatusDot);
        if (json.find("\"showIcons\"") != std::string::npos) cfg_.showIcons = extractJsonBool(json, "showIcons", cfg_.showIcons);
        if (json.find("\"showRoleTag\"") != std::string::npos) cfg_.showRoleTag = extractJsonBool(json, "showRoleTag", cfg_.showRoleTag);
    }
    HWND h = hwnd_.load();
    if (h) PostMessageW(h, WM_TC_OVERLAY_REDRAW, 0, 0);
}

void OverlayManager::setStateFromJson(const std::string& json) {
    std::vector<std::string> urlsToFetch;
    {
        std::lock_guard<std::mutex> lk(mtx_);
        if (json.find("\"inCall\"") != std::string::npos) inCall_ = extractJsonBool(json, "inCall", false);
        if (json.find("\"roomName\"") != std::string::npos) roomName_ = extractJsonString(json, "roomName");
        members_.clear();
        size_t pos = json.find("\"members\"");
        if (pos != std::string::npos) {
            size_t arrStart = json.find('[', pos);
            if (arrStart != std::string::npos) {
                pos = arrStart;
                while (true) {
                    size_t s = json.find('{', pos);
                    if (s == std::string::npos) break;
                    size_t e = json.find('}', s);
                    if (e == std::string::npos) break;
                    std::string obj = json.substr(s, e - s + 1);
                    pos = e + 1;

                    OverlayMember m;
                    m.guid = extractJsonString(obj, "guid");
                    m.name = extractJsonString(obj, "name");
                    m.avatarUrl = extractJsonString(obj, "avatarUrl");
                    m.status = extractJsonString(obj, "status");
                    if (m.status.empty()) m.status = "online";
                    m.muted = extractJsonBool(obj, "muted", false);
                    m.serverMuted = extractJsonBool(obj, "serverMuted", false);
                    m.deafened = extractJsonBool(obj, "deafened", false);
                    m.camera = extractJsonBool(obj, "camera", false);
                    m.streaming = extractJsonBool(obj, "streaming", false);
                    m.hdStreaming = extractJsonBool(obj, "hdStreaming", false);
                    m.speaking = extractJsonBool(obj, "speaking", false);
                    m.isAdmin = extractJsonBool(obj, "isAdmin", false);
                    m.roleName = extractJsonString(obj, "roleName");
                    m.roleColor = extractJsonString(obj, "roleColor");
                    m.voiceFx = extractJsonString(obj, "voiceFx");
                    if (!m.name.empty()) {
                        if (m.avatarUrl.rfind("https://", 0) == 0 || m.avatarUrl.rfind("data:image/", 0) == 0) {
                            urlsToFetch.push_back(m.avatarUrl);
                        }
                        members_.push_back(std::move(m));
                    }
                }
            }
        }
    }
    for (const auto& u : urlsToFetch) ensureAvatarFetch(u);
    HWND h = hwnd_.load();
    if (h) PostMessageW(h, WM_TC_OVERLAY_REDRAW, 0, 0);
}

static std::string base64DecodeStr(const std::string& in) {
    static const int T[256] = {
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,62,-1,-1,-1,63,52,53,54,55,56,57,58,59,60,61,-1,-1,-1,-1,-1,-1,
        -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,-1,-1,-1,-1,-1,
        -1,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,-1,-1,-1,-1,-1,
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1
    };
    std::string out;
    int val = 0, valb = -8;
    for (unsigned char c : in) {
        int d = T[c];
        if (d == -1) continue;
        val = (val << 6) + d;
        valb += 6;
        if (valb >= 0) {
            out.push_back(static_cast<char>((val >> valb) & 0xff));
            valb -= 8;
        }
    }
    return out;
}

void OverlayManager::ensureAvatarFetch(const std::string& url) {
    {
        std::lock_guard<std::mutex> lk(avatarMtx_);
        if (avatarCache_.count(url) || avatarPending_.count(url)) return;
        if (avatarCache_.size() >= 64) avatarCache_.clear();
        avatarPending_.insert(url);
    }

    std::thread([this, url]() {
        std::string bytes;
        if (url.rfind("data:image/", 0) == 0) {
            size_t b64Pos = url.find(";base64,");
            if (b64Pos != std::string::npos) {
                bytes = base64DecodeStr(url.substr(b64Pos + 8));
            }
        } else {
            URL_COMPONENTSW uc{};
            uc.dwStructSize = sizeof(uc);
            wchar_t host[256]{};
            wchar_t path[1024]{};
            uc.lpszHostName = host;
            uc.dwHostNameLength = 255;
            uc.lpszUrlPath = path;
            uc.dwUrlPathLength = 1023;
            std::wstring wurl = utf8ToWide(url);
                if (WinHttpCrackUrl(wurl.c_str(), static_cast<DWORD>(wurl.size()), 0, &uc)) {
                    HINTERNET hSess = WinHttpOpen(L"YanTrixcord/1.0", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, nullptr, nullptr, 0);
                if (hSess) {
                    WinHttpSetTimeouts(hSess, 2500, 2500, 2500, 2500);
                    HINTERNET hConn = WinHttpConnect(hSess, host, uc.nPort, 0);
                    if (hConn) {
                        DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
                        HINTERNET hReq = WinHttpOpenRequest(hConn, L"GET", path, nullptr, nullptr, nullptr, flags);
                        if (hReq) {
                            if (WinHttpSendRequest(hReq, nullptr, 0, nullptr, 0, 0, 0) &&
                                WinHttpReceiveResponse(hReq, nullptr)) {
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
            }
        }

        std::shared_ptr<Gdiplus::Bitmap> bmp;
        if (!bytes.empty()) {
            HGLOBAL hMem = GlobalAlloc(GMEM_MOVEABLE, bytes.size());
            if (hMem) {
                void* p = GlobalLock(hMem);
                if (p) {
                    memcpy(p, bytes.data(), bytes.size());
                    GlobalUnlock(hMem);
                    IStream* stream = nullptr;
                    if (SUCCEEDED(CreateStreamOnHGlobal(hMem, TRUE, &stream)) && stream) {
                        Gdiplus::Bitmap* raw = Gdiplus::Bitmap::FromStream(stream, FALSE);
                        if (raw && raw->GetLastStatus() == Gdiplus::Ok && raw->GetWidth() > 0) {
                            bmp.reset(raw);
                        } else {
                            delete raw;
                        }
                        stream->Release();
                    } else {
                        GlobalFree(hMem);
                    }
                } else {
                    GlobalFree(hMem);
                }
            }
        }

        {
            std::lock_guard<std::mutex> lk(avatarMtx_);
            avatarPending_.erase(url);
            if (bmp) avatarCache_[url] = bmp;
        }
        HWND h = hwnd_.load();
        if (h && running_.load()) PostMessageW(h, WM_TC_OVERLAY_REDRAW, 0, 0);
    }).detach();
}

static Gdiplus::Color hashAccent(const std::string& seed) {
    static const Gdiplus::Color pal[] = {
        Gdiplus::Color(255, 88, 101, 242),
        Gdiplus::Color(255, 35, 165, 90),
        Gdiplus::Color(255, 235, 69, 158),
        Gdiplus::Color(255, 240, 178, 50),
        Gdiplus::Color(255, 0, 168, 252)
    };
    unsigned h = 0;
    for (unsigned char c : seed) h = h * 31u + c;
    return pal[h % 5];
}

static void addRoundRect(Gdiplus::GraphicsPath& path, Gdiplus::REAL x, Gdiplus::REAL y, Gdiplus::REAL w, Gdiplus::REAL h, Gdiplus::REAL r) {
    Gdiplus::REAL d = r * 2.0f;
    path.AddArc(x, y, d, d, 180.0f, 90.0f);
    path.AddArc(x + w - d, y, d, d, 270.0f, 90.0f);
    path.AddArc(x + w - d, y + h - d, d, d, 0.0f, 90.0f);
    path.AddArc(x, y + h - d, d, d, 90.0f, 90.0f);
    path.CloseFigure();
}

static Gdiplus::Color parseHexColor(const std::string& hex, BYTE alpha, Gdiplus::Color fallback) {
    if (hex.size() == 7 && hex[0] == '#') {
        unsigned r = 0, g = 0, b = 0;
        if (std::sscanf(hex.c_str() + 1, "%02x%02x%02x", &r, &g, &b) == 3) {
            return Gdiplus::Color(alpha, static_cast<BYTE>(r), static_cast<BYTE>(g), static_cast<BYTE>(b));
        }
    }
    return fallback;
}

void OverlayManager::renderLayered() {
    HWND hwnd = hwnd_.load();
    if (!hwnd || !IsWindow(hwnd)) return;

    OverlayConfig cfg;
    bool inCall = false;
    std::string roomName;
    std::vector<OverlayMember> members;
    {
        std::lock_guard<std::mutex> lk(mtx_);
        cfg = cfg_;
        inCall = inCall_;
        roomName = roomName_;
        members = members_;
    }

    // Update click-through style based on lock state
    LONG_PTR ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
    bool wantTransparent = cfg.locked;
    bool hasTransparent = (ex & WS_EX_TRANSPARENT) != 0;
    if (wantTransparent != hasTransparent) {
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, wantTransparent ? (ex | WS_EX_TRANSPARENT) : (ex & ~WS_EX_TRANSPARENT));
    }

    std::vector<OverlayMember> visMembers;
    for (const auto& m : members) {
        if (cfg.displayMode == "speaking" && !m.speaking && !m.streaming && !m.hdStreaming && !m.camera) continue;
        visMembers.push_back(m);
        if (visMembers.size() >= 10) break;
    }

    if ((cfg.preview || !cfg.locked) && visMembers.empty()) {
        OverlayMember demo1;
        demo1.guid = "preview-1";
        demo1.name = "Вы (Предпросмотр)";
        demo1.status = "online";
        demo1.muted = false;
        demo1.speaking = true;
        demo1.isAdmin = true;
        demo1.roleName = "Админ";
        demo1.roleColor = "#f0b232";
        OverlayMember demo2;
        demo2.guid = "preview-2";
        demo2.name = "Собеседник";
        demo2.status = "away";
        demo2.muted = true;
        demo2.camera = true;
        demo2.streaming = true;
        demo2.hdStreaming = true;
        visMembers.push_back(demo1);
        visMembers.push_back(demo2);
    }

    bool shouldShow = cfg.enabled &&
                      (!cfg.onlyInCall || inCall || cfg.preview || !cfg.locked) &&
                      (!visMembers.empty() || !cfg.locked || cfg.preview);

    if (!shouldShow) {
        if (IsWindowVisible(hwnd)) {
            ShowWindow(hwnd, SW_HIDE);
        }
        visible_.store(false);
        return;
    }

    int avPx = (cfg.avatarSize == "sm") ? 26 : (cfg.avatarSize == "lg") ? 42 : 34;
    bool compact = (cfg.displayMode == "compact");
    int rowH = compact ? (avPx + 8) : (avPx + 10);
    int pad = 6;
    int dragBannerH = !cfg.locked ? 24 : 0;
    int headerH = (cfg.showHeader && !compact && (!roomName.empty() || cfg.preview || !cfg.locked)) ? 24 : 0;
    int canvasW = compact ? (avPx + 165) : (avPx + 225);
    int canvasH = pad * 2 + dragBannerH + headerH + static_cast<int>(visMembers.size()) * rowH + (visMembers.empty() ? 24 : 0);
    canvasW = (std::max)(200, (std::min)(360, canvasW));
    canvasH = (std::max)(44, (std::min)(620, canvasH));

    HDC screenDC = GetDC(nullptr);
    HDC memDC = CreateCompatibleDC(screenDC);
    BITMAPINFO bmi{};
    bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
    bmi.bmiHeader.biWidth = canvasW;
    bmi.bmiHeader.biHeight = -canvasH;
    bmi.bmiHeader.biPlanes = 1;
    bmi.bmiHeader.biBitCount = 32;
    bmi.bmiHeader.biCompression = BI_RGB;
    void* bits = nullptr;
    HBITMAP hBmp = CreateDIBSection(screenDC, &bmi, DIB_RGB_COLORS, &bits, nullptr, 0);
    HGDIOBJ oldBmp = SelectObject(memDC, hBmp);
    if (bits) memset(bits, 0, static_cast<size_t>(canvasW) * canvasH * 4);

    {
        Gdiplus::Graphics g(memDC);
        g.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
        g.SetTextRenderingHint(Gdiplus::TextRenderingHintAntiAliasGridFit);

        BYTE masterAlpha = static_cast<BYTE>((cfg.opacity * 255) / 100);
        BYTE bgAlpha = static_cast<BYTE>((cfg.opacity * 215) / 100);
        Gdiplus::FontFamily ff(L"Segoe UI");
        Gdiplus::Font fontMain(&ff, compact ? 12.0f : 13.0f, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);
        Gdiplus::Font fontSmall(&ff, 9.5f, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);
        Gdiplus::Font fontSub(&ff, 11.0f, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);

        Gdiplus::REAL curY = static_cast<Gdiplus::REAL>(pad);

        if (!cfg.locked) {
            Gdiplus::GraphicsPath p;
            addRoundRect(p, 2.0f, curY, static_cast<Gdiplus::REAL>(canvasW - 4), 20.0f, 6.0f);
            Gdiplus::SolidBrush b(Gdiplus::Color(225, 88, 101, 242));
            g.FillPath(&b, &p);
            Gdiplus::SolidBrush wt(Gdiplus::Color(255, 255, 255, 255));
            Gdiplus::RectF r(8.0f, curY + 2.0f, static_cast<Gdiplus::REAL>(canvasW - 16), 18.0f);
            g.DrawString(L"\u041f\u0435\u0440\u0435\u0442\u0430\u0449\u0438\u0442\u0435 \u043e\u0432\u0435\u0440\u043b\u0435\u0439 \u043c\u044b\u0448\u044c\u044e", -1, &fontSmall, r, nullptr, &wt);
            curY += dragBannerH;

            Gdiplus::Pen dragBox(Gdiplus::Color(110, 88, 101, 242), 1.0f);
            dragBox.SetDashStyle(Gdiplus::DashStyleDash);
            g.DrawRectangle(&dragBox, 1.0f, curY - 2.0f, static_cast<Gdiplus::REAL>(canvasW - 2), static_cast<Gdiplus::REAL>(canvasH - pad - curY + 2));
        }

        if (headerH > 0) {
            if (cfg.showBackground) {
                Gdiplus::GraphicsPath hp;
                addRoundRect(hp, 2.0f, curY, static_cast<Gdiplus::REAL>(canvasW - 4), 20.0f, 6.0f);
                Gdiplus::SolidBrush hb(Gdiplus::Color(bgAlpha, 17, 18, 22));
                g.FillPath(&hb, &hp);
            }
            Gdiplus::SolidBrush gb(Gdiplus::Color(masterAlpha, 35, 165, 90));
            g.FillEllipse(&gb, 8.0f, curY + 6.0f, 8.0f, 8.0f);
            std::wstring wTitle = utf8ToWide(roomName.empty() ? "YanTrixcord" : roomName);
            Gdiplus::StringFormat sf;
            sf.SetTrimming(Gdiplus::StringTrimmingEllipsisCharacter);
            sf.SetFormatFlags(Gdiplus::StringFormatFlagsNoWrap);
            Gdiplus::RectF trS(22.0f, curY + 3.0f, static_cast<Gdiplus::REAL>(canvasW - 28), 16.0f);
            Gdiplus::RectF tr(21.0f, curY + 2.0f, static_cast<Gdiplus::REAL>(canvasW - 28), 16.0f);
            Gdiplus::SolidBrush sh(Gdiplus::Color(static_cast<BYTE>(masterAlpha * 0.8f), 0, 0, 0));
            Gdiplus::SolidBrush tb(Gdiplus::Color(masterAlpha, 232, 236, 242));
            g.DrawString(wTitle.c_str(), -1, &fontSub, trS, &sf, &sh);
            g.DrawString(wTitle.c_str(), -1, &fontSub, tr, &sf, &tb);
            curY += headerH;
        }

        for (const auto& m : visMembers) {
            Gdiplus::REAL pillH = static_cast<Gdiplus::REAL>(rowH - 2);
            if (cfg.showBackground) {
                Gdiplus::GraphicsPath rp;
                addRoundRect(rp, 2.0f, curY, static_cast<Gdiplus::REAL>(canvasW - 4), pillH, 10.0f);
                BYTE rowAlpha = (m.muted && cfg.displayMode == "all") ? static_cast<BYTE>(bgAlpha * 0.78f) : bgAlpha;
                Gdiplus::SolidBrush rb(Gdiplus::Color(rowAlpha, 20, 22, 27));
                g.FillPath(&rb, &rp);
            }

            // Circular avatar
            Gdiplus::REAL avX = 6.0f;
            Gdiplus::REAL avY = curY + (pillH - avPx) * 0.5f;
            Gdiplus::REAL avF = static_cast<Gdiplus::REAL>(avPx);

            // Subtle dark drop shadow behind avatar so it pops without a container box
            {
                Gdiplus::SolidBrush avShadow(Gdiplus::Color(static_cast<BYTE>(masterAlpha * 0.45f), 0, 0, 0));
                g.FillEllipse(&avShadow, avX + 1.0f, avY + 1.5f, avF, avF);
            }

            std::shared_ptr<Gdiplus::Bitmap> bmp;
            if (!m.avatarUrl.empty()) {
                std::lock_guard<std::mutex> lk(avatarMtx_);
                auto it = avatarCache_.find(m.avatarUrl);
                if (it != avatarCache_.end()) bmp = it->second;
            }

            Gdiplus::GraphicsState stSave = g.Save();
            Gdiplus::GraphicsPath clipPath;
            clipPath.AddEllipse(avX, avY, avF, avF);
            g.SetClip(&clipPath);
            if (bmp) {
                g.DrawImage(bmp.get(), avX, avY, avF, avF);
            } else {
                Gdiplus::SolidBrush ab(hashAccent(m.guid.empty() ? m.name : m.guid));
                g.FillEllipse(&ab, avX, avY, avF, avF);
                std::wstring wn = utf8ToWide(m.name);
                std::wstring ini = wn.empty() ? L"?" : wn.substr(0, 1);
                Gdiplus::StringFormat csf;
                csf.SetAlignment(Gdiplus::StringAlignmentCenter);
                csf.SetLineAlignment(Gdiplus::StringAlignmentCenter);
                Gdiplus::SolidBrush ib(Gdiplus::Color(masterAlpha, 255, 255, 255));
                Gdiplus::RectF ar(avX, avY, avF, avF);
                g.DrawString(ini.c_str(), -1, &fontMain, ar, &csf, &ib);
            }
            g.Restore(stSave);

            // Speaking ring around avatar
            if (m.speaking && !m.muted && !m.serverMuted && !m.deafened) {
                Gdiplus::Pen ring(Gdiplus::Color(masterAlpha, 45, 210, 118), 2.4f);
                g.DrawEllipse(&ring, avX - 0.5f, avY - 0.5f, avF + 1.0f, avF + 1.0f);
            }

            // Presence status dot (online / away / dnd / offline)
            if (cfg.showStatusDot) {
                Gdiplus::REAL bd = (std::max)(8.5f, avF * 0.29f);
                Gdiplus::REAL bx = avX + avF - bd + 1.5f;
                Gdiplus::REAL by = avY + avF - bd + 1.5f;
                Gdiplus::SolidBrush cutout(Gdiplus::Color(masterAlpha, 18, 20, 24));
                g.FillEllipse(&cutout, bx - 1.5f, by - 1.5f, bd + 3.0f, bd + 3.0f);
                if (m.status == "away") {
                    Gdiplus::SolidBrush wb(Gdiplus::Color(masterAlpha, 240, 178, 50));
                    g.FillEllipse(&wb, bx, by, bd, bd);
                    g.FillEllipse(&cutout, bx - bd * 0.25f, by - bd * 0.22f, bd * 0.72f, bd * 0.72f);
                } else if (m.status == "dnd") {
                    Gdiplus::SolidBrush rb2(Gdiplus::Color(masterAlpha, 242, 63, 67));
                    g.FillEllipse(&rb2, bx, by, bd, bd);
                    Gdiplus::SolidBrush bar(Gdiplus::Color(masterAlpha, 18, 20, 24));
                    Gdiplus::REAL bh = (std::max)(1.8f, bd * 0.24f);
                    g.FillRectangle(&bar, bx + bd * 0.20f, by + (bd - bh) * 0.5f, bd * 0.60f, bh);
                } else if (m.status == "offline") {
                    Gdiplus::Pen offP(Gdiplus::Color(masterAlpha, 128, 132, 142), 1.8f);
                    g.DrawEllipse(&offP, bx + 1.0f, by + 1.0f, bd - 2.0f, bd - 2.0f);
                } else {
                    Gdiplus::SolidBrush gb2(Gdiplus::Color(masterAlpha, 35, 165, 90));
                    g.FillEllipse(&gb2, bx, by, bd, bd);
                }
            }

            // Notification & media icons on right (stream, camera, voice fx, muted, deafened)
            Gdiplus::REAL rightCursor = static_cast<Gdiplus::REAL>(canvasW - 6);
            if (cfg.showIcons) {
                Gdiplus::REAL cy = curY + pillH * 0.5f;
                if (m.streaming || m.hdStreaming) {
                    Gdiplus::REAL bw = m.hdStreaming ? 26.0f : 32.0f;
                    rightCursor -= bw;
                    Gdiplus::GraphicsPath bp;
                    addRoundRect(bp, rightCursor, cy - 7.5f, bw, 15.0f, 6.0f);
                    Gdiplus::SolidBrush lbr(m.hdStreaming
                        ? Gdiplus::Color(masterAlpha, 88, 101, 242)
                        : Gdiplus::Color(masterAlpha, 218, 55, 60));
                    g.FillPath(&lbr, &bp);
                    Gdiplus::SolidBrush lwt(Gdiplus::Color(masterAlpha, 255, 255, 255));
                    Gdiplus::StringFormat lsf;
                    lsf.SetAlignment(Gdiplus::StringAlignmentCenter);
                    lsf.SetLineAlignment(Gdiplus::StringAlignmentCenter);
                    Gdiplus::RectF lr(rightCursor, cy - 7.5f, bw, 15.0f);
                    g.DrawString(m.hdStreaming ? L"HD" : L"LIVE", -1, &fontSmall, lr, &lsf, &lwt);
                    rightCursor -= 4.0f;
                }
                if (m.camera) {
                    rightCursor -= 15.0f;
                    Gdiplus::SolidBrush cb(Gdiplus::Color(masterAlpha, 35, 165, 90));
                    g.FillEllipse(&cb, rightCursor, cy - 7.5f, 15.0f, 15.0f);
                    Gdiplus::SolidBrush cw(Gdiplus::Color(masterAlpha, 255, 255, 255));
                    g.FillRectangle(&cw, rightCursor + 3.2f, cy - 2.6f, 6.0f, 5.2f);
                    Gdiplus::PointF tri[3] = {
                        Gdiplus::PointF(rightCursor + 9.4f, cy),
                        Gdiplus::PointF(rightCursor + 12.2f, cy - 2.5f),
                        Gdiplus::PointF(rightCursor + 12.2f, cy + 2.5f)
                    };
                    g.FillPolygon(&cw, tri, 3);
                    rightCursor -= 4.0f;
                }
                if (!m.voiceFx.empty() && m.voiceFx != "none") {
                    rightCursor -= 15.0f;
                    Gdiplus::SolidBrush fb(Gdiplus::Color(masterAlpha, 147, 51, 234));
                    g.FillEllipse(&fb, rightCursor, cy - 7.5f, 15.0f, 15.0f);
                    Gdiplus::Pen wp(Gdiplus::Color(masterAlpha, 255, 255, 255), 1.4f);
                    g.DrawLine(&wp, rightCursor + 4.5f, cy - 2.0f, rightCursor + 4.5f, cy + 2.0f);
                    g.DrawLine(&wp, rightCursor + 7.5f, cy - 4.0f, rightCursor + 7.5f, cy + 4.0f);
                    g.DrawLine(&wp, rightCursor + 10.5f, cy - 2.0f, rightCursor + 10.5f, cy + 2.0f);
                    rightCursor -= 4.0f;
                }
                if (m.deafened) {
                    rightCursor -= 15.0f;
                    Gdiplus::SolidBrush db(Gdiplus::Color(masterAlpha, 218, 55, 60));
                    g.FillEllipse(&db, rightCursor, cy - 7.5f, 15.0f, 15.0f);
                    Gdiplus::Pen hp(Gdiplus::Color(masterAlpha, 255, 255, 255), 1.4f);
                    g.DrawArc(&hp, rightCursor + 3.0f, cy - 4.0f, 9.0f, 8.0f, 180.0f, 180.0f);
                    g.DrawLine(&hp, rightCursor + 3.0f, cy, rightCursor + 3.0f, cy + 3.0f);
                    g.DrawLine(&hp, rightCursor + 12.0f, cy, rightCursor + 12.0f, cy + 3.0f);
                    g.DrawLine(&hp, rightCursor + 3.0f, cy + 4.0f, rightCursor + 12.0f, cy - 4.0f);
                    rightCursor -= 4.0f;
                } else if (m.muted || m.serverMuted) {
                    rightCursor -= 15.0f;
                    Gdiplus::SolidBrush mb(m.serverMuted ? Gdiplus::Color(masterAlpha, 240, 178, 50) : Gdiplus::Color(masterAlpha, 218, 55, 60));
                    g.FillEllipse(&mb, rightCursor, cy - 7.5f, 15.0f, 15.0f);
                    Gdiplus::Pen mp(Gdiplus::Color(masterAlpha, 255, 255, 255), 1.4f);
                    g.DrawEllipse(&mp, rightCursor + 5.7f, cy - 4.5f, 3.6f, 5.5f);
                    g.DrawLine(&mp, rightCursor + 7.5f, cy + 2.0f, rightCursor + 7.5f, cy + 4.5f);
                    g.DrawLine(&mp, rightCursor + 3.5f, cy + 4.0f, rightCursor + 11.5f, cy - 4.0f);
                    rightCursor -= 4.0f;
                }
            }

            // Clean drop-shadowed nickname (no extra symbols) + optional role badge
            Gdiplus::REAL textX = avX + avF + 8.0f;
            Gdiplus::REAL textW = (std::max)(24.0f, rightCursor - textX - 2.0f);
            if (cfg.showRoleTag && !m.roleName.empty() && textW > 70.0f) {
                std::wstring wRole = utf8ToWide(m.roleName);
                Gdiplus::RectF measureOut;
                Gdiplus::StringFormat msf;
                msf.SetFormatFlags(Gdiplus::StringFormatFlagsNoWrap);
                g.MeasureString(wRole.c_str(), -1, &fontSmall, Gdiplus::PointF(0, 0), &msf, &measureOut);
                Gdiplus::REAL roleW = (std::min)(72.0f, measureOut.Width + 10.0f);
                Gdiplus::REAL rx = rightCursor - roleW;
                Gdiplus::GraphicsPath rbp;
                addRoundRect(rbp, rx, curY + (pillH - 14.0f) * 0.5f, roleW, 14.0f, 5.0f);
                Gdiplus::SolidBrush rbFill(parseHexColor(m.roleColor, static_cast<BYTE>(masterAlpha * 0.25f), Gdiplus::Color(70, 88, 101, 242)));
                g.FillPath(&rbFill, &rbp);
                Gdiplus::SolidBrush rbTxt(parseHexColor(m.roleColor, masterAlpha, Gdiplus::Color(masterAlpha, 196, 204, 255)));
                Gdiplus::StringFormat rsf;
                rsf.SetAlignment(Gdiplus::StringAlignmentCenter);
                rsf.SetLineAlignment(Gdiplus::StringAlignmentCenter);
                rsf.SetTrimming(Gdiplus::StringTrimmingEllipsisCharacter);
                rsf.SetFormatFlags(Gdiplus::StringFormatFlagsNoWrap);
                Gdiplus::RectF rRect(rx, curY + (pillH - 14.0f) * 0.5f, roleW, 14.0f);
                g.DrawString(wRole.c_str(), -1, &fontSmall, rRect, &rsf, &rbTxt);
                textW = (std::max)(24.0f, rx - textX - 4.0f);
            }

            std::wstring wName = utf8ToWide(m.name);
            Gdiplus::StringFormat nsf;
            nsf.SetLineAlignment(Gdiplus::StringAlignmentCenter);
            nsf.SetTrimming(Gdiplus::StringTrimmingEllipsisCharacter);
            nsf.SetFormatFlags(Gdiplus::StringFormatFlagsNoWrap);
            Gdiplus::SolidBrush shadowBrush(Gdiplus::Color(static_cast<BYTE>(masterAlpha * 0.88f), 0, 0, 0));
            Gdiplus::SolidBrush nameBrush((m.muted || m.deafened)
                ? Gdiplus::Color(masterAlpha, 198, 203, 210)
                : (m.speaking
                    ? Gdiplus::Color(masterAlpha, 255, 255, 255)
                    : Gdiplus::Color(masterAlpha, 236, 239, 244)));
            Gdiplus::RectF nrS1(textX + 1.0f, curY + 1.0f, textW, pillH);
            Gdiplus::RectF nrS2(textX, curY + 1.0f, textW, pillH);
            Gdiplus::RectF nr(textX, curY, textW, pillH);
            g.DrawString(wName.c_str(), -1, &fontMain, nrS1, &nsf, &shadowBrush);
            g.DrawString(wName.c_str(), -1, &fontMain, nrS2, &nsf, &shadowBrush);
            g.DrawString(wName.c_str(), -1, &fontMain, nr, &nsf, &nameBrush);

            curY += rowH;
        }
    }

    RECT wa{};
    SystemParametersInfoW(SPI_GETWORKAREA, 0, &wa, 0);
    int dstX = wa.left + 18;
    int dstY = wa.top + 18;
    if (cfg.corner == "top-right") {
        dstX = wa.right - canvasW - 18;
        dstY = wa.top + 18;
    } else if (cfg.corner == "bottom-left") {
        dstX = wa.left + 18;
        dstY = wa.bottom - canvasH - 18;
    } else if (cfg.corner == "bottom-right") {
        dstX = wa.right - canvasW - 18;
        dstY = wa.bottom - canvasH - 18;
    } else if (cfg.corner == "custom" && cfg.customX >= 0 && cfg.customY >= 0) {
        dstX = (std::max)(static_cast<int>(wa.left), (std::min)(static_cast<int>(wa.right - canvasW), cfg.customX));
        dstY = (std::max)(static_cast<int>(wa.top), (std::min)(static_cast<int>(wa.bottom - canvasH), cfg.customY));
    }

    POINT dstPt{dstX, dstY};
    SIZE wndSz{canvasW, canvasH};
    POINT srcPt{0, 0};
    BLENDFUNCTION blend{};
    blend.BlendOp = AC_SRC_OVER;
    blend.SourceConstantAlpha = 255;
    blend.AlphaFormat = AC_SRC_ALPHA;

    UpdateLayeredWindow(hwnd, screenDC, &dstPt, &wndSz, memDC, &srcPt, 0, &blend, ULW_ALPHA);
    if (!IsWindowVisible(hwnd)) {
        ShowWindow(hwnd, SW_SHOWNOACTIVATE);
    }
    SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    visible_.store(true);

    SelectObject(memDC, oldBmp);
    DeleteObject(hBmp);
    DeleteDC(memDC);
    ReleaseDC(nullptr, screenDC);
}

LRESULT CALLBACK OverlayManager::wndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    auto* self = reinterpret_cast<OverlayManager*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
    switch (msg) {
        case WM_NCCREATE: {
            auto* cs = reinterpret_cast<CREATESTRUCTW*>(lParam);
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(cs->lpCreateParams));
            return TRUE;
        }
        case WM_NCHITTEST: {
            if (self) {
                std::lock_guard<std::mutex> lk(self->mtx_);
                if (!self->cfg_.locked) return HTCAPTION;
            }
            return HTTRANSPARENT;
        }
        case WM_EXITSIZEMOVE: {
            if (self) {
                RECT rc{};
                GetWindowRect(hwnd, &rc);
                std::lock_guard<std::mutex> lk(self->mtx_);
                self->cfg_.customX = rc.left;
                self->cfg_.customY = rc.top;
                self->cfg_.corner = "custom";
            }
            return 0;
        }
        case WM_TC_OVERLAY_REDRAW: {
            if (self) self->renderLayered();
            return 0;
        }
    }
    return DefWindowProcW(hwnd, msg, wParam, lParam);
}

void OverlayManager::threadLoop() {
    Gdiplus::GdiplusStartupInput gpIn;
    ULONG_PTR gpToken = 0;
    Gdiplus::GdiplusStartup(&gpToken, &gpIn, nullptr);

    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = &OverlayManager::wndProc;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.lpszClassName = L"YanTrixcordOverlayWnd";
    RegisterClassExW(&wc);

    HWND hwnd = CreateWindowExW(
        WS_EX_TOPMOST | WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
        wc.lpszClassName,
        L"YanTrixcord Overlay",
        WS_POPUP,
        20, 20, 240, 80,
        nullptr, nullptr, wc.hInstance, this
    );
    hwnd_.store(hwnd);
    threadId_.store(GetCurrentThreadId());

    MSG msg{};
    while (running_.load() && GetMessageW(&msg, nullptr, 0, 0) > 0) {
        if (msg.message == WM_TC_OVERLAY_REDRAW) {
            renderLayered();
        } else {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }

    if (hwnd) {
        DestroyWindow(hwnd);
        hwnd_.store(nullptr);
    }
    UnregisterClassW(wc.lpszClassName, wc.hInstance);
    threadId_.store(0);
    if (gpToken) Gdiplus::GdiplusShutdown(gpToken);
}

} // namespace tc
