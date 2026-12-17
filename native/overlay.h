#pragma once
#include <windows.h>
#include <atomic>
#include <functional>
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
    std::string style = "glass";     // glass | pill | minimal | card
    std::string avatarSize = "md";   // sm | md | lg
    int opacity = 95;
    bool showBackground = false;
    bool showHeader = false;
    bool showStatusDot = true;
    bool showIcons = true;
    bool showRoleTag = false;
};

struct RemoteControllerItem {
    std::string guid;
    std::string name;
    std::string color;
    bool active = false;
};

struct RemoteRequestItem {
    std::string guid;
    std::string name;
};

struct MemberAnimState {
    float speakLevel = 0.0f;
    float alpha = 1.0f;
    float slideY = 0.0f;
    uint64_t lastFrame = 0;
};

struct CtrlHitRect {
    RECT rc{};
    std::string action;
    std::string guid;
};

class OverlayManager {
public:
    OverlayManager() = default;
    ~OverlayManager();

    void start();
    void stop();

    void setConfigFromJson(const std::string& json);
    void setStateFromJson(const std::string& json);
    void setInteractiveStateFromJson(const std::string& json);
    void setActionCallback(std::function<void(const std::string& action, const std::string& guid)> cb);
    void toggleEnabled();
    void toggleLocked();
    std::string getStatusJson();

private:
    void threadLoop();
    void renderLayered();
    void renderCtrlLayered();
    void updateAnimTimer(bool needAnim);
    void releaseSurfaceCache();
    void ensureAvatarFetch(const std::string& url);
    static LRESULT CALLBACK wndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam);
    static LRESULT CALLBACK ctrlWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam);

    std::atomic<bool> running_{false};
    std::atomic<DWORD> threadId_{0};
    std::atomic<HWND> hwnd_{nullptr};
    std::atomic<HWND> ctrlHwnd_{nullptr};
    std::atomic<bool> visible_{false};
    std::thread worker_;

    std::mutex mtx_;
    OverlayConfig cfg_{};
    bool inCall_ = false;
    std::string roomName_;
    std::vector<OverlayMember> members_;
    std::vector<RemoteControllerItem> remoteControllers_;
    std::vector<RemoteRequestItem> remoteRequests_;

    std::mutex cbMtx_;
    std::function<void(const std::string&, const std::string&)> actionCb_;

    std::mutex hitMtx_;
    std::vector<CtrlHitRect> ctrlHits_;

    std::mutex avatarMtx_;
    std::unordered_map<std::string, std::shared_ptr<Gdiplus::Bitmap>> avatarCache_;
    std::vector<std::string> avatarOrder_;
    std::unordered_set<std::string> avatarPending_;

    // Main overlay DIB & animation state (worker thread only)
    HDC memDc_ = nullptr;
    HBITMAP dibBmp_ = nullptr;
    void* dibBits_ = nullptr;
    int dibW_ = 0;
    int dibH_ = 0;

    HDC ctrlMemDc_ = nullptr;
    HBITMAP ctrlDibBmp_ = nullptr;
    void* ctrlDibBits_ = nullptr;
    int ctrlDibW_ = 0;
    int ctrlDibH_ = 0;

    std::unordered_map<std::string, MemberAnimState> animStates_;
    uint64_t frameCounter_ = 0;
    float eqPhase_ = 0.0f;
    bool timerRunning_ = false;
};

} // namespace tc
