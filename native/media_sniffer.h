#pragma once
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <winhttp.h>
#include <shlobj.h>

#include <algorithm>
#include <atomic>
#include <cctype>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <regex>
#include <string>
#include <vector>

#include "json_util.h"

namespace tc {

struct SniffedMedia {
    bool ok = false;
    std::string mediaUrl;
    std::string kind; // hls | video | audio
    std::string referer;
    std::string origin;
    std::string userAgent;
    std::string cookie;
    std::string title;
    std::string pageHtml;
    std::vector<std::string> candidateUrls;
};

namespace sniffer_detail {

inline std::string toLow(std::string s) {
    for (char& c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    return s;
}

inline std::wstring findSystemChromiumBrowser() {
    std::vector<std::wstring> cands;
    wchar_t pf86[MAX_PATH]{}, pf64[MAX_PATH]{}, localApp[MAX_PATH]{};
    if (SHGetFolderPathW(nullptr, CSIDL_PROGRAM_FILESX86, nullptr, SHGFP_TYPE_CURRENT, pf86) == S_OK) {
        cands.push_back(std::wstring(pf86) + L"\\Microsoft\\Edge\\Application\\msedge.exe");
        cands.push_back(std::wstring(pf86) + L"\\Google\\Chrome\\Application\\chrome.exe");
        cands.push_back(std::wstring(pf86) + L"\\BraveSoftware\\Brave-Browser\\Application\\brave.exe");
    }
    if (SHGetFolderPathW(nullptr, CSIDL_PROGRAM_FILES, nullptr, SHGFP_TYPE_CURRENT, pf64) == S_OK) {
        cands.push_back(std::wstring(pf64) + L"\\Microsoft\\Edge\\Application\\msedge.exe");
        cands.push_back(std::wstring(pf64) + L"\\Google\\Chrome\\Application\\chrome.exe");
        cands.push_back(std::wstring(pf64) + L"\\BraveSoftware\\Brave-Browser\\Application\\brave.exe");
    }
    if (SHGetFolderPathW(nullptr, CSIDL_LOCAL_APPDATA, nullptr, SHGFP_TYPE_CURRENT, localApp) == S_OK) {
        cands.push_back(std::wstring(localApp) + L"\\Google\\Chrome\\Application\\chrome.exe");
        cands.push_back(std::wstring(localApp) + L"\\Microsoft\\Edge\\Application\\msedge.exe");
        cands.push_back(std::wstring(localApp) + L"\\Yandex\\YandexBrowser\\Application\\browser.exe");
    }
    for (const auto& p : cands) {
        DWORD a = GetFileAttributesW(p.c_str());
        if (a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY)) return p;
    }
    return {};
}

inline int pickFreeLoopbackPort() {
    SOCKET s = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (s == INVALID_SOCKET) return 0;
    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    addr.sin_port = 0;
    int port = 0;
    if (bind(s, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) == 0) {
        int len = sizeof(addr);
        if (getsockname(s, reinterpret_cast<sockaddr*>(&addr), &len) == 0) {
            port = ntohs(addr.sin_port);
        }
    }
    closesocket(s);
    return port;
}

inline std::string httpGetLoopback(int port, const std::wstring& path) {
    HINTERNET hSess = WinHttpOpen(L"KimerraSniffer/1.0", WINHTTP_ACCESS_TYPE_NO_PROXY, nullptr, nullptr, 0);
    if (!hSess) return {};
    WinHttpSetTimeouts(hSess, 1000, 1000, 1500, 2000);
    std::string out;
    HINTERNET hConn = WinHttpConnect(hSess, L"127.0.0.1", static_cast<INTERNET_PORT>(port), 0);
    if (hConn) {
        HINTERNET hReq = WinHttpOpenRequest(hConn, L"GET", path.c_str(), nullptr, nullptr, nullptr, 0);
        if (hReq) {
            if (WinHttpSendRequest(hReq, nullptr, 0, nullptr, 0, 0, 0) && WinHttpReceiveResponse(hReq, nullptr)) {
                char buf[8192];
                DWORD avail = 0;
                while (out.size() < 512 * 1024 && WinHttpQueryDataAvailable(hReq, &avail) && avail > 0) {
                    DWORD rd = 0;
                    if (!WinHttpReadData(hReq, buf, (std::min)(avail, static_cast<DWORD>(sizeof(buf))), &rd) || rd == 0) break;
                    out.append(buf, rd);
                }
            }
            WinHttpCloseHandle(hReq);
        }
        WinHttpCloseHandle(hConn);
    }
    WinHttpCloseHandle(hSess);
    return out;
}

inline bool isAdOrJunkMediaUrl(const std::string& low) {
    static const char* kJunk[] = {
        "doubleclick", "googlesyndication", "googleadservices", "adfox", "an.yandex",
        "mc.yandex", "googletagmanager", "/vast", "preroll", "midroll", "postroll",
        "adserver", "banner", "telemetry", "analytics", "pixel.", "favicon",
        "poster", "preview_short", "hover_preview", "/ads/", "ad_video",
        "blank.mp4", "empty.mp4", "silence.mp3"
    };
    for (const char* j : kJunk) {
        if (low.find(j) != std::string::npos) return true;
    }
    return false;
}

inline int scoreMediaCandidate(const std::string& url, const std::string& mime, bool audioOnlyMode, std::string& outKind) {
    if (url.empty() || (url.rfind("http://", 0) != 0 && url.rfind("https://", 0) != 0)) return 0;
    std::string low = toLow(url);
    std::string mLow = toLow(mime);
    if (isAdOrJunkMediaUrl(low)) return 0;

    // Ignore individual HLS chunks (.ts / .m4s / .aac chunk segments) — we want the playlist (.m3u8) or full media file!
    if (low.find(".ts?") != std::string::npos || (low.size() > 3 && low.compare(low.size() - 3, 3, ".ts") == 0)) return 0;
    if (low.find(".m4s") != std::string::npos || low.find("seg-") != std::string::npos || low.find("chunk_") != std::string::npos) {
        if (low.find(".m3u8") == std::string::npos) return 0;
    }

    // Audio formats
    bool isAudioMime = (mLow.rfind("audio/", 0) == 0);
    bool isAudioExt = (low.find(".mp3") != std::string::npos || low.find(".m4a") != std::string::npos ||
                       low.find(".ogg") != std::string::npos || low.find(".flac") != std::string::npos ||
                       low.find(".wav") != std::string::npos || low.find(".opus") != std::string::npos ||
                       low.find("get-mp3") != std::string::npos || low.find("mime=audio") != std::string::npos);

    // HLS playlist
    bool isHls = (mLow.find("mpegurl") != std::string::npos || low.find(".m3u8") != std::string::npos);

    // Video formats
    bool isVideoMime = (mLow.rfind("video/", 0) == 0);
    bool isVideoExt = (low.find(".mp4") != std::string::npos || low.find(".webm") != std::string::npos ||
                       low.find("videoplayback") != std::string::npos || low.find("mime=video") != std::string::npos);

    if (audioOnlyMode) {
        if (isAudioMime || isAudioExt) {
            outKind = "audio";
            int sc = 90;
            if (low.find("get-mp3") != std::string::npos || low.find(".mp3") != std::string::npos) sc += 15;
            if (low.find("preview") != std::string::npos) sc -= 35;
            return sc;
        }
        if (isHls) {
            outKind = "hls";
            return 80;
        }
        if (isVideoMime || isVideoExt) {
            outKind = "video";
            return 50;
        }
        return 0;
    }

    // Video / Cinema mode
    if (isHls) {
        outKind = "hls";
        int sc = 100;
        if (low.find("master") != std::string::npos || low.find("index") != std::string::npos || low.find("playlist") != std::string::npos) sc += 20;
        if (low.find("sub") != std::string::npos || low.find("caption") != std::string::npos) sc -= 80;
        if (low.find("audio") != std::string::npos && low.find("video") == std::string::npos) sc -= 50;
        return sc;
    }
    if (isVideoMime || isVideoExt) {
        outKind = "video";
        int sc = 85;
        if (low.find("1080") != std::string::npos) sc += 12;
        else if (low.find("720") != std::string::npos) sc += 8;
        if (low.find("preview") != std::string::npos || low.find("thumb") != std::string::npos || low.find("trailer") != std::string::npos) sc -= 45;
        return sc;
    }
    if (isAudioMime || isAudioExt) {
        outKind = "audio";
        return 40;
    }
    return 0;
}

inline bool wsSendText(HINTERNET hWs, const std::string& msg) {
    return WinHttpWebSocketSend(hWs, WINHTTP_WEB_SOCKET_UTF8_MESSAGE_BUFFER_TYPE,
                                const_cast<char*>(msg.data()), static_cast<DWORD>(msg.size())) == NO_ERROR;
}

inline bool wsRecvText(HINTERNET hWs, std::string& outMsg) {
    outMsg.clear();
    char buf[32768];
    while (true) {
        DWORD read = 0;
        WINHTTP_WEB_SOCKET_BUFFER_TYPE btype{};
        DWORD err = WinHttpWebSocketReceive(hWs, buf, sizeof(buf), &read, &btype);
        if (err != NO_ERROR) return false;
        if (btype == WINHTTP_WEB_SOCKET_CLOSE_BUFFER_TYPE) return false;
        if (read > 0 && outMsg.size() < 4 * 1024 * 1024) {
            outMsg.append(buf, read);
        }
        if (btype == WINHTTP_WEB_SOCKET_UTF8_MESSAGE_BUFFER_TYPE ||
            btype == WINHTTP_WEB_SOCKET_BINARY_MESSAGE_BUFFER_TYPE) {
            return true;
        }
    }
}

} // namespace sniffer_detail

// Universal 0-byte-footprint Headless Chromium CDP Network Media Sniffer.
// Launches system Edge/Chrome in headless mode for up to maxWaitMs, attaches to page + nested iframes,
// triggers player click if needed, captures live HLS/MP4/MP3 URLs + Cookies + Referer, then kills process & wipes temp dir.
inline SniffedMedia sniffMediaViaHeadlessCdp(const std::string& targetUrl, bool audioOnlyMode = false, int maxWaitMs = 9500) {
    SniffedMedia out;
    if (targetUrl.empty()) return out;

    std::wstring browserExe = sniffer_detail::findSystemChromiumBrowser();
    if (browserExe.empty()) return out;

    int cdpPort = sniffer_detail::pickFreeLoopbackPort();
    if (cdpPort <= 0) return out;

    wchar_t tmpBase[MAX_PATH]{};
    GetTempPathW(MAX_PATH, tmpBase);
    static std::atomic<uint32_t> sSeq{1};
    uint32_t seq = sSeq.fetch_add(1);
    std::wstring profDir = std::wstring(tmpBase) + L"kimerra_sniff_" + std::to_wstring(GetCurrentProcessId()) + L"_" + std::to_wstring(seq);
    CreateDirectoryW(profDir.c_str(), nullptr);

    // Put process in a Job Object with KILL_ON_JOB_CLOSE so browser + all child renderers die cleanly no matter what!
    HANDLE hJob = CreateJobObjectW(nullptr, nullptr);
    if (hJob) {
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION jeli{};
        jeli.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(hJob, JobObjectExtendedLimitInformation, &jeli, sizeof(jeli));
    }

    std::wstring cmd = L"\"" + browserExe + L"\" --headless=new --disable-gpu --mute-audio "
                       L"--autoplay-policy=no-user-gesture-required --no-first-run --no-default-browser-check "
                       L"--disable-extensions --disable-background-networking --disable-sync "
                       L"--disable-blink-features=AutomationControlled "
                       L"--window-size=1280,720 "
                       L"--remote-debugging-address=127.0.0.1 "
                       L"--remote-debugging-port=" + std::to_wstring(cdpPort) + L" "
                       L"--remote-allow-origins=* "
                       L"--user-data-dir=\"" + profDir + L"\" about:blank";

    STARTUPINFOW si{};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    PROCESS_INFORMATION pi{};
    if (!CreateProcessW(browserExe.c_str(), cmd.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi)) {
        if (hJob) CloseHandle(hJob);
        std::error_code ec;
        std::filesystem::remove_all(profDir, ec);
        return out;
    }
    if (hJob) AssignProcessToJobObject(hJob, pi.hProcess);

    // Wait for CDP endpoint to come online (up to 4s)
    std::string wsUrl;
    for (int i = 0; i < 40; ++i) {
        std::string listJson = sniffer_detail::httpGetLoopback(cdpPort, L"/json/list");
        if (!listJson.empty()) {
            size_t p = 0;
            while (p < listJson.size()) {
                size_t objPos = listJson.find('{', p);
                if (objPos == std::string::npos) break;
                size_t endPos = listJson.find('}', objPos);
                if (endPos == std::string::npos) break;
                std::string slice = listJson.substr(objPos, endPos - objPos + 1);
                if (extractJsonString(slice, "type") == "page") {
                    wsUrl = extractJsonString(slice, "webSocketDebuggerUrl");
                    if (!wsUrl.empty()) break;
                }
                p = endPos + 1;
            }
            if (!wsUrl.empty()) break;
        }
        Sleep(100);
    }

    if (!wsUrl.empty()) {
        // Connect WinHTTP WebSocket to ws://127.0.0.1:<port><wsPath>
        std::wstring wsPath = L"/";
        size_t schemePos = wsUrl.find("://");
        if (schemePos != std::string::npos) {
            size_t slashPos = wsUrl.find('/', schemePos + 3);
            if (slashPos != std::string::npos) wsPath = utf8ToWide(wsUrl.substr(slashPos));
        }

        HINTERNET hSess = WinHttpOpen(L"KimerraSniffer/1.0", WINHTTP_ACCESS_TYPE_NO_PROXY, nullptr, nullptr, 0);
        if (hSess) {
            WinHttpSetTimeouts(hSess, 1500, 1500, 2000, 1200);
            HINTERNET hConn = WinHttpConnect(hSess, L"127.0.0.1", static_cast<INTERNET_PORT>(cdpPort), 0);
            if (hConn) {
                HINTERNET hReq = WinHttpOpenRequest(hConn, L"GET", wsPath.c_str(), nullptr, nullptr, nullptr, 0);
                if (hReq && WinHttpSetOption(hReq, WINHTTP_OPTION_UPGRADE_TO_WEB_SOCKET, nullptr, 0) &&
                    WinHttpSendRequest(hReq, nullptr, 0, nullptr, 0, 0, 0) &&
                    WinHttpReceiveResponse(hReq, nullptr)) {
                    HINTERNET hWs = WinHttpWebSocketCompleteUpgrade(hReq, 0);
                    WinHttpCloseHandle(hReq);
                    hReq = nullptr;
                    if (hWs) {
                        int cmdId = 1;
                        auto sendCmd = [&](const std::string& method, const std::string& paramsJson, const std::string& sessionId = "") -> int {
                            int id = cmdId++;
                            std::string m = "{\"id\":" + std::to_string(id) + ",\"method\":" + jsonEscape(method) + ",\"params\":" + paramsJson;
                            if (!sessionId.empty()) m += ",\"sessionId\":" + jsonEscape(sessionId);
                            m += "}";
                            sniffer_detail::wsSendText(hWs, m);
                            return id;
                        };

                        sendCmd("Page.enable", "{}");
                        sendCmd("Network.enable", "{}");
                        sendCmd("Target.setAutoAttach", R"({"autoAttach":true,"waitForDebuggerOnStart":false,"flatten":true})");
                        sendCmd("Network.setUserAgentOverride", R"({"userAgent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36","acceptLanguage":"ru-RU,ru;q=0.9,en-US;q=0.8"})");
                        sendCmd("Page.navigate", std::string("{\"url\":") + jsonEscape(targetUrl) + "}");

                        int bestScore = 0;
                        std::string bestUrl, bestKind, bestRef, bestOrg;
                        ULONGLONG t0 = GetTickCount64();
                        ULONGLONG bestFoundAt = 0;
                        bool clickedOnce = false, clickedTwice = false;
                        std::vector<std::string> childSessions;
                        int cookiesReqId = -1;
                        int titleReqId = -1;
                        bool cookiesDone = false;

                        std::string msg;
                        while (true) {
                            ULONGLONG elapsed = GetTickCount64() - t0;
                            if (!cookiesDone && bestScore >= 90 && bestFoundAt > 0 && (GetTickCount64() - bestFoundAt) >= 1200) {
                                cookiesReqId = sendCmd("Network.getAllCookies", "{}");
                                titleReqId = sendCmd("Runtime.evaluate", R"({"expression":"document.title || ''","returnByValue":true})");
                                cookiesDone = true;
                            } else if (!cookiesDone && static_cast<int>(elapsed) >= maxWaitMs) {
                                if (bestScore > 0) {
                                    cookiesReqId = sendCmd("Network.getAllCookies", "{}");
                                    titleReqId = sendCmd("Runtime.evaluate", R"({"expression":"document.title || ''","returnByValue":true})");
                                    cookiesDone = true;
                                } else {
                                    break;
                                }
                            }
                            if (cookiesDone && static_cast<int>(elapsed) >= maxWaitMs + 1500) break;

                            // Trigger player clicks in main frame + child iframes to start lazy-loaded streams
                            if (!clickedOnce && elapsed >= 2200) {
                                clickedOnce = true;
                                const std::string clickExpr = R"JS({"expression":"(() => { try { document.querySelectorAll('video,audio').forEach(v => { try { v.muted=true; v.play().catch(()=>{}); } catch{} }); const sels = ['.vjs-big-play-button','.ytp-large-play-button','.play-button','[class*=\"play\"]','[aria-label*=\"Play\" i]','[aria-label*=\"Воспроизвести\" i]','button[title*=\"Play\" i]']; for (const s of sels) { const el = document.querySelector(s); if (el && el.offsetWidth > 16) { el.click(); break; } } } catch {} })()"})JS";
                                sendCmd("Runtime.evaluate", clickExpr);
                                for (const auto& sid : childSessions) sendCmd("Runtime.evaluate", clickExpr, sid);
                                // Also synthesize center mouse click on the main viewport
                                sendCmd("Input.dispatchMouseEvent", R"({"type":"mousePressed","x":640,"y":360,"button":"left","clickCount":1})");
                                sendCmd("Input.dispatchMouseEvent", R"({"type":"mouseReleased","x":640,"y":360,"button":"left","clickCount":1})");
                            } else if (!clickedTwice && elapsed >= 4800 && bestScore < 90) {
                                clickedTwice = true;
                                const std::string clickExpr2 = R"JS({"expression":"(() => { try { document.querySelectorAll('video,audio').forEach(v => { try { v.muted=true; v.play().catch(()=>{}); } catch{} }); const fr = document.querySelector('iframe[src]'); if (fr) { const r = fr.getBoundingClientRect(); if (r.width > 200 && r.height > 120) return JSON.stringify({x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}); } } catch {} return ''; })()"})JS";
                                sendCmd("Runtime.evaluate", clickExpr2);
                                sendCmd("Input.dispatchMouseEvent", R"({"type":"mousePressed","x":640,"y":360,"button":"left","clickCount":1})");
                                sendCmd("Input.dispatchMouseEvent", R"({"type":"mouseReleased","x":640,"y":360,"button":"left","clickCount":1})");
                            }

                            if (!sniffer_detail::wsRecvText(hWs, msg)) {
                                // Receive timeout — continue polling elapsed/clicks
                                if (cookiesDone) break;
                                continue;
                            }

                            // Check command responses (cookies + title)
                            if (cookiesDone) {
                                int respId = extractJsonInt(msg, "id", -1);
                                if (respId == titleReqId) {
                                    std::string t = extractJsonString(msg, "value");
                                    if (!t.empty()) out.title = t;
                                } else if (respId == cookiesReqId) {
                                    // Parse cookies array into "name=value; ..." header
                                    std::string cHdr;
                                    size_t cp = 0;
                                    while ((cp = msg.find("\"name\"", cp)) != std::string::npos) {
                                        size_t objS = msg.rfind('{', cp);
                                        size_t objE = msg.find('}', cp);
                                        if (objS == std::string::npos || objE == std::string::npos || objE <= objS) { cp += 6; continue; }
                                        std::string obj = msg.substr(objS, objE - objS + 1);
                                        std::string cn = extractJsonString(obj, "name");
                                        std::string cv = extractJsonString(obj, "value");
                                        if (!cn.empty()) {
                                            if (!cHdr.empty()) cHdr += "; ";
                                            cHdr += cn + "=" + cv;
                                        }
                                        cp = objE + 1;
                                    }
                                    out.cookie = cHdr;
                                    if (titleReqId < 0 || !out.title.empty()) break;
                                }
                                continue;
                            }

                            std::string method = extractJsonString(msg, "method");
                            if (method == "Target.attachedToTarget") {
                                std::string sid = extractJsonString(msg, "sessionId");
                                if (!sid.empty()) {
                                    childSessions.push_back(sid);
                                    sendCmd("Network.enable", "{}", sid);
                                    sendCmd("Page.enable", "{}", sid);
                                }
                            } else if (method == "Network.requestWillBeSent" || method == "Network.responseReceived") {
                                std::string reqUrl = extractJsonString(msg, "url");
                                std::string mime = (method == "Network.responseReceived") ? extractJsonString(msg, "mimeType") : "";
                                std::string kind;
                                int sc = sniffer_detail::scoreMediaCandidate(reqUrl, mime, audioOnlyMode, kind);
                                if (sc > 0) {
                                    if (out.candidateUrls.size() < 16) out.candidateUrls.push_back(reqUrl);
                                    if (sc > bestScore) {
                                        bestScore = sc;
                                        bestUrl = reqUrl;
                                        bestKind = kind;
                                        std::string ref = extractJsonString(msg, "Referer");
                                        if (ref.empty()) ref = extractJsonString(msg, "referer");
                                        if (ref.empty()) ref = extractJsonString(msg, "documentURL");
                                        if (!ref.empty()) bestRef = ref;
                                        std::string org = extractJsonString(msg, "Origin");
                                        if (org.empty()) org = extractJsonString(msg, "origin");
                                        if (!org.empty()) bestOrg = org;
                                        if (bestFoundAt == 0) bestFoundAt = GetTickCount64();
                                    }
                                }
                            }
                        }

                        if (!bestUrl.empty()) {
                            out.ok = true;
                            out.mediaUrl = bestUrl;
                            out.kind = bestKind;
                            out.referer = bestRef.empty() ? targetUrl : bestRef;
                            out.origin = bestOrg;
                            out.userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
                        }

                        WinHttpWebSocketClose(hWs, WINHTTP_WEB_SOCKET_SUCCESS_CLOSE_STATUS, nullptr, 0);
                        WinHttpCloseHandle(hWs);
                    }
                }
                if (hReq) WinHttpCloseHandle(hReq);
                WinHttpCloseHandle(hConn);
            }
            WinHttpCloseHandle(hSess);
        }
    }

    // Tear down headless browser & temp profile with ZERO leftover traces
    if (hJob) {
        TerminateJobObject(hJob, 0);
        CloseHandle(hJob);
    } else {
        TerminateProcess(pi.hProcess, 0);
    }
    WaitForSingleObject(pi.hProcess, 1500);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    std::error_code ec;
    std::filesystem::remove_all(profDir, ec);
    return out;
}

} // namespace tc
