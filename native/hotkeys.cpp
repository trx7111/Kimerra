#include "hotkeys.h"
#include "json_util.h"
#include <cstdio>

namespace tc {

static constexpr UINT WM_TC_HOTKEY_FIRED = WM_APP + 11;
static constexpr UINT WM_TC_HOTKEY_CAPTURED = WM_APP + 12;

HotkeyManager* HotkeyManager::sInstance_ = nullptr;

HotkeyManager::~HotkeyManager() {
    stop();
}

void HotkeyManager::start(HotkeyCallback cb, CaptureCallback capCb, DWORD targetPid) {
    if (running_.load()) return;
    cb_ = std::move(cb);
    capCb_ = std::move(capCb);
    targetPid_ = targetPid;
    running_.store(true);
    worker_ = std::thread(&HotkeyManager::threadLoop, this);
}

void HotkeyManager::stop() {
    if (!running_.exchange(false)) return;
    DWORD tid = threadId_.load();
    if (tid != 0) {
        PostThreadMessageW(tid, WM_QUIT, 0, 0);
    }
    if (worker_.joinable()) worker_.join();
}

void HotkeyManager::setPaused(bool paused) {
    paused_.store(paused);
    if (paused) {
        std::lock_guard<std::mutex> lk(mtx_);
        for (auto& b : bindings_) b.isPressed = false;
    }
}

void HotkeyManager::setRecording(bool recording) {
    recording_.store(recording);
}

bool HotkeyManager::setHotkeysFromJson(const std::string& json) {
    if (json.find("\"paused\"") != std::string::npos) {
        setPaused(extractJsonBool(json, "paused", false));
    }
    if (json.find("\"recording\"") != std::string::npos) {
        setRecording(extractJsonBool(json, "recording", false));
    }

    if (json.find("\"bindings\"") != std::string::npos) {
        std::vector<HotkeyBinding> parsed;
        size_t pos = json.find("\"bindings\"");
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

                HotkeyBinding b;
                b.id = extractJsonString(obj, "id");
                b.action = extractJsonString(obj, "action");
                b.modifiers = static_cast<UINT>(extractJsonInt(obj, "modifiers", 0));
                b.vk = static_cast<UINT>(extractJsonInt(obj, "vk", 0));
                b.enabled = extractJsonBool(obj, "enabled", true);
                if (!b.action.empty() && b.vk != 0) {
                    parsed.push_back(std::move(b));
                }
            }
        }
        std::lock_guard<std::mutex> lk(mtx_);
        bindings_ = std::move(parsed);
    }
    return true;
}

static bool isModifierVk(UINT vk) {
    return vk == VK_SHIFT || vk == VK_LSHIFT || vk == VK_RSHIFT ||
           vk == VK_CONTROL || vk == VK_LCONTROL || vk == VK_RCONTROL ||
           vk == VK_MENU || vk == VK_LMENU || vk == VK_RMENU ||
           vk == VK_LWIN || vk == VK_RWIN;
}

UINT HotkeyManager::currentModifiers() {
    UINT mods = 0;
    if (GetAsyncKeyState(VK_MENU) & 0x8000) mods |= 1;
    if (GetAsyncKeyState(VK_CONTROL) & 0x8000) mods |= 2;
    if (GetAsyncKeyState(VK_SHIFT) & 0x8000) mods |= 4;
    return mods;
}

std::string HotkeyManager::vkToLabel(UINT vk, UINT mods) {
    std::string out;
    if (mods & 2) out += "Ctrl + ";
    if (mods & 1) out += "Alt + ";
    if (mods & 4) out += "Shift + ";

    std::string key;
    switch (vk) {
        case VK_MBUTTON: key = "Middle Mouse"; break;
        case VK_XBUTTON1: key = "Mouse 4"; break;
        case VK_XBUTTON2: key = "Mouse 5"; break;
        case VK_OEM_PLUS: key = "="; break;
        case VK_OEM_MINUS: key = "-"; break;
        case VK_OEM_3: key = "`"; break;
        case VK_OEM_4: key = "["; break;
        case VK_OEM_6: key = "]"; break;
        case VK_OEM_5: key = "\\"; break;
        case VK_OEM_1: key = ";"; break;
        case VK_OEM_7: key = "'"; break;
        case VK_OEM_COMMA: key = ","; break;
        case VK_OEM_PERIOD: key = "."; break;
        case VK_OEM_2: key = "/"; break;
        case VK_SPACE: key = "Space"; break;
        case VK_TAB: key = "Tab"; break;
        case VK_CAPITAL: key = "Caps Lock"; break;
        case VK_RETURN: key = "Enter"; break;
        case VK_BACK: key = "Backspace"; break;
        case VK_INSERT: key = "Insert"; break;
        case VK_DELETE: key = "Delete"; break;
        case VK_HOME: key = "Home"; break;
        case VK_END: key = "End"; break;
        case VK_PRIOR: key = "Page Up"; break;
        case VK_NEXT: key = "Page Down"; break;
        case VK_UP: key = "Up"; break;
        case VK_DOWN: key = "Down"; break;
        case VK_LEFT: key = "Left"; break;
        case VK_RIGHT: key = "Right"; break;
        case VK_PAUSE: key = "Pause"; break;
        case VK_SCROLL: key = "Scroll Lock"; break;
        default: {
            if (vk >= VK_F1 && vk <= VK_F24) {
                key = "F" + std::to_string(vk - VK_F1 + 1);
            } else if (vk >= VK_NUMPAD0 && vk <= VK_NUMPAD9) {
                key = "Num " + std::to_string(vk - VK_NUMPAD0);
            } else if ((vk >= '0' && vk <= '9') || (vk >= 'A' && vk <= 'Z')) {
                key.push_back(static_cast<char>(vk));
            } else {
                UINT scan = MapVirtualKeyW(vk, MAPVK_VK_TO_VSC);
                wchar_t wbuf[64]{};
                if (scan && GetKeyNameTextW(static_cast<LONG>(scan << 16), wbuf, 63) > 0) {
                    key = wideToUtf8(wbuf);
                } else {
                    char hbuf[16]{};
                    std::snprintf(hbuf, sizeof(hbuf), "VK_%u", vk);
                    key = hbuf;
                }
            }
            break;
        }
    }
    return out + key;
}

bool HotkeyManager::handleInputEvent(UINT vk, bool isDown, bool isSynthetic) {
    if (vk == 0 || isModifierVk(vk)) return false;

    if (recording_.load()) {
        if (!isDown) return false;
        // Only swallow/capture when foreground window belongs to Kimerra/Telemost
        if (targetPid_ != 0) {
            HWND fg = GetForegroundWindow();
            DWORD fgPid = 0;
            if (fg) GetWindowThreadProcessId(fg, &fgPid);
            if (fgPid != targetPid_ && fgPid != GetCurrentProcessId()) {
                return false;
            }
        }
        DWORD tid = threadId_.load();
        if (vk == VK_ESCAPE) {
            recording_.store(false);
            if (tid != 0) PostThreadMessageW(tid, WM_TC_HOTKEY_CAPTURED, 0, 0);
            return true;
        }
        recording_.store(false);
        UINT mods = currentModifiers();
        if (tid != 0) PostThreadMessageW(tid, WM_TC_HOTKEY_CAPTURED, static_cast<WPARAM>(vk), static_cast<LPARAM>(mods));
        return true;
    }

    if (paused_.load() || isSynthetic) return false;

    UINT mods = currentModifiers();
    DWORD tid = threadId_.load();
    if (tid == 0) return false;

    std::lock_guard<std::mutex> lk(mtx_);
    for (size_t i = 0; i < bindings_.size(); ++i) {
        auto& b = bindings_[i];
        if (!b.enabled || b.vk != vk) continue;
        if (isDown) {
            if (b.modifiers == mods && !b.isPressed) {
                b.isPressed = true;
                PostThreadMessageW(tid, WM_TC_HOTKEY_FIRED, static_cast<WPARAM>(i), 1);
            }
        } else {
            if (b.isPressed) {
                b.isPressed = false;
                PostThreadMessageW(tid, WM_TC_HOTKEY_FIRED, static_cast<WPARAM>(i), 0);
            }
        }
    }
    return false;
}

LRESULT CALLBACK HotkeyManager::lowLevelKeyboardProc(int nCode, WPARAM wParam, LPARAM lParam) {
    if (nCode == HC_ACTION && sInstance_ && sInstance_->running_.load()) {
        const auto* kb = reinterpret_cast<const KBDLLHOOKSTRUCT*>(lParam);
        bool isDown = (wParam == WM_KEYDOWN || wParam == WM_SYSKEYDOWN);
        bool isUp = (wParam == WM_KEYUP || wParam == WM_SYSKEYUP);
        if (kb && (isDown || isUp)) {
            bool isSyn = (kb->flags & LLKHF_INJECTED) != 0;
            if (sInstance_->handleInputEvent(kb->vkCode, isDown, isSyn)) {
                return 1;
            }
        }
    }
    return CallNextHookEx(nullptr, nCode, wParam, lParam);
}

LRESULT CALLBACK HotkeyManager::lowLevelMouseProc(int nCode, WPARAM wParam, LPARAM lParam) {
    if (nCode == HC_ACTION && sInstance_ && sInstance_->running_.load()) {
        const auto* ms = reinterpret_cast<const MSLLHOOKSTRUCT*>(lParam);
        if (ms) {
            UINT vk = 0;
            bool isDown = false;
            bool valid = false;
            if (wParam == WM_MBUTTONDOWN || wParam == WM_MBUTTONUP) {
                vk = VK_MBUTTON;
                isDown = (wParam == WM_MBUTTONDOWN);
                valid = true;
            } else if (wParam == WM_XBUTTONDOWN || wParam == WM_XBUTTONUP) {
                WORD xb = HIWORD(ms->mouseData);
                if (xb == XBUTTON1) vk = VK_XBUTTON1;
                else if (xb == XBUTTON2) vk = VK_XBUTTON2;
                isDown = (wParam == WM_XBUTTONDOWN);
                valid = (vk != 0);
            }
            if (valid) {
                bool isSyn = (ms->flags & LLMHF_INJECTED) != 0;
                if (sInstance_->handleInputEvent(vk, isDown, isSyn)) {
                    return 1;
                }
            }
        }
    }
    return CallNextHookEx(nullptr, nCode, wParam, lParam);
}

void HotkeyManager::threadLoop() {
    MSG msg{};
    PeekMessageW(&msg, nullptr, WM_USER, WM_USER, PM_NOREMOVE);
    threadId_.store(GetCurrentThreadId());
    sInstance_ = this;

    HHOOK hKb = SetWindowsHookExW(WH_KEYBOARD_LL, &HotkeyManager::lowLevelKeyboardProc, GetModuleHandleW(nullptr), 0);
    HHOOK hMs = SetWindowsHookExW(WH_MOUSE_LL, &HotkeyManager::lowLevelMouseProc, GetModuleHandleW(nullptr), 0);

    while (running_.load() && GetMessageW(&msg, nullptr, 0, 0) > 0) {
        if (msg.message == WM_TC_HOTKEY_FIRED) {
            size_t idx = static_cast<size_t>(msg.wParam);
            bool isDown = (msg.lParam != 0);
            std::string act;
            {
                std::lock_guard<std::mutex> lk(mtx_);
                if (idx < bindings_.size() && bindings_[idx].enabled) {
                    act = bindings_[idx].action;
                }
            }
            if (!act.empty() && cb_) {
                cb_(act, isDown);
            }
        } else if (msg.message == WM_TC_HOTKEY_CAPTURED) {
            UINT vk = static_cast<UINT>(msg.wParam);
            UINT mods = static_cast<UINT>(msg.lParam);
            if (capCb_) {
                capCb_(vk, mods, vk ? vkToLabel(vk, mods) : "");
            }
        } else {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }

    if (hKb) UnhookWindowsHookEx(hKb);
    if (hMs) UnhookWindowsHookEx(hMs);
    sInstance_ = nullptr;
    threadId_.store(0);
}

} // namespace tc
