#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <atomic>
#include <condition_variable>
#include <functional>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace tc {

struct DockConfig {
    bool enabled = false;
    bool occluded = false;
    int x = 0;
    int y = 0;
    int w = 0;
    int h = 0;
    double cssX = 0;
    double cssY = 0;
    double cssW = 0;
    double cssH = 0;
    double vw = 0;
    double vh = 0;
    int cropTop = 0;
    int cropBottom = 0;
    int cornerRadius = 0;
    double dpr = 1.0;
    bool dragging = false;
};

struct CallStatus {
    bool mainWindowFound = false;
    bool callWindowOpen = false;
    bool docked = false;
    bool isScreenSharing = false;
    bool screencastKnown = false;
    bool hasCallChildDialog = false;
    int micToggleOn = -1;
    int camToggleOn = -1;
    int participantsBadge = 0;
    std::string callTitle;
    std::string trayMode = "none";
};

class CallWindowManager {
public:
    CallWindowManager() = default;
    ~CallWindowManager();

    void start(DWORD telemostPid, HICON appIconBig, HICON appIconSmall = nullptr, std::function<void()> onQuitRequest = nullptr);
    void stop();

    void setDockConfig(const DockConfig& cfg);
    std::string performAction(const std::string& action);
    std::string dumpUiaControls();
    CallStatus getStatus();
    HWND getMainHwnd() const { return mainHwnd_.load(); }
    bool isAppClosing() const { return appClosing_.load(); }
    void restoreAndPause();
    void toggleMainWindowVisibility();
    void setAuthReady(bool ready);
    bool setMainFullscreen(bool enabled);
    bool isMainFullscreen() const { return mainFullscreen_.load(); }
    void setClassicMode(bool classic);
    void removeAllTrayIcons();

    static bool isScreencastButtonSharing(int toggleState, const std::wstring& nameLower, const std::wstring& helpLower);

private:
    void workerLoop();
    void refreshWindows();
    void syncDockGeometry();
    void restoreCallWindow();
    void resetPerCallWindowState();
    void sweepSecondaryPopups();
    void uncloakPopup(HWND h, LONG_PTR origExStyle);
    bool isRealCallWindow(HWND h, HWND mh, HWND currentCh);
    bool hasVisibleOwnedChildDialog(HWND owner);
    bool hasAnyVisibleOwnedWindow(HWND owner);
    std::string invokeUiaAction(const std::string& action);
    std::string collectUiaDump();
    void inspectLiveCallState(HWND ch, bool isHidden);
    void clampMainWindowToWorkArea(HWND mh, bool forceClamp);
    void applyDwmFrameStyle(HWND mh);
    void updateTrayIconState();
    void createOwnTrayIcon();
    void destroyOwnTrayIcon();

    static CallWindowManager* sInstance_;
    static void CALLBACK onWinEvent(HWINEVENTHOOK, DWORD, HWND, LONG, LONG, DWORD, DWORD);
    static LRESULT CALLBACK ownTrayWndProc(HWND, UINT, WPARAM, LPARAM);

    DWORD targetPid_ = 0;
    HICON appIconBig_ = nullptr;
    HICON appIconSmall_ = nullptr;
    std::function<void()> onQuitRequest_;
    std::atomic<bool> running_{false};
    std::thread worker_;

    std::atomic<HWND> mainHwnd_{nullptr};
    std::atomic<HWND> callHwnd_{nullptr};
    std::atomic<HWND> trayHwnd_{nullptr};
    std::atomic<HWND> ownTrayHwnd_{nullptr};
    std::atomic<bool> ownTrayAdded_{false};
    std::atomic<bool> trayPatched_{false};
    DWORD startTick_ = 0;
    DWORD lastTrayTryTick_ = 0;
    bool traySeen_ = false;
    bool mainSeen_ = false;
    DWORD mainMissingSince_ = 0;
    std::atomic<bool> authReady_{false};
    std::atomic<bool> classicMode_{false};
    std::atomic<bool> appClosing_{false};
    std::atomic<bool> paused_{false};
    std::atomic<bool> dockDirty_{false};
    std::atomic<bool> urgentDockDirty_{false};
    std::atomic<bool> popupCheckDirty_{false};
    std::atomic<bool> winEventDirty_{false};
    std::atomic<bool> stateDirty_{false};
    std::atomic<DWORD> leaveDismissUntil_{0};
    std::atomic<HWND> leavingCallHwnd_{nullptr};
    HWND trackedCallHwnd_ = nullptr;
    struct CloakedPopup {
        HWND hwnd = nullptr;
        LONG_PTR origExStyle = 0;
        DWORD cloakedTick = 0;
        bool confirmedDismiss = false;
    };
    std::vector<CloakedPopup> cloakedPopups_;
    DWORD lastSecondarySweepTick_ = 0;
    DWORD lastClampTick_ = 0;
    HWND dwmStyledHwnd_ = nullptr;
    DWORD disabledWithoutDialogSince_ = 0;
    HWND lastClosedPromoHwnd_ = nullptr;
    DWORD lastClosedPromoTick_ = 0;
    HWND cachedWebChild_ = nullptr;
    DWORD lastWebChildTick_ = 0;
    HWINEVENTHOOK winEventHook_ = nullptr;
    std::atomic<bool> isScreenSharing_{false};
    std::atomic<bool> screencastKnown_{false};
    std::atomic<bool> hasCallChildDialog_{false};
    std::atomic<DWORD> shareLaunchGraceUntil_{0};
    std::atomic<int> micToggleOn_{-1};
    std::atomic<int> camToggleOn_{-1};
    std::atomic<int> participantsBadge_{0};
    std::atomic<int> measuredCropBottom_{0};
    std::atomic<int> measuredCropRight_{0};
    std::atomic<int> measuredBlackRight_{0};
    std::atomic<int> measuredMinCallW_{0};
    DWORD lastAutoMeasureTick_ = 0;
    bool mainResized_ = false;
    bool loginResized_ = false;
    LONG_PTR savedCallStyle_ = 0;
    LONG_PTR savedCallExStyle_ = 0;
    HWND savedCallOwner_ = nullptr;
    HWND savedCallParent_ = nullptr;
    bool callStylesSaved_ = false;
    bool childParented_ = false;
    std::atomic<bool> currentlyDocked_{false};
    std::atomic<bool> currentlyHidden_{false};
    HWND dwmStyledCallHwnd_ = nullptr;
    int lastRgnX_ = -1;
    int lastRgnTop_ = -1;
    int lastRgnW_ = -1;
    int lastRgnH_ = -1;
    int lastRgnRad_ = -1;
    int lastBlackW_ = 0;
    int lastBlackH_ = 0;
    DWORD lastStateInspectTick_ = 0;
    DWORD lastPopupSweepTick_ = 0;
    bool rgnApplied_ = false;

    std::mutex statusMtx_;
    std::string cachedCallTitle_;

    std::mutex dockMtx_;
    DockConfig dockCfg_{};

    std::mutex fsMtx_;
    std::atomic<bool> mainFullscreen_{false};
    WINDOWPLACEMENT savedMainPlacement_{};
    LONG_PTR savedMainStyle_ = 0;
    LONG_PTR savedMainExStyle_ = 0;
    bool mainFsSaved_ = false;

    std::mutex reqMtx_;
    std::string pendingAction_;
    bool actionPending_ = false;
    bool dumpPending_ = false;
    bool statusPending_ = false;
    bool pausePending_ = false;
    std::string actionResult_;
    bool actionDone_ = false;
    std::condition_variable reqCv_;
};

} // namespace tc
