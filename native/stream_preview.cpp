#include "stream_preview.h"
#include "json_util.h"
#include <algorithm>
#include <vector>

namespace tc {

static constexpr UINT WM_TC_PREVIEW_UPDATE = WM_APP + 31;
static constexpr UINT_PTR TIMER_FOLLOW_ID = 1;

StreamPreviewManager::~StreamPreviewManager() {
    stop();
}

void StreamPreviewManager::start() {
    if (running_.load()) return;
    running_.store(true);
    worker_ = std::thread(&StreamPreviewManager::threadLoop, this);
}

void StreamPreviewManager::stop() {
    if (!running_.exchange(false)) return;
    DWORD tid = threadId_.load();
    if (tid != 0) {
        PostThreadMessageW(tid, WM_QUIT, 0, 0);
    }
    if (worker_.joinable()) worker_.join();
}

struct WinListCtx {
    DWORD selfPid;
    DWORD excludePid;
    HWND mainHwnd;
    std::string out;
    int count = 0;
};

static BOOL CALLBACK enumPreviewWindowsProc(HWND hwnd, LPARAM lp) {
    auto* ctx = reinterpret_cast<WinListCtx*>(lp);
    if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) return TRUE;
    if (hwnd == ctx->mainHwnd) return TRUE;
    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    if (pid == ctx->selfPid || (ctx->excludePid && pid == ctx->excludePid)) return TRUE;

    LONG_PTR ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
    if (ex & WS_EX_TOOLWINDOW) return TRUE;

    DWORD cloaked = 0;
    if (SUCCEEDED(DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &cloaked, sizeof(cloaked))) && cloaked != 0) {
        return TRUE;
    }

    int len = GetWindowTextLengthW(hwnd);
    if (len <= 0) return TRUE;
    std::wstring wtitle(static_cast<size_t>(len) + 1, L'\0');
    GetWindowTextW(hwnd, &wtitle[0], len + 1);
    wtitle.resize(wcslen(wtitle.c_str()));
    if (wtitle.empty()) return TRUE;

    RECT rc{};
    GetWindowRect(hwnd, &rc);
    int w = rc.right - rc.left;
    int h = rc.bottom - rc.top;
    if (w < 160 || h < 120) return TRUE;

    if (ctx->count > 0) ctx->out.push_back(',');
    ctx->count++;
    unsigned long long hv = reinterpret_cast<unsigned long long>(hwnd);
    ctx->out += "{\"hwnd\":" + jsonEscape(std::to_string(hv)) +
                ",\"title\":" + jsonEscape(wideToUtf8(wtitle)) +
                ",\"w\":" + std::to_string(w) +
                ",\"h\":" + std::to_string(h) + "}";
    return ctx->count < 24;
}

std::string StreamPreviewManager::listCapturableWindowsJson(DWORD excludePid, HWND mainHwnd) {
    WinListCtx ctx;
    ctx.selfPid = GetCurrentProcessId();
    ctx.excludePid = excludePid;
    ctx.mainHwnd = mainHwnd;
    ctx.out = "{\"ok\":true,\"windows\":[";
    EnumWindows(&enumPreviewWindowsProc, reinterpret_cast<LPARAM>(&ctx));
    ctx.out += "]}";
    return ctx.out;
}

std::string StreamPreviewManager::setPreviewFromJson(const std::string& json, HWND mainHwnd) {
    bool en = false;
    {
        std::lock_guard<std::mutex> lk(mtx_);
        enabled_ = extractJsonBool(json, "enabled", false);
        en = enabled_;
        parentHwnd_ = mainHwnd;
        std::string hStr = extractJsonString(json, "hwnd");
        if (!hStr.empty()) {
            unsigned long long hv = 0;
            try { hv = std::stoull(hStr); } catch (...) {}
            sourceHwnd_ = reinterpret_cast<HWND>(hv);
        } else if (!enabled_) {
            sourceHwnd_ = nullptr;
        }
        x_ = extractJsonInt(json, "x", x_);
        y_ = extractJsonInt(json, "y", y_);
        w_ = (std::max)(120, (std::min)(640, extractJsonInt(json, "w", w_)));
        h_ = (std::max)(80, (std::min)(420, extractJsonInt(json, "h", h_)));
    }
    HWND ph = previewHwnd_.load();
    if (ph) {
        SendMessageW(ph, WM_TC_PREVIEW_UPDATE, 0, 0);
    }
    return std::string("{\"ok\":true,\"enabled\":") + (en ? "true" : "false") +
           ",\"thumbnailRegistered\":" + (thumbnailActive_.load() ? "true" : "false") + "}";
}

void StreamPreviewManager::applyUpdate() {
    HWND ph = previewHwnd_.load();
    if (!ph || !IsWindow(ph)) return;

    bool en = false;
    HWND parent = nullptr;
    HWND src = nullptr;
    int x = 0, y = 0, w = 280, h = 164;
    {
        std::lock_guard<std::mutex> lk(mtx_);
        en = enabled_;
        parent = parentHwnd_;
        src = sourceHwnd_;
        x = x_;
        y = y_;
        w = w_;
        h = h_;
    }

    if (!en || !parent || !IsWindow(parent) || !src || !IsWindow(src) || src == ph || src == parent) {
        if (thumb_) {
            DwmUnregisterThumbnail(thumb_);
            thumb_ = nullptr;
            registeredSource_ = nullptr;
        }
        thumbnailActive_.store(false);
        lastScrW_ = 0;
        if (IsWindowVisible(ph)) ShowWindow(ph, SW_HIDE);
        return;
    }

    if (reinterpret_cast<HWND>(GetWindowLongPtrW(ph, GWLP_HWNDPARENT)) != parent) {
        SetWindowLongPtrW(ph, GWLP_HWNDPARENT, reinterpret_cast<LONG_PTR>(parent));
    }

    if (!IsWindowVisible(parent) || IsIconic(parent)) {
        if (IsWindowVisible(ph)) ShowWindow(ph, SW_HIDE);
        return;
    }

    // DwmRegisterThumbnail strictly requires a top-level (WS_POPUP) destination HWND!
    if (!thumb_ || registeredSource_ != src) {
        if (thumb_) {
            DwmUnregisterThumbnail(thumb_);
            thumb_ = nullptr;
        }
        if (FAILED(DwmRegisterThumbnail(ph, src, &thumb_)) || !thumb_) {
            registeredSource_ = nullptr;
            thumbnailActive_.store(false);
            if (IsWindowVisible(ph)) ShowWindow(ph, SW_HIDE);
            return;
        }
        registeredSource_ = src;
    }
    thumbnailActive_.store(true);

    POINT scrPt{x, y};
    ClientToScreen(parent, &scrPt);
    bool geomChanged = (scrPt.x != lastScrX_ || scrPt.y != lastScrY_ || w != lastScrW_ || h != lastScrH_);
    if (geomChanged || !IsWindowVisible(ph)) {
        SetWindowPos(ph, HWND_TOP, scrPt.x, scrPt.y, w, h, SWP_NOACTIVATE | SWP_SHOWWINDOW);
        lastScrX_ = scrPt.x;
        lastScrY_ = scrPt.y;
        lastScrW_ = w;
        lastScrH_ = h;
    }

    SIZE srcSz{};
    RECT dstRc{3, 3, w - 3, h - 3};
    if (SUCCEEDED(DwmQueryThumbnailSourceSize(thumb_, &srcSz)) && srcSz.cx > 0 && srcSz.cy > 0) {
        int innerW = (std::max)(10, w - 6);
        int innerH = (std::max)(10, h - 6);
        double scale = (std::min)(static_cast<double>(innerW) / srcSz.cx, static_cast<double>(innerH) / srcSz.cy);
        int dw = (std::max)(10, static_cast<int>(srcSz.cx * scale));
        int dh = (std::max)(10, static_cast<int>(srcSz.cy * scale));
        dstRc.left = 3 + (innerW - dw) / 2;
        dstRc.top = 3 + (innerH - dh) / 2;
        dstRc.right = dstRc.left + dw;
        dstRc.bottom = dstRc.top + dh;
    }

    DWM_THUMBNAIL_PROPERTIES props{};
    props.dwFlags = DWM_TNP_RECTDESTINATION | DWM_TNP_VISIBLE | DWM_TNP_OPACITY | DWM_TNP_SOURCECLIENTAREAONLY;
    props.rcDestination = dstRc;
    props.fVisible = TRUE;
    props.opacity = 255;
    props.fSourceClientAreaOnly = TRUE;
    DwmUpdateThumbnailProperties(thumb_, &props);
    if (geomChanged) InvalidateRect(ph, nullptr, TRUE);
}

LRESULT CALLBACK StreamPreviewManager::wndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    auto* self = reinterpret_cast<StreamPreviewManager*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
    switch (msg) {
        case WM_NCCREATE: {
            auto* cs = reinterpret_cast<CREATESTRUCTW*>(lParam);
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(cs->lpCreateParams));
            return TRUE;
        }
        case WM_PAINT: {
            PAINTSTRUCT ps{};
            HDC dc = BeginPaint(hwnd, &ps);
            RECT rc{};
            GetClientRect(hwnd, &rc);
            HBRUSH bg = CreateSolidBrush(RGB(17, 18, 22));
            FillRect(dc, &rc, bg);
            DeleteObject(bg);
            HBRUSH br = CreateSolidBrush(RGB(218, 55, 60));
            FrameRect(dc, &rc, br);
            DeleteObject(br);
            EndPaint(hwnd, &ps);
            return 0;
        }
        case WM_TIMER: {
            if (self && wParam == TIMER_FOLLOW_ID && self->thumbnailActive_.load()) {
                self->applyUpdate();
            }
            return 0;
        }
        case WM_TC_PREVIEW_UPDATE: {
            if (self) self->applyUpdate();
            return 0;
        }
    }
    return DefWindowProcW(hwnd, msg, wParam, lParam);
}

void StreamPreviewManager::threadLoop() {
    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = &StreamPreviewManager::wndProc;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.lpszClassName = L"TeleCordStreamPreviewWnd";
    RegisterClassExW(&wc);

    HWND hwnd = CreateWindowExW(
        WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
        wc.lpszClassName,
        L"TeleCord Stream Preview",
        WS_POPUP | WS_CLIPSIBLINGS,
        0, 0, 280, 164,
        nullptr, nullptr, wc.hInstance, this
    );

    previewHwnd_.store(hwnd);
    threadId_.store(GetCurrentThreadId());
    SetTimer(hwnd, TIMER_FOLLOW_ID, 50, nullptr);

    MSG msg{};
    while (running_.load() && GetMessageW(&msg, nullptr, 0, 0) > 0) {
        if (msg.message == WM_TC_PREVIEW_UPDATE) {
            applyUpdate();
        } else {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }

    KillTimer(hwnd, TIMER_FOLLOW_ID);
    if (thumb_) {
        DwmUnregisterThumbnail(thumb_);
        thumb_ = nullptr;
    }
    thumbnailActive_.store(false);
    if (hwnd && IsWindow(hwnd)) DestroyWindow(hwnd);
    previewHwnd_.store(nullptr);
}

} // namespace tc
