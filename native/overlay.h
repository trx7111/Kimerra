#pragma once
#include <windows.h>
#include <atomic>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <unordered_map>
#include <unordered_set>
#include <vector>

namespace Gdiplus {
class Bitmap;
}

namespace tc {

struct OverlayMember {
    std::string guid;
    std::string name;
    std::string avatarUrl;
    std::string status = "online"; // online | away | dnd | offline
    bool muted = false;
    bool serverMuted = false;
    bool deafened = false;
    bool camera = false;
    bool streaming = false;
    bool hdStreaming = false;
    bool speaking = false;
    bool isAdmin = false;
    std::string roleName;
    std::string roleColor;
    std::string voiceFx;
};

struct OverlayConfig {
    bool enabled = true;
    bool onlyInCall = true;
    bool locked = true;
    bool preview = false;
    std::string corner = "top-left"; // top-left | top-right | bottom-left | bottom-right | custom
    int customX = -1;
    int customY = -1;
    std::string displayMode = "all"; // all | speaking | compact
    std::string avatarSize = "md";   // sm | md | lg
    int opacity = 95;
    bool showBackground = false;
    bool showHeader = false;
    bool showStatusDot = true;
    bool showIcons = true;
    bool showRoleTag = false;
};

class OverlayManager {
public:
    OverlayManager() = default;
    ~OverlayManager();

    void start();
    void stop();

    void setConfigFromJson(const std::string& json);
    void setStateFromJson(const std::string& json);
    void toggleEnabled();
    void toggleLocked();
    std::string getStatusJson();

private:
    void threadLoop();
    void renderLayered();
    void ensureAvatarFetch(const std::string& url);
    static LRESULT CALLBACK wndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam);

    std::atomic<bool> running_{false};
    std::atomic<DWORD> threadId_{0};
    std::atomic<HWND> hwnd_{nullptr};
    std::atomic<bool> visible_{false};
    std::thread worker_;

    std::mutex mtx_;
    OverlayConfig cfg_{};
    bool inCall_ = false;
    std::string roomName_;
    std::vector<OverlayMember> members_;

    std::mutex avatarMtx_;
    std::unordered_map<std::string, std::shared_ptr<Gdiplus::Bitmap>> avatarCache_;
    std::unordered_set<std::string> avatarPending_;
};

} // namespace tc
