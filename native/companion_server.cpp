#include "companion_server.h"
#include "audio_deafen.h"
#include "call_window.h"
#include "json_util.h"
#include <algorithm>
#include <cctype>

namespace tc {

CompanionServer::~CompanionServer() {
    stop();
}

bool CompanionServer::start(int port, const std::string& token, AudioDeafener* deafener, CallWindowManager* callMgr) {
    if (running_.load()) return true;
    token_ = token;
    deafener_ = deafener;
    callMgr_ = callMgr;

    listenSock_ = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (listenSock_ == INVALID_SOCKET) return false;

    int opt = 1;
    setsockopt(listenSock_, SOL_SOCKET, SO_REUSEADDR, reinterpret_cast<const char*>(&opt), sizeof(opt));

    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    addr.sin_port = htons(static_cast<u_short>(port));

    if (bind(listenSock_, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) == SOCKET_ERROR ||
        listen(listenSock_, 16) == SOCKET_ERROR) {
        closesocket(listenSock_);
        listenSock_ = INVALID_SOCKET;
        return false;
    }

    running_.store(true);
    worker_ = std::thread(&CompanionServer::acceptLoop, this);
    return true;
}

void CompanionServer::stop() {
    if (!running_.exchange(false)) return;
    if (listenSock_ != INVALID_SOCKET) {
        closesocket(listenSock_);
        listenSock_ = INVALID_SOCKET;
    }
    if (worker_.joinable()) worker_.join();
}

void CompanionServer::acceptLoop() {
    while (running_.load()) {
        SOCKET client = accept(listenSock_, nullptr, nullptr);
        if (client == INVALID_SOCKET) {
            if (!running_.load()) break;
            Sleep(20);
            continue;
        }
        handleClient(client);
        closesocket(client);
    }
}

static std::string toLowerAscii(std::string s) {
    for (char& c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    return s;
}

void CompanionServer::handleClient(SOCKET client) {
    DWORD timeoutMs = 1500;
    setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, reinterpret_cast<const char*>(&timeoutMs), sizeof(timeoutMs));

    std::string raw;
    char buf[4096];
    int n = 0;
    size_t headerEnd = std::string::npos;
    size_t contentLen = 0;

    while ((n = recv(client, buf, sizeof(buf), 0)) > 0) {
        raw.append(buf, n);
        if (headerEnd == std::string::npos) {
            headerEnd = raw.find("\r\n\r\n");
            if (headerEnd != std::string::npos) {
                std::string hdrLower = toLowerAscii(raw.substr(0, headerEnd));
                size_t clPos = hdrLower.find("content-length:");
                if (clPos != std::string::npos) {
                    contentLen = static_cast<size_t>(std::strtoul(hdrLower.c_str() + clPos + 15, nullptr, 10));
                }
            }
        }
        if (headerEnd != std::string::npos && raw.size() >= headerEnd + 4 + contentLen) {
            break;
        }
        if (raw.size() > 262144) break;
    }
    if (headerEnd == std::string::npos) return;

    std::string headers = raw.substr(0, headerEnd);
    std::string body = raw.substr(headerEnd + 4, contentLen);

    size_t lineEnd = headers.find("\r\n");
    std::string reqLine = lineEnd == std::string::npos ? headers : headers.substr(0, lineEnd);
    size_t sp1 = reqLine.find(' ');
    size_t sp2 = sp1 == std::string::npos ? std::string::npos : reqLine.find(' ', sp1 + 1);
    if (sp1 == std::string::npos || sp2 == std::string::npos) return;

    std::string method = reqLine.substr(0, sp1);
    std::string path = reqLine.substr(sp1 + 1, sp2 - sp1 - 1);

    auto sendResp = [&](int code, const char* statusText, const std::string& json) {
        std::string resp =
            "HTTP/1.1 " + std::to_string(code) + " " + statusText + "\r\n"
            "Content-Type: application/json; charset=utf-8\r\n"
            "Access-Control-Allow-Origin: *\r\n"
            "Access-Control-Allow-Headers: Content-Type, X-TC-Token\r\n"
            "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
            "Connection: close\r\n"
            "Content-Length: " + std::to_string(json.size()) + "\r\n\r\n" + json;
        send(client, resp.data(), static_cast<int>(resp.size()), 0);
    };

    if (method == "OPTIONS") {
        sendResp(200, "OK", "{}");
        return;
    }

    // Validate X-TC-Token header
    std::string hdrLower = toLowerAscii(headers);
    size_t tokPos = hdrLower.find("x-tc-token:");
    bool authed = false;
    if (tokPos != std::string::npos) {
        size_t valStart = tokPos + 11;
        while (valStart < headers.size() && (headers[valStart] == ' ' || headers[valStart] == '\t')) ++valStart;
        size_t valEnd = headers.find("\r\n", valStart);
        std::string supplied = headers.substr(valStart, valEnd == std::string::npos ? std::string::npos : valEnd - valStart);
        while (!supplied.empty() && (supplied.back() == ' ' || supplied.back() == '\r')) supplied.pop_back();
        authed = (supplied == token_);
    }

    if (!authed) {
        sendResp(401, "Unauthorized", R"({"ok":false,"error":"unauthorized"})");
        return;
    }

    std::string respJson = routeRequest(method, path, body);
    sendResp(200, "OK", respJson);
}

std::string CompanionServer::routeRequest(const std::string& method, const std::string& path, const std::string& body) {
    if (method == "GET" && path == "/api/status") {
        CallStatus st = callMgr_ ? callMgr_->getStatus() : CallStatus{};
        bool deaf = deafener_ ? deafener_->isDeafened() : false;
        return std::string("{\"ok\":true,\"mainWindowFound\":") + (st.mainWindowFound ? "true" : "false") +
               ",\"callWindowOpen\":" + (st.callWindowOpen ? "true" : "false") +
               ",\"docked\":" + (st.docked ? "true" : "false") +
               ",\"deafened\":" + (deaf ? "true" : "false") +
               ",\"callTitle\":" + jsonEscape(st.callTitle) + "}";
    }

    if (method == "POST" && path == "/api/deafen") {
        bool deaf = extractJsonBool(body, "deafened", false);
        bool ok = deafener_ ? deafener_->setDeafened(deaf) : false;
        return std::string("{\"ok\":") + (ok ? "true" : "false") +
               ",\"deafened\":" + (deaf ? "true" : "false") + "}";
    }

    if (method == "POST" && path == "/api/call/action") {
        std::string action = extractJsonString(body, "action");
        if (action.empty() || !callMgr_) return R"({"ok":false,"error":"invalid_action"})";
        return callMgr_->performAction(action);
    }

    if (method == "POST" && path == "/api/call/dock") {
        if (!callMgr_) return R"({"ok":false})";
        DockConfig cfg;
        cfg.enabled = extractJsonBool(body, "enabled", false);
        cfg.x = extractJsonInt(body, "x", 0);
        cfg.y = extractJsonInt(body, "y", 0);
        cfg.w = extractJsonInt(body, "w", 0);
        cfg.h = extractJsonInt(body, "h", 0);
        callMgr_->setDockConfig(cfg);
        return R"({"ok":true})";
    }

    if (method == "GET" && path == "/api/call/uia-dump") {
        if (!callMgr_) return R"({"ok":false,"controls":[]})";
        return callMgr_->dumpUiaControls();
    }

    return R"({"ok":false,"error":"not_found"})";
}

} // namespace tc
