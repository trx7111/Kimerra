#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <winhttp.h>
#include <atomic>
#include <functional>
#include <mutex>
#include <string>
#include <thread>
#include <unordered_set>

namespace tc {

using NativeRouteFn = std::function<std::string(const std::string& path, const std::string& bodyJson)>;

class CdpInjector {
public:
    CdpInjector() = default;
    ~CdpInjector();

    void start(int cdpPort, const std::string& bootstrapScript, NativeRouteFn routeFn);
    void stop();
    void evalJs(const std::string& expr);
    int getCdpPort() const { return cdpPort_; }
    std::string getActiveWsUrl();

private:
    void monitorLoop();
    void serveTarget(const std::string& wsUrl);
    std::string httpGetLocal(int port, const std::wstring& path);
    bool sendWsTextSafe(HINTERNET hWs, const std::string& msg);

    int cdpPort_ = 0;
    std::string script_;
    NativeRouteFn routeFn_;
    std::atomic<bool> running_{false};
    std::atomic<HINTERNET> activeSess_{nullptr};
    std::atomic<HINTERNET> activeConn_{nullptr};
    std::atomic<HINTERNET> activeWs_{nullptr};
    std::atomic<int> nextCmdId_{100};
    std::mutex wsSendMtx_;
    std::mutex wsUrlMtx_;
    std::string activeWsUrl_;
    std::thread worker_;
    std::unordered_set<std::string> servedTargets_;
    std::atomic<bool> initialBypassReloaded_{false};
};

} // namespace tc
