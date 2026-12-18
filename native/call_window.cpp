#include "call_window.h"
#include "json_util.h"
#include <dwmapi.h>
#include <objbase.h>
#include <oleauto.h>
#include <shellapi.h>
#include <UIAutomation.h>
#include <algorithm>
#include <cwctype>
#include <vector>

namespace tc {

CallWindowManager* CallWindowManager::sInstance_ = nullptr;

static std::wstring toLowerW(std::wstring s) {
    if (!s.empty()) {
        CharLowerBuffW(&s[0], static_cast<DWORD>(s.size()));
    }
    return s;
}

static bool endsWithW(const std::wstring& s, const std::wstring& suffix) {
    if (s.size() < suffix.size()) return false;
    return s.compare(s.size() - suffix.size(), suffix.size(), suffix) == 0;
}

static bool containsAny(const std::wstring& hayLower, const std::vector<std::wstring>& needles) {
    for (const auto& n : needles) {
        if (hayLower.find(n) != std::wstring::npos) return true;
    }
    return false;
}

struct EnumCtx {
    DWORD pid;
    std::vector<HWND> hwnds;
};

static BOOL CALLBACK enumAllPidWindowsProc(HWND hwnd, LPARAM lp) {
    auto* ctx = reinterpret_cast<EnumCtx*>(lp);
    DWORD wpid = 0;
    GetWindowThreadProcessId(hwnd, &wpid);
    if (wpid == ctx->pid) {
        ctx->hwnds.push_back(hwnd);
    }
    return TRUE;
}

static std::wstring getWinClassW(HWND h) {
    wchar_t buf[128]{};
    GetClassNameW(h, buf, 127);
    return buf;
}

static std::wstring getWinTextW(HWND h) {
    wchar_t buf[256]{};
    GetWindowTextW(h, buf, 255);
    return buf;
}

CallWindowManager::~CallWindowManager() {
    stop();
}

void CallWindowManager::start(DWORD telemostPid, HICON appIconBig, HICON appIconSmall, std::function<void()> onQuitRequest) {
    if (running_.load()) return;
    targetPid_ = telemostPid;
    appIconBig_ = appIconBig;
    appIconSmall_ = appIconSmall ? appIconSmall : appIconBig;
    onQuitRequest_ = std::move(onQuitRequest);
    startTick_ = GetTickCount();
    running_.store(true);
    worker_ = std::thread(&CallWindowManager::workerLoop, this);
}

void CallWindowManager::stop() {
    if (!running_.exchange(false)) return;
    reqCv_.notify_all();
    if (worker_.joinable()) worker_.join();
    removeAllTrayIcons();
}

void CallWindowManager::setDockConfig(const DockConfig& cfg) {
    {
        std::lock_guard<std::mutex> lk(dockMtx_);
        dockCfg_ = cfg;
    }
    dockDirty_.store(true);
    {
        std::lock_guard<std::mutex> rlk(reqMtx_);
    }
    reqCv_.notify_all();
}

std::string CallWindowManager::performAction(const std::string& action) {
    std::unique_lock<std::mutex> lk(reqMtx_);
    pendingAction_ = action;
    actionPending_ = true;
    actionDone_ = false;
    reqCv_.notify_all();
    reqCv_.wait_for(lk, std::chrono::milliseconds(3000), [&] { return actionDone_ || !running_.load(); });
    return actionResult_.empty() ? R"({"ok":false,"error":"timeout"})" : actionResult_;
}

std::string CallWindowManager::dumpUiaControls() {
    std::unique_lock<std::mutex> lk(reqMtx_);
    dumpPending_ = true;
    actionDone_ = false;
    reqCv_.notify_all();
    reqCv_.wait_for(lk, std::chrono::milliseconds(2500), [&] { return actionDone_ || !running_.load(); });
    return actionResult_.empty() ? R"({"ok":false,"controls":[]})" : actionResult_;
}

CallStatus CallWindowManager::getStatus() {
    HWND ch = callHwnd_.load();
    HWND mh = mainHwnd_.load();
    const bool callAlive = (ch != nullptr && IsWindow(ch));
    if (!callAlive) {
        isScreenSharing_.store(false);
        screencastKnown_.store(false);
        hasCallChildDialog_.store(false);
        micToggleOn_.store(-1);
        camToggleOn_.store(-1);
        participantsBadge_.store(0);
        std::lock_guard<std::mutex> lk(statusMtx_);
        cachedCallTitle_.clear();
    }

    CallStatus st;
    st.mainWindowFound = (mh != nullptr && IsWindow(mh));
    st.callWindowOpen = callAlive;
    st.docked = currentlyDocked_.load();
    st.isScreenSharing = isScreenSharing_.load();
    st.screencastKnown = screencastKnown_.load();
    st.hasCallChildDialog = hasCallChildDialog_.load();
    st.micToggleOn = micToggleOn_.load();
    st.camToggleOn = camToggleOn_.load();
    st.participantsBadge = participantsBadge_.load();
    st.trayMode = trayPatched_.load() ? "qt" : (ownTrayAdded_.load() ? "kimerra" : "none");
    if (callAlive) {
        std::lock_guard<std::mutex> lk(statusMtx_);
        st.callTitle = cachedCallTitle_;
    }
    return st;
}

void CallWindowManager::toggleMainWindowVisibility() {
    HWND mh = mainHwnd_.load();
    if (!mh || !IsWindow(mh)) return;
    if (IsWindowVisible(mh) && !IsIconic(mh) && GetForegroundWindow() == mh) {
        ShowWindow(mh, SW_MINIMIZE);
    } else {
        ShowWindow(mh, SW_RESTORE);
        SetForegroundWindow(mh);
    }
}

void CallWindowManager::setAuthReady(bool ready) {
    bool prev = authReady_.exchange(ready);
    if (ready && !prev) {
        HWND mh = mainHwnd_.load();
        if (mh && IsWindow(mh)) {
            if (appIconBig_) SendMessageW(mh, WM_SETICON, ICON_BIG, reinterpret_cast<LPARAM>(appIconBig_));
            if (appIconSmall_) SendMessageW(mh, WM_SETICON, ICON_SMALL, reinterpret_cast<LPARAM>(appIconSmall_));
            SetWindowTextW(mh, L"Kimerra \u2014 \u042f\u043d\u0434\u0435\u043a\u0441 \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442");
        }
    }
}

bool CallWindowManager::setMainFullscreen(bool enabled) {
    std::lock_guard<std::mutex> lk(fsMtx_);
    HWND mh = mainHwnd_.load();
    if (!mh || !IsWindow(mh)) {
        if (!enabled) {
            mainFullscreen_.store(false);
            mainFsSaved_ = false;
        }
        return false;
    }
    if (enabled) {
        if (!mainFullscreen_.load()) {
            savedMainPlacement_.length = sizeof(WINDOWPLACEMENT);
            GetWindowPlacement(mh, &savedMainPlacement_);
            savedMainStyle_ = GetWindowLongPtrW(mh, GWL_STYLE);
            savedMainExStyle_ = GetWindowLongPtrW(mh, GWL_EXSTYLE);
            mainFsSaved_ = true;
        }
        HMONITOR mon = MonitorFromWindow(mh, MONITOR_DEFAULTTONEAREST);
        MONITORINFO mi{};
        mi.cbSize = sizeof(mi);
        if (!GetMonitorInfoW(mon, &mi)) return false;
        LONG_PTR newStyle = savedMainStyle_ & ~static_cast<LONG_PTR>(WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU);
        LONG_PTR newExStyle = savedMainExStyle_ & ~static_cast<LONG_PTR>(WS_EX_DLGMODALFRAME | WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_STATICEDGE);
        SetWindowLongPtrW(mh, GWL_STYLE, newStyle);
        SetWindowLongPtrW(mh, GWL_EXSTYLE, newExStyle);
        SetWindowPos(
            mh,
            HWND_TOP,
            mi.rcMonitor.left,
            mi.rcMonitor.top,
            mi.rcMonitor.right - mi.rcMonitor.left,
            mi.rcMonitor.bottom - mi.rcMonitor.top,
            SWP_NOOWNERZORDER | SWP_FRAMECHANGED | SWP_SHOWWINDOW
        );
        mainFullscreen_.store(true);
        return true;
    } else {
        if (mainFullscreen_.load() && mainFsSaved_) {
            SetWindowLongPtrW(mh, GWL_STYLE, savedMainStyle_);
            SetWindowLongPtrW(mh, GWL_EXSTYLE, savedMainExStyle_);
            SetWindowPlacement(mh, &savedMainPlacement_);
            SetWindowPos(
                mh,
                nullptr,
                0, 0, 0, 0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED
            );
        }
        mainFullscreen_.store(false);
        mainFsSaved_ = false;
        clampMainWindowToWorkArea(mh, true);
        return true;
    }
}

void CallWindowManager::setClassicMode(bool classic) {
    classicMode_.store(classic);
}

void CallWindowManager::removeAllTrayIcons() {
    // Thread-safe: NEVER call DestroyWindow(ownTrayHwnd_) across threads; only NIM_DELETE & WM_CLOSE
    HWND oth = ownTrayHwnd_.load();
    if (oth && IsWindow(oth)) {
        NOTIFYICONDATAW nid{};
        nid.cbSize = sizeof(nid);
        nid.hWnd = oth;
        nid.uID = 1;
        Shell_NotifyIconW(NIM_DELETE, &nid);
        ownTrayAdded_.store(false);
        PostMessageW(oth, WM_CLOSE, 0, 0);
    }
    HWND th = trayHwnd_.load();
    if (th && IsWindow(th)) {
        for (UINT uid : { 0u, 1u, 2u, 3u }) {
            NOTIFYICONDATAW nid{};
            nid.cbSize = sizeof(nid);
            nid.hWnd = th;
            nid.uID = uid;
            Shell_NotifyIconW(NIM_DELETE, &nid);
        }
    }
    if (targetPid_ != 0) {
        EnumCtx tctx{targetPid_, {}};
        EnumWindows(enumAllPidWindowsProc, reinterpret_cast<LPARAM>(&tctx));
        for (HWND h : tctx.hwnds) {
            std::wstring clsL = toLowerW(getWinClassW(h));
            std::wstring ttlL = toLowerW(getWinTextW(h));
            if (clsL.find(L"tray") != std::wstring::npos || ttlL.find(L"tray") != std::wstring::npos) {
                for (UINT uid : { 0u, 1u, 2u }) {
                    NOTIFYICONDATAW nid{};
                    nid.cbSize = sizeof(nid);
                    nid.hWnd = h;
                    nid.uID = uid;
                    Shell_NotifyIconW(NIM_DELETE, &nid);
                }
                if (h != mainHwnd_.load() && h != callHwnd_.load()) {
                    PostMessageW(h, WM_CLOSE, 0, 0);
                }
            }
        }
    }
    trayPatched_.store(false);
}

void CallWindowManager::applyDwmFrameStyle(HWND mh) {
    if (!mh || !IsWindow(mh)) return;
    if (mh == dwmStyledHwnd_ || mh == dwmStyledCallHwnd_) return;
    if (mh == callHwnd_.load()) dwmStyledCallHwnd_ = mh;
    else dwmStyledHwnd_ = mh;
    BOOL dark = TRUE;
    if (FAILED(DwmSetWindowAttribute(mh, 20 /*DWMWA_USE_IMMERSIVE_DARK_MODE*/, &dark, sizeof(dark)))) {
        DwmSetWindowAttribute(mh, 19 /*DWMWA_USE_IMMERSIVE_DARK_MODE_BEFORE_20H1*/, &dark, sizeof(dark));
    }
    DWORD corner = 0; // DWMWCP_DEFAULT (native rounded on Win11, harmlessly ignored on Win10)
    DwmSetWindowAttribute(mh, 33 /*DWMWA_WINDOW_CORNER_PREFERENCE*/, &corner, sizeof(corner));
}

void CallWindowManager::clampMainWindowToWorkArea(HWND mh, bool forceClamp) {
    if (!mh || !IsWindow(mh) || IsIconic(mh) || IsZoomed(mh) || mainFullscreen_.load()) return;
    if (!forceClamp && ((GetAsyncKeyState(VK_LBUTTON) & 0x8000) != 0)) return;
    HMONITOR mon = MonitorFromWindow(mh, MONITOR_DEFAULTTONEAREST);
    MONITORINFO mi{};
    mi.cbSize = sizeof(mi);
    if (!GetMonitorInfoW(mon, &mi)) {
        SystemParametersInfoW(SPI_GETWORKAREA, 0, &mi.rcWork, 0);
    }
    const RECT& wa = mi.rcWork;
    int waW = static_cast<int>(wa.right - wa.left);
    int waH = static_cast<int>(wa.bottom - wa.top);
    if (waW < 320 || waH < 240) return;

    RECT cur{}, vis{};
    if (!GetWindowRect(mh, &cur)) return;
    if (FAILED(DwmGetWindowAttribute(mh, DWMWA_EXTENDED_FRAME_BOUNDS, &vis, sizeof(vis)))) {
        vis = cur;
    }
    int padLeft = vis.left - cur.left;
    int padTop = vis.top - cur.top;
    int padRight = cur.right - vis.right;
    int padBottom = cur.bottom - vis.bottom;
    int visW = static_cast<int>(vis.right - vis.left);
    int visH = static_cast<int>(vis.bottom - vis.top);
    if (visW <= 0 || visH <= 0) {
        vis = cur;
        padLeft = padTop = padRight = padBottom = 0;
        visW = static_cast<int>(cur.right - cur.left);
        visH = static_cast<int>(cur.bottom - cur.top);
    }

    bool oversized = (visW > waW) || (visH > waH);
    bool topClipped = (vis.top < wa.top - 2) || (vis.top > wa.bottom - 60);
    bool leftClipped = (vis.right < wa.left + 140) || (vis.left > wa.right - 140);
    bool rightClipped = (vis.right > wa.right + 8 && visW >= waW - 24);
    bool bottomClipped = (vis.bottom > wa.bottom + 8 && visH >= waH - 24);
    if (!forceClamp && !oversized && !topClipped && !leftClipped && !rightClipped && !bottomClipped) {
        return;
    }

    int targetVisW = (std::min)(visW, waW);
    int targetVisH = (std::min)(visH, waH);
    int vx = static_cast<int>(vis.left);
    int vy = static_cast<int>(vis.top);
    if (vx + targetVisW > wa.right) vx = wa.right - targetVisW;
    if (vx < wa.left) vx = wa.left;
    if (vy + targetVisH > wa.bottom) vy = wa.bottom - targetVisH;
    if (vy < wa.top) vy = wa.top;
    SetWindowPos(mh, nullptr, vx - padLeft, vy - padTop,
                 targetVisW + padLeft + padRight, targetVisH + padTop + padBottom,
                 SWP_NOZORDER | SWP_NOACTIVATE);
}

void CallWindowManager::restoreAndPause() {
    setMainFullscreen(false);
    if (!running_.load()) {
        paused_.store(true);
        return;
    }
    std::unique_lock<std::mutex> lk(reqMtx_);
    paused_.store(true);
    pausePending_ = true;
    actionDone_ = false;
    reqCv_.notify_all();
    reqCv_.wait_for(lk, std::chrono::milliseconds(400), [&] { return actionDone_ || !running_.load(); });
}

bool CallWindowManager::hasVisibleOwnedChildDialog(HWND owner) {
    if (!owner || !IsWindow(owner)) return false;
    EnumCtx ctx{targetPid_, {}};
    EnumWindows(enumAllPidWindowsProc, reinterpret_cast<LPARAM>(&ctx));
    for (HWND h : ctx.hwnds) {
        if (h == owner || !IsWindowVisible(h)) continue;
        if (GetWindow(h, GW_OWNER) == owner) {
            RECT rc{};
            GetWindowRect(h, &rc);
            if ((rc.right - rc.left) >= 60 && (rc.bottom - rc.top) >= 60) {
                return true;
            }
        }
    }
    return false;
}

struct OwnerCheckCtx {
    HWND owner;
    bool found = false;
};

static BOOL CALLBACK enumAnyVisibleOwnedProc(HWND hwnd, LPARAM lp) {
    auto* ctx = reinterpret_cast<OwnerCheckCtx*>(lp);
    if (!hwnd || hwnd == ctx->owner || !IsWindowVisible(hwnd)) return TRUE;
    if (GetWindow(hwnd, GW_OWNER) == ctx->owner) {
        RECT rc{};
        if (GetWindowRect(hwnd, &rc) && (rc.right - rc.left) >= 40 && (rc.bottom - rc.top) >= 40) {
            ctx->found = true;
            return FALSE;
        }
    }
    return TRUE;
}

bool CallWindowManager::hasAnyVisibleOwnedWindow(HWND owner) {
    if (!owner || !IsWindow(owner)) return false;
    OwnerCheckCtx ctx{owner, false};
    EnumWindows(enumAnyVisibleOwnedProc, reinterpret_cast<LPARAM>(&ctx));
    return ctx.found;
}

bool CallWindowManager::isRealCallWindow(HWND h, HWND mh, HWND currentCh) {
    if (!h || h == mh || !IsWindow(h)) return false;
    std::wstring cls = getWinClassW(h);
    std::wstring clsLower = toLowerW(cls);
    if (clsLower.find(L"qwindow") == std::wstring::npos) return false;
    if (containsAny(clsLower, {L"popup", L"tooltip", L"menu", L"tray", L"ime", L"chrome_"})) return false;

    std::wstring title = getWinTextW(h);
    std::wstring titleLower = toLowerW(title);
    if (titleLower == L"applicationfallbackwindow") return false;
    if (containsAny(titleLower, {
            L"\u0432\u0445\u043e\u0434",          // вход
            L"\u0432\u043e\u0439\u0442\u0438",      // войти
            L"\u0430\u0432\u0442\u043e\u0440\u0438\u0437", // авториз
            L"\u044f\u043d\u0434\u0435\u043a\u0441 id",
            L"yandex id",
            L"passport",
            L"\u0430\u043a\u043a\u0430\u0443\u043d\u0442", // аккаунт
            L"login",
            L"sign in"
        })) {
        return false;
    }

    if (h != currentCh) {
        if (!IsWindowVisible(h)) return false;
        if (GetWindow(h, GW_OWNER) != nullptr || GetParent(h) != nullptr) return false;
        RECT rc{};
        GetWindowRect(h, &rc);
        if ((rc.right - rc.left) < 300 || (rc.bottom - rc.top) < 200) return false;
        if (!containsAny(titleLower, {
                L"\u0437\u0432\u043e\u043d\u043e\u043a",   // звонок
                L"\u0432\u0441\u0442\u0440\u0435\u0447",   // встреч
                L"telemost",
                L"\u0442\u0435\u043b\u0435\u043c\u043e\u0441\u0442" // телемост
            })) {
            return false;
        }
    }
    return true;
}

static bool isProtectedUserDialogTitle(const std::wstring& titleLower) {
    return containsAny(titleLower, {
        L"\u0432\u0445\u043e\u0434", L"\u0432\u043e\u0439\u0442\u0438", L"\u0430\u0432\u0442\u043e\u0440\u0438\u0437",
        L"\u044f\u043d\u0434\u0435\u043a\u0441 id", L"yandex id", L"passport", L"login", L"sign in",
        L"\u044d\u043a\u0440\u0430\u043d", L"screen", L"share", L"\u043f\u043e\u043a\u0430\u0437", L"\u0432\u044b\u0431\u043e\u0440",
        L"\u043d\u0430\u0441\u0442\u0440\u043e\u0439", L"settings", L"\u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440"
    });
}

void CALLBACK CallWindowManager::onWinEvent(HWINEVENTHOOK, DWORD event, HWND hwnd, LONG idObject, LONG, DWORD, DWORD) {
    if (idObject != OBJID_WINDOW || !hwnd) return;
    CallWindowManager* self = sInstance_;
    if (!self || !self->running_.load() || self->paused_.load() || self->appClosing_.load()) return;

    if (self->authReady_.load() && !self->classicMode_.load() &&
        (event == EVENT_OBJECT_CREATE || event == EVENT_OBJECT_SHOW)) {
        HWND mh = self->mainHwnd_.load();
        HWND ch = self->callHwnd_.load();
        HWND th = self->trayHwnd_.load();
        HWND oth = self->ownTrayHwnd_.load();
        if (hwnd != mh && hwnd != ch && hwnd != th && hwnd != oth && IsWindow(hwnd)) {
            std::wstring clsLower = toLowerW(getWinClassW(hwnd));
            if (clsLower != L"#32770" && clsLower.find(L"qwindow") != std::wstring::npos &&
                !containsAny(clsLower, {L"tray", L"ime", L"tooltip"})) {
                if (self->isRealCallWindow(hwnd, mh, ch)) {
                    self->urgentDockDirty_.store(true);
                    self->reqCv_.notify_all();
                    return;
                }
                std::wstring titleLower = toLowerW(getWinTextW(hwnd));
                if (titleLower != L"applicationfallbackwindow" && !isProtectedUserDialogTitle(titleLower)) {
                    RECT rc{};
                    GetWindowRect(hwnd, &rc);
                    int rw = rc.right - rc.left;
                    int rh = rc.bottom - rc.top;
                    const bool isCompact = (rw == 0 && rh == 0) || (rw <= 660 && rh <= 540);
                    const bool isKnownBadTitle = containsAny(titleLower, {
                        L"\u043e\u0446\u0435\u043d",       // оцен
                        L"\u043a\u0430\u0447\u0435\u0441\u0442\u0432", // качеств
                        L"rate", L"feedback",
                        L"\u0432\u044b\u0439\u0442\u0438 \u0438\u0437 \u0432\u0441\u0442\u0440\u0435\u0447",
                        L"\u043f\u043e\u043a\u0438\u043d\u0443\u0442\u044c \u0432\u0441\u0442\u0440\u0435\u0447",
                        L"leave meeting"
                    });
                    const bool inLeaveGrace = (GetTickCount() < self->leaveDismissUntil_.load());
                    if (isKnownBadTitle || (inLeaveGrace && isCompact)) {
                        bool already = false;
                        for (const auto& cp : self->cloakedPopups_) {
                            if (cp.hwnd == hwnd) { already = true; break; }
                        }
                        if (!already) {
                            LONG_PTR origEx = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
                            if ((origEx & WS_EX_TRANSPARENT) == 0) {
                                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, origEx | WS_EX_LAYERED);
                                SetLayeredWindowAttributes(hwnd, 0, 0, LWA_ALPHA);
                                self->cloakedPopups_.push_back({hwnd, origEx, GetTickCount(), isKnownBadTitle});
                            }
                        }
                        self->popupCheckDirty_.store(true);
                        self->reqCv_.notify_all();
                        return;
                    }
                }
            }
        }
    }

    self->winEventDirty_.store(true);
    self->reqCv_.notify_all();
}

void CallWindowManager::refreshWindows() {
    EnumCtx ctx{targetPid_, {}};
    EnumWindows(enumAllPidWindowsProc, reinterpret_cast<LPARAM>(&ctx));

    HWND foundTray = nullptr;
    for (HWND h : ctx.hwnds) {
        std::wstring clsLower = toLowerW(getWinClassW(h));
        std::wstring ttlLower = toLowerW(getWinTextW(h));
        if (clsLower.find(L"trayiconmessagewindow") != std::wstring::npos ||
            ttlLower.find(L"qtrayicon") != std::wstring::npos) {
            foundTray = h;
            break;
        }
    }
    if (foundTray) {
        trayHwnd_.store(foundTray);
        traySeen_ = true;
    }

    HWND mh = mainHwnd_.load();
    if (!mh || !IsWindow(mh)) mh = nullptr;

    HWND ch = callHwnd_.load();
    if (!ch || !IsWindow(ch)) ch = nullptr;

    if (traySeen_ && (!foundTray || !IsWindow(foundTray))) {
        appClosing_.store(true);
        if (ch) restoreCallWindow();
        callHwnd_.store(nullptr);
        return;
    }

    if (mh) {
        mainMissingSince_ = 0;
    } else if (mainSeen_) {
        if (!authReady_.load()) {
            // Unauthenticated login window may close and reopen as main Telemost window
            mainSeen_ = false;
            mainResized_ = false;
            loginResized_ = false;
            mainMissingSince_ = 0;
        } else {
            DWORD now = GetTickCount();
            if (mainMissingSince_ == 0) {
                mainMissingSince_ = now;
            } else if (now - mainMissingSince_ > 1500) {
                appClosing_.store(true);
                if (ch) restoreCallWindow();
                callHwnd_.store(nullptr);
                return;
            }
        }
    }

    if (!mh) {
        for (HWND h : ctx.hwnds) {
            if (!IsWindowVisible(h)) continue;
            if (GetWindow(h, GW_OWNER) != nullptr) continue;
            std::wstring clsLower = toLowerW(getWinClassW(h));
            if (clsLower.find(L"qwindow") == std::wstring::npos) continue;
            if (containsAny(clsLower, {L"popup", L"tooltip", L"tray"})) continue;
            std::wstring titleLower = toLowerW(getWinTextW(h));
            if (titleLower == L"applicationfallbackwindow" || titleLower == L"\u0437\u0432\u043e\u043d\u043e\u043a") continue;
            RECT rc{};
            GetWindowRect(h, &rc);
            if ((rc.right - rc.left) < 400 || (rc.bottom - rc.top) < 300) continue;
            if (containsAny(titleLower, {
                    L"kimerra", L"yantrixcord", L"telecord", L"\u0442\u0435\u043b\u0435\u043c\u043e\u0441\u0442", L"telemost",
                    L"\u0432\u0445\u043e\u0434", L"\u0432\u043e\u0439\u0442\u0438", L"\u044f\u043d\u0434\u0435\u043a\u0441", L"yandex"
                })) {
                mh = h;
                break;
            }
        }
        if (mh) {
            mainHwnd_.store(mh);
            mainSeen_ = true;
            mainMissingSince_ = 0;
            if (authReady_.load()) {
                if (appIconBig_) SendMessageW(mh, WM_SETICON, ICON_BIG, reinterpret_cast<LPARAM>(appIconBig_));
                if (appIconSmall_) SendMessageW(mh, WM_SETICON, ICON_SMALL, reinterpret_cast<LPARAM>(appIconSmall_));
                SetWindowTextW(mh, L"Kimerra \u2014 \u042f\u043d\u0434\u0435\u043a\u0441 \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442");
                if (!mainResized_) {
                    mainResized_ = true;
                    applyDwmFrameStyle(mh);
                    RECT cur{};
                    GetWindowRect(mh, &cur);
                    int curW = cur.right - cur.left;
                    int curH = cur.bottom - cur.top;
                    MONITORINFO mi{};
                    mi.cbSize = sizeof(mi);
                    if (!GetMonitorInfoW(MonitorFromWindow(mh, MONITOR_DEFAULTTONEAREST), &mi)) {
                        SystemParametersInfoW(SPI_GETWORKAREA, 0, &mi.rcWork, 0);
                    }
                    int waW = static_cast<int>(mi.rcWork.right - mi.rcWork.left);
                    int waH = static_cast<int>(mi.rcWork.bottom - mi.rcWork.top);
                    if (curW < (std::min)(1200, waW - 16) && !IsZoomed(mh)) {
                        int targetW = (std::min)(1360, waW - 24);
                        int targetH = (std::min)(860, waH - 24);
                        if (targetW > curW || targetH > curH) {
                            int x = mi.rcWork.left + (waW - targetW) / 2;
                            int y = mi.rcWork.top + (waH - targetH) / 2;
                            SetWindowPos(mh, nullptr, x, y, targetW, targetH, SWP_NOZORDER | SWP_NOACTIVATE);
                        }
                    }
                    clampMainWindowToWorkArea(mh, true);
                }
            } else if (!loginResized_) {
                loginResized_ = true;
                applyDwmFrameStyle(mh);
                if (appIconBig_) SendMessageW(mh, WM_SETICON, ICON_BIG, reinterpret_cast<LPARAM>(appIconBig_));
                if (appIconSmall_) SendMessageW(mh, WM_SETICON, ICON_SMALL, reinterpret_cast<LPARAM>(appIconSmall_));
                SetWindowTextW(mh, L"Kimerra \u2014 \u0412\u0445\u043e\u0434 \u0432 \u042f\u043d\u0434\u0435\u043a\u0441 \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442");
                RECT cur{};
                GetWindowRect(mh, &cur);
                int curW = cur.right - cur.left;
                int curH = cur.bottom - cur.top;
                if ((curW < 920 || curH < 720) && !IsZoomed(mh)) {
                    RECT wa{};
                    SystemParametersInfoW(SPI_GETWORKAREA, 0, &wa, 0);
                    int targetW = (std::max)(curW, (std::min)(980, static_cast<int>(wa.right - wa.left - 32)));
                    int targetH = (std::max)(curH, (std::min)(780, static_cast<int>(wa.bottom - wa.top - 32)));
                    int x = wa.left + ((wa.right - wa.left) - targetW) / 2;
                    int y = wa.top + ((wa.bottom - wa.top) - targetH) / 2;
                    SetWindowPos(mh, nullptr, x, y, targetW, targetH, SWP_NOZORDER | SWP_NOACTIVATE);
                }
            }
        }
    } else if (!authReady_.load() && !loginResized_ && mh && IsWindow(mh)) {
        loginResized_ = true;
        if (appIconBig_) SendMessageW(mh, WM_SETICON, ICON_BIG, reinterpret_cast<LPARAM>(appIconBig_));
        if (appIconSmall_) SendMessageW(mh, WM_SETICON, ICON_SMALL, reinterpret_cast<LPARAM>(appIconSmall_));
        SetWindowTextW(mh, L"Kimerra \u2014 \u0412\u0445\u043e\u0434 \u0432 \u042f\u043d\u0434\u0435\u043a\u0441 \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442");
        RECT cur{};
        GetWindowRect(mh, &cur);
        int curW = cur.right - cur.left;
        int curH = cur.bottom - cur.top;
        if ((curW < 920 || curH < 720) && !IsZoomed(mh)) {
            RECT wa{};
            SystemParametersInfoW(SPI_GETWORKAREA, 0, &wa, 0);
            int targetW = (std::max)(curW, (std::min)(980, static_cast<int>(wa.right - wa.left - 32)));
            int targetH = (std::max)(curH, (std::min)(780, static_cast<int>(wa.bottom - wa.top - 32)));
            int x = wa.left + ((wa.right - wa.left) - targetW) / 2;
            int y = wa.top + ((wa.bottom - wa.top) - targetH) / 2;
            SetWindowPos(mh, nullptr, x, y, targetW, targetH, SWP_NOZORDER | SWP_NOACTIVATE);
        }
    } else if (authReady_.load() && !mainResized_) {
        applyDwmFrameStyle(mh);
        if (appIconBig_) SendMessageW(mh, WM_SETICON, ICON_BIG, reinterpret_cast<LPARAM>(appIconBig_));
        if (appIconSmall_) SendMessageW(mh, WM_SETICON, ICON_SMALL, reinterpret_cast<LPARAM>(appIconSmall_));
        SetWindowTextW(mh, L"Kimerra \u2014 \u042f\u043d\u0434\u0435\u043a\u0441 \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442");
        mainResized_ = true;
        RECT cur{};
        GetWindowRect(mh, &cur);
        int curW = cur.right - cur.left;
        int curH = cur.bottom - cur.top;
        MONITORINFO mi{};
        mi.cbSize = sizeof(mi);
        if (!GetMonitorInfoW(MonitorFromWindow(mh, MONITOR_DEFAULTTONEAREST), &mi)) {
            SystemParametersInfoW(SPI_GETWORKAREA, 0, &mi.rcWork, 0);
        }
        int waW = static_cast<int>(mi.rcWork.right - mi.rcWork.left);
        int waH = static_cast<int>(mi.rcWork.bottom - mi.rcWork.top);
        if (curW < (std::min)(1200, waW - 16) && !IsZoomed(mh)) {
            int targetW = (std::min)(1360, waW - 24);
            int targetH = (std::min)(860, waH - 24);
            if (targetW > curW || targetH > curH) {
                int x = mi.rcWork.left + (waW - targetW) / 2;
                int y = mi.rcWork.top + (waH - targetH) / 2;
                SetWindowPos(mh, nullptr, x, y, targetW, targetH, SWP_NOZORDER | SWP_NOACTIVATE);
            }
        }
        clampMainWindowToWorkArea(mh, true);
    } else if (authReady_.load() && mh && IsWindow(mh)) {
        applyDwmFrameStyle(mh);
        std::wstring curTitle = getWinTextW(mh);
        if (curTitle.find(L"Kimerra") == std::wstring::npos) {
            if (appIconBig_) SendMessageW(mh, WM_SETICON, ICON_BIG, reinterpret_cast<LPARAM>(appIconBig_));
            if (appIconSmall_) SendMessageW(mh, WM_SETICON, ICON_SMALL, reinterpret_cast<LPARAM>(appIconSmall_));
            SetWindowTextW(mh, L"Kimerra \u2014 \u042f\u043d\u0434\u0435\u043a\u0441 \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442");
        }
        DWORD nowClamp = GetTickCount();
        if (nowClamp - lastClampTick_ >= 1200) {
            lastClampTick_ = nowClamp;
            clampMainWindowToWorkArea(mh, false);
        }
    }

    HWND foundCall = nullptr;
    HWND leavingCh = leavingCallHwnd_.load();
    if (ch && ch == leavingCh) {
        // Prefer any brand-new call window immediately during room transitions while the old one is closing
        for (HWND h : ctx.hwnds) {
            if (h != ch && isRealCallWindow(h, mh, ch)) {
                foundCall = h;
                break;
            }
        }
    }
    if (!foundCall) {
        bool chAlive = ch && isRealCallWindow(ch, mh, ch);
        bool chVisibleBit = chAlive && ((GetWindowLongPtrW(ch, GWL_STYLE) & WS_VISIBLE) != 0);
        if (chAlive && (chVisibleBit || currentlyHidden_.load())) {
            foundCall = ch;
        } else {
            for (HWND h : ctx.hwnds) {
                if (isRealCallWindow(h, mh, ch)) {
                    foundCall = h;
                    break;
                }
            }
        }
    }

    if (leavingCh && !IsWindow(leavingCh)) {
        leavingCallHwnd_.store(nullptr);
        leavingCh = nullptr;
    }

    if (foundCall != trackedCallHwnd_) {
        HWND prevTracked = trackedCallHwnd_;
        if (prevTracked) {
            bool dockEnabledNow = false;
            {
                std::lock_guard<std::mutex> lk(dockMtx_);
                dockEnabledNow = dockCfg_.enabled;
            }
            if (IsWindow(prevTracked) && prevTracked != leavingCh &&
                GetTickCount() >= leaveDismissUntil_.load() && !dockEnabledNow) {
                callHwnd_.store(prevTracked);
                restoreCallWindow();
            } else {
                resetPerCallWindowState();
            }
        }
        trackedCallHwnd_ = foundCall;
        measuredCropBottom_.store(0);
        measuredCropRight_.store(0);
        measuredBlackRight_.store(0);
        measuredMinCallW_.store(0);
        lastBlackW_ = 0;
        lastBlackH_ = 0;
        lastAutoMeasureTick_ = 0;
        callHwnd_.store(foundCall);
        if (foundCall) {
            if (appIconBig_) SendMessageW(foundCall, WM_SETICON, ICON_BIG, reinterpret_cast<LPARAM>(appIconBig_));
            if (appIconSmall_) SendMessageW(foundCall, WM_SETICON, ICON_SMALL, reinterpret_cast<LPARAM>(appIconSmall_));
            applyDwmFrameStyle(foundCall);
            std::string titleUtf8 = wideToUtf8(getWinTextW(foundCall));
            {
                std::lock_guard<std::mutex> lk(statusMtx_);
                cachedCallTitle_ = std::move(titleUtf8);
            }
            stateDirty_.store(true);
            dockDirty_.store(true);
        } else {
            dwmStyledCallHwnd_ = nullptr;
            std::lock_guard<std::mutex> lk(statusMtx_);
            cachedCallTitle_.clear();
        }
    }

    // Suppress stray original Yandex Telemost popup/rating/update/mini-PiP windows once logged in.
    // Strictly preserve: mainHwnd, callHwnd, trayHwnd, Win32 file dialogs (#32770), login windows,
    // and child dialogs owned by mh or foundCall (such as screen-share picker or file upload dialog).
    if (authReady_.load() && mh) {
        const bool shareActiveOrStarting = isScreenSharing_.load() || (GetTickCount() < shareLaunchGraceUntil_.load());
        HWND ownTrayNow = ownTrayHwnd_.load();
        for (HWND h : ctx.hwnds) {
            if (!h || h == mh || h == foundCall || h == foundTray || h == ownTrayNow) continue;
            if (!IsWindow(h) || !IsWindowVisible(h)) continue;
            HWND owner = GetWindow(h, GW_OWNER);
            std::wstring clsLower = toLowerW(getWinClassW(h));
            if (clsLower == L"#32770" || clsLower.find(L"qwindow") == std::wstring::npos) continue;
            if (containsAny(clsLower, {L"tray", L"ime"})) continue;
            std::wstring titleLower = toLowerW(getWinTextW(h));
            if (titleLower == L"applicationfallbackwindow") continue;
            if (isProtectedUserDialogTitle(titleLower)) {
                continue;
            }
            RECT rc{};
            GetWindowRect(h, &rc);
            int rw = rc.right - rc.left;
            int rh = rc.bottom - rc.top;
            bool isStrayPromo = containsAny(titleLower, {
                L"\u043e\u0446\u0435\u043d",       // оцен (Оцените качество / звонок)
                L"\u043a\u0430\u0447\u0435\u0441\u0442\u0432", // качеств
                L"rate", L"feedback",
                L"\u043e\u0431\u043d\u043e\u0432\u043b", // обновл
                L"update",
                L"\u0447\u0442\u043e \u043d\u043e\u0432", // что нов
                L"whats new"
            });
            bool isOwned = (owner == mh || (foundCall && owner == foundCall));
            if (isOwned) {
                if (isStrayPromo) {
                    DWORD nowClose = GetTickCount();
                    if (h != lastClosedPromoHwnd_ || (nowClose - lastClosedPromoTick_) >= 1500) {
                        lastClosedPromoHwnd_ = h;
                        lastClosedPromoTick_ = nowClose;
                        PostMessageW(h, WM_CLOSE, 0, 0);
                    }
                }
                // NEVER call SW_HIDE on an owned modal QDialog, otherwise Qt leaves mh WS_DISABLED
                continue;
            }
            LONG_PTR hEx = GetWindowLongPtrW(h, GWL_EXSTYLE);
            bool isOverlayOrHud = ((hEx & WS_EX_TRANSPARENT) != 0) || ((hEx & WS_EX_LAYERED) != 0) ||
                containsAny(titleLower, {L"\u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440", L"screen", L"hud", L"share"});
            bool isMiniFloatingCallPip = (!classicMode_.load() && !shareActiveOrStarting && !isOverlayOrHud &&
                owner == nullptr && rw > 70 && rw < 380 && rh > 50 && rh < 300 &&
                containsAny(titleLower, {L"\u0442\u0435\u043b\u0435\u043c\u043e\u0441\u0442", L"telemost", L"\u0437\u0432\u043e\u043d\u043e\u043a"}));
            if (isStrayPromo || isMiniFloatingCallPip) {
                ShowWindow(h, SW_HIDE);
                if (isStrayPromo) PostMessageW(h, WM_CLOSE, 0, 0);
            }
        }
    }

    // Win32 WS_DISABLED anti-lock watchdog: recover mh if disabled without any visible owned modal dialog
    if (mh && IsWindow(mh) && IsWindowVisible(mh)) {
        if (!IsWindowEnabled(mh)) {
            if (!hasAnyVisibleOwnedWindow(mh)) {
                DWORD nowDis = GetTickCount();
                if (disabledWithoutDialogSince_ == 0) {
                    disabledWithoutDialogSince_ = nowDis;
                } else if (nowDis - disabledWithoutDialogSince_ >= 350) {
                    EnableWindow(mh, TRUE);
                    disabledWithoutDialogSince_ = 0;
                }
            } else {
                disabledWithoutDialogSince_ = 0;
            }
        } else {
            disabledWithoutDialogSince_ = 0;
        }
    }
}

static constexpr UINT WM_KIMERRA_TRAY = WM_APP + 77;
static constexpr UINT ID_TRAY_OPEN = 4001;
static constexpr UINT ID_TRAY_QUIT = 4002;

LRESULT CALLBACK CallWindowManager::ownTrayWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    auto* self = reinterpret_cast<CallWindowManager*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
    if (msg == WM_NCCREATE) {
        auto* cs = reinterpret_cast<CREATESTRUCTW*>(lParam);
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(cs->lpCreateParams));
        return TRUE;
    }
    if (msg == WM_KIMERRA_TRAY && self) {
        UINT ev = LOWORD(lParam);
        if (ev == WM_LBUTTONUP || ev == WM_LBUTTONDBLCLK) {
            self->toggleMainWindowVisibility();
        } else if (ev == WM_RBUTTONUP) {
            POINT pt{};
            GetCursorPos(&pt);
            HMENU menu = CreatePopupMenu();
            if (menu) {
                AppendMenuW(menu, MF_STRING, ID_TRAY_OPEN, L"\u041e\u0442\u043a\u0440\u044b\u0442\u044c Kimerra");
                AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
                AppendMenuW(menu, MF_STRING, ID_TRAY_QUIT, L"\u0412\u044b\u0445\u043e\u0434 \u0438\u0437 Kimerra");
                SetForegroundWindow(hwnd);
                UINT cmd = TrackPopupMenu(menu, TPM_RETURNCMD | TPM_RIGHTBUTTON | TPM_NONOTIFY, pt.x, pt.y, 0, hwnd, nullptr);
                PostMessageW(hwnd, WM_NULL, 0, 0);
                DestroyMenu(menu);
                if (cmd == ID_TRAY_OPEN) {
                    HWND mh = self->mainHwnd_.load();
                    if (mh && IsWindow(mh)) {
                        ShowWindow(mh, SW_RESTORE);
                        SetForegroundWindow(mh);
                    }
                } else if (cmd == ID_TRAY_QUIT) {
                    if (self->onQuitRequest_) self->onQuitRequest_();
                }
            }
        }
        return 0;
    }
    return DefWindowProcW(hwnd, msg, wParam, lParam);
}

void CallWindowManager::createOwnTrayIcon() {
    if (ownTrayAdded_.load() || !appIconSmall_) return;
    HINSTANCE inst = GetModuleHandleW(nullptr);
    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = &CallWindowManager::ownTrayWndProc;
    wc.hInstance = inst;
    wc.lpszClassName = L"KimerraTrayWnd";
    RegisterClassExW(&wc);
    HWND hw = CreateWindowExW(0, wc.lpszClassName, L"Kimerra Tray", 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, inst, this);
    ownTrayHwnd_.store(hw);
    if (!hw) return;
    NOTIFYICONDATAW nid{};
    nid.cbSize = sizeof(nid);
    nid.hWnd = hw;
    nid.uID = 1;
    nid.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP;
    nid.uCallbackMessage = WM_KIMERRA_TRAY;
    nid.hIcon = appIconSmall_;
    wcsncpy_s(nid.szTip, L"Kimerra \u2014 \u042f\u043d\u0434\u0435\u043a\u0441 \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442", _TRUNCATE);
    if (Shell_NotifyIconW(NIM_ADD, &nid)) {
        ownTrayAdded_.store(true);
    }
}

void CallWindowManager::destroyOwnTrayIcon() {
    HWND hw = ownTrayHwnd_.exchange(nullptr);
    if (ownTrayAdded_.exchange(false) && hw) {
        NOTIFYICONDATAW nid{};
        nid.cbSize = sizeof(nid);
        nid.hWnd = hw;
        nid.uID = 1;
        Shell_NotifyIconW(NIM_DELETE, &nid);
    }
    if (hw) {
        DestroyWindow(hw);
        UnregisterClassW(L"KimerraTrayWnd", GetModuleHandleW(nullptr));
    }
}

void CallWindowManager::updateTrayIconState() {
    if (!appIconSmall_) return;
    DWORD now = GetTickCount();
    if (now - lastTrayTryTick_ < 1500) return;
    lastTrayTryTick_ = now;

    HWND th = trayHwnd_.load();
    if (th && IsWindow(th)) {
        for (UINT uid : { 1u, 0u }) {
            NOTIFYICONDATAW nid{};
            nid.cbSize = sizeof(nid);
            nid.hWnd = th;
            nid.uID = uid;
            nid.uFlags = NIF_ICON | NIF_TIP;
            nid.hIcon = appIconSmall_;
            wcsncpy_s(nid.szTip, L"Kimerra \u2014 \u042f\u043d\u0434\u0435\u043a\u0441 \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442", _TRUNCATE);
            if (Shell_NotifyIconW(NIM_MODIFY, &nid)) {
                trayPatched_.store(true);
                if (ownTrayAdded_.load()) destroyOwnTrayIcon();
                return;
            }
        }
    }

    if (!trayPatched_.load() && !ownTrayAdded_.load() && (now - startTick_ > 6000 || (mainSeen_ && now - startTick_ > 3500))) {
        createOwnTrayIcon();
    }
}

void CallWindowManager::resetPerCallWindowState() {
    rgnApplied_ = false;
    lastRgnX_ = -1;
    lastRgnTop_ = -1;
    lastRgnW_ = -1;
    lastRgnH_ = -1;
    lastRgnRad_ = -1;
    childParented_ = false;
    savedCallParent_ = nullptr;
    savedCallOwner_ = nullptr;
    savedCallStyle_ = 0;
    savedCallExStyle_ = 0;
    callStylesSaved_ = false;
    currentlyDocked_.store(false);
    currentlyHidden_.store(false);
    screencastKnown_.store(false);
    hasCallChildDialog_.store(false);
    isScreenSharing_.store(false);
}

void CallWindowManager::restoreCallWindow() {
    HWND ch = callHwnd_.load();
    if (ch && IsWindow(ch)) {
        if (rgnApplied_) {
            SetWindowRgn(ch, nullptr, TRUE);
        }
        if (childParented_) {
            SetParent(ch, savedCallParent_);
        }
        if (callStylesSaved_) {
            SetWindowLongPtrW(ch, GWL_STYLE, savedCallStyle_);
            SetWindowLongPtrW(ch, GWL_EXSTYLE, savedCallExStyle_);
            SetWindowLongPtrW(ch, GWLP_HWNDPARENT, reinterpret_cast<LONG_PTR>(savedCallOwner_));
            SetWindowPos(ch, HWND_TOP, 0, 0, 0, 0,
                         SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED | SWP_NOACTIVATE);
        }
        if (currentlyHidden_.load()) {
            EnableWindow(ch, TRUE);
            ShowWindow(ch, SW_SHOWNA);
        }
    }
    resetPerCallWindowState();
}

void CallWindowManager::syncDockGeometry() {
    if (paused_.load() || appClosing_.load()) return;

    DockConfig cfg;
    {
        std::lock_guard<std::mutex> lk(dockMtx_);
        cfg = dockCfg_;
    }

    HWND mh = mainHwnd_.load();
    HWND ch = callHwnd_.load();
    if (!mh || !IsWindow(mh) || !ch || !IsWindow(ch)) {
        resetPerCallWindowState();
        return;
    }

    const bool isLeavingThisCall = (ch == leavingCallHwnd_.load()) ||
        (GetTickCount() < leaveDismissUntil_.load() && !cfg.enabled);
    if (isLeavingThisCall) {
        // Keep dying call window 100% invisible until destroyed — NEVER pop it out via restoreCallWindow()!
        if (!currentlyHidden_.load() || !rgnApplied_ || lastRgnW_ != 0 || lastRgnH_ != 0) {
            HRGN emptyRgn = CreateRectRgn(0, 0, 0, 0);
            if (emptyRgn && SetWindowRgn(ch, emptyRgn, TRUE) != 0) {
                rgnApplied_ = true;
                lastRgnX_ = lastRgnTop_ = lastRgnW_ = lastRgnH_ = lastRgnRad_ = 0;
            } else if (emptyRgn) {
                DeleteObject(emptyRgn);
            }
            if (!childParented_) {
                LONG_PTR ex = GetWindowLongPtrW(ch, GWL_EXSTYLE);
                SetWindowLongPtrW(ch, GWL_EXSTYLE, ex | WS_EX_LAYERED);
                SetLayeredWindowAttributes(ch, 0, 0, LWA_ALPHA);
            }
            currentlyHidden_.store(true);
        }
        return;
    }

    if (!cfg.enabled) {
        if (currentlyDocked_.load() || currentlyHidden_.load() || rgnApplied_ || childParented_ || callStylesSaved_) {
            restoreCallWindow();
        }
        return;
    }

    // Always reparent and strip the top-level DWM frame BEFORE applying occlusion so a new call window
    // can NEVER appear on the desktop as a separate Telemost window (even in "Вид Kimerra" mode).
    if (!callStylesSaved_) {
        savedCallStyle_ = GetWindowLongPtrW(ch, GWL_STYLE);
        savedCallExStyle_ = GetWindowLongPtrW(ch, GWL_EXSTYLE);
        savedCallOwner_ = reinterpret_cast<HWND>(GetWindowLongPtrW(ch, GWLP_HWNDPARENT));
        savedCallParent_ = GetParent(ch);
        callStylesSaved_ = true;
    }

    bool justDocked = false;
    if (!currentlyDocked_.load() || !childParented_ || GetParent(ch) != mh) {
        if (cfg.occluded) {
            HRGN emptyRgn = CreateRectRgn(0, 0, 0, 0);
            if (emptyRgn && SetWindowRgn(ch, emptyRgn, TRUE) != 0) {
                rgnApplied_ = true;
                lastRgnX_ = lastRgnTop_ = lastRgnW_ = lastRgnH_ = lastRgnRad_ = 0;
            } else if (emptyRgn) {
                DeleteObject(emptyRgn);
            }
        }
        LONG_PTR mhStyle = GetWindowLongPtrW(mh, GWL_STYLE);
        if ((mhStyle & WS_CLIPCHILDREN) == 0) {
            SetWindowLongPtrW(mh, GWL_STYLE, mhStyle | WS_CLIPCHILDREN);
        }
        LONG_PTR childStyle = (savedCallStyle_ & ~(WS_POPUP | WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU)) |
                              WS_CHILD | WS_VISIBLE | WS_CLIPCHILDREN | WS_CLIPSIBLINGS;
        LONG_PTR childExStyle = (savedCallExStyle_ & ~(WS_EX_APPWINDOW | WS_EX_DLGMODALFRAME | WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE)) |
                                WS_EX_TOOLWINDOW;
        SetWindowLongPtrW(ch, GWL_STYLE, childStyle);
        SetWindowLongPtrW(ch, GWL_EXSTYLE, childExStyle);
        SetParent(ch, mh);
        childParented_ = true;
        currentlyDocked_.store(true);
        justDocked = true;
    }

    if (cfg.occluded) {
        if (justDocked) {
            SetWindowPos(ch, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED);
        }
        if (!currentlyHidden_.load() || !rgnApplied_ || lastRgnW_ != 0 || lastRgnH_ != 0) {
            // Visually hide via empty 0x0 region rather than SW_HIDE/EnableWindow(FALSE) so Qt
            // never receives QHideEvent and StartScreencastDialog / UIA actions stay alive!
            HRGN emptyRgn = CreateRectRgn(0, 0, 0, 0);
            if (emptyRgn && SetWindowRgn(ch, emptyRgn, TRUE) != 0) {
                rgnApplied_ = true;
                lastRgnX_ = lastRgnTop_ = lastRgnW_ = lastRgnH_ = lastRgnRad_ = 0;
            } else if (emptyRgn) {
                DeleteObject(emptyRgn);
            }
            currentlyHidden_.store(true);
        }
        if (!IsWindowEnabled(ch)) {
            EnableWindow(ch, TRUE);
        }
        return;
    }

    if (cfg.w < 120 || cfg.h < 120) {
        return;
    }

    if (currentlyHidden_.load()) {
        if (!IsWindowEnabled(ch)) EnableWindow(ch, TRUE);
        if ((GetWindowLongPtrW(ch, GWL_STYLE) & WS_VISIBLE) == 0) {
            ShowWindow(ch, SW_SHOWNA);
        }
        SetWindowPos(ch, HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        currentlyHidden_.store(false);
    }

    int targetX = cfg.x;
    int targetY = cfg.y;
    int targetW = cfg.w;
    int targetHVis = cfg.h;

    if (cfg.vw > 100.0 && cfg.vh > 100.0 && cfg.cssW > 10.0 && cfg.cssH > 10.0) {
        RECT mhCli{};
        GetClientRect(mh, &mhCli);
        int mhW = (std::max)(1L, mhCli.right - mhCli.left);
        int mhH = (std::max)(1L, mhCli.bottom - mhCli.top);
        RECT webRc = mhCli;
        DWORD nowTick = GetTickCount();
        bool needSearch = !cachedWebChild_ || !IsWindow(cachedWebChild_) || !IsWindowVisible(cachedWebChild_) || (nowTick - lastWebChildTick_ >= 500);
        if (needSearch) {
            struct WebFindCtx {
                HWND mh;
                HWND ch;
                LONG bestArea;
                HWND bestHwnd;
                bool found;
            } wctx{mh, ch, 0, nullptr, false};
            EnumChildWindows(mh, [](HWND child, LPARAM lp) -> BOOL {
                auto* p = reinterpret_cast<WebFindCtx*>(lp);
                if (child == p->ch || !IsWindowVisible(child)) return TRUE;
                RECT r{};
                if (!GetWindowRect(child, &r)) return TRUE;
                LONG area = (r.right - r.left) * (r.bottom - r.top);
                if (area > p->bestArea) {
                    p->bestArea = area;
                    p->bestHwnd = child;
                    p->found = true;
                }
                return TRUE;
            }, reinterpret_cast<LPARAM>(&wctx));
            cachedWebChild_ = wctx.found ? wctx.bestHwnd : nullptr;
            lastWebChildTick_ = nowTick;
        }
        if (cachedWebChild_ && IsWindow(cachedWebChild_) && IsWindowVisible(cachedWebChild_)) {
            RECT r{};
            if (GetWindowRect(cachedWebChild_, &r)) {
                POINT tl{r.left, r.top};
                POINT br{r.right, r.bottom};
                ScreenToClient(mh, &tl);
                ScreenToClient(mh, &br);
                RECT candidate{tl.x, tl.y, br.x, br.y};
                if ((candidate.right - candidate.left) >= (mhW * 7) / 10 &&
                    (candidate.bottom - candidate.top) >= (mhH * 7) / 10) {
                    webRc = candidate;
                }
            }
        }
        double webW = static_cast<double>((std::max)(1L, webRc.right - webRc.left));
        double webH = static_cast<double>((std::max)(1L, webRc.bottom - webRc.top));
        double scaleX = webW / cfg.vw;
        double scaleY = webH / cfg.vh;
        targetX = webRc.left + static_cast<int>(std::floor(cfg.cssX * scaleX));
        targetY = webRc.top + static_cast<int>(std::floor(cfg.cssY * scaleY));
        int mappedRight = webRc.left + static_cast<int>(std::ceil((cfg.cssX + cfg.cssW) * scaleX));
        int mappedBottom = webRc.top + static_cast<int>(std::ceil((cfg.cssY + cfg.cssH) * scaleY));
        targetW = (std::max)(120, mappedRight - targetX);
        targetHVis = (std::max)(120, mappedBottom - targetY);
    }

    int ncL = 0, ncT = 0, ncR = 0, ncB = 0;
    {
        RECT chWin{}, chCli{};
        if (GetWindowRect(ch, &chWin) && GetClientRect(ch, &chCli)) {
            POINT cliTL{0, 0};
            ClientToScreen(ch, &cliTL);
            ncL = (std::max)(0L, cliTL.x - chWin.left);
            ncT = (std::max)(0L, cliTL.y - chWin.top);
            ncR = (std::max)(0L, (chWin.right - cliTL.x) - (chCli.right - chCli.left));
            ncB = (std::max)(0L, (chWin.bottom - cliTL.y) - (chCli.bottom - chCli.top));
        }
    }

    int effectiveCropTop = (std::max)(0, cfg.cropTop);
    int effectiveCrop = (std::max)(cfg.cropBottom, measuredCropBottom_.load());
    int cropRight = (std::max)(measuredCropRight_.load(), measuredBlackRight_.load());
    int targetWinH = targetHVis + ncT + ncB + effectiveCropTop + (std::max)(0, effectiveCrop);
    (void)cfg.dpr;
    int minSafeW = measuredMinCallW_.load();
    int desiredWinW = (std::max)(targetW + ncL + ncR + cropRight, minSafeW);
    int shiftX = (desiredWinW > (targetW + ncL + ncR)) ? (desiredWinW - (targetW + ncL + ncR) - cropRight) / 2 : 0;
    if (shiftX < 0) shiftX = 0;
    int desiredX = targetX - ncL - shiftX;
    int desiredY = targetY - ncT - effectiveCropTop;

    UINT posFlags = SWP_NOACTIVATE | (cfg.dragging ? SWP_NOCOPYBITS : 0);
    if (justDocked) {
        SetWindowPos(ch, HWND_TOP, desiredX, desiredY, desiredWinW, targetWinH, posFlags | SWP_FRAMECHANGED);
    }

    RECT actual{};
    GetWindowRect(ch, &actual);
    POINT curClient{actual.left, actual.top};
    ScreenToClient(mh, &curClient);

    int actualW = actual.right - actual.left;
    int actualH = actual.bottom - actual.top;

    // Predict pre-shrink region so shrinking never overdraws adjacent panels even for 1 frame
    int preShiftX = (actualW > (targetW + ncL + ncR + cropRight)) ? (actualW - (targetW + ncL + ncR) - cropRight) / 2 : 0;
    if (preShiftX < 0) preShiftX = 0;
    int preRgnLeft = preShiftX + ncL;
    int preRgnTop = ncT + effectiveCropTop;
    int preVisibleW = (std::min)(targetW, (std::max)(120, (std::max)(actualW, desiredWinW) - preRgnLeft - ncR - cropRight));
    int preRgnH = (std::min)(targetHVis, (std::max)(80, (std::max)(actualH, targetWinH) - preRgnTop - ncB - effectiveCrop));
    int rad = (std::max)(0, (std::min)(cfg.cornerRadius, 48));
    if (rgnApplied_ && (preVisibleW < lastRgnW_ || preRgnH < lastRgnH_)) {
        HRGN shrinkRgn = (rad > 0)
            ? CreateRoundRectRgn(preRgnLeft, preRgnTop, preRgnLeft + preVisibleW + 1, preRgnTop + preRgnH + 1, rad, rad)
            : CreateRectRgn(preRgnLeft, preRgnTop, preRgnLeft + preVisibleW, preRgnTop + preRgnH);
        if (shrinkRgn && SetWindowRgn(ch, shrinkRgn, TRUE) != 0) {
            lastRgnX_ = preRgnLeft;
            lastRgnTop_ = preRgnTop;
            lastRgnW_ = preVisibleW;
            lastRgnH_ = preRgnH;
            lastRgnRad_ = rad;
        } else if (shrinkRgn) {
            DeleteObject(shrinkRgn);
        }
    }

    if (curClient.x != desiredX || curClient.y != desiredY || actualW != desiredWinW || actualH != targetWinH) {
        SetWindowPos(ch, nullptr, desiredX, desiredY, desiredWinW, targetWinH, posFlags | SWP_NOZORDER);
        GetWindowRect(ch, &actual);
        actualW = actual.right - actual.left;
        actualH = actual.bottom - actual.top;
        if (!justDocked && !cfg.dragging && actualW > desiredWinW + 4) {
            int clampedMin = (std::min)(1400, actualW);
            if (clampedMin > measuredMinCallW_.load()) {
                measuredMinCallW_.store(clampedMin);
            }
        }
    }

    // Recompute horizontal centering using realized window width (handles Qt WM_GETMINMAXINFO minimums cleanly)
    shiftX = (actualW > (targetW + ncL + ncR + cropRight)) ? (actualW - (targetW + ncL + ncR) - cropRight) / 2 : 0;
    if (shiftX < 0) shiftX = 0;
    int finalX = targetX - ncL - shiftX;
    POINT realizedClient{actual.left, actual.top};
    ScreenToClient(mh, &realizedClient);
    if (realizedClient.x != finalX || realizedClient.y != desiredY) {
        SetWindowPos(ch, nullptr, finalX, desiredY, 0, 0, SWP_NOSIZE | posFlags | SWP_NOZORDER);
    }

    int rgnLeft = shiftX + ncL;
    int rgnTop = ncT + effectiveCropTop;
    int visibleW = (std::min)(targetW, (std::max)(120, actualW - rgnLeft - ncR - cropRight));
    if (cropRight == 0 && visibleW < targetW && (actualW - rgnLeft - ncR) >= targetW) {
        visibleW = targetW;
    }
    int rgnH = (std::min)(targetHVis, (std::max)(80, actualH - rgnTop - ncB - effectiveCrop));
    if (!rgnApplied_ || rgnLeft != lastRgnX_ || rgnTop != lastRgnTop_ || visibleW != lastRgnW_ || rgnH != lastRgnH_ || rad != lastRgnRad_) {
        HRGN rgn = (rad > 0)
            ? CreateRoundRectRgn(rgnLeft, rgnTop, rgnLeft + visibleW + 1, rgnTop + rgnH + 1, rad, rad)
            : CreateRectRgn(rgnLeft, rgnTop, rgnLeft + visibleW, rgnTop + rgnH);
        if (rgn && SetWindowRgn(ch, rgn, TRUE) != 0) {
            rgnApplied_ = true;
            lastRgnX_ = rgnLeft;
            lastRgnTop_ = rgnTop;
            lastRgnW_ = visibleW;
            lastRgnH_ = rgnH;
            lastRgnRad_ = rad;
        } else if (rgn) {
            DeleteObject(rgn);
        }
    }
}

void CallWindowManager::workerLoop() {
    CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    sInstance_ = this;
    winEventHook_ = SetWinEventHook(
        EVENT_OBJECT_CREATE,
        EVENT_OBJECT_SHOW,
        nullptr,
        &CallWindowManager::onWinEvent,
        targetPid_,
        0,
        WINEVENT_OUTOFCONTEXT
    );

    DWORD lastRefreshTick = 0;
    DWORD lastGeomTick = 0;
    DWORD lastWinEvtTick = 0;
    while (running_.load()) {
        MSG msg{};
        while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }

        bool dirtyNow = dockDirty_.exchange(false);
        bool draggingNow = false;
        {
            std::lock_guard<std::mutex> lk(dockMtx_);
            draggingNow = dockCfg_.dragging;
        }

        if (!paused_.load() && !appClosing_.load()) {
            DWORD nowTick = GetTickCount();
            if (urgentDockDirty_.exchange(false)) {
                lastWinEvtTick = nowTick;
                lastRefreshTick = nowTick;
                lastGeomTick = nowTick;
                refreshWindows();
                syncDockGeometry();
            }
            if (popupCheckDirty_.exchange(false)) {
                lastSecondarySweepTick_ = nowTick;
                sweepSecondaryPopups();
            }
            if (dirtyNow) {
                lastGeomTick = nowTick;
                syncDockGeometry();
            }
            if (!draggingNow && winEventDirty_.load() && (nowTick - lastWinEvtTick >= 100)) {
                winEventDirty_.store(false);
                lastWinEvtTick = nowTick;
                lastRefreshTick = nowTick;
                refreshWindows();
                syncDockGeometry();
            }
            if (!draggingNow && (!currentlyDocked_.load() || nowTick - lastRefreshTick >= 140)) {
                lastRefreshTick = nowTick;
                refreshWindows();
                updateTrayIconState();
            }
            if (authReady_.load() && !classicMode_.load()) {
                const bool inLeave = (nowTick < leaveDismissUntil_.load());
                const DWORD sweepGap = inLeave ? 120u : 750u;
                if (!cloakedPopups_.empty() || (nowTick - lastSecondarySweepTick_ >= sweepGap)) {
                    lastSecondarySweepTick_ = nowTick;
                    sweepSecondaryPopups();
                }
            }
            if (!dirtyNow && currentlyDocked_.load() && !currentlyHidden_.load() && (nowTick - lastGeomTick >= 100)) {
                lastGeomTick = nowTick;
                syncDockGeometry();
            }
            HWND chNow = callHwnd_.load();
            if (!draggingNow && chNow && IsWindow(chNow) &&
                (stateDirty_.exchange(false) || (nowTick - lastStateInspectTick_ >= 2500))) {
                lastStateInspectTick_ = nowTick;
                int prevCropB = measuredCropBottom_.load();
                int prevBlackR = measuredBlackRight_.load();
                inspectLiveCallState(chNow, currentlyHidden_.load());
                if (currentlyDocked_.load() && !currentlyHidden_.load() &&
                    (measuredCropBottom_.load() != prevCropB || measuredBlackRight_.load() != prevBlackR)) {
                    syncDockGeometry();
                }
            }
        }

        int waitMs = 120;
        if (draggingNow) {
            waitMs = 16;
        } else {
            std::lock_guard<std::mutex> lk(dockMtx_);
            if (dockCfg_.enabled || callHwnd_.load() != nullptr || !cloakedPopups_.empty() ||
                GetTickCount() < leaveDismissUntil_.load()) {
                waitMs = 32;
            }
        }

        std::string act;
        bool doAct = false;
        bool doDump = false;
        bool doStat = false;
        bool doPause = false;
        {
            std::unique_lock<std::mutex> lk(reqMtx_);
            reqCv_.wait_for(lk, std::chrono::milliseconds(waitMs), [&] {
                return dockDirty_.load() || urgentDockDirty_.load() || popupCheckDirty_.load() ||
                       winEventDirty_.load() || stateDirty_.load() ||
                       actionPending_ || dumpPending_ || statusPending_ || pausePending_ || !running_.load();
            });
            if (!running_.load()) break;
            if (pausePending_) {
                pausePending_ = false;
                doPause = true;
            } else if (actionPending_) {
                act = pendingAction_;
                actionPending_ = false;
                doAct = true;
            } else if (dumpPending_) {
                dumpPending_ = false;
                doDump = true;
            } else if (statusPending_) {
                statusPending_ = false;
                doStat = true;
            }
        }

        if (doPause) {
            restoreCallWindow();
            std::lock_guard<std::mutex> lk(reqMtx_);
            actionDone_ = true;
            reqCv_.notify_all();
        } else if (doAct) {
            std::string res = invokeUiaAction(act);
            stateDirty_.store(true);
            std::lock_guard<std::mutex> lk(reqMtx_);
            actionResult_ = res;
            actionDone_ = true;
            reqCv_.notify_all();
        } else if (doDump) {
            std::string res = collectUiaDump();
            std::lock_guard<std::mutex> lk(reqMtx_);
            actionResult_ = res;
            actionDone_ = true;
            reqCv_.notify_all();
        } else if (doStat) {
            HWND ch = callHwnd_.load();
            if (ch && IsWindow(ch) && !paused_.load()) {
                inspectLiveCallState(ch, currentlyHidden_.load());
            } else {
                isScreenSharing_.store(false);
                screencastKnown_.store(false);
                hasCallChildDialog_.store(false);
                micToggleOn_.store(-1);
                camToggleOn_.store(-1);
                participantsBadge_.store(0);
            }
            std::lock_guard<std::mutex> lk(reqMtx_);
            actionDone_ = true;
            reqCv_.notify_all();
        }
    }

    destroyOwnTrayIcon();
    if (winEventHook_) {
        UnhookWinEvent(winEventHook_);
        winEventHook_ = nullptr;
    }
    sInstance_ = nullptr;
    setMainFullscreen(false);
    restoreCallWindow();
    CoUninitialize();
}

static int getUiaToggleState(IUIAutomationElement* el) {
    if (!el) return -1;
    IUIAutomationTogglePattern* tog = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_TogglePatternId, __uuidof(IUIAutomationTogglePattern),
                                          reinterpret_cast<void**>(&tog))) && tog) {
        ToggleState ts = ToggleState_Indeterminate;
        HRESULT hr = tog->get_CurrentToggleState(&ts);
        tog->Release();
        if (SUCCEEDED(hr)) {
            if (ts == ToggleState_On) return 1;
            if (ts == ToggleState_Off) return 0;
        }
    }
    return -1;
}

static bool clickUiaElement(IUIAutomationElement* el) {
    if (!el) return false;
    IUIAutomationInvokePattern* inv = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_InvokePatternId, __uuidof(IUIAutomationInvokePattern),
                                          reinterpret_cast<void**>(&inv))) && inv) {
        HRESULT hr = inv->Invoke();
        inv->Release();
        if (SUCCEEDED(hr)) return true;
    }
    IUIAutomationTogglePattern* tog = nullptr;
    if (SUCCEEDED(el->GetCurrentPatternAs(UIA_TogglePatternId, __uuidof(IUIAutomationTogglePattern),
                                          reinterpret_cast<void**>(&tog))) && tog) {
        HRESULT hr = tog->Toggle();
        tog->Release();
        if (SUCCEEDED(hr)) return true;
    }
    RECT rc{};
    if (SUCCEEDED(el->get_CurrentBoundingRectangle(&rc)) && (rc.right > rc.left) && (rc.bottom > rc.top)) {
        HWND hwnd = nullptr;
        el->get_CurrentNativeWindowHandle(reinterpret_cast<UIA_HWND*>(&hwnd));
        if (hwnd) {
            POINT pt{(rc.left + rc.right) / 2, (rc.top + rc.bottom) / 2};
            ScreenToClient(hwnd, &pt);
            PostMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, MAKELPARAM(pt.x, pt.y));
            PostMessageW(hwnd, WM_LBUTTONUP, 0, MAKELPARAM(pt.x, pt.y));
            return true;
        }
    }
    return false;
}

void CallWindowManager::uncloakPopup(HWND h, LONG_PTR origExStyle) {
    if (h && IsWindow(h)) {
        SetLayeredWindowAttributes(h, 0, 255, LWA_ALPHA);
        SetWindowLongPtrW(h, GWL_EXSTYLE, origExStyle);
        RedrawWindow(h, nullptr, nullptr, RDW_INVALIDATE | RDW_ALLCHILDREN);
    }
}

void CallWindowManager::sweepSecondaryPopups() {
    if (!authReady_.load() || classicMode_.load()) {
        for (const auto& cp : cloakedPopups_) {
            uncloakPopup(cp.hwnd, cp.origExStyle);
        }
        cloakedPopups_.clear();
        return;
    }

    HWND mh = mainHwnd_.load();
    HWND ch = callHwnd_.load();
    HWND th = trayHwnd_.load();
    HWND oth = ownTrayHwnd_.load();
    const DWORD now = GetTickCount();
    const bool inLeaveGrace = (now < leaveDismissUntil_.load());

    std::vector<HWND> candidates;
    auto pushUnique = [&](HWND h) {
        if (!h || h == mh || h == ch || h == th || h == oth || !IsWindow(h)) return;
        for (HWND existing : candidates) {
            if (existing == h) return;
        }
        candidates.push_back(h);
    };

    for (const auto& cp : cloakedPopups_) {
        if (IsWindow(cp.hwnd) && IsWindowVisible(cp.hwnd)) {
            pushUnique(cp.hwnd);
        }
    }

    EnumCtx pctx{targetPid_, {}};
    EnumWindows(enumAllPidWindowsProc, reinterpret_cast<LPARAM>(&pctx));
    for (HWND h : pctx.hwnds) {
        if (!h || h == mh || h == ch || h == th || h == oth) continue;
        if (!IsWindow(h) || !IsWindowVisible(h)) continue;
        std::wstring clsL = toLowerW(getWinClassW(h));
        if (clsL == L"#32770" || clsL.find(L"qwindow") == std::wstring::npos) continue;
        if (containsAny(clsL, {L"tray", L"ime", L"tooltip"})) continue;
        std::wstring titleL = toLowerW(getWinTextW(h));
        if (titleL == L"applicationfallbackwindow" || isProtectedUserDialogTitle(titleL)) continue;
        RECT rc{};
        GetWindowRect(h, &rc);
        int rw = rc.right - rc.left;
        int rh = rc.bottom - rc.top;
        const bool isCompact = (rw <= 680 && rh <= 580);
        const bool isBadTitle = containsAny(titleL, {
            L"\u043e\u0446\u0435\u043d", L"\u043a\u0430\u0447\u0435\u0441\u0442\u0432",
            L"rate", L"feedback",
            L"\u0432\u044b\u0439\u0442\u0438 \u0438\u0437 \u0432\u0441\u0442\u0440\u0435\u0447",
            L"\u043f\u043e\u043a\u0438\u043d\u0443\u0442\u044c \u0432\u0441\u0442\u0440\u0435\u0447",
            L"leave meeting"
        });
        if (isBadTitle || isCompact) {
            pushUnique(h);
        }
    }

    auto findCloaked = [&](HWND h) -> CloakedPopup* {
        for (auto& cp : cloakedPopups_) {
            if (cp.hwnd == h) return &cp;
        }
        return nullptr;
    };
    auto cloakIfNeeded = [&](HWND h, bool confirmed) {
        if (CloakedPopup* existing = findCloaked(h)) {
            if (confirmed) existing->confirmedDismiss = true;
            return;
        }
        LONG_PTR origEx = GetWindowLongPtrW(h, GWL_EXSTYLE);
        if ((origEx & WS_EX_TRANSPARENT) == 0) {
            SetWindowLongPtrW(h, GWL_EXSTYLE, origEx | WS_EX_LAYERED);
            SetLayeredWindowAttributes(h, 0, 0, LWA_ALPHA);
            cloakedPopups_.push_back({h, origEx, now, confirmed});
        }
    };
    auto removeCloakedUncloak = [&](HWND h) {
        for (auto it = cloakedPopups_.begin(); it != cloakedPopups_.end(); ++it) {
            if (it->hwnd == h) {
                uncloakPopup(it->hwnd, it->origExStyle);
                cloakedPopups_.erase(it);
                return;
            }
        }
    };

    if (!candidates.empty()) {
        IUIAutomation* uia = nullptr;
        IUIAutomationCondition* trueCond = nullptr;
        if (SUCCEEDED(CoCreateInstance(__uuidof(CUIAutomation), nullptr, CLSCTX_INPROC_SERVER,
                                       __uuidof(IUIAutomation), reinterpret_cast<void**>(&uia))) && uia) {
            uia->CreateTrueCondition(&trueCond);
        }
        for (HWND h : candidates) {
            if (!IsWindow(h) || !IsWindowVisible(h)) continue;
            std::wstring titleL = toLowerW(getWinTextW(h));
            if (isProtectedUserDialogTitle(titleL)) {
                removeCloakedUncloak(h);
                continue;
            }

            bool hasRating = containsAny(titleL, {L"\u043e\u0446\u0435\u043d", L"\u043a\u0430\u0447\u0435\u0441\u0442\u0432", L"rate", L"feedback"});
            bool hasLeaveConfirm = inLeaveGrace && containsAny(titleL, {
                L"\u0432\u044b\u0439\u0442\u0438 \u0438\u0437 \u0432\u0441\u0442\u0440\u0435\u0447",
                L"\u043f\u043e\u043a\u0438\u043d\u0443\u0442\u044c \u0432\u0441\u0442\u0440\u0435\u0447",
                L"leave meeting", L"leave the meeting"
            });
            bool isLegitDialog = false;
            bool dangerSkip = false;
            IUIAutomationElement* ratingBtn = nullptr;
            IUIAutomationElement* leaveBtn = nullptr;

            if (uia && trueCond) {
                IUIAutomationElement* root = nullptr;
                if (SUCCEEDED(uia->ElementFromHandle(h, &root)) && root) {
                    IUIAutomationElementArray* arr = nullptr;
                    if (SUCCEEDED(root->FindAll(TreeScope_Descendants, trueCond, &arr)) && arr) {
                        int len = 0;
                        arr->get_Length(&len);
                        for (int i = 0; i < len; ++i) {
                            IUIAutomationElement* el = nullptr;
                            if (FAILED(arr->GetElement(i, &el)) || !el) continue;

                            BSTR baid = nullptr;
                            el->get_CurrentAutomationId(&baid);
                            std::wstring aidL = baid ? toLowerW(std::wstring(baid, SysStringLen(baid))) : L"";
                            if (baid) SysFreeString(baid);

                            BSTR bn = nullptr;
                            el->get_CurrentName(&bn);
                            std::wstring nmL = bn ? toLowerW(std::wstring(bn, SysStringLen(bn))) : L"";
                            if (bn) SysFreeString(bn);

                            CONTROLTYPEID ctype = 0;
                            el->get_CurrentControlType(&ctype);

                            if (containsAny(nmL, {L"\u043e\u0446\u0435\u043d\u0438\u0442\u0435", L"\u043a\u0430\u0447\u0435\u0441\u0442\u0432", L"rate the quality", L"rate call", L"feedback"}) ||
                                aidL.find(L"feedbackwindow") != std::wstring::npos) {
                                hasRating = true;
                            }
                            if (inLeaveGrace && containsAny(nmL, {
                                    L"\u0432\u044b\u0439\u0442\u0438 \u0438\u0437 \u0432\u0441\u0442\u0440\u0435\u0447",
                                    L"\u043f\u043e\u043a\u0438\u043d\u0443\u0442\u044c \u0432\u0441\u0442\u0440\u0435\u0447",
                                    L"leave the meeting", L"leave meeting"
                                })) {
                                hasLeaveConfirm = true;
                            }
                            if (containsAny(nmL, {L"\u0434\u043b\u044f \u0432\u0441\u0435\u0445", L"for all"})) {
                                dangerSkip = true;
                            }
                            if (!hasRating && !hasLeaveConfirm && containsAny(nmL, {
                                    L"\u044d\u043a\u0440\u0430\u043d", L"\u0432\u044b\u0431\u0440\u0430\u0442\u044c", L"\u043f\u043e\u0434\u0435\u043b\u0438\u0442\u044c\u0441\u044f",
                                    L"\u043d\u0430\u0441\u0442\u0440\u043e\u0439\u043a", L"\u0432\u0445\u043e\u0434", L"\u0432\u043e\u0439\u0442\u0438"
                                })) {
                                isLegitDialog = true;
                            }

                            const bool isBtnLike = (ctype == UIA_ButtonControlTypeId || ctype == UIA_HyperlinkControlTypeId ||
                                                    ctype == UIA_CustomControlTypeId || ctype == UIA_TextControlTypeId);
                            const bool isBarBtn = endsWithW(aidL, L".endcallbutton") || endsWithW(aidL, L".microphonebutton") ||
                                                  endsWithW(aidL, L".camerabutton") || endsWithW(aidL, L".screencastbutton");
                            if (isBtnLike && !isBarBtn && !containsAny(nmL, {L"\u0434\u043b\u044f \u0432\u0441\u0435\u0445", L"for all"})) {
                                if (!ratingBtn && (aidL.find(L"feedbackwindow_cancel") != std::wstring::npos ||
                                    containsAny(nmL, {L"\u043f\u0440\u043e\u043f\u0443\u0441\u0442", L"\u043d\u0435 \u0441\u0435\u0439\u0447\u0430\u0441", L"\u0437\u0430\u043a\u0440\u044b\u0442\u044c", L"\u043e\u0442\u043c\u0435\u043d", L"skip", L"not now", L"close", L"cancel"}))) {
                                    ratingBtn = el;
                                    ratingBtn->AddRef();
                                } else if (!leaveBtn && !containsAny(nmL, {L"\u043e\u0442\u043c\u0435\u043d", L"cancel"}) &&
                                    (containsAny(nmL, {L"\u0432\u044b\u0439\u0442\u0438", L"\u043f\u043e\u043a\u0438\u043d\u0443\u0442\u044c", L"leave"}) || nmL == L"\u0434\u0430")) {
                                    leaveBtn = el;
                                    leaveBtn->AddRef();
                                }
                            }
                            el->Release();
                        }
                        arr->Release();
                    }
                    root->Release();
                }
            }

            if (isLegitDialog && !hasRating && !hasLeaveConfirm) {
                removeCloakedUncloak(h);
            } else if (hasRating) {
                cloakIfNeeded(h, true);
                if (ratingBtn) clickUiaElement(ratingBtn);
                PostMessageW(h, WM_CLOSE, 0, 0);
            } else if (hasLeaveConfirm && !dangerSkip) {
                cloakIfNeeded(h, true);
                if (leaveBtn) clickUiaElement(leaveBtn);
            }

            if (ratingBtn) ratingBtn->Release();
            if (leaveBtn) leaveBtn->Release();
        }
        if (trueCond) trueCond->Release();
        if (uia) uia->Release();
    }

    // Safety cleanup: drop destroyed/hidden entries, and uncloak unconfirmed popups after 300ms
    const DWORD cleanNow = GetTickCount();
    for (auto it = cloakedPopups_.begin(); it != cloakedPopups_.end(); ) {
        if (!IsWindow(it->hwnd) || !IsWindowVisible(it->hwnd)) {
            it = cloakedPopups_.erase(it);
        } else if (!it->confirmedDismiss && (cleanNow - it->cloakedTick >= 300)) {
            uncloakPopup(it->hwnd, it->origExStyle);
            it = cloakedPopups_.erase(it);
        } else {
            ++it;
        }
    }
}

bool CallWindowManager::isScreencastButtonSharing(int toggleState, const std::wstring& nameLower, const std::wstring& helpLower) {
    const std::wstring combined = nameLower + L" " + helpLower;
    const bool isIdleText = containsAny(combined, {
        L"\u043d\u0430\u0447\u0430\u0442\u044c",          // начать
        L"\u043f\u043e\u0447\u0430\u0442\u0438",          // почати
        L"\u0432\u044b\u0431\u0440\u0430\u0442\u044c \u044d\u043a\u0440\u0430\u043d", // выбрать экран
        L"start sharing",
        L"start screen"
    });
    const bool activeByText = containsAny(combined, {
        L"\u043e\u0441\u0442\u0430\u043d\u043e\u0432",      // останов
        L"\u043f\u0440\u0435\u043a\u0440\u0430\u0442",      // прекрат
        L"\u0437\u0430\u0432\u0435\u0440\u0448",            // заверш
        L"\u0437\u0430\u043a\u043e\u043d\u0447\u0438\u0442\u044c", // закончить
        L"\u0437\u0430\u043a\u0456\u043d\u0447\u0438\u0442\u0438", // закінчити
        L"\u0441\u0442\u043e\u043f",                        // стоп
        L"stop",
        L"\u0438\u0434\u0451\u0442 \u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440", // идёт демонстр
        L"\u0438\u0434\u0435\u0442 \u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440", // идет демонстр
        L"\u0439\u0434\u0435 \u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440",       // йде демонстр
        L"\u0432\u044b \u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440", // вы демонстр
        L"\u0432\u044b \u0434\u0435\u043b\u0438\u0442\u0435\u0441\u044c", // вы делитесь
        L"screen sharing on"
    });
    if (activeByText) return true;
    return (toggleState == 1) && !isIdleText;
}

void CallWindowManager::inspectLiveCallState(HWND ch, bool isHidden) {
    if (!ch || !IsWindow(ch)) return;
    {
        std::string ttl = wideToUtf8(getWinTextW(ch));
        std::lock_guard<std::mutex> lk(statusMtx_);
        cachedCallTitle_ = std::move(ttl);
    }
    const bool hasChildDlg = hasVisibleOwnedChildDialog(ch);
    hasCallChildDialog_.store(hasChildDlg);
    IUIAutomation* uia = nullptr;
    if (FAILED(CoCreateInstance(__uuidof(CUIAutomation), nullptr, CLSCTX_INPROC_SERVER,
                                __uuidof(IUIAutomation), reinterpret_cast<void**>(&uia))) || !uia) {
        return;
    }
    IUIAutomationElement* root = nullptr;
    bool sharing = false;
    bool screencastFound = false;
    int micT = -1;
    int camT = -1;
    int pCount = 0;
    RECT winRc{};
    GetWindowRect(ch, &winRc);
    int minControlTop = 0x7fffffff;
    bool hasHorizScroll = false;

    const DWORD nowInspect = GetTickCount();
    const bool checkPopups = authReady_.load() && !classicMode_.load() &&
                             (nowInspect - lastPopupSweepTick_ >= 1500) && !hasChildDlg;
    bool hasRatingText = false;
    bool hasConfirmLeaveText = false;
    bool popupDangerSkip = false;
    IUIAutomationElement* ratingDismissBtn = nullptr;
    IUIAutomationElement* leaveDismissBtn = nullptr;

    if (SUCCEEDED(uia->ElementFromHandle(ch, &root)) && root) {
        IUIAutomationCondition* trueCond = nullptr;
        uia->CreateTrueCondition(&trueCond);
        IUIAutomationElementArray* arr = nullptr;
        if (SUCCEEDED(root->FindAll(TreeScope_Descendants, trueCond, &arr)) && arr) {
            int len = 0;
            arr->get_Length(&len);
            for (int i = 0; i < len; ++i) {
                IUIAutomationElement* el = nullptr;
                if (FAILED(arr->GetElement(i, &el)) || !el) continue;

                CONTROLTYPEID ctype = 0;
                el->get_CurrentControlType(&ctype);
                if (ctype == UIA_ScrollBarControlTypeId) {
                    RECT sb{};
                    if (SUCCEEDED(el->get_CurrentBoundingRectangle(&sb))) {
                        int sbW = sb.right - sb.left;
                        int sbH = sb.bottom - sb.top;
                        if (sbW >= 80 && sbH > 0 && sbW > sbH * 2) {
                            hasHorizScroll = true;
                        } else if (sbH >= 80 && sbW > 0 && sbW <= 28 && sbH > sbW * 2 && sb.right >= winRc.right - 28) {
                            measuredCropRight_.store((std::max)(measuredCropRight_.load(), (std::min)(28, static_cast<int>(winRc.right - sb.left))));
                        }
                    }
                }

                BSTR bautoid = nullptr;
                el->get_CurrentAutomationId(&bautoid);
                std::wstring aidLower = bautoid ? toLowerW(std::wstring(bautoid, SysStringLen(bautoid))) : L"";
                if (bautoid) SysFreeString(bautoid);

                BSTR bname = nullptr;
                el->get_CurrentName(&bname);
                std::wstring nameLower = bname ? toLowerW(std::wstring(bname, SysStringLen(bname))) : L"";
                if (bname) SysFreeString(bname);

                bool isCtrlBarEl = false;
                if (endsWithW(aidLower, L".controlpanelwidget")) {
                    isCtrlBarEl = true;
                } else if (endsWithW(aidLower, L".microphonebutton")) {
                    micT = getUiaToggleState(el);
                    isCtrlBarEl = true;
                } else if (endsWithW(aidLower, L".camerabutton")) {
                    camT = getUiaToggleState(el);
                    isCtrlBarEl = true;
                } else if (endsWithW(aidLower, L".participantsbutton.badgelabel")) {
                    if (!nameLower.empty()) {
                        pCount = static_cast<int>(std::wcstol(nameLower.c_str(), nullptr, 10));
                    }
                    isCtrlBarEl = true;
                } else if (endsWithW(aidLower, L".screencastbutton")) {
                    screencastFound = true;
                    int scT = getUiaToggleState(el);
                    BSTR bhelp = nullptr;
                    el->get_CurrentHelpText(&bhelp);
                    std::wstring helpLower = bhelp ? toLowerW(std::wstring(bhelp, SysStringLen(bhelp))) : L"";
                    if (bhelp) SysFreeString(bhelp);
                    if (isScreencastButtonSharing(scT, nameLower, helpLower)) sharing = true;
                    isCtrlBarEl = true;
                } else if (aidLower.find(L"stopscreencast") != std::wstring::npos) {
                    BOOL offscreen = FALSE;
                    el->get_CurrentIsOffscreen(&offscreen);
                    RECT sbr{};
                    if (!offscreen && SUCCEEDED(el->get_CurrentBoundingRectangle(&sbr)) &&
                        sbr.right > sbr.left && sbr.bottom > sbr.top) {
                        sharing = true;
                        screencastFound = true;
                    }
                } else if (endsWithW(aidLower, L".endcallbutton") ||
                           endsWithW(aidLower, L".participantsbutton") ||
                           endsWithW(aidLower, L".menubutton") ||
                           endsWithW(aidLower, L".invitebutton") ||
                           endsWithW(aidLower, L".chatbutton")) {
                    isCtrlBarEl = true;
                } else if (checkPopups) {
                    if (containsAny(nameLower, {L"\u043e\u0446\u0435\u043d\u0438\u0442\u0435 \u043a\u0430\u0447\u0435\u0441\u0442\u0432", L"\u043e\u0446\u0435\u043d\u0438\u0442\u0435 \u0437\u0432\u043e\u043d\u043e\u043a", L"rate call", L"rate the call"})) {
                        hasRatingText = true;
                    }
                    if (containsAny(nameLower, {L"\u0432\u044b\u0439\u0442\u0438 \u0438\u0437 \u0432\u0441\u0442\u0440\u0435\u0447", L"\u043f\u043e\u043a\u0438\u043d\u0443\u0442\u044c \u0432\u0441\u0442\u0440\u0435\u0447", L"leave meeting", L"leave the meeting"})) {
                        hasConfirmLeaveText = true;
                    }
                    if (containsAny(nameLower, {L"\u0434\u043b\u044f \u0432\u0441\u0435\u0445", L"for all"})) {
                        popupDangerSkip = true;
                    }
                    if ((ctype == UIA_ButtonControlTypeId || ctype == UIA_HyperlinkControlTypeId || ctype == UIA_CustomControlTypeId) &&
                        !containsAny(nameLower, {L"\u0434\u043b\u044f \u0432\u0441\u0435\u0445", L"for all", L"\u043e\u0442\u043c\u0435\u043d", L"cancel"})) {
                        if (!ratingDismissBtn && containsAny(nameLower, {L"\u043f\u0440\u043e\u043f\u0443\u0441\u0442", L"\u043d\u0435 \u0441\u0435\u0439\u0447\u0430\u0441", L"\u0437\u0430\u043a\u0440\u044b\u0442\u044c", L"skip", L"not now", L"close"})) {
                            ratingDismissBtn = el;
                            ratingDismissBtn->AddRef();
                        } else if (!leaveDismissBtn && containsAny(nameLower, {L"\u0432\u044b\u0439\u0442\u0438", L"\u043f\u043e\u043a\u0438\u043d\u0443\u0442\u044c", L"leave"})) {
                            leaveDismissBtn = el;
                            leaveDismissBtn->AddRef();
                        }
                    }
                }

                if (isCtrlBarEl) {
                    RECT br{};
                    if (SUCCEEDED(el->get_CurrentBoundingRectangle(&br)) &&
                        br.right > br.left && br.bottom > br.top &&
                        br.top > winRc.top + 80 && br.top < winRc.bottom) {
                        minControlTop = (std::min)(minControlTop, static_cast<int>(br.top));
                    }
                }

                if (containsAny(nameLower, {
                        L"\u043e\u0441\u0442\u0430\u043d\u043e\u0432\u0438\u0442\u044c \u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440",
                        L"\u043f\u0440\u0435\u043a\u0440\u0430\u0442\u0438\u0442\u044c \u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440",
                        L"\u0432\u044b \u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440",
                        L"\u0438\u0434\u0451\u0442 \u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440",
                        L"\u0438\u0434\u0435\u0442 \u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440",
                        L"stop sharing"
                    })) {
                    sharing = true;
                }
                el->Release();
            }
            arr->Release();
        }
        if (checkPopups) {
            if (hasRatingText && ratingDismissBtn) {
                clickUiaElement(ratingDismissBtn);
                lastPopupSweepTick_ = nowInspect;
            } else if (hasConfirmLeaveText && !popupDangerSkip && (nowInspect < leaveDismissUntil_.load()) && leaveDismissBtn) {
                clickUiaElement(leaveDismissBtn);
                lastPopupSweepTick_ = nowInspect;
            }
        }
        if (ratingDismissBtn) ratingDismissBtn->Release();
        if (leaveDismissBtn) leaveDismissBtn->Release();
        if (trueCond) trueCond->Release();
        root->Release();
    }
    uia->Release();
    if (!sharing) {
        HWND mh = mainHwnd_.load();
        EnumCtx sctx{targetPid_, {}};
        EnumWindows(enumAllPidWindowsProc, reinterpret_cast<LPARAM>(&sctx));
        for (HWND h : sctx.hwnds) {
            if (h == ch || h == mh || !IsWindowVisible(h)) continue;
            std::wstring tl = toLowerW(getWinTextW(h));
            if (containsAny(tl, {
                    L"\u043e\u0441\u0442\u0430\u043d\u043e\u0432\u0438\u0442\u044c \u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440",
                    L"\u0437\u0430\u043a\u043e\u043d\u0447\u0438\u0442\u044c \u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440",
                    L"\u0438\u0434\u0451\u0442 \u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440",
                    L"\u0438\u0434\u0435\u0442 \u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440",
                    L"\u0432\u044b \u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440",
                    L"stop sharing",
                    L"screen sharing on"
                })) {
                sharing = true;
                screencastFound = true;
                break;
            }
        }
    }
    if (!isHidden) {
        if (minControlTop != 0x7fffffff && minControlTop < winRc.bottom) {
            int dist = static_cast<int>(winRc.bottom) - minControlTop + 10;
            if (dist >= 60 && dist <= 260) {
                measuredCropBottom_.store(dist);
            }
        }
        if (hasHorizScroll) {
            int curW = static_cast<int>(winRc.right - winRc.left);
            int nextMin = (std::min)(1400, curW + 120);
            int prevMin = measuredMinCallW_.load();
            if (nextMin > prevMin) measuredMinCallW_.store(nextMin);
        }
        // Sample rightmost 36px strip ONCE per (cw, chH) via single DIB BitBlt instead of 87 GetPixel stalls
        RECT cliRc{};
        if (GetClientRect(ch, &cliRc)) {
            int cw = cliRc.right - cliRc.left;
            int chH = cliRc.bottom - cliRc.top;
            if (cw > 80 && chH > 80 && (cw != lastBlackW_ || chH != lastBlackH_)) {
                lastBlackW_ = cw;
                lastBlackH_ = chH;
                HDC hdc = GetDC(ch);
                if (hdc) {
                    HDC memDc = CreateCompatibleDC(hdc);
                    BITMAPINFO bmi{};
                    bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
                    bmi.bmiHeader.biWidth = 36;
                    bmi.bmiHeader.biHeight = -chH; // top-down
                    bmi.bmiHeader.biPlanes = 1;
                    bmi.bmiHeader.biBitCount = 32;
                    bmi.bmiHeader.biCompression = BI_RGB;
                    void* bits = nullptr;
                    HBITMAP hbm = memDc ? CreateDIBSection(memDc, &bmi, DIB_RGB_COLORS, &bits, nullptr, 0) : nullptr;
                    if (hbm && bits) {
                        HGDIOBJ oldBm = SelectObject(memDc, hbm);
                        if (BitBlt(memDc, 0, 0, 36, chH, hdc, cw - 36, 0, SRCCOPY)) {
                            const uint8_t* px = static_cast<const uint8_t*>(bits);
                            const int stride = 36 * 4;
                            int rows[3] = { chH / 4, chH / 2, (chH * 3) / 4 };
                            bool interiorDarkNotBlack = false;
                            for (int rIdx = 0; rIdx < 3; ++rIdx) {
                                const uint8_t* p0 = px + rows[rIdx] * stride; // x = cw - 36
                                if (p0[2] > 8 || p0[1] > 8 || p0[0] > 8) {
                                    interiorDarkNotBlack = true;
                                    break;
                                }
                            }
                            if (interiorDarkNotBlack) {
                                int minBlackRun = 28;
                                for (int rIdx = 0; rIdx < 3; ++rIdx) {
                                    const uint8_t* row = px + rows[rIdx] * stride;
                                    int run = 0;
                                    for (int dx = 1; dx <= 28; ++dx) {
                                        const uint8_t* p = row + (36 - dx) * 4;
                                        if (p[2] <= 4 && p[1] <= 4 && p[0] <= 4) ++run;
                                        else break;
                                    }
                                    if (run < minBlackRun) minBlackRun = run;
                                }
                                if (minBlackRun >= 2 && minBlackRun <= 28) {
                                    measuredBlackRight_.store(minBlackRun);
                                }
                            }
                        }
                        SelectObject(memDc, oldBm);
                    }
                    if (hbm) DeleteObject(hbm);
                    if (memDc) DeleteDC(memDc);
                    ReleaseDC(ch, hdc);
                }
            }
        }
    }
    isScreenSharing_.store(sharing);
    screencastKnown_.store(screencastFound);
    micToggleOn_.store(micT);
    camToggleOn_.store(camT);
    participantsBadge_.store(pCount);
}

std::string CallWindowManager::invokeUiaAction(const std::string& action) {
    HWND ch = callHwnd_.load();
    if (!ch || !IsWindow(ch)) {
        return R"({"ok":false,"reason":"no_call_window"})";
    }

    IUIAutomation* uia = nullptr;
    HRESULT hr = CoCreateInstance(__uuidof(CUIAutomation), nullptr, CLSCTX_INPROC_SERVER,
                                  __uuidof(IUIAutomation), reinterpret_cast<void**>(&uia));
    if (FAILED(hr) || !uia) return R"({"ok":false,"reason":"uia_init_failed"})";

    IUIAutomationElement* root = nullptr;
    hr = uia->ElementFromHandle(ch, &root);
    if (FAILED(hr) || !root) {
        uia->Release();
        return R"({"ok":false,"reason":"element_from_handle_failed"})";
    }

    IUIAutomationCondition* trueCond = nullptr;
    uia->CreateTrueCondition(&trueCond);
    IUIAutomationElementArray* arr = nullptr;
    root->FindAll(TreeScope_Descendants, trueCond, &arr);

    std::wstring targetAidSuffix;
    std::vector<std::wstring> needles;
    int wantMicState = -1; // 1=muted, 0=unmuted
    if (action == "mic_mute_on" || action == "mic_mute_off" || action == "mute" || action == "unmute" || action == "toggle_mic") {
        targetAidSuffix = L".microphonebutton";
        needles = {L"\u043c\u0438\u043a\u0440\u043e\u0444\u043e\u043d", L"mic", L"mute"};
        if (action == "mic_mute_on") wantMicState = 1;
        else if (action == "mic_mute_off") wantMicState = 0;
    } else if (action == "cam_on" || action == "cam_off" || action == "toggle_cam") {
        targetAidSuffix = L".camerabutton";
        needles = {L"\u043a\u0430\u043c\u0435\u0440", L"camera", L"\u0432\u0438\u0434\u0435\u043e", L"video"};
    } else if (action == "share_start" || action == "share_stop" || action == "toggle_share") {
        targetAidSuffix = L".screencastbutton";
        needles = {L"\u0434\u0435\u043c\u043e\u043d\u0441\u0442\u0440", L"\u043f\u043e\u0434\u0435\u043b\u0438\u0442", L"\u044d\u043a\u0440\u0430\u043d", L"share", L"screen"};
        shareLaunchGraceUntil_.store(GetTickCount() + 12000);
    } else if (action == "leave") {
        targetAidSuffix = L".endcallbutton";
        needles = {L"\u0432\u044b\u0439\u0442\u0438", L"\u043f\u043e\u043a\u0438\u043d\u0443\u0442\u044c", L"\u0437\u0430\u0432\u0435\u0440\u0448", L"leave", L"hang", L"end"};
    } else if (action == "open_menu") {
        targetAidSuffix = L".menubutton";
    } else if (action == "toggle_participants") {
        targetAidSuffix = L".participantsbutton";
    } else if (action == "invite") {
        targetAidSuffix = L".invitebutton";
    }

    if (!IsWindowEnabled(ch)) {
        EnableWindow(ch, TRUE);
    }

    if (action == "leave") {
        leaveDismissUntil_.store(GetTickCount() + 7000);
        leavingCallHwnd_.store(ch);
        // Hide call window immediately via empty region (+ alpha cloak if undocked) so confirm/rating popups never flash visibly
        HRGN emptyRgn = CreateRectRgn(0, 0, 0, 0);
        if (emptyRgn && SetWindowRgn(ch, emptyRgn, TRUE) != 0) {
            rgnApplied_ = true;
            lastRgnX_ = lastRgnTop_ = lastRgnW_ = lastRgnH_ = lastRgnRad_ = 0;
        } else if (emptyRgn) {
            DeleteObject(emptyRgn);
        }
        if (!childParented_) {
            LONG_PTR ex = GetWindowLongPtrW(ch, GWL_EXSTYLE);
            SetWindowLongPtrW(ch, GWL_EXSTYLE, ex | WS_EX_LAYERED);
            SetLayeredWindowAttributes(ch, 0, 0, LWA_ALPHA);
        }
        currentlyHidden_.store(true);
    }

    bool clicked = false;
    std::string matchedName;
    if (arr) {
        int len = 0;
        arr->get_Length(&len);

        // Pass 1: Match exact AutomationId suffix (works reliably regardless of empty Name or localization!)
        if (!targetAidSuffix.empty()) {
            for (int i = 0; i < len && !clicked; ++i) {
                IUIAutomationElement* el = nullptr;
                if (FAILED(arr->GetElement(i, &el)) || !el) continue;

                BSTR bautoid = nullptr;
                el->get_CurrentAutomationId(&bautoid);
                std::wstring aid = bautoid ? std::wstring(bautoid, SysStringLen(bautoid)) : L"";
                if (bautoid) SysFreeString(bautoid);
                std::wstring aidLower = toLowerW(aid);

                if (endsWithW(aidLower, targetAidSuffix)) {
                    if (wantMicState != -1) {
                        int cur = getUiaToggleState(el);
                        if (cur == wantMicState) {
                            micToggleOn_.store(wantMicState);
                            clicked = true;
                            matchedName = "already_state";
                        } else {
                            bool wasHidden = currentlyHidden_.load();
                            if (wasHidden) EnableWindow(ch, TRUE);
                            if (clickUiaElement(el)) {
                                clicked = true;
                                matchedName = wideToUtf8(aid);
                                micToggleOn_.store(wantMicState);
                            }
                            if (wasHidden) EnableWindow(ch, FALSE);
                        }
                    } else if (clickUiaElement(el)) {
                        clicked = true;
                        matchedName = wideToUtf8(aid);
                    }
                }
                el->Release();
            }
        }

        // Pass 2: Fallback to localized Name substring matching
        if (!clicked && !needles.empty()) {
            for (int i = 0; i < len && !clicked; ++i) {
                IUIAutomationElement* el = nullptr;
                if (FAILED(arr->GetElement(i, &el)) || !el) continue;

                CONTROLTYPEID ctype = 0;
                el->get_CurrentControlType(&ctype);
                if (ctype == UIA_ButtonControlTypeId || ctype == UIA_CheckBoxControlTypeId || ctype == UIA_MenuItemControlTypeId) {
                    BSTR bname = nullptr;
                    el->get_CurrentName(&bname);
                    if (bname) {
                        std::wstring wname(bname, SysStringLen(bname));
                        SysFreeString(bname);
                        std::wstring lower = toLowerW(wname);
                        if (containsAny(lower, needles)) {
                            bool skip = false;
                            if (action == "leave" && containsAny(lower, {L"\u0434\u043b\u044f \u0432\u0441\u0435\u0445", L"for all"})) skip = true;
                            if (!skip) {
                                if (wantMicState != -1) {
                                    int cur = getUiaToggleState(el);
                                    if (cur == wantMicState) {
                                        micToggleOn_.store(wantMicState);
                                        clicked = true;
                                        matchedName = "already_state";
                                    } else {
                                        bool wasHidden = currentlyHidden_.load();
                                        if (wasHidden) EnableWindow(ch, TRUE);
                                        if (clickUiaElement(el)) {
                                            clicked = true;
                                            matchedName = wideToUtf8(wname);
                                            micToggleOn_.store(wantMicState);
                                        }
                                        if (wasHidden) EnableWindow(ch, FALSE);
                                    }
                                } else if (clickUiaElement(el)) {
                                    clicked = true;
                                    matchedName = wideToUtf8(wname);
                                }
                            }
                        }
                    }
                }
                el->Release();
            }
        }
        arr->Release();
    }

    // Auto-dismiss leave confirmation ("Выйти из встречи?" -> "Выйти", NEVER "Завершить для всех" or .endcallbutton!)
    // and any post-call quality rating dialog ("Оцените качество связи" -> "Пропустить" / "Не сейчас" / "Закрыть").
    if (clicked && action == "leave") {
        auto tryDismissLeaveOrRating = [&](IUIAutomationElement* searchRoot, HWND targetHwnd) -> bool {
            if (!searchRoot) return false;
            IUIAutomationElementArray* arr2 = nullptr;
            bool acted = false;
            if (SUCCEEDED(searchRoot->FindAll(TreeScope_Descendants, trueCond, &arr2)) && arr2) {
                int len2 = 0;
                arr2->get_Length(&len2);
                bool hasRatingText = false;
                bool hasConfirmLeaveText = false;
                for (int i = 0; i < len2; ++i) {
                    IUIAutomationElement* el = nullptr;
                    if (FAILED(arr2->GetElement(i, &el)) || !el) continue;
                    BSTR bn = nullptr;
                    el->get_CurrentName(&bn);
                    if (bn) {
                        std::wstring lw = toLowerW(std::wstring(bn, SysStringLen(bn)));
                        SysFreeString(bn);
                        if (containsAny(lw, {L"\u043e\u0446\u0435\u043d\u0438\u0442\u0435", L"\u043a\u0430\u0447\u0435\u0441\u0442\u0432", L"rate"})) {
                            hasRatingText = true;
                        }
                        if (containsAny(lw, {L"\u0432\u044b\u0439\u0442\u0438 \u0438\u0437 \u0432\u0441\u0442\u0440\u0435\u0447", L"\u043f\u043e\u043a\u0438\u043d\u0443\u0442\u044c \u0432\u0441\u0442\u0440\u0435\u0447", L"leave meeting", L"leave the meeting"})) {
                            hasConfirmLeaveText = true;
                        }
                    }
                    el->Release();
                }

                for (int i = 0; i < len2; ++i) {
                    IUIAutomationElement* el = nullptr;
                    if (FAILED(arr2->GetElement(i, &el)) || !el) continue;

                    BSTR baid = nullptr;
                    el->get_CurrentAutomationId(&baid);
                    std::wstring aidL = baid ? toLowerW(std::wstring(baid, SysStringLen(baid))) : L"";
                    if (baid) SysFreeString(baid);

                    // Strictly skip control-bar buttons so we NEVER re-click .endcallbutton itself!
                    if (endsWithW(aidL, L".endcallbutton") || endsWithW(aidL, L".microphonebutton") ||
                        endsWithW(aidL, L".camerabutton") || endsWithW(aidL, L".screencastbutton") ||
                        endsWithW(aidL, L".menubutton") || endsWithW(aidL, L".participantsbutton") ||
                        endsWithW(aidL, L".invitebutton")) {
                        el->Release();
                        continue;
                    }

                    CONTROLTYPEID ctype = 0;
                    el->get_CurrentControlType(&ctype);
                    if (ctype == UIA_ButtonControlTypeId || ctype == UIA_CustomControlTypeId ||
                        ctype == UIA_TextControlTypeId || ctype == UIA_HyperlinkControlTypeId) {
                        BSTR bname = nullptr;
                        el->get_CurrentName(&bname);
                        if (bname) {
                            std::wstring lower = toLowerW(std::wstring(bname, SysStringLen(bname)));
                            SysFreeString(bname);
                            if (containsAny(lower, {L"\u0434\u043b\u044f \u0432\u0441\u0435\u0445", L"for all", L"\u043e\u0442\u043c\u0435\u043d", L"cancel"})) {
                                el->Release();
                                continue;
                            }
                            bool wantLeaveClick = containsAny(lower, {L"\u0432\u044b\u0439\u0442\u0438", L"\u043f\u043e\u043a\u0438\u043d\u0443\u0442\u044c", L"leave"}) ||
                                                  (hasConfirmLeaveText && lower == L"\u0434\u0430");
                            bool wantRatingDismiss = hasRatingText && containsAny(lower, {
                                L"\u043f\u0440\u043e\u043f\u0443\u0441\u0442", L"\u043d\u0435 \u0441\u0435\u0439\u0447\u0430\u0441", L"\u0437\u0430\u043a\u0440\u044b\u0442\u044c",
                                L"skip", L"not now", L"close", L"dismiss"
                            });
                            if (wantLeaveClick || wantRatingDismiss) {
                                if (clickUiaElement(el)) {
                                    acted = true;
                                    el->Release();
                                    break;
                                }
                            }
                        }
                    }
                    el->Release();
                }
                arr2->Release();
            }
            if (!acted && targetHwnd && targetHwnd != ch) {
                std::wstring tLow = toLowerW(getWinTextW(targetHwnd));
                if (containsAny(tLow, {L"\u043e\u0446\u0435\u043d", L"\u043a\u0430\u0447\u0435\u0441\u0442\u0432", L"rate"})) {
                    if (GetWindow(targetHwnd, GW_OWNER) == nullptr) {
                        ShowWindow(targetHwnd, SW_HIDE);
                    }
                    PostMessageW(targetHwnd, WM_CLOSE, 0, 0);
                    acted = true;
                }
            }
            return acted;
        };

        bool postedClose = false;
        int afterClosedSweeps = 0;
        auto pumpMsgs = []() {
            MSG msg{};
            while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        };
        for (int attempt = 0; attempt < 35; ++attempt) {
            pumpMsgs();
            Sleep(20);
            pumpMsgs();
            if (IsWindow(ch)) {
                IUIAutomationElement* chRoot = nullptr;
                if (SUCCEEDED(uia->ElementFromHandle(ch, &chRoot)) && chRoot) {
                    tryDismissLeaveOrRating(chRoot, ch);
                    chRoot->Release();
                }
            }
            sweepSecondaryPopups();
            if (!IsWindow(ch) || !IsWindowVisible(ch)) {
                ++afterClosedSweeps;
                if (afterClosedSweeps >= 4) break;
                continue;
            }
            if (attempt == 14 && !postedClose && IsWindow(ch) && IsWindowVisible(ch)) {
                postedClose = true;
                PostMessageW(ch, WM_CLOSE, 0, 0);
            }
        }
    }

    if (trueCond) trueCond->Release();
    root->Release();
    uia->Release();

    if (!clicked && action == "leave") {
        PostMessageW(ch, WM_CLOSE, 0, 0);
        clicked = true;
        matchedName = "WM_CLOSE";
    }

    return std::string("{\"ok\":") + (clicked ? "true" : "false") +
           ",\"matched\":" + jsonEscape(matchedName) + "}";
}

std::string CallWindowManager::collectUiaDump() {
    HWND ch = callHwnd_.load();
    HWND target = (ch && IsWindow(ch)) ? ch : mainHwnd_.load();
    if (!target || !IsWindow(target)) return R"({"ok":false,"controls":[]})";

    IUIAutomation* uia = nullptr;
    if (FAILED(CoCreateInstance(__uuidof(CUIAutomation), nullptr, CLSCTX_INPROC_SERVER,
                                __uuidof(IUIAutomation), reinterpret_cast<void**>(&uia))) || !uia) {
        return R"({"ok":false,"controls":[]})";
    }

    IUIAutomationElement* root = nullptr;
    if (FAILED(uia->ElementFromHandle(target, &root)) || !root) {
        uia->Release();
        return R"({"ok":false,"controls":[]})";
    }

    IUIAutomationCondition* trueCond = nullptr;
    uia->CreateTrueCondition(&trueCond);
    IUIAutomationElementArray* arr = nullptr;
    root->FindAll(TreeScope_Descendants, trueCond, &arr);

    std::string out = "{\"ok\":true,\"isCallWindow\":" + std::string(ch ? "true" : "false") + ",\"controls\":[";
    bool first = true;
    if (arr) {
        int len = 0;
        arr->get_Length(&len);
        int limit = (std::min)(len, 120);
        for (int i = 0; i < limit; ++i) {
            IUIAutomationElement* el = nullptr;
            if (FAILED(arr->GetElement(i, &el)) || !el) continue;
            CONTROLTYPEID ctype = 0;
            el->get_CurrentControlType(&ctype);
            BSTR bname = nullptr;
            el->get_CurrentName(&bname);
            BSTR bautoid = nullptr;
            el->get_CurrentAutomationId(&bautoid);
            std::wstring wname = bname ? std::wstring(bname, SysStringLen(bname)) : L"";
            std::wstring waid = bautoid ? std::wstring(bautoid, SysStringLen(bautoid)) : L"";
            if (bname) SysFreeString(bname);
            if (bautoid) SysFreeString(bautoid);
            if (!wname.empty() || !waid.empty()) {
                if (!first) out.push_back(',');
                first = false;
                out += "{\"type\":" + std::to_string(ctype) +
                       ",\"name\":" + jsonEscape(wideToUtf8(wname)) +
                       ",\"autoId\":" + jsonEscape(wideToUtf8(waid)) + "}";
            }
            el->Release();
        }
        arr->Release();
    }
    out += "]}";

    if (trueCond) trueCond->Release();
    root->Release();
    uia->Release();
    return out;
}

} // namespace tc
