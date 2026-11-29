#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <dwmapi.h>
#include <atomic>
#include <mutex>
#include <string>
#include <thread>

namespace tc {

class StreamPreviewManager {
public:
    StreamPreviewManager() = default;
    ~StreamPreviewManager();

    void start();
    void stop();

    std::string listCapturableWindowsJson(DWORD excludePid, HWND mainHwnd);
    std::string setPreviewFromJson(const std::string& json, HWND mainHwnd);

private:
    void threadLoop();
    void applyUpdate();
    static LRESULT CALLBACK wndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam);

    std::atomic<bool> running_{false};
    std::atomic<DWORD> threadId_{0};
    std::atomic<HWND> previewHwnd_{nullptr};
    std::atomic<bool> thumbnailActive_{false};
    std::thread worker_;

    std::mutex mtx_;
    bool enabled_ = false;
    HWND parentHwnd_ = nullptr;
    HWND sourceHwnd_ = nullptr;
    int x_ = 0;
    int y_ = 0;
    int w_ = 280;
    int h_ = 164;
    int lastScrX_ = -99999;
    int lastScrY_ = -99999;
    int lastScrW_ = 0;
    int lastScrH_ = 0;

    HTHUMBNAIL thumb_ = nullptr;
    HWND registeredSource_ = nullptr;
};

} // namespace tc
