#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <atomic>
#include <functional>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace tc {

struct HotkeyBinding {
    std::string id;
    std::string action;
    UINT modifiers = 0; // 1=Alt, 2=Ctrl, 4=Shift
    UINT vk = 0;        // Keyboard VK or VK_MBUTTON(4)/VK_XBUTTON1(5)/VK_XBUTTON2(6)
    bool enabled = true;
    bool isPressed = false;
};

using HotkeyCallback = std::function<void(const std::string& action, bool isDown)>;
using CaptureCallback = std::function<void(UINT vk, UINT modifiers, const std::string& label)>;

class HotkeyManager {
public:
    HotkeyManager() = default;
    ~HotkeyManager();

    void start(HotkeyCallback cb, CaptureCallback capCb = nullptr, DWORD targetPid = 0);
    void stop();
    bool setHotkeysFromJson(const std::string& json);
    void setPaused(bool paused);
    void setRecording(bool recording);

private:
    void threadLoop();
    static LRESULT CALLBACK lowLevelKeyboardProc(int nCode, WPARAM wParam, LPARAM lParam);
    static LRESULT CALLBACK lowLevelMouseProc(int nCode, WPARAM wParam, LPARAM lParam);
    static UINT currentModifiers();
    static std::string vkToLabel(UINT vk, UINT mods);
    bool handleInputEvent(UINT vk, bool isDown, bool isSynthetic);

    static HotkeyManager* sInstance_;

    DWORD targetPid_ = 0;
    HotkeyCallback cb_;
    CaptureCallback capCb_;
    std::atomic<bool> running_{false};
    std::atomic<bool> paused_{false};
    std::atomic<bool> recording_{false};
    std::atomic<DWORD> threadId_{0};
    std::thread worker_;

    std::mutex mtx_;
    std::vector<HotkeyBinding> bindings_;
};

} // namespace tc
