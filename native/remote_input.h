#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <mutex>
#include <string>
#include <unordered_set>
#include <vector>
#include "json_util.h"

namespace tc {

class RemoteInputInjector {
public:
    ~RemoteInputInjector() {
        releaseAll();
    }

    static bool isDangerousKeyCombo(uint16_t vk, bool alt, bool ctrl, bool win, bool shift) {
        if (alt && vk == VK_F4) return true;
        if (win && (vk == 'R' || vk == 'r' || vk == 'L' || vk == 'l' || vk == 'X' || vk == 'x')) return true;
        if (ctrl && shift && vk == VK_ESCAPE) return true;
        if (ctrl && alt && vk == VK_DELETE) return true;
        return false;
    }

    bool isActive() const {
        return active_.load();
    }

    void setConfigFromJson(const std::string& body) {
        bool en = tc::extractJsonBool(body, "enabled", false);
        std::string srcId = tc::extractJsonString(body, "sourceId");
        bool allowKb = tc::extractJsonBool(body, "allowKeyboard", true);
        bool blockDmg = tc::extractJsonBool(body, "blockDangerous", true);
        bool allowClip = tc::extractJsonBool(body, "allowClipboard", false);

        std::lock_guard<std::mutex> lk(mtx_);
        if (!srcId.empty()) sourceId_ = srcId;
        cachedMonitors_.clear();
        cachedMonitorsTick_ = 0;
        allowKeyboard_ = allowKb;
        blockDangerous_ = blockDmg;
        allowClipboard_ = allowClip;
        if (!en) {
            releaseAllLocked();
            active_.store(false);
        } else {
            active_.store(true);
        }
    }

    // Ultra-low-latency binary input injection called directly from HdStreamManager WebSocket thread
    // pktType: 0x10=move, 0x11=mousebtn(p1=isDown, p2=btn), 0x12=wheel(p1=dy), 0x13=key(p1=isDown, p2=vk)
    bool injectFast(uint8_t pktType, float nx, float ny, int32_t param1, int32_t param2) {
        if (!active_.load()) return false;
        std::lock_guard<std::mutex> lk(mtx_);
        if (!active_.load()) return false;

        if (pktType == 0x10 || pktType == 0x11 || pktType == 0x12) {
            double cnx = (std::max)(0.0, (std::min)(1.0, static_cast<double>(nx)));
            double cny = (std::max)(0.0, (std::min)(1.0, static_cast<double>(ny)));
            RECT tgt = resolveTargetRectLocked();
            LONG tgtW = (std::max)(1L, tgt.right - tgt.left);
            LONG tgtH = (std::max)(1L, tgt.bottom - tgt.top);
            LONG sx = tgt.left + static_cast<LONG>(std::llround(cnx * static_cast<double>(tgtW - 1)));
            LONG sy = tgt.top + static_cast<LONG>(std::llround(cny * static_cast<double>(tgtH - 1)));

            int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
            int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
            int vw = (std::max)(1, GetSystemMetrics(SM_CXVIRTUALSCREEN));
            int vh = (std::max)(1, GetSystemMetrics(SM_CYVIRTUALSCREEN));
            LONG absX = static_cast<LONG>(std::llround((static_cast<double>(sx - vx) * 65535.0) / static_cast<double>((std::max)(1, vw - 1))));
            LONG absY = static_cast<LONG>(std::llround((static_cast<double>(sy - vy) * 65535.0) / static_cast<double>((std::max)(1, vh - 1))));

            INPUT mi{};
            mi.type = INPUT_MOUSE;
            mi.mi.dx = (std::max)(0L, (std::min)(65535L, absX));
            mi.mi.dy = (std::max)(0L, (std::min)(65535L, absY));
            mi.mi.dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;

            if (pktType == 0x11) {
                bool isDown = (param1 != 0);
                int btn = param2;
                if (btn == 0) mi.mi.dwFlags |= (isDown ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_LEFTUP);
                else if (btn == 2) mi.mi.dwFlags |= (isDown ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_RIGHTUP);
                else if (btn == 1) mi.mi.dwFlags |= (isDown ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_MIDDLEUP);
                else if (btn == 3 || btn == 4) {
                    mi.mi.dwFlags |= (isDown ? MOUSEEVENTF_XDOWN : MOUSEEVENTF_XUP);
                    mi.mi.mouseData = (btn == 3) ? XBUTTON1 : XBUTTON2;
                }
                if (btn >= 0 && btn <= 4) {
                    if (isDown) heldMouseMask_ |= (1u << btn);
                    else heldMouseMask_ &= ~(1u << btn);
                }
            } else if (pktType == 0x12 && param1 != 0) {
                int delta = (param1 > 0) ? -WHEEL_DELTA : WHEEL_DELTA;
                if (std::abs(param1) >= 20) delta = std::clamp(-param1, -WHEEL_DELTA * 4, WHEEL_DELTA * 4);
                mi.mi.dwFlags |= MOUSEEVENTF_WHEEL;
                mi.mi.mouseData = static_cast<DWORD>(delta);
            }
            return SendInput(1, &mi, sizeof(INPUT)) == 1;
        }

        if (pktType == 0x13) {
            if (!allowKeyboard_) return false;
            if (param2 <= 0 || param2 > 254) return false;
            uint16_t vk = static_cast<uint16_t>(param2);
            bool isDown = (param1 != 0);
            bool alt = isKeyHeldLocked(VK_MENU) || isKeyHeldLocked(VK_LMENU) || isKeyHeldLocked(VK_RMENU);
            bool ctrl = isKeyHeldLocked(VK_CONTROL) || isKeyHeldLocked(VK_LCONTROL) || isKeyHeldLocked(VK_RCONTROL);
            bool win = isKeyHeldLocked(VK_LWIN) || isKeyHeldLocked(VK_RWIN);
            bool shift = isKeyHeldLocked(VK_SHIFT) || isKeyHeldLocked(VK_LSHIFT) || isKeyHeldLocked(VK_RSHIFT);
            if (isDown && blockDangerous_ && isDangerousKeyCombo(vk, alt, ctrl, win, shift)) return false;
            if (isDown) heldKeys_.insert(vk);
            else heldKeys_.erase(vk);

            INPUT ki{};
            ki.type = INPUT_KEYBOARD;
            ki.ki.wVk = vk;
            ki.ki.wScan = static_cast<WORD>(MapVirtualKeyW(vk, MAPVK_VK_TO_VSC));
            ki.ki.dwFlags = (isDown ? 0u : KEYEVENTF_KEYUP) | (isExtendedVk(vk) ? KEYEVENTF_EXTENDEDKEY : 0u);
            return SendInput(1, &ki, sizeof(INPUT)) == 1;
        }
        return false;
    }

    void disableAndRelease() {
        std::lock_guard<std::mutex> lk(mtx_);
        releaseAllLocked();
        active_.store(false);
    }

    void releaseAll() {
        std::lock_guard<std::mutex> lk(mtx_);
        releaseAllLocked();
    }

    std::string injectJson(const std::string& body) {
        if (!active_.load()) {
            return R"({"ok":false,"error":"inactive"})";
        }
        std::string t = tc::extractJsonString(body, "t");
        if (t.empty()) return R"({"ok":false,"error":"missing_type"})";

        std::lock_guard<std::mutex> lk(mtx_);
        if (!active_.load()) {
            return R"({"ok":false,"error":"inactive"})";
        }

        if (t == "move" || t == "down" || t == "up" || t == "wheel") {
            double nx = tc::extractJsonDouble(body, "nx", 0.5);
            double ny = tc::extractJsonDouble(body, "ny", 0.5);
            nx = (std::max)(0.0, (std::min)(1.0, nx));
            ny = (std::max)(0.0, (std::min)(1.0, ny));

            RECT tgt = resolveTargetRectLocked();
            LONG tgtW = (std::max)(1L, tgt.right - tgt.left);
            LONG tgtH = (std::max)(1L, tgt.bottom - tgt.top);
            LONG sx = tgt.left + static_cast<LONG>(std::llround(nx * static_cast<double>(tgtW - 1)));
            LONG sy = tgt.top + static_cast<LONG>(std::llround(ny * static_cast<double>(tgtH - 1)));

            int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
            int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
            int vw = (std::max)(1, GetSystemMetrics(SM_CXVIRTUALSCREEN));
            int vh = (std::max)(1, GetSystemMetrics(SM_CYVIRTUALSCREEN));

            LONG absX = static_cast<LONG>(std::llround((static_cast<double>(sx - vx) * 65535.0) / static_cast<double>((std::max)(1, vw - 1))));
            LONG absY = static_cast<LONG>(std::llround((static_cast<double>(sy - vy) * 65535.0) / static_cast<double>((std::max)(1, vh - 1))));

            INPUT mi{};
            mi.type = INPUT_MOUSE;
            mi.mi.dx = (std::max)(0L, (std::min)(65535L, absX));
            mi.mi.dy = (std::max)(0L, (std::min)(65535L, absY));
            mi.mi.dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;

            if (t == "down" || t == "up") {
                int btn = tc::extractJsonInt(body, "btn", 0);
                bool isDown = (t == "down");
                if (btn == 0) {
                    mi.mi.dwFlags |= (isDown ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_LEFTUP);
                } else if (btn == 2) {
                    mi.mi.dwFlags |= (isDown ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_RIGHTUP);
                } else if (btn == 1) {
                    mi.mi.dwFlags |= (isDown ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_MIDDLEUP);
                } else if (btn == 3 || btn == 4) {
                    mi.mi.dwFlags |= (isDown ? MOUSEEVENTF_XDOWN : MOUSEEVENTF_XUP);
                    mi.mi.mouseData = (btn == 3) ? XBUTTON1 : XBUTTON2;
                }
                if (btn >= 0 && btn <= 4) {
                    if (isDown) heldMouseMask_ |= (1u << btn);
                    else heldMouseMask_ &= ~(1u << btn);
                }
            } else if (t == "wheel") {
                int dy = tc::extractJsonInt(body, "dy", 0);
                if (dy != 0) {
                    int delta = (dy > 0) ? -WHEEL_DELTA : WHEEL_DELTA;
                    if (std::abs(dy) >= 20) {
                        delta = std::clamp(-dy, -WHEEL_DELTA * 4, WHEEL_DELTA * 4);
                    }
                    mi.mi.dwFlags |= MOUSEEVENTF_WHEEL;
                    mi.mi.mouseData = static_cast<DWORD>(delta);
                }
            }
            UINT sent = SendInput(1, &mi, sizeof(INPUT));
            return std::string("{\"ok\":") + (sent == 1 ? "true" : "false") + "}";
        }

        if (t == "keydown" || t == "keyup") {
            if (!allowKeyboard_) {
                return R"({"ok":false,"blocked":"keyboard_disabled"})";
            }
            int vkInt = tc::extractJsonInt(body, "vk", 0);
            if (vkInt <= 0 || vkInt > 254) {
                return R"({"ok":false,"error":"invalid_vk"})";
            }
            uint16_t vk = static_cast<uint16_t>(vkInt);
            bool isDown = (t == "keydown");

            bool alt = isKeyHeldLocked(VK_MENU) || isKeyHeldLocked(VK_LMENU) || isKeyHeldLocked(VK_RMENU);
            bool ctrl = isKeyHeldLocked(VK_CONTROL) || isKeyHeldLocked(VK_LCONTROL) || isKeyHeldLocked(VK_RCONTROL);
            bool win = isKeyHeldLocked(VK_LWIN) || isKeyHeldLocked(VK_RWIN);
            bool shift = isKeyHeldLocked(VK_SHIFT) || isKeyHeldLocked(VK_LSHIFT) || isKeyHeldLocked(VK_RSHIFT);

            if (isDown && blockDangerous_ && isDangerousKeyCombo(vk, alt, ctrl, win, shift)) {
                return R"({"ok":false,"blocked":"dangerous_combo"})";
            }

            if (isDown) heldKeys_.insert(vk);
            else heldKeys_.erase(vk);

            INPUT ki{};
            ki.type = INPUT_KEYBOARD;
            ki.ki.wVk = vk;
            ki.ki.wScan = static_cast<WORD>(MapVirtualKeyW(vk, MAPVK_VK_TO_VSC));
            ki.ki.dwFlags = (isDown ? 0u : KEYEVENTF_KEYUP) | (isExtendedVk(vk) ? KEYEVENTF_EXTENDEDKEY : 0u);
            UINT sent = SendInput(1, &ki, sizeof(INPUT));
            return std::string("{\"ok\":") + (sent == 1 ? "true" : "false") + "}";
        }

        if (t == "clip") {
            if (!allowClipboard_) return R"({"ok":false,"blocked":"clipboard_disabled"})";
            std::string txt = tc::extractJsonString(body, "text");
            if (txt.empty() || txt.size() > 16384) return R"({"ok":false,"error":"invalid_clip"})";
            setClipboardUtf8(txt);
            return R"({"ok":true})";
        }

        return R"({"ok":false,"error":"unknown_type"})";
    }

private:
    static bool isExtendedVk(uint16_t vk) {
        switch (vk) {
            case VK_RMENU: case VK_RCONTROL: case VK_INSERT: case VK_DELETE:
            case VK_HOME: case VK_END: case VK_PRIOR: case VK_NEXT:
            case VK_LEFT: case VK_UP: case VK_RIGHT: case VK_DOWN:
            case VK_NUMLOCK: case VK_CANCEL: case VK_SNAPSHOT: case VK_DIVIDE:
            case VK_LWIN: case VK_RWIN: case VK_APPS:
                return true;
            default:
                return false;
        }
    }

    bool isKeyHeldLocked(uint16_t vk) const {
        return heldKeys_.find(vk) != heldKeys_.end();
    }

    RECT resolveTargetRectLocked() const {
        if (sourceId_.rfind("win:", 0) == 0) {
            unsigned long long hVal = std::strtoull(sourceId_.c_str() + 4, nullptr, 10);
            HWND hw = reinterpret_cast<HWND>(static_cast<uintptr_t>(hVal));
            if (hw && IsWindow(hw) && IsWindowVisible(hw)) {
                RECT rc{};
                if (GetClientRect(hw, &rc) && (rc.right - rc.left) > 20 && (rc.bottom - rc.top) > 20) {
                    POINT tl{rc.left, rc.top};
                    POINT br{rc.right, rc.bottom};
                    ClientToScreen(hw, &tl);
                    ClientToScreen(hw, &br);
                    return {tl.x, tl.y, br.x, br.y};
                }
            }
        }
        int wantIdx = 0;
        if (sourceId_.rfind("mon:", 0) == 0) {
            wantIdx = std::atoi(sourceId_.c_str() + 4);
        }
        DWORD now = GetTickCount();
        if (cachedMonitors_.empty() || (now - cachedMonitorsTick_) > 2000) {
            struct MonCtx { std::vector<RECT> rects; } mctx;
            EnumDisplayMonitors(nullptr, nullptr, [](HMONITOR, HDC, LPRECT lprc, LPARAM lp) -> BOOL {
                if (lprc) reinterpret_cast<MonCtx*>(lp)->rects.push_back(*lprc);
                return TRUE;
            }, reinterpret_cast<LPARAM>(&mctx));
            cachedMonitors_ = std::move(mctx.rects);
            cachedMonitorsTick_ = now;
        }
        if (!cachedMonitors_.empty()) {
            if (wantIdx >= 0 && wantIdx < static_cast<int>(cachedMonitors_.size())) {
                return cachedMonitors_[wantIdx];
            }
            return cachedMonitors_[0];
        }
        return {0, 0, (std::max)(640, GetSystemMetrics(SM_CXSCREEN)), (std::max)(480, GetSystemMetrics(SM_CYSCREEN))};
    }

    void releaseAllLocked() {
        std::vector<INPUT> seq;
        for (int btn = 0; btn <= 4; ++btn) {
            if ((heldMouseMask_ & (1u << btn)) == 0) continue;
            INPUT mi{};
            mi.type = INPUT_MOUSE;
            if (btn == 0) mi.mi.dwFlags = MOUSEEVENTF_LEFTUP;
            else if (btn == 2) mi.mi.dwFlags = MOUSEEVENTF_RIGHTUP;
            else if (btn == 1) mi.mi.dwFlags = MOUSEEVENTF_MIDDLEUP;
            else {
                mi.mi.dwFlags = MOUSEEVENTF_XUP;
                mi.mi.mouseData = (btn == 3) ? XBUTTON1 : XBUTTON2;
            }
            seq.push_back(mi);
        }
        heldMouseMask_ = 0;

        for (uint16_t vk : heldKeys_) {
            INPUT ki{};
            ki.type = INPUT_KEYBOARD;
            ki.ki.wVk = vk;
            ki.ki.wScan = static_cast<WORD>(MapVirtualKeyW(vk, MAPVK_VK_TO_VSC));
            ki.ki.dwFlags = KEYEVENTF_KEYUP | (isExtendedVk(vk) ? KEYEVENTF_EXTENDEDKEY : 0u);
            seq.push_back(ki);
        }
        heldKeys_.clear();

        if (!seq.empty()) {
            SendInput(static_cast<UINT>(seq.size()), seq.data(), sizeof(INPUT));
        }
    }

    static void setClipboardUtf8(const std::string& utf8) {
        int n = MultiByteToWideChar(CP_UTF8, 0, utf8.c_str(), -1, nullptr, 0);
        if (n <= 0) return;
        HGLOBAL hMem = GlobalAlloc(GMEM_MOVEABLE, static_cast<size_t>(n) * sizeof(wchar_t));
        if (!hMem) return;
        wchar_t* p = static_cast<wchar_t*>(GlobalLock(hMem));
        if (p) {
            MultiByteToWideChar(CP_UTF8, 0, utf8.c_str(), -1, p, n);
            GlobalUnlock(hMem);
            if (OpenClipboard(nullptr)) {
                EmptyClipboard();
                if (!SetClipboardData(CF_UNICODETEXT, hMem)) {
                    GlobalFree(hMem);
                }
                CloseClipboard();
            } else {
                GlobalFree(hMem);
            }
        } else {
            GlobalFree(hMem);
        }
    }

    std::atomic<bool> active_{false};
    std::mutex mtx_;
    std::string sourceId_ = "mon:0";
    bool allowKeyboard_ = true;
    bool blockDangerous_ = true;
    bool allowClipboard_ = false;
    std::unordered_set<uint16_t> heldKeys_;
    uint32_t heldMouseMask_ = 0;
    mutable std::vector<RECT> cachedMonitors_;
    mutable DWORD cachedMonitorsTick_ = 0;
};

} // namespace tc
