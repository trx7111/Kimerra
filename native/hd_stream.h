#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <atomic>
#include <cstdint>
#include <functional>
#include <mutex>
#include <string>
#include <thread>

namespace tc {

class RemoteInputInjector;

struct HdCaptureConfig {
    std::string sourceId; // "mon:0" or "win:123456"
    int width = 1920;
    int height = 1080;
    int fps = 60;
    int bitrateKbps = 14000;
    std::string qualityMode = "balanced";
    bool nativeQuality = false;
    bool audio = true;
    bool showCursor = true;
};

class HdStreamManager {
public:
    HdStreamManager() = default;
    ~HdStreamManager();

    void start(HICON appIcon);
    void stop();
    void setEvalCallback(std::function<void(const std::string&)> fn);
    void setRemoteInput(RemoteInputInjector* ri);

    std::string listSourcesJson(DWORD excludePid);
    std::string listMonitorsJson();
    bool switchSource(const std::string& sourceId);
    std::string startCapture(const HdCaptureConfig& cfg, int cdpPort, const std::string& wsUrl);
    std::string stopCapture();
    void requestKeyframe();
    std::string getStatusJson();
    static bool testEncoderInit(int w, int h, int fps, int bitrateBps);

private:
    void videoCaptureLoop(HdCaptureConfig cfg, int cdpPort, std::string wsUrl);
    void audioCaptureLoop();
    void binWsAcceptLoop();
    void stopBinaryWsServer();
    bool hasBinaryClient();
    bool sendBinaryStreamFrame(uint8_t type, int64_t tsUs, uint8_t flags, uint16_t a, uint16_t b, const uint8_t* payload, size_t payloadLen);
    bool pushJsFast(const std::string& expr);

    std::atomic<bool> managerRunning_{false};
    std::atomic<bool> capturing_{false};
    std::atomic<bool> encoderOk_{false};
    std::atomic<bool> initFinished_{false};
    std::atomic<bool> keyframeRequested_{false};
    std::atomic<uint64_t> framesSent_{0};
    std::atomic<uint64_t> audioChunksSent_{0};
    std::atomic<int> binWsPort_{0};
    std::atomic<bool> binWsHasClient_{false};

    std::thread videoThread_;
    std::thread audioThread_;
    std::thread binWsAcceptThread_;

    std::mutex binWsMtx_;
    uintptr_t binListenSock_ = ~uintptr_t(0);
    uintptr_t binClientSock_ = ~uintptr_t(0);
    std::atomic<uintptr_t> abortListenSock_{~uintptr_t(0)};
    std::atomic<uintptr_t> abortClientSock_{~uintptr_t(0)};

    std::mutex cfgMtx_;
    HdCaptureConfig activeCfg_{};
    int actualW_ = 0;
    int actualH_ = 0;
    std::string captureMode_;
    std::string lastError_;
    std::string lastThumbDataUrl_;

    std::mutex evalCbMtx_;
    std::function<void(const std::string&)> evalCallback_;
    RemoteInputInjector* remoteInput_ = nullptr;

    std::mutex switchMtx_;
    std::string pendingSwitchSource_;
    std::atomic<bool> sourceSwitchPending_{false};
};

std::string fetchUrlAsImageDataUrlJson(const std::string& url);

} // namespace tc
