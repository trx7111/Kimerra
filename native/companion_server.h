#pragma once
#define WIN32_LEAN_AND_MEAN
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <atomic>
#include <string>
#include <thread>

namespace tc {

class AudioDeafener;
class CallWindowManager;

class CompanionServer {
public:
    CompanionServer() = default;
    ~CompanionServer();

    bool start(int port, const std::string& token, AudioDeafener* deafener, CallWindowManager* callMgr);
    void stop();

private:
    void acceptLoop();
    void handleClient(SOCKET client);
    std::string routeRequest(const std::string& method, const std::string& path, const std::string& body);

    SOCKET listenSock_ = INVALID_SOCKET;
    std::string token_;
    AudioDeafener* deafener_ = nullptr;
    CallWindowManager* callMgr_ = nullptr;
    std::atomic<bool> running_{false};
    std::thread worker_;
};

} // namespace tc
