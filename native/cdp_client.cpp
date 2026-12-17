#include "cdp_client.h"
#include "json_util.h"
#include <winhttp.h>
#include <vector>

namespace tc {

CdpInjector::~CdpInjector() {
    stop();
}

void CdpInjector::start(int cdpPort, const std::string& bootstrapScript, NativeRouteFn routeFn) {
    if (running_.load()) return;
    cdpPort_ = cdpPort;
    script_ = bootstrapScript;
    routeFn_ = std::move(routeFn);
    running_.store(true);
    worker_ = std::thread(&CdpInjector::monitorLoop, this);
}

void CdpInjector::stop() {
    if (!running_.exchange(false)) return;
    HINTERNET hWs = nullptr;
    {
        std::lock_guard<std::mutex> lk(wsSendMtx_);
        hWs = activeWs_.exchange(nullptr);
    }
    HINTERNET hConn = activeConn_.exchange(nullptr);
    HINTERNET hSess = activeSess_.exchange(nullptr);
    if (hWs) WinHttpCloseHandle(hWs);
    if (hConn) WinHttpCloseHandle(hConn);
    if (hSess) WinHttpCloseHandle(hSess);
    if (worker_.joinable()) worker_.join();
}

std::string CdpInjector::httpGetLocal(int port, const std::wstring& path) {
    std::string body;
    HINTERNET hSess = WinHttpOpen(L"Kimerra/1.0", WINHTTP_ACCESS_TYPE_NO_PROXY, nullptr, nullptr, 0);
    if (!hSess) return body;
    WinHttpSetTimeouts(hSess, 1500, 1500, 1500, 1500);

    HINTERNET hConn = WinHttpConnect(hSess, L"127.0.0.1", static_cast<INTERNET_PORT>(port), 0);
    if (hConn) {
        HINTERNET hReq = WinHttpOpenRequest(hConn, L"GET", path.c_str(), nullptr, nullptr, nullptr, 0);
        if (hReq) {
            if (WinHttpSendRequest(hReq, nullptr, 0, nullptr, 0, 0, 0) &&
                WinHttpReceiveResponse(hReq, nullptr)) {
                DWORD avail = 0;
                while (WinHttpQueryDataAvailable(hReq, &avail) && avail > 0) {
                    std::vector<char> buf(avail);
                    DWORD read = 0;
                    if (WinHttpReadData(hReq, buf.data(), avail, &read) && read > 0) {
                        body.append(buf.data(), read);
                    } else {
                        break;
                    }
                }
            }
            WinHttpCloseHandle(hReq);
        }
        WinHttpCloseHandle(hConn);
    }
    WinHttpCloseHandle(hSess);
    return body;
}

bool CdpInjector::sendWsTextSafe(HINTERNET hWs, const std::string& msg) {
    if (!hWs) return false;
    std::lock_guard<std::mutex> lk(wsSendMtx_);
    if (activeWs_.load() != hWs) return false;
    DWORD err = WinHttpWebSocketSend(
        hWs,
        WINHTTP_WEB_SOCKET_UTF8_MESSAGE_BUFFER_TYPE,
        const_cast<char*>(msg.data()),
        static_cast<DWORD>(msg.size())
    );
    return err == ERROR_SUCCESS;
}

std::string CdpInjector::getActiveWsUrl() {
    std::lock_guard<std::mutex> lk(wsUrlMtx_);
    return activeWsUrl_;
}

void CdpInjector::evalJs(const std::string& expr) {
    HINTERNET hWs = activeWs_.load();
    if (!hWs) return;
    int id = nextCmdId_.fetch_add(1);
    std::string cdpCmd = "{\"id\":" + std::to_string(id) +
                         ",\"method\":\"Runtime.evaluate\",\"params\":{\"expression\":" +
                         jsonEscape(expr) + ",\"awaitPromise\":false}}";
    sendWsTextSafe(hWs, cdpCmd);
}

static std::string recvWsMessage(HINTERNET hWs) {
    std::string out;
    char buf[16384];
    while (true) {
        DWORD read = 0;
        WINHTTP_WEB_SOCKET_BUFFER_TYPE btype{};
        DWORD err = WinHttpWebSocketReceive(hWs, buf, sizeof(buf), &read, &btype);
        if (err != ERROR_SUCCESS) return {};
        if (btype == WINHTTP_WEB_SOCKET_CLOSE_BUFFER_TYPE) return {};
        out.append(buf, read);
        if (btype == WINHTTP_WEB_SOCKET_UTF8_MESSAGE_BUFFER_TYPE ||
            btype == WINHTTP_WEB_SOCKET_BINARY_MESSAGE_BUFFER_TYPE) {
            break;
        }
    }
    return out;
}

void CdpInjector::serveTarget(const std::string& wsUrl) {
    size_t pathPos = wsUrl.find("/devtools/");
    if (pathPos == std::string::npos) return;
    std::wstring wPath = utf8ToWide(wsUrl.substr(pathPos));

    HINTERNET hSess = WinHttpOpen(L"Kimerra/1.0", WINHTTP_ACCESS_TYPE_NO_PROXY, nullptr, nullptr, 0);
    if (!hSess) return;
    activeSess_.store(hSess);

    HINTERNET hConn = WinHttpConnect(hSess, L"127.0.0.1", static_cast<INTERNET_PORT>(cdpPort_), 0);
    if (hConn) {
        activeConn_.store(hConn);
        HINTERNET hReq = WinHttpOpenRequest(hConn, L"GET", wPath.c_str(), nullptr, nullptr, nullptr, 0);
        if (hReq) {
            if (WinHttpSetOption(hReq, WINHTTP_OPTION_UPGRADE_TO_WEB_SOCKET, nullptr, 0) &&
                WinHttpSendRequest(hReq, nullptr, 0, nullptr, 0, 0, 0) &&
                WinHttpReceiveResponse(hReq, nullptr)) {
                HINTERNET hWs = WinHttpWebSocketCompleteUpgrade(hReq, 0);
                WinHttpCloseHandle(hReq);
                hReq = nullptr;
                if (hWs) {
                    activeWs_.store(hWs);
                    {
                        std::lock_guard<std::mutex> lk(wsUrlMtx_);
                        activeWsUrl_ = wsUrl;
                    }
                    std::string escScript = jsonEscape(script_);
                    std::string conditionalInject =
                        "if(!window.__TELECORD_BOOTED__){" + script_ + "}";
                    std::string escConditionalInject = jsonEscape(conditionalInject);
                    sendWsTextSafe(hWs, R"({"id":1,"method":"Page.enable"})");
                    sendWsTextSafe(hWs, R"({"id":6,"method":"Page.setBypassCSP","params":{"enabled":true}})");
                    sendWsTextSafe(hWs, R"({"id":2,"method":"Runtime.enable"})");
                    sendWsTextSafe(hWs, R"({"id":3,"method":"Runtime.addBinding","params":{"name":"__tcNativeSend"}})");
                    sendWsTextSafe(hWs, std::string(R"({"id":4,"method":"Page.addScriptToEvaluateOnNewDocument","params":{"source":)") + escScript + "}}");
                    if (!initialBypassReloaded_.exchange(true)) {
                        sendWsTextSafe(hWs, R"({"id":7,"method":"Page.reload","params":{"ignoreCache":false}})");
                    } else {
                        sendWsTextSafe(hWs, std::string(R"({"id":5,"method":"Runtime.evaluate","params":{"expression":)") + escConditionalInject + R"(,"awaitPromise":false}})");
                    }

                    while (running_.load()) {
                        std::string msg = recvWsMessage(hWs);
                        if (msg.empty()) break;

                        if (msg.find("Runtime.bindingCalled") != std::string::npos &&
                            msg.find("__tcNativeSend") != std::string::npos) {
                            std::string payload = extractJsonString(msg, "payload");
                            if (!payload.empty() && routeFn_) {
                                std::string reqId = extractJsonString(payload, "reqId");
                                std::string path = extractJsonString(payload, "path");
                                size_t bodyPos = 0;
                                std::string bodyJson = "{}";
                                if (findJsonKeyPos(payload, "body", bodyPos) && bodyPos < payload.size() && payload[bodyPos] == '{') {
                                    int depth = 0;
                                    size_t end = bodyPos;
                                    bool inStr = false;
                                    while (end < payload.size()) {
                                        char c = payload[end];
                                        if (c == '"' && (end == 0 || payload[end - 1] != '\\')) inStr = !inStr;
                                        else if (!inStr) {
                                            if (c == '{') ++depth;
                                            else if (c == '}') { if (--depth == 0) { ++end; break; } }
                                        }
                                        ++end;
                                    }
                                    bodyJson = payload.substr(bodyPos, end - bodyPos);
                                }
                                auto sendReply = [this, hWs, reqId](const std::string& respJson) {
                                    if (!running_.load()) return;
                                    std::string jsCall = "window.__tcNativeRecv && window.__tcNativeRecv(" +
                                                         jsonEscape(reqId) + "," + respJson + ")";
                                    std::string cdpCmd = "{\"id\":" + std::to_string(nextCmdId_.fetch_add(1)) +
                                                         ",\"method\":\"Runtime.evaluate\",\"params\":{\"expression\":" +
                                                         jsonEscape(jsCall) + ",\"awaitPromise\":false}}";
                                    sendWsTextSafe(hWs, cdpCmd);
                                };
                                bool isAsyncNetRoute =
                                    path == "/api/status" ||
                                    path == "/api/call/action" ||
                                    path == "/api/deafen" ||
                                    path == "/api/audio/devices" ||
                                    path == "/api/audio/set-default-device" ||
                                    path == "/api/hdstream/sources" ||
                                    path == "/api/hdstream/monitors" ||
                                    path == "/api/windows/list" ||
                                    path == "/api/telemost/set-notif-prefs" ||
                                    path == "/api/media/resolve" ||
                                    path == "/api/media/resolve-playlist" ||
                                    path == "/api/media/chunk" ||
                                    path == "/api/fetch-image" ||
                                    path == "/api/updater/check" ||
                                    path == "/api/telemost/update-check" ||
                                    path == "/api/stats/users";
                                if (isAsyncNetRoute) {
                                    std::thread([this, path, bodyJson, sendReply]() {
                                        if (!running_.load()) return;
                                        std::string respJson = routeFn_(path, bodyJson);
                                        sendReply(respJson);
                                    }).detach();
                                } else {
                                    std::string respJson = routeFn_(path, bodyJson);
                                    sendReply(respJson);
                                }
                            }
                        } else if (msg.find("Page.frameNavigated") != std::string::npos &&
                                   msg.find("\"parentId\"") == std::string::npos &&
                                   msg.find("ychat://") != std::string::npos) {
                            std::string cdpCmd = "{\"id\":" + std::to_string(nextCmdId_.fetch_add(1)) +
                                                 ",\"method\":\"Runtime.evaluate\",\"params\":{\"expression\":" +
                                                 escConditionalInject + ",\"awaitPromise\":false}}";
                            sendWsTextSafe(hWs, cdpCmd);
                        }
                    }

                    {
                        std::lock_guard<std::mutex> lk(wsUrlMtx_);
                        activeWsUrl_.clear();
                    }
                    HINTERNET toClose = nullptr;
                    {
                        std::lock_guard<std::mutex> lk(wsSendMtx_);
                        if (activeWs_.load() == hWs) {
                            toClose = activeWs_.exchange(nullptr);
                        }
                    }
                    if (toClose) {
                        WinHttpCloseHandle(toClose);
                    }
                }
            }
            if (hReq) WinHttpCloseHandle(hReq);
        }
        if (activeConn_.exchange(nullptr) == hConn) {
            WinHttpCloseHandle(hConn);
        }
    }
    if (activeSess_.exchange(nullptr) == hSess) {
        WinHttpCloseHandle(hSess);
    }
}

void CdpInjector::monitorLoop() {
    while (running_.load()) {
        std::string json = httpGetLocal(cdpPort_, L"/json");
        if (!json.empty()) {
            size_t pos = 0;
            while (running_.load()) {
                size_t objStart = json.find('{', pos);
                if (objStart == std::string::npos) break;
                size_t objEnd = json.find('}', objStart);
                if (objEnd == std::string::npos) break;
                std::string obj = json.substr(objStart, objEnd - objStart + 1);
                pos = objEnd + 1;

                std::string url = extractJsonString(obj, "url");
                std::string wsUrl = extractJsonString(obj, "webSocketDebuggerUrl");
                if (!wsUrl.empty() && url.find("ychat://") != std::string::npos) {
                    if (!servedTargets_.count(wsUrl)) {
                        servedTargets_.insert(wsUrl);
                        Sleep(50);
                        // serveTarget blocks on WebSocket loop until page closes or Telemost exits
                        serveTarget(wsUrl);
                        servedTargets_.erase(wsUrl);
                    }
                }
            }
        }
        for (int i = 0; i < 2 && running_.load(); ++i) {
            Sleep(100);
        }
    }
}

} // namespace tc
