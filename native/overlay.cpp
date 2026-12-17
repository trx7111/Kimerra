#include "overlay.h"
#include "json_util.h"
#include <objidl.h>
#include <windowsx.h>
#include <gdiplus.h>
#include <winhttp.h>
#include <algorithm>
#include <cmath>
#include <cstdio>

#ifndef WDA_EXCLUDEFROMCAPTURE
#define WDA_EXCLUDEFROMCAPTURE 0x00000011
#endif

namespace tc {

static constexpr UINT WM_TC_OVERLAY_REDRAW = WM_APP + 21;
static constexpr UINT WM_TC_CTRL_REDRAW = WM_APP + 22;
static constexpr UINT_PTR TIMER_OVERLAY_ANIM = 1;

namespace {

float getWindowDpiScale(HWND hwnd) {
    using GetDpiForWinFn = UINT(WINAPI*)(HWND);
    static auto fn = reinterpret_cast<GetDpiForWinFn>(
        GetProcAddress(GetModuleHandleW(L"user32.dll"), "GetDpiForWindow"));
    UINT dpi = (fn && hwnd) ? fn(hwnd) : 96;
    if (dpi < 72 || dpi > 384) dpi = 96;
    return static_cast<float>(dpi) / 96.0f;
}

std::vector<std::string> extractJsonObjectArray(const std::string& json, const std::string& arrayKey) {
    std::vector<std::string> out;
    size_t arrPos = 0;
    if (!findJsonKeyPos(json, arrayKey, arrPos) || arrPos >= json.size() || json[arrPos] != '[') {
        return out;
    }
    size_t i = arrPos + 1;
    const size_t n = json.size();
    while (i < n) {
        while (i < n && (json[i] == ' ' || json[i] == '\t' || json[i] == '\r' || json[i] == '\n' || json[i] == ',')) ++i;
        if (i >= n || json[i] == ']') break;
        if (json[i] != '{') {
            if (json[i] == '"') {
                ++i;
                while (i < n) {
                    if (json[i] == '"' ) {
                        int bs = 0;
                        for (size_t k = i; k > arrPos && json[k - 1] == '\\'; --k) ++bs;
                        if ((bs & 1) == 0) { ++i; break; }
                    }
                    ++i;
                }
            } else {
                ++i;
            }
            continue;
        }
        size_t objStart = i;
        int depth = 0;
        bool inStr = false;
        while (i < n) {
            char c = json[i];
            if (c == '"') {
                int bs = 0;
                for (size_t k = i; k > objStart && json[k - 1] == '\\'; --k) ++bs;
                if ((bs & 1) == 0) inStr = !inStr;
            } else if (!inStr) {
                if (c == '{') ++depth;
                else if (c == '}') {
                    if (--depth == 0) { ++i; break; }
                }
            }
            ++i;
        }
        if (i > objStart && depth == 0) {
            out.push_back(json.substr(objStart, i - objStart));
        }
    }
    return out;
}

} // namespace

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

void OverlayManager::setActionCallback(std::function<void(const std::string& action, const std::string& guid)> cb) {
    std::lock_guard<std::mutex> lk(cbMtx_);
    actionCb_ = std::move(cb);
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
           ",\"style\":" + jsonEscape(c.style) +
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
        if (json.find("\"style\"") != std::string::npos) {
            std::string st = extractJsonString(json, "style");
            if (!st.empty()) cfg_.style = st;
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
        for (const auto& obj : extractJsonObjectArray(json, "members")) {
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
    for (const auto& u : urlsToFetch) ensureAvatarFetch(u);
    HWND h = hwnd_.load();
    if (h) PostMessageW(h, WM_TC_OVERLAY_REDRAW, 0, 0);
}

void OverlayManager::setInteractiveStateFromJson(const std::string& json) {
    {
        std::lock_guard<std::mutex> lk(mtx_);
        remoteControllers_.clear();
        remoteRequests_.clear();
        for (const auto& obj : extractJsonObjectArray(json, "controllers")) {
            RemoteControllerItem c;
            c.guid = extractJsonString(obj, "guid");
            c.name = extractJsonString(obj, "name");
            c.color = extractJsonString(obj, "color");
            c.active = extractJsonBool(obj, "active", false);
            if (!c.name.empty() || !c.guid.empty()) remoteControllers_.push_back(std::move(c));
        }
        for (const auto& obj : extractJsonObjectArray(json, "requests")) {
            RemoteRequestItem r;
            r.guid = extractJsonString(obj, "guid");
            r.name = extractJsonString(obj, "name");
            if (!r.name.empty() || !r.guid.empty()) remoteRequests_.push_back(std::move(r));
        }
    }
    HWND ch = ctrlHwnd_.load();
    if (ch) PostMessageW(ch, WM_TC_CTRL_REDRAW, 0, 0);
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
        auto itOrder = std::find(avatarOrder_.begin(), avatarOrder_.end(), url);
        if (itOrder != avatarOrder_.end()) {
            avatarOrder_.erase(itOrder);
            avatarOrder_.push_back(url);
        }
        if (avatarCache_.count(url) || avatarPending_.count(url)) return;
        while (avatarCache_.size() >= 64 && !avatarOrder_.empty()) {
            std::string oldest = std::move(avatarOrder_.front());
            avatarOrder_.erase(avatarOrder_.begin());
            avatarCache_.erase(oldest);
        }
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
                    HINTERNET hSess = WinHttpOpen(L"Kimerra/1.0", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, nullptr, nullptr, 0);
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
            if (bmp) {
                avatarCache_[url] = bmp;
                auto itOrder = std::find(avatarOrder_.begin(), avatarOrder_.end(), url);
                if (itOrder != avatarOrder_.end()) avatarOrder_.erase(itOrder);
                avatarOrder_.push_back(url);
            }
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
    Gdiplus::REAL maxR = (std::min)(w, h) * 0.5f;
    Gdiplus::REAL cr = (std::max)(0.5f, (std::min)(r, maxR));
    Gdiplus::REAL d = cr * 2.0f;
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

static void drawSoftShadow(Gdiplus::Graphics& g, Gdiplus::REAL x, Gdiplus::REAL y, Gdiplus::REAL w, Gdiplus::REAL h, Gdiplus::REAL r, BYTE masterAlpha, float sc) {
    static const float kExp[3] = { 1.5f, 3.0f, 4.5f };
    static const float kOp[3]  = { 0.18f, 0.10f, 0.05f };
    for (int i = 2; i >= 0; --i) {
        Gdiplus::REAL e = kExp[i] * sc;
        Gdiplus::GraphicsPath sp;
        addRoundRect(sp, x - e * 0.5f, y + e * 0.35f, w + e, h + e, r + e * 0.4f);
        Gdiplus::SolidBrush sb(Gdiplus::Color(static_cast<BYTE>(masterAlpha * kOp[i]), 0, 0, 0));
        g.FillPath(&sb, &sp);
    }
}

void OverlayManager::releaseSurfaceCache() {
    if (dibBmp_) { DeleteObject(dibBmp_); dibBmp_ = nullptr; }
    if (memDc_) { DeleteDC(memDc_); memDc_ = nullptr; }
    dibBits_ = nullptr;
    dibW_ = dibH_ = 0;
    if (ctrlDibBmp_) { DeleteObject(ctrlDibBmp_); ctrlDibBmp_ = nullptr; }
    if (ctrlMemDc_) { DeleteDC(ctrlMemDc_); ctrlMemDc_ = nullptr; }
    ctrlDibBits_ = nullptr;
    ctrlDibW_ = ctrlDibH_ = 0;
}

void OverlayManager::updateAnimTimer(bool needAnim) {
    HWND hwnd = hwnd_.load();
    if (!hwnd || !IsWindow(hwnd)) return;
    if (needAnim && !timerRunning_) {
        SetTimer(hwnd, TIMER_OVERLAY_ANIM, 33, nullptr);
        timerRunning_ = true;
    } else if (!needAnim && timerRunning_) {
        KillTimer(hwnd, TIMER_OVERLAY_ANIM);
        timerRunning_ = false;
    }
}

void OverlayManager::renderLayered() {
    HWND hwnd = hwnd_.load();
    if (!hwnd || !IsWindow(hwnd)) return;

    OverlayConfig cfg;
    bool inCall = false;
    std::string roomName;
    std::vector<OverlayMember> members;
    bool hasInteractiveCtrl = false;
    {
        std::lock_guard<std::mutex> lk(mtx_);
        cfg = cfg_;
        inCall = inCall_;
        roomName = roomName_;
        members = members_;
        hasInteractiveCtrl = !remoteControllers_.empty() || !remoteRequests_.empty();
    }

    // Update click-through style based on lock state
    LONG_PTR ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
    bool wantTransparent = cfg.locked;
    bool hasTransparent = (ex & WS_EX_TRANSPARENT) != 0;
    if (wantTransparent != hasTransparent) {
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, wantTransparent ? (ex | WS_EX_TRANSPARENT) : (ex & ~WS_EX_TRANSPARENT));
    }

    size_t totalMatching = 0;
    std::vector<OverlayMember> visMembers;
    for (const auto& m : members) {
        if (cfg.displayMode == "speaking" && !m.speaking && !m.streaming && !m.hdStreaming && !m.camera) continue;
        ++totalMatching;
        if (visMembers.size() < 10) visMembers.push_back(m);
    }
    int overflowCount = (totalMatching > 10) ? static_cast<int>(totalMatching - 10) : 0;

    if ((cfg.preview || !cfg.locked) && visMembers.empty()) {
        OverlayMember demo1;
        demo1.guid = "preview-1";
        demo1.name = "\u0412\u044b (\u041f\u0440\u0435\u0434\u043f\u0440\u043e\u0441\u043c\u043e\u0442\u0440)";
        demo1.status = "online";
        demo1.muted = false;
        demo1.speaking = true;
        demo1.isAdmin = true;
        demo1.roleName = "\u0410\u0434\u043c\u0438\u043d";
        demo1.roleColor = "#f0b232";
        OverlayMember demo2;
        demo2.guid = "preview-2";
        demo2.name = "\u0421\u043e\u0431\u0435\u0441\u0435\u0434\u043d\u0438\u043a";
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
        updateAnimTimer(hasInteractiveCtrl);
        return;
    }

    const float sc = getWindowDpiScale(hwnd);
    const std::string style = (cfg.style == "pill" || cfg.style == "minimal" || cfg.style == "card") ? cfg.style : "glass";
    const bool isMinimal = (style == "minimal");
    const bool isPill = (style == "pill");
    const bool isCard = (style == "card");

    int baseAv = (cfg.avatarSize == "sm") ? 26 : (cfg.avatarSize == "lg") ? 40 : 32;
    int avPx = static_cast<int>(std::lround(baseAv * sc));
    bool compact = (cfg.displayMode == "compact");
    int rowGap = static_cast<int>(std::lround((isCard ? 4 : 5) * sc));
    int pillH = avPx + static_cast<int>(std::lround((compact ? 8 : 10) * sc));
    int rowH = pillH + rowGap;
    int pad = static_cast<int>(std::lround(8 * sc));
    int dragBannerH = !cfg.locked ? static_cast<int>(std::lround(26 * sc)) : 0;
    int headerH = (cfg.showHeader && !compact && (!roomName.empty() || cfg.preview || !cfg.locked || isCard))
        ? static_cast<int>(std::lround(26 * sc)) : 0;
    int overflowH = (overflowCount > 0) ? static_cast<int>(std::lround(20 * sc)) : 0;

    // Update smooth per-member animation state
    ++frameCounter_;
    bool anyAnimating = false;
    bool anySpeaking = false;
    for (const auto& m : visMembers) {
        std::string key = m.guid.empty() ? m.name : m.guid;
        auto& st = animStates_[key];
        bool isNew = (st.lastFrame == 0 || (frameCounter_ - st.lastFrame) > 20);
        if (isNew) {
            st.alpha = 0.25f;
            st.slideY = 6.0f * sc;
        }
        st.lastFrame = frameCounter_;
        bool actSpeak = m.speaking && !m.muted && !m.serverMuted && !m.deafened;
        if (actSpeak) anySpeaking = true;
        float targetSpeak = actSpeak ? 1.0f : 0.0f;
        st.speakLevel += (targetSpeak - st.speakLevel) * (actSpeak ? 0.35f : 0.18f);
        if (std::fabs(st.speakLevel - targetSpeak) < 0.02f) st.speakLevel = targetSpeak;
        else anyAnimating = true;

        st.alpha += (1.0f - st.alpha) * 0.28f;
        if (1.0f - st.alpha < 0.02f) st.alpha = 1.0f;
        else anyAnimating = true;

        st.slideY *= 0.65f;
        if (std::fabs(st.slideY) < 0.3f) st.slideY = 0.0f;
        else anyAnimating = true;
    }
    for (auto it = animStates_.begin(); it != animStates_.end();) {
        if ((frameCounter_ - it->second.lastFrame) > 90) it = animStates_.erase(it);
        else ++it;
    }
    updateAnimTimer(anySpeaking || anyAnimating || hasInteractiveCtrl);

    HDC screenDC = GetDC(nullptr);
    if (!memDc_) memDc_ = CreateCompatibleDC(screenDC);

    Gdiplus::FontFamily ff(L"Segoe UI");
    Gdiplus::Font fontMain(&ff, (compact ? 12.0f : 13.0f) * sc, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);
    Gdiplus::Font fontSmall(&ff, 9.5f * sc, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);
    Gdiplus::Font fontSub(&ff, 11.0f * sc, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);

    // Measure actual row content width so pills fit snugly without awkward excess
    float maxNeedW = static_cast<float>(avPx) + 120.0f * sc;
    {
        Gdiplus::Graphics mg(screenDC);
        Gdiplus::StringFormat msf;
        msf.SetFormatFlags(Gdiplus::StringFormatFlagsNoWrap);
        for (const auto& m : visMembers) {
            std::wstring wn = utf8ToWide(m.name);
            Gdiplus::RectF mr;
            mg.MeasureString(wn.c_str(), -1, &fontMain, Gdiplus::PointF(0, 0), &msf, &mr);
            float iconsW = 0.0f;
            if (cfg.showIcons) {
                if (m.streaming || m.hdStreaming) iconsW += 38.0f * sc;
                if (m.camera) iconsW += 20.0f * sc;
                if (!m.voiceFx.empty() && m.voiceFx != "none") iconsW += 20.0f * sc;
                if (m.deafened || m.muted || m.serverMuted) iconsW += 20.0f * sc;
            }
            if (cfg.showRoleTag && !m.roleName.empty()) iconsW += 70.0f * sc;
            if (m.speaking && !m.muted && !m.serverMuted && !m.deafened) iconsW += 18.0f * sc;
            float rowNeed = static_cast<float>(pad * 2 + avPx) + (18.0f * sc) + (std::min)(mr.Width, 175.0f * sc) + iconsW;
            if (rowNeed > maxNeedW) maxNeedW = rowNeed;
        }
    }
    int minCW = static_cast<int>(std::lround((compact ? 185 : 220) * sc));
    int maxCW = static_cast<int>(std::lround((compact ? 290 : 380) * sc));
    int canvasW = (std::max)(minCW, (std::min)(maxCW, static_cast<int>(std::ceil(maxNeedW))));
    int canvasH = pad * 2 + dragBannerH + headerH + static_cast<int>(visMembers.size()) * rowH + overflowH +
                  (visMembers.empty() ? static_cast<int>(std::lround(28 * sc)) : 0);
    canvasW = (std::max)(minCW, (std::min)(static_cast<int>(std::lround(420 * sc)), canvasW));
    canvasH = (std::max)(static_cast<int>(std::lround(48 * sc)), (std::min)(static_cast<int>(std::lround(740 * sc)), canvasH));

    if (!dibBmp_ || dibW_ != canvasW || dibH_ != canvasH) {
        if (dibBmp_) { DeleteObject(dibBmp_); dibBmp_ = nullptr; }
        BITMAPINFO bmi{};
        bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
        bmi.bmiHeader.biWidth = canvasW;
        bmi.bmiHeader.biHeight = -canvasH;
        bmi.bmiHeader.biPlanes = 1;
        bmi.bmiHeader.biBitCount = 32;
        bmi.bmiHeader.biCompression = BI_RGB;
        dibBmp_ = CreateDIBSection(screenDC, &bmi, DIB_RGB_COLORS, &dibBits_, nullptr, 0);
        dibW_ = canvasW;
        dibH_ = canvasH;
    }
    HGDIOBJ oldBmp = dibBmp_ ? SelectObject(memDc_, dibBmp_) : nullptr;
    if (dibBits_) memset(dibBits_, 0, static_cast<size_t>(canvasW) * canvasH * 4);

    if (dibBmp_) {
        Gdiplus::Graphics g(memDc_);
        g.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
        g.SetTextRenderingHint(Gdiplus::TextRenderingHintAntiAliasGridFit);

        BYTE masterAlpha = static_cast<BYTE>((cfg.opacity * 255) / 100);
        BYTE bgAlpha = static_cast<BYTE>((cfg.opacity * 212) / 100);
        Gdiplus::REAL curY = static_cast<Gdiplus::REAL>(pad);
        const bool drawRowCards = !isMinimal && (cfg.showBackground || isPill || isCard);

        // Unified glass / card panel wrapper
        if (isCard && (cfg.showBackground || !visMembers.empty())) {
            Gdiplus::REAL cX = 4.0f * sc, cY = 4.0f * sc;
            Gdiplus::REAL cW = static_cast<Gdiplus::REAL>(canvasW) - 8.0f * sc;
            Gdiplus::REAL cH = static_cast<Gdiplus::REAL>(canvasH) - 8.0f * sc;
            drawSoftShadow(g, cX, cY, cW, cH, 12.0f * sc, masterAlpha, sc);
            Gdiplus::GraphicsPath cp;
            addRoundRect(cp, cX, cY, cW, cH, 12.0f * sc);
            Gdiplus::LinearGradientBrush cGrad(
                Gdiplus::PointF(0, cY), Gdiplus::PointF(0, cY + cH),
                Gdiplus::Color(bgAlpha, 26, 29, 38),
                Gdiplus::Color(bgAlpha, 16, 18, 24)
            );
            g.FillPath(&cGrad, &cp);
            Gdiplus::Pen cRim(Gdiplus::Color(static_cast<BYTE>(masterAlpha * 0.16f), 255, 255, 255), 1.0f * sc);
            g.DrawPath(&cRim, &cp);
        }

        if (!cfg.locked) {
            Gdiplus::REAL bx = 4.0f * sc, bw = static_cast<Gdiplus::REAL>(canvasW) - 8.0f * sc, bh = 21.0f * sc;
            Gdiplus::GraphicsPath p;
            addRoundRect(p, bx, curY, bw, bh, 8.0f * sc);
            Gdiplus::LinearGradientBrush db(
                Gdiplus::PointF(bx, curY), Gdiplus::PointF(bx + bw, curY + bh),
                Gdiplus::Color(235, 88, 101, 242),
                Gdiplus::Color(235, 114, 137, 218)
            );
            g.FillPath(&db, &p);
            Gdiplus::SolidBrush wt(Gdiplus::Color(255, 255, 255, 255));
            Gdiplus::StringFormat dsf;
            dsf.SetAlignment(Gdiplus::StringAlignmentCenter);
            dsf.SetLineAlignment(Gdiplus::StringAlignmentCenter);
            Gdiplus::RectF r(bx + 6.0f * sc, curY, bw - 12.0f * sc, bh);
            g.DrawString(L"\u2725 \u041f\u0435\u0440\u0435\u0442\u0430\u0449\u0438\u0442\u0435 \u043e\u0432\u0435\u0440\u043b\u0435\u0439", -1, &fontSmall, r, &dsf, &wt);
            curY += dragBannerH;

            Gdiplus::GraphicsPath glowFrame;
            addRoundRect(glowFrame, 3.0f * sc, curY - 2.0f * sc, static_cast<Gdiplus::REAL>(canvasW) - 6.0f * sc, static_cast<Gdiplus::REAL>(canvasH - pad) - curY + 2.0f * sc, 10.0f * sc);
            Gdiplus::Pen dragGlow(Gdiplus::Color(150, 99, 116, 255), 1.5f * sc);
            g.DrawPath(&dragGlow, &glowFrame);
        }

        if (headerH > 0) {
            if (!isCard && cfg.showBackground) {
                drawSoftShadow(g, 4.0f * sc, curY, static_cast<Gdiplus::REAL>(canvasW) - 8.0f * sc, 21.0f * sc, 8.0f * sc, masterAlpha, sc);
                Gdiplus::GraphicsPath hp;
                addRoundRect(hp, 4.0f * sc, curY, static_cast<Gdiplus::REAL>(canvasW) - 8.0f * sc, 21.0f * sc, 8.0f * sc);
                Gdiplus::SolidBrush hb(Gdiplus::Color(bgAlpha, 20, 22, 29));
                g.FillPath(&hb, &hp);
            }
            Gdiplus::SolidBrush gb(Gdiplus::Color(masterAlpha, 45, 210, 118));
            g.FillEllipse(&gb, 10.0f * sc, curY + 6.5f * sc, 7.5f * sc, 7.5f * sc);
            std::wstring wTitle = utf8ToWide(roomName.empty() ? "Kimerra" : roomName);
            Gdiplus::StringFormat sf;
            sf.SetTrimming(Gdiplus::StringTrimmingEllipsisCharacter);
            sf.SetFormatFlags(Gdiplus::StringFormatFlagsNoWrap);
            Gdiplus::RectF trS(23.0f * sc, curY + 3.0f * sc, static_cast<Gdiplus::REAL>(canvasW) - 30.0f * sc, 16.0f * sc);
            Gdiplus::RectF tr(22.0f * sc, curY + 2.0f * sc, static_cast<Gdiplus::REAL>(canvasW) - 30.0f * sc, 16.0f * sc);
            Gdiplus::SolidBrush sh(Gdiplus::Color(static_cast<BYTE>(masterAlpha * 0.8f), 0, 0, 0));
            Gdiplus::SolidBrush tb(Gdiplus::Color(masterAlpha, 232, 236, 242));
            g.DrawString(wTitle.c_str(), -1, &fontSub, trS, &sf, &sh);
            g.DrawString(wTitle.c_str(), -1, &fontSub, tr, &sf, &tb);
            curY += headerH;
        }

        for (const auto& m : visMembers) {
            std::string animKey = m.guid.empty() ? m.name : m.guid;
            const auto& ast = animStates_[animKey];
            const float rowFade = ast.alpha;
            const BYTE rowMAlpha = static_cast<BYTE>(masterAlpha * rowFade);
            const BYTE rowBAlpha = static_cast<BYTE>(bgAlpha * rowFade);
            const Gdiplus::REAL rowY = curY + ast.slideY;
            const Gdiplus::REAL pillF = static_cast<Gdiplus::REAL>(pillH);
            const Gdiplus::REAL pillX = (isCard ? 7.0f : 4.0f) * sc;
            const Gdiplus::REAL pillW = static_cast<Gdiplus::REAL>(canvasW) - pillX * 2.0f;
            const Gdiplus::REAL pillR = isPill ? (pillF * 0.5f) : (10.0f * sc);
            const bool isActSpeak = m.speaking && !m.muted && !m.serverMuted && !m.deafened;

            if (drawRowCards && !isCard) {
                drawSoftShadow(g, pillX, rowY, pillW, pillF, pillR, rowMAlpha, sc);
                Gdiplus::GraphicsPath rp;
                addRoundRect(rp, pillX, rowY, pillW, pillF, pillR);
                BYTE ra = (m.muted && cfg.displayMode == "all") ? static_cast<BYTE>(rowBAlpha * 0.78f) : rowBAlpha;
                Gdiplus::LinearGradientBrush rGrad(
                    Gdiplus::PointF(pillX, rowY), Gdiplus::PointF(pillX, rowY + pillF),
                    Gdiplus::Color(ra, 29, 32, 41),
                    Gdiplus::Color(ra, 18, 20, 27)
                );
                g.FillPath(&rGrad, &rp);
                Gdiplus::Color rimCol = (ast.speakLevel > 0.05f)
                    ? Gdiplus::Color(static_cast<BYTE>(rowMAlpha * (0.25f + 0.55f * ast.speakLevel)), 45, 210, 118)
                    : Gdiplus::Color(static_cast<BYTE>(rowMAlpha * 0.12f), 255, 255, 255);
                Gdiplus::Pen rimP(rimCol, (ast.speakLevel > 0.05f ? 1.25f : 1.0f) * sc);
                g.DrawPath(&rimP, &rp);
            } else if (isCard && ast.speakLevel > 0.05f) {
                Gdiplus::GraphicsPath rp;
                addRoundRect(rp, pillX, rowY, pillW, pillF, 8.0f * sc);
                Gdiplus::SolidBrush spFill(Gdiplus::Color(static_cast<BYTE>(rowMAlpha * 0.12f * ast.speakLevel), 45, 210, 118));
                g.FillPath(&spFill, &rp);
            }

            // Circular avatar
            Gdiplus::REAL avX = pillX + (isPill ? 5.0f : 6.0f) * sc;
            Gdiplus::REAL avY = rowY + (pillF - avPx) * 0.5f;
            Gdiplus::REAL avF = static_cast<Gdiplus::REAL>(avPx);

            // Multi-ring pulsing speaking glow around avatar
            if (ast.speakLevel > 0.04f) {
                float pulse = 0.5f + 0.5f * std::sin(eqPhase_);
                Gdiplus::Pen gOuter(Gdiplus::Color(static_cast<BYTE>(rowMAlpha * 0.28f * ast.speakLevel * (0.6f + 0.4f * pulse)), 45, 210, 118), 3.0f * sc);
                g.DrawEllipse(&gOuter, avX - 2.2f * sc, avY - 2.2f * sc, avF + 4.4f * sc, avF + 4.4f * sc);
            }

            {
                Gdiplus::SolidBrush avShadow(Gdiplus::Color(static_cast<BYTE>(rowMAlpha * 0.45f), 0, 0, 0));
                g.FillEllipse(&avShadow, avX + 1.0f * sc, avY + 1.5f * sc, avF, avF);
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
                Gdiplus::SolidBrush ib(Gdiplus::Color(rowMAlpha, 255, 255, 255));
                Gdiplus::RectF ar(avX, avY, avF, avF);
                g.DrawString(ini.c_str(), -1, &fontMain, ar, &csf, &ib);
            }
            g.Restore(stSave);

            if (ast.speakLevel > 0.04f) {
                Gdiplus::Pen ring(Gdiplus::Color(static_cast<BYTE>(rowMAlpha * ast.speakLevel), 45, 210, 118), 2.2f * sc);
                g.DrawEllipse(&ring, avX - 0.5f * sc, avY - 0.5f * sc, avF + 1.0f * sc, avF + 1.0f * sc);
            }

            // Presence status dot
            if (cfg.showStatusDot) {
                Gdiplus::REAL bd = (std::max)(8.5f * sc, avF * 0.29f);
                Gdiplus::REAL bx = avX + avF - bd + 1.5f * sc;
                Gdiplus::REAL by = avY + avF - bd + 1.5f * sc;
                Gdiplus::SolidBrush cutout(Gdiplus::Color(rowMAlpha, 18, 20, 26));
                g.FillEllipse(&cutout, bx - 1.5f * sc, by - 1.5f * sc, bd + 3.0f * sc, bd + 3.0f * sc);
                if (m.status == "away") {
                    Gdiplus::SolidBrush wb(Gdiplus::Color(rowMAlpha, 240, 178, 50));
                    g.FillEllipse(&wb, bx, by, bd, bd);
                    g.FillEllipse(&cutout, bx - bd * 0.25f, by - bd * 0.22f, bd * 0.72f, bd * 0.72f);
                } else if (m.status == "dnd") {
                    Gdiplus::SolidBrush rb2(Gdiplus::Color(rowMAlpha, 242, 63, 67));
                    g.FillEllipse(&rb2, bx, by, bd, bd);
                    Gdiplus::SolidBrush bar(Gdiplus::Color(rowMAlpha, 18, 20, 26));
                    Gdiplus::REAL bh2 = (std::max)(1.8f * sc, bd * 0.24f);
                    g.FillRectangle(&bar, bx + bd * 0.20f, by + (bd - bh2) * 0.5f, bd * 0.60f, bh2);
                } else if (m.status == "offline") {
                    Gdiplus::Pen offP(Gdiplus::Color(rowMAlpha, 128, 132, 142), 1.8f * sc);
                    g.DrawEllipse(&offP, bx + 1.0f * sc, by + 1.0f * sc, bd - 2.0f * sc, bd - 2.0f * sc);
                } else {
                    Gdiplus::SolidBrush gb2(Gdiplus::Color(rowMAlpha, 35, 165, 90));
                    g.FillEllipse(&gb2, bx, by, bd, bd);
                }
            }

            // Right-aligned media icons + animated 3-bar speaking EQ
            Gdiplus::REAL rightCursor = pillX + pillW - 6.0f * sc;
            Gdiplus::REAL cy = rowY + pillF * 0.5f;
            if (isActSpeak) {
                Gdiplus::REAL eqW = 11.0f * sc;
                rightCursor -= eqW;
                Gdiplus::SolidBrush eqBr(Gdiplus::Color(rowMAlpha, 45, 210, 118));
                for (int b = 0; b < 3; ++b) {
                    float hNorm = 0.35f + 0.65f * std::fabs(std::sin(eqPhase_ + b * 1.15f));
                    Gdiplus::REAL bh = (10.0f * hNorm) * sc;
                    g.FillRectangle(&eqBr, rightCursor + b * 3.8f * sc, cy - bh * 0.5f, 2.3f * sc, bh);
                }
                rightCursor -= 4.0f * sc;
            }
            if (cfg.showIcons) {
                if (m.streaming || m.hdStreaming) {
                    Gdiplus::REAL bw = 32.0f * sc;
                    rightCursor -= bw;
                    Gdiplus::GraphicsPath bp;
                    addRoundRect(bp, rightCursor, cy - 7.5f * sc, bw, 15.0f * sc, 6.0f * sc);
                    Gdiplus::SolidBrush lbr(m.hdStreaming
                        ? Gdiplus::Color(rowMAlpha, 255, 122, 0)
                        : Gdiplus::Color(rowMAlpha, 237, 66, 69));
                    g.FillPath(&lbr, &bp);
                    Gdiplus::SolidBrush lwt(Gdiplus::Color(rowMAlpha, 255, 255, 255));
                    Gdiplus::StringFormat lsf;
                    lsf.SetAlignment(Gdiplus::StringAlignmentCenter);
                    lsf.SetLineAlignment(Gdiplus::StringAlignmentCenter);
                    Gdiplus::RectF lr(rightCursor, cy - 7.5f * sc, bw, 15.0f * sc);
                    g.DrawString(L"LIVE", -1, &fontSmall, lr, &lsf, &lwt);
                    rightCursor -= 4.0f * sc;
                }
                if (m.camera) {
                    Gdiplus::REAL d = 15.0f * sc;
                    rightCursor -= d;
                    Gdiplus::SolidBrush cb(Gdiplus::Color(rowMAlpha, 35, 165, 90));
                    g.FillEllipse(&cb, rightCursor, cy - d * 0.5f, d, d);
                    Gdiplus::SolidBrush cw(Gdiplus::Color(rowMAlpha, 255, 255, 255));
                    g.FillRectangle(&cw, rightCursor + 3.2f * sc, cy - 2.6f * sc, 6.0f * sc, 5.2f * sc);
                    Gdiplus::PointF tri[3] = {
                        Gdiplus::PointF(rightCursor + 9.4f * sc, cy),
                        Gdiplus::PointF(rightCursor + 12.2f * sc, cy - 2.5f * sc),
                        Gdiplus::PointF(rightCursor + 12.2f * sc, cy + 2.5f * sc)
                    };
                    g.FillPolygon(&cw, tri, 3);
                    rightCursor -= 4.0f * sc;
                }
                if (!m.voiceFx.empty() && m.voiceFx != "none") {
                    Gdiplus::REAL d = 15.0f * sc;
                    rightCursor -= d;
                    Gdiplus::SolidBrush fb(Gdiplus::Color(rowMAlpha, 147, 51, 234));
                    g.FillEllipse(&fb, rightCursor, cy - d * 0.5f, d, d);
                    Gdiplus::Pen wp(Gdiplus::Color(rowMAlpha, 255, 255, 255), 1.4f * sc);
                    g.DrawLine(&wp, rightCursor + 4.5f * sc, cy - 2.0f * sc, rightCursor + 4.5f * sc, cy + 2.0f * sc);
                    g.DrawLine(&wp, rightCursor + 7.5f * sc, cy - 4.0f * sc, rightCursor + 7.5f * sc, cy + 4.0f * sc);
                    g.DrawLine(&wp, rightCursor + 10.5f * sc, cy - 2.0f * sc, rightCursor + 10.5f * sc, cy + 2.0f * sc);
                    rightCursor -= 4.0f * sc;
                }
                if (m.deafened) {
                    Gdiplus::REAL d = 15.0f * sc;
                    rightCursor -= d;
                    Gdiplus::SolidBrush db(Gdiplus::Color(rowMAlpha, 218, 55, 60));
                    g.FillEllipse(&db, rightCursor, cy - d * 0.5f, d, d);
                    Gdiplus::Pen hp(Gdiplus::Color(rowMAlpha, 255, 255, 255), 1.4f * sc);
                    g.DrawArc(&hp, rightCursor + 3.0f * sc, cy - 4.0f * sc, 9.0f * sc, 8.0f * sc, 180.0f, 180.0f);
                    g.DrawLine(&hp, rightCursor + 3.0f * sc, cy, rightCursor + 3.0f * sc, cy + 3.0f * sc);
                    g.DrawLine(&hp, rightCursor + 12.0f * sc, cy, rightCursor + 12.0f * sc, cy + 3.0f * sc);
                    g.DrawLine(&hp, rightCursor + 3.0f * sc, cy + 4.0f * sc, rightCursor + 12.0f * sc, cy - 4.0f * sc);
                    rightCursor -= 4.0f * sc;
                } else if (m.muted || m.serverMuted) {
                    Gdiplus::REAL d = 15.0f * sc;
                    rightCursor -= d;
                    Gdiplus::SolidBrush mb(m.serverMuted ? Gdiplus::Color(rowMAlpha, 240, 178, 50) : Gdiplus::Color(rowMAlpha, 218, 55, 60));
                    g.FillEllipse(&mb, rightCursor, cy - d * 0.5f, d, d);
                    Gdiplus::Pen mp(Gdiplus::Color(rowMAlpha, 255, 255, 255), 1.4f * sc);
                    g.DrawEllipse(&mp, rightCursor + 5.7f * sc, cy - 4.5f * sc, 3.6f * sc, 5.5f * sc);
                    g.DrawLine(&mp, rightCursor + 7.5f * sc, cy + 2.0f * sc, rightCursor + 7.5f * sc, cy + 4.5f * sc);
                    g.DrawLine(&mp, rightCursor + 3.5f * sc, cy + 4.0f * sc, rightCursor + 11.5f * sc, cy - 4.0f * sc);
                    rightCursor -= 4.0f * sc;
                }
            }

            // Role badge & nickname
            Gdiplus::REAL textX = avX + avF + 8.0f * sc;
            Gdiplus::REAL textW = (std::max)(24.0f * sc, rightCursor - textX - 2.0f * sc);
            if (cfg.showRoleTag && !m.roleName.empty() && textW > 70.0f * sc) {
                std::wstring wRole = utf8ToWide(m.roleName);
                Gdiplus::RectF measureOut;
                Gdiplus::StringFormat msf;
                msf.SetFormatFlags(Gdiplus::StringFormatFlagsNoWrap);
                g.MeasureString(wRole.c_str(), -1, &fontSmall, Gdiplus::PointF(0, 0), &msf, &measureOut);
                Gdiplus::REAL roleW = (std::min)(72.0f * sc, measureOut.Width + 10.0f * sc);
                Gdiplus::REAL rx = rightCursor - roleW;
                Gdiplus::GraphicsPath rbp;
                addRoundRect(rbp, rx, rowY + (pillF - 14.0f * sc) * 0.5f, roleW, 14.0f * sc, 5.0f * sc);
                Gdiplus::SolidBrush rbFill(parseHexColor(m.roleColor, static_cast<BYTE>(rowMAlpha * 0.25f), Gdiplus::Color(70, 88, 101, 242)));
                g.FillPath(&rbFill, &rbp);
                Gdiplus::SolidBrush rbTxt(parseHexColor(m.roleColor, rowMAlpha, Gdiplus::Color(rowMAlpha, 196, 204, 255)));
                Gdiplus::StringFormat rsf;
                rsf.SetAlignment(Gdiplus::StringAlignmentCenter);
                rsf.SetLineAlignment(Gdiplus::StringAlignmentCenter);
                rsf.SetTrimming(Gdiplus::StringTrimmingEllipsisCharacter);
                rsf.SetFormatFlags(Gdiplus::StringFormatFlagsNoWrap);
                Gdiplus::RectF rRect(rx, rowY + (pillF - 14.0f * sc) * 0.5f, roleW, 14.0f * sc);
                g.DrawString(wRole.c_str(), -1, &fontSmall, rRect, &rsf, &rbTxt);
                textW = (std::max)(24.0f * sc, rx - textX - 4.0f * sc);
            }

            std::wstring wName = utf8ToWide(m.name);
            Gdiplus::StringFormat nsf;
            nsf.SetLineAlignment(Gdiplus::StringAlignmentCenter);
            nsf.SetTrimming(Gdiplus::StringTrimmingEllipsisCharacter);
            nsf.SetFormatFlags(Gdiplus::StringFormatFlagsNoWrap);
            Gdiplus::SolidBrush shadowBrush(Gdiplus::Color(static_cast<BYTE>(rowMAlpha * 0.88f), 0, 0, 0));
            Gdiplus::SolidBrush nameBrush((m.muted || m.deafened)
                ? Gdiplus::Color(rowMAlpha, 198, 203, 210)
                : (isActSpeak
                    ? Gdiplus::Color(rowMAlpha, 255, 255, 255)
                    : Gdiplus::Color(rowMAlpha, 236, 239, 244)));
            Gdiplus::RectF nrS1(textX + 1.0f * sc, rowY + 1.0f * sc, textW, pillF);
            Gdiplus::RectF nrS2(textX, rowY + 1.0f * sc, textW, pillF);
            Gdiplus::RectF nr(textX, rowY, textW, pillF);
            g.DrawString(wName.c_str(), -1, &fontMain, nrS1, &nsf, &shadowBrush);
            g.DrawString(wName.c_str(), -1, &fontMain, nrS2, &nsf, &shadowBrush);
            g.DrawString(wName.c_str(), -1, &fontMain, nr, &nsf, &nameBrush);

            if (isMinimal && ast.speakLevel > 0.05f) {
                Gdiplus::SolidBrush uBar(Gdiplus::Color(static_cast<BYTE>(rowMAlpha * ast.speakLevel), 45, 210, 118));
                g.FillRectangle(&uBar, textX, rowY + pillF - 2.5f * sc, (std::min)(textW, 56.0f * sc), 2.0f * sc);
            }

            curY += rowH;
        }

        if (overflowCount > 0) {
            std::wstring ov = L"+" + std::to_wstring(overflowCount) + L" \u0435\u0449\u0451";
            Gdiplus::SolidBrush ovSh(Gdiplus::Color(static_cast<BYTE>(masterAlpha * 0.8f), 0, 0, 0));
            Gdiplus::SolidBrush ovBr(Gdiplus::Color(masterAlpha, 168, 178, 198));
            g.DrawString(ov.c_str(), -1, &fontSmall, Gdiplus::RectF(11.0f * sc, curY + 1.0f * sc, static_cast<Gdiplus::REAL>(canvasW - 20), overflowH), nullptr, &ovSh);
            g.DrawString(ov.c_str(), -1, &fontSmall, Gdiplus::RectF(10.0f * sc, curY, static_cast<Gdiplus::REAL>(canvasW - 20), overflowH), nullptr, &ovBr);
        }
    }

    // Multi-monitor aware placement & clamping
    RECT wa{};
    MONITORINFO mi{};
    mi.cbSize = sizeof(mi);
    if (cfg.corner == "custom" && cfg.customX >= 0 && cfg.customY >= 0) {
        POINT pt{cfg.customX, cfg.customY};
        HMONITOR hMon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
        if (GetMonitorInfoW(hMon, &mi)) wa = mi.rcWork;
        else SystemParametersInfoW(SPI_GETWORKAREA, 0, &wa, 0);
    } else {
        HMONITOR hMon = MonitorFromPoint(POINT{0, 0}, MONITOR_DEFAULTTOPRIMARY);
        if (GetMonitorInfoW(hMon, &mi)) wa = mi.rcWork;
        else SystemParametersInfoW(SPI_GETWORKAREA, 0, &wa, 0);
    }

    int edgeMargin = static_cast<int>(std::lround(18 * sc));
    int dstX = wa.left + edgeMargin;
    int dstY = wa.top + edgeMargin;
    if (cfg.corner == "top-right") {
        dstX = wa.right - canvasW - edgeMargin;
        dstY = wa.top + edgeMargin;
    } else if (cfg.corner == "bottom-left") {
        dstX = wa.left + edgeMargin;
        dstY = wa.bottom - canvasH - edgeMargin;
    } else if (cfg.corner == "bottom-right") {
        dstX = wa.right - canvasW - edgeMargin;
        dstY = wa.bottom - canvasH - edgeMargin;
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

    UpdateLayeredWindow(hwnd, screenDC, &dstPt, &wndSz, memDc_, &srcPt, 0, &blend, ULW_ALPHA);
    if (!IsWindowVisible(hwnd)) {
        ShowWindow(hwnd, SW_SHOWNOACTIVATE);
    }
    SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    visible_.store(true);

    if (oldBmp) SelectObject(memDc_, oldBmp);
    ReleaseDC(nullptr, screenDC);
}

void OverlayManager::renderCtrlLayered() {
    HWND hwnd = ctrlHwnd_.load();
    if (!hwnd || !IsWindow(hwnd)) return;

    std::vector<RemoteControllerItem> ctrls;
    std::vector<RemoteRequestItem> reqs;
    {
        std::lock_guard<std::mutex> lk(mtx_);
        ctrls = remoteControllers_;
        reqs = remoteRequests_;
    }

    if (ctrls.empty() && reqs.empty()) {
        {
            std::lock_guard<std::mutex> hlk(hitMtx_);
            ctrlHits_.clear();
        }
        if (IsWindowVisible(hwnd)) ShowWindow(hwnd, SW_HIDE);
        return;
    }

    const float sc = getWindowDpiScale(hwnd);
    HDC screenDC = GetDC(nullptr);
    if (!ctrlMemDc_) ctrlMemDc_ = CreateCompatibleDC(screenDC);

    Gdiplus::FontFamily ff(L"Segoe UI");
    Gdiplus::Font fontMain(&ff, 12.5f * sc, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);
    Gdiplus::Font fontBtn(&ff, 11.5f * sc, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);
    Gdiplus::StringFormat sf;
    sf.SetFormatFlags(Gdiplus::StringFormatFlagsNoWrap);

    std::wstring lineText;
    bool isRequestMode = !reqs.empty();
    std::string reqGuid;
    if (isRequestMode) {
        reqGuid = reqs[0].guid;
        lineText = utf8ToWide(reqs[0].name.empty() ? "Пользователь" : reqs[0].name) +
                   L" \u043f\u0440\u043e\u0441\u0438\u0442 \u0434\u043e\u0441\u0442\u0443\u043f";
        if (reqs.size() > 1) lineText += L" (+" + std::to_wstring(reqs.size() - 1) + L")";
    } else {
        lineText = L"\u0423\u043f\u0440\u0430\u0432\u043b\u044f\u044e\u0442: ";
        for (size_t i = 0; i < ctrls.size() && i < 3; ++i) {
            if (i > 0) lineText += L", ";
            lineText += utf8ToWide(ctrls[i].name.empty() ? "Гость" : ctrls[i].name);
        }
        if (ctrls.size() > 3) lineText += L" +" + std::to_wstring(ctrls.size() - 3);
    }

    float textW = 140.0f * sc;
    {
        Gdiplus::Graphics mg(screenDC);
        Gdiplus::RectF mr;
        mg.MeasureString(lineText.c_str(), -1, &fontMain, Gdiplus::PointF(0, 0), &sf, &mr);
        textW = (std::max)(80.0f * sc, (std::min)(mr.Width + 6.0f * sc, 280.0f * sc));
    }

    const int pad = static_cast<int>(std::lround(6 * sc));
    const int btnAcceptW = isRequestMode ? static_cast<int>(std::lround(78 * sc)) : 0;
    const int btnDenyW = isRequestMode ? static_cast<int>(std::lround(82 * sc)) : 0;
    const int btnStopW = !ctrls.empty() ? static_cast<int>(std::lround(64 * sc)) : 0;
    const int gap = static_cast<int>(std::lround(6 * sc));
    const int buttonsTotal = (isRequestMode ? (btnAcceptW + gap + btnDenyW) : 0) + (btnStopW > 0 ? ((isRequestMode ? gap : 0) + btnStopW) : 0);

    int pillW = static_cast<int>(std::lround(30 * sc + textW + buttonsTotal + 16 * sc));
    int pillH = static_cast<int>(std::lround(34 * sc));
    int canvasW = pillW + pad * 2;
    int canvasH = pillH + pad * 2;

    if (!ctrlDibBmp_ || ctrlDibW_ != canvasW || ctrlDibH_ != canvasH) {
        if (ctrlDibBmp_) { DeleteObject(ctrlDibBmp_); ctrlDibBmp_ = nullptr; }
        BITMAPINFO bmi{};
        bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
        bmi.bmiHeader.biWidth = canvasW;
        bmi.bmiHeader.biHeight = -canvasH;
        bmi.bmiHeader.biPlanes = 1;
        bmi.bmiHeader.biBitCount = 32;
        bmi.bmiHeader.biCompression = BI_RGB;
        ctrlDibBmp_ = CreateDIBSection(screenDC, &bmi, DIB_RGB_COLORS, &ctrlDibBits_, nullptr, 0);
        ctrlDibW_ = canvasW;
        ctrlDibH_ = canvasH;
    }

    HGDIOBJ oldBmp = ctrlDibBmp_ ? SelectObject(ctrlMemDc_, ctrlDibBmp_) : nullptr;
    if (ctrlDibBits_) memset(ctrlDibBits_, 0, static_cast<size_t>(canvasW) * canvasH * 4);

    std::vector<CtrlHitRect> hits;
    if (ctrlDibBmp_) {
        Gdiplus::Graphics g(ctrlMemDc_);
        g.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
        g.SetTextRenderingHint(Gdiplus::TextRenderingHintAntiAliasGridFit);

        drawSoftShadow(g, static_cast<Gdiplus::REAL>(pad), static_cast<Gdiplus::REAL>(pad), static_cast<Gdiplus::REAL>(pillW), static_cast<Gdiplus::REAL>(pillH), pillH * 0.5f, 235, sc);
        Gdiplus::GraphicsPath bp;
        addRoundRect(bp, static_cast<Gdiplus::REAL>(pad), static_cast<Gdiplus::REAL>(pad), static_cast<Gdiplus::REAL>(pillW), static_cast<Gdiplus::REAL>(pillH), pillH * 0.5f);
        Gdiplus::LinearGradientBrush bg(
            Gdiplus::PointF(0, static_cast<Gdiplus::REAL>(pad)),
            Gdiplus::PointF(0, static_cast<Gdiplus::REAL>(pad + pillH)),
            Gdiplus::Color(240, 28, 31, 42),
            Gdiplus::Color(240, 17, 19, 27)
        );
        g.FillPath(&bg, &bp);
        Gdiplus::Pen border(isRequestMode ? Gdiplus::Color(215, 240, 178, 50) : Gdiplus::Color(180, 45, 210, 118), 1.3f * sc);
        g.DrawPath(&border, &bp);

        float pulse = 0.65f + 0.35f * std::sin(eqPhase_);
        Gdiplus::REAL dotX = pad + 11.0f * sc;
        Gdiplus::REAL dotY = pad + pillH * 0.5f - 4.5f * sc;
        Gdiplus::SolidBrush dotBr(isRequestMode
            ? Gdiplus::Color(static_cast<BYTE>(255 * pulse), 240, 178, 50)
            : Gdiplus::Color(static_cast<BYTE>(255 * pulse), 45, 210, 118));
        g.FillEllipse(&dotBr, dotX, dotY, 9.0f * sc, 9.0f * sc);

        Gdiplus::SolidBrush txtBr(Gdiplus::Color(255, 244, 247, 252));
        Gdiplus::StringFormat tsf;
        tsf.SetLineAlignment(Gdiplus::StringAlignmentCenter);
        tsf.SetTrimming(Gdiplus::StringTrimmingEllipsisCharacter);
        tsf.SetFormatFlags(Gdiplus::StringFormatFlagsNoWrap);
        Gdiplus::REAL tx = dotX + 14.0f * sc;
        g.DrawString(lineText.c_str(), -1, &fontMain, Gdiplus::RectF(tx, static_cast<Gdiplus::REAL>(pad), textW, static_cast<Gdiplus::REAL>(pillH)), &tsf, &txtBr);

        int bx = static_cast<int>(std::lround(tx + textW + 6 * sc));
        int by = pad + static_cast<int>(std::lround(5 * sc));
        int bh = pillH - static_cast<int>(std::lround(10 * sc));

        auto drawPillBtn = [&](int bw, Gdiplus::Color fillCol, const wchar_t* lbl, const std::string& act, const std::string& gd) {
            Gdiplus::GraphicsPath p;
            addRoundRect(p, static_cast<Gdiplus::REAL>(bx), static_cast<Gdiplus::REAL>(by), static_cast<Gdiplus::REAL>(bw), static_cast<Gdiplus::REAL>(bh), bh * 0.5f);
            Gdiplus::SolidBrush fb(fillCol);
            g.FillPath(&fb, &p);
            Gdiplus::StringFormat bsf;
            bsf.SetAlignment(Gdiplus::StringAlignmentCenter);
            bsf.SetLineAlignment(Gdiplus::StringAlignmentCenter);
            Gdiplus::SolidBrush wt(Gdiplus::Color(255, 255, 255, 255));
            g.DrawString(lbl, -1, &fontBtn, Gdiplus::RectF(static_cast<Gdiplus::REAL>(bx), static_cast<Gdiplus::REAL>(by), static_cast<Gdiplus::REAL>(bw), static_cast<Gdiplus::REAL>(bh)), &bsf, &wt);
            hits.push_back({ RECT{bx, by, bx + bw, by + bh}, act, gd });
            bx += bw + gap;
        };

        if (isRequestMode) {
            drawPillBtn(btnAcceptW, Gdiplus::Color(245, 35, 165, 90), L"\u2713 \u041f\u0440\u0438\u043d\u044f\u0442\u044c", "grant", reqGuid);
            drawPillBtn(btnDenyW, Gdiplus::Color(235, 78, 84, 98), L"\u2715 \u041e\u0442\u043a\u043b\u043e\u043d.", "deny", reqGuid);
        }
        if (btnStopW > 0) {
            drawPillBtn(btnStopW, Gdiplus::Color(245, 218, 55, 60), L"\u25a0 \u0421\u0442\u043e\u043f", "revoke_all", "");
        }
    }

    {
        std::lock_guard<std::mutex> hlk(hitMtx_);
        ctrlHits_ = std::move(hits);
    }

    RECT wa{};
    MONITORINFO mi{};
    mi.cbSize = sizeof(mi);
    if (GetMonitorInfoW(MonitorFromPoint(POINT{0, 0}, MONITOR_DEFAULTTOPRIMARY), &mi)) wa = mi.rcWork;
    else SystemParametersInfoW(SPI_GETWORKAREA, 0, &wa, 0);

    int dstX = wa.left + ((wa.right - wa.left) - canvasW) / 2;
    int dstY = wa.top + static_cast<int>(std::lround(10 * sc));

    POINT dstPt{dstX, dstY};
    SIZE wndSz{canvasW, canvasH};
    POINT srcPt{0, 0};
    BLENDFUNCTION blend{};
    blend.BlendOp = AC_SRC_OVER;
    blend.SourceConstantAlpha = 255;
    blend.AlphaFormat = AC_SRC_ALPHA;

    UpdateLayeredWindow(hwnd, screenDC, &dstPt, &wndSz, ctrlMemDc_, &srcPt, 0, &blend, ULW_ALPHA);
    if (!IsWindowVisible(hwnd)) {
        ShowWindow(hwnd, SW_SHOWNOACTIVATE);
    }
    SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);

    if (oldBmp) SelectObject(ctrlMemDc_, oldBmp);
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
        case WM_TIMER: {
            if (self && wParam == TIMER_OVERLAY_ANIM) {
                self->eqPhase_ += 0.25f;
                self->renderLayered();
                self->renderCtrlLayered();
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

LRESULT CALLBACK OverlayManager::ctrlWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    auto* self = reinterpret_cast<OverlayManager*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
    switch (msg) {
        case WM_NCCREATE: {
            auto* cs = reinterpret_cast<CREATESTRUCTW*>(lParam);
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(cs->lpCreateParams));
            return TRUE;
        }
        case WM_NCHITTEST: {
            if (self) {
                POINT pt{GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam)};
                ScreenToClient(hwnd, &pt);
                std::lock_guard<std::mutex> hlk(self->hitMtx_);
                for (const auto& hr : self->ctrlHits_) {
                    if (PtInRect(&hr.rc, pt)) return HTCLIENT;
                }
            }
            return HTTRANSPARENT;
        }
        case WM_MOUSEACTIVATE:
            return MA_NOACTIVATE;
        case WM_LBUTTONUP: {
            if (self) {
                POINT pt{GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam)};
                std::string act, guid;
                {
                    std::lock_guard<std::mutex> hlk(self->hitMtx_);
                    for (const auto& hr : self->ctrlHits_) {
                        if (PtInRect(&hr.rc, pt)) {
                            act = hr.action;
                            guid = hr.guid;
                            break;
                        }
                    }
                }
                if (!act.empty()) {
                    std::function<void(const std::string&, const std::string&)> cb;
                    {
                        std::lock_guard<std::mutex> clk(self->cbMtx_);
                        cb = self->actionCb_;
                    }
                    if (cb) cb(act, guid);
                }
            }
            return 0;
        }
        case WM_TC_CTRL_REDRAW: {
            if (self) self->renderCtrlLayered();
            return 0;
        }
    }
    return DefWindowProcW(hwnd, msg, wParam, lParam);
}

void OverlayManager::threadLoop() {
    Gdiplus::GdiplusStartupInput gpIn;
    ULONG_PTR gpToken = 0;
    Gdiplus::GdiplusStartup(&gpToken, &gpIn, nullptr);

    HINSTANCE inst = GetModuleHandleW(nullptr);
    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = &OverlayManager::wndProc;
    wc.hInstance = inst;
    wc.lpszClassName = L"KimerraOverlayWnd";
    RegisterClassExW(&wc);

    WNDCLASSEXW cwc{};
    cwc.cbSize = sizeof(cwc);
    cwc.lpfnWndProc = &OverlayManager::ctrlWndProc;
    cwc.hInstance = inst;
    cwc.hCursor = LoadCursorW(nullptr, IDC_HAND);
    cwc.lpszClassName = L"KimerraOverlayCtrlWnd";
    RegisterClassExW(&cwc);

    HWND hwnd = CreateWindowExW(
        WS_EX_TOPMOST | WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
        wc.lpszClassName,
        L"Kimerra Overlay",
        WS_POPUP,
        20, 20, 240, 80,
        nullptr, nullptr, inst, this
    );
    hwnd_.store(hwnd);

    HWND ctrlHwnd = CreateWindowExW(
        WS_EX_TOPMOST | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
        cwc.lpszClassName,
        L"Kimerra Interactive Control",
        WS_POPUP,
        20, 10, 320, 48,
        nullptr, nullptr, inst, this
    );
    if (ctrlHwnd) {
        SetWindowDisplayAffinity(ctrlHwnd, WDA_EXCLUDEFROMCAPTURE);
    }
    ctrlHwnd_.store(ctrlHwnd);
    threadId_.store(GetCurrentThreadId());

    MSG msg{};
    while (running_.load() && GetMessageW(&msg, nullptr, 0, 0) > 0) {
        if (msg.message == WM_TC_OVERLAY_REDRAW) {
            renderLayered();
        } else if (msg.message == WM_TC_CTRL_REDRAW) {
            renderCtrlLayered();
            bool needTimer = false;
            {
                std::lock_guard<std::mutex> lk(mtx_);
                needTimer = !remoteControllers_.empty() || !remoteRequests_.empty();
            }
            if (needTimer) updateAnimTimer(true);
        } else {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }

    updateAnimTimer(false);
    releaseSurfaceCache();
    if (ctrlHwnd) {
        DestroyWindow(ctrlHwnd);
        ctrlHwnd_.store(nullptr);
    }
    if (hwnd) {
        DestroyWindow(hwnd);
        hwnd_.store(nullptr);
    }
    UnregisterClassW(cwc.lpszClassName, inst);
    UnregisterClassW(wc.lpszClassName, inst);
    threadId_.store(0);
    if (gpToken) Gdiplus::GdiplusShutdown(gpToken);
}

} // namespace tc
