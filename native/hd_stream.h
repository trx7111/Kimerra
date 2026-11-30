#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <atomic>
#include <cstdint>
#include <mutex>
#include <string>
#include <thread>

namespace tc {

struct HdCaptureConfig {
    std::string sourceId; // "mon:0" or "win:123456"
    int width = 1920;
    int height = 1080;
    int fps = 60;
    int bitrateKbps = 14000;
    bool audio = true;
    bool showCursor = true;
};

class HdStreamManager {
public:
    HdStreamManager() = default;
    ~HdStreamManager();

    void start(HICON appIcon);
    void stop();

    std::string listSourcesJson(DWORD excludePid);
    std::string startCapture(const HdCaptureConfig& cfg, int cdpPort, const std::string& wsUrl);
    std::string stopCapture();
    void requestKeyframe();
    std::string getStatusJson();

private:
    void videoCaptureLoop(HdCaptureConfig cfg, int cdpPort, std::string wsUrl);
    void audioCaptureLoop();
    bool pushJsFast(const std::string& expr);

    std::atomic<bool> managerRunning_{false};
    std::atomic<bool> capturing_{false};
    std::atomic<bool> encoderOk_{false};
    std::atomic<bool> keyframeRequested_{false};
    std::atomic<uint64_t> framesSent_{0};
    std::atomic<uint64_t> audioChunksSent_{0};

    std::thread videoThread_;
    std::thread audioThread_;
    std::thread wsDrainThread_;

    std::mutex cfgMtx_;
    HdCaptureConfig activeCfg_{};
    int actualW_ = 0;
    int actualH_ = 0;
    std::string captureMode_;

    std::mutex wsMtx_;
    void* wsSess_ = nullptr;
    void* wsConn_ = nullptr;
    void* wsHandle_ = nullptr;
    std::atomic<int> wsCmdId_{1};
};

std::string fetchUrlAsImageDataUrlJson(const std::string& url);

} // namespace tc
