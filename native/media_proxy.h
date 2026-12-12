#pragma once
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <winhttp.h>

#include <algorithm>
#include <atomic>
#include <cctype>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <map>
#include <mutex>
#include <regex>
#include <sstream>
#include <string>
#include <thread>
#include <unordered_set>
#include <vector>

#include "json_util.h"
#include "media_sniffer.h"

namespace tc {

struct ProxySession {
    std::string cookie;
    std::string referer;
    std::string origin;
    std::string userAgent;
    ULONGLONG createdTick = 0;
};

struct PlaylistTrack {
    std::string title;
    std::string artist;
    std::string url;
    std::string searchQuery;
    int durationSec = 0;
};

struct ResolvedPlaylist {
    bool ok = false;
    bool isPlaylist = false;
    std::string provider;
    std::string title;
    std::vector<PlaylistTrack> tracks;
    std::string error;
};

struct MediaQuality {
    std::string label;
    int height = 0;
    int fps = 0;
    std::string playUrl;
    std::string directUrl;
    std::string audioPlayUrl;
    std::string audioDirectUrl;
    bool muxed = true;
};

struct MediaChoice {
    std::string id;
    std::string label;
    std::string url;
    std::string group;
    bool active = false;
};

struct ResolvedMedia {
    bool ok = false;
    std::string kind = "iframe"; // video | audio | hls | youtube | iframe
    std::string provider = "Web";
    std::string url;
    std::string finalUrl;
    std::string embedUrl;
    std::string altEmbedUrl;
    std::string playUrl;
    std::string directUrl;
    std::string audioDirectUrl;
    std::string audioPlayUrl;
    std::string uaProfile = "web";
    std::string title;
    std::string id;
    std::string error;
    std::vector<MediaQuality> qualities;
    std::vector<MediaChoice> players;
    std::vector<MediaChoice> episodes;
};

class MediaProxyServer {
public:
    MediaProxyServer() = default;
    ~MediaProxyServer() { stop(); }

    bool start() {
        std::lock_guard<std::mutex> lk(mtx_);
        if (running_.load() && port_.load() > 0) return true;

        WSADATA wsa{};
        WSAStartup(MAKEWORD(2, 2), &wsa);

        SOCKET ls = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
        if (ls == INVALID_SOCKET) return false;

        sockaddr_in addr{};
        addr.sin_family = AF_INET;
        addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
        addr.sin_port = 0;
        if (bind(ls, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) != 0 ||
            listen(ls, 32) != 0) {
            closesocket(ls);
            return false;
        }

        sockaddr_in bound{};
        int blen = sizeof(bound);
        if (getsockname(ls, reinterpret_cast<sockaddr*>(&bound), &blen) != 0) {
            closesocket(ls);
            return false;
        }

        listenSock_.store(static_cast<uintptr_t>(ls));
        port_.store(ntohs(bound.sin_port));
        running_.store(true);
        acceptThread_ = std::thread([this]() { acceptLoop(); });
        return true;
    }

    void stop() {
        running_.store(false);
        SOCKET ls = static_cast<SOCKET>(listenSock_.exchange(static_cast<uintptr_t>(INVALID_SOCKET)));
        if (ls != INVALID_SOCKET) {
            closesocket(ls);
        }
        if (acceptThread_.joinable()) {
            acceptThread_.join();
        }
        port_.store(0);
    }

    int port() const { return port_.load(); }

    std::string proxyBaseUrl() const {
        int p = port_.load();
        return p > 0 ? ("http://127.0.0.1:" + std::to_string(p)) : "";
    }

    static std::string urlEncode(const std::string& s) {
        static const char hex[] = "0123456789ABCDEF";
        std::string out;
        out.reserve(s.size() * 2);
        for (unsigned char c : s) {
            if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ||
                c == '-' || c == '_' || c == '.' || c == '~') {
                out.push_back(static_cast<char>(c));
            } else {
                out.push_back('%');
                out.push_back(hex[(c >> 4) & 0xF]);
                out.push_back(hex[c & 0xF]);
            }
        }
        return out;
    }

    static std::string urlDecode(const std::string& s) {
        std::string out;
        out.reserve(s.size());
        for (size_t i = 0; i < s.size(); ++i) {
            if (s[i] == '%' && i + 2 < s.size() &&
                std::isxdigit(static_cast<unsigned char>(s[i + 1])) &&
                std::isxdigit(static_cast<unsigned char>(s[i + 2]))) {
                int hi = std::isdigit(static_cast<unsigned char>(s[i + 1])) ? s[i + 1] - '0' : (std::toupper(static_cast<unsigned char>(s[i + 1])) - 'A' + 10);
                int lo = std::isdigit(static_cast<unsigned char>(s[i + 2])) ? s[i + 2] - '0' : (std::toupper(static_cast<unsigned char>(s[i + 2])) - 'A' + 10);
                out.push_back(static_cast<char>((hi << 4) | lo));
                i += 2;
            } else if (s[i] == '+') {
                out.push_back(' ');
            } else {
                out.push_back(s[i]);
            }
        }
        return out;
    }

    static std::string toLowerAscii(std::string s) {
        for (char& c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
        return s;
    }

    static std::string trimAscii(const std::string& s) {
        size_t a = 0;
        while (a < s.size() && std::isspace(static_cast<unsigned char>(s[a]))) ++a;
        size_t b = s.size();
        while (b > a && std::isspace(static_cast<unsigned char>(s[b - 1]))) --b;
        return s.substr(a, b - a);
    }

    static std::string unescapeHtmlAndJs(std::string s) {
        struct Rep { const char* from; const char* to; };
        static const Rep reps[] = {
            {"&amp;", "&"}, {"&quot;", "\""}, {"&#39;", "'"}, {"&lt;", "<"}, {"&gt;", ">"},
            {"\\/", "/"}, {"\\u0026", "&"}, {"\\u002F", "/"}, {"\\u002f", "/"}, {"\\u003d", "="}, {"\\u003D", "="}
        };
        for (const auto& r : reps) {
            size_t pos = 0;
            while ((pos = s.find(r.from, pos)) != std::string::npos) {
                s.replace(pos, std::strlen(r.from), r.to);
                pos += std::strlen(r.to);
            }
        }
        return trimAscii(s);
    }

    static bool isValidUtf8Str(const std::string& s) {
        size_t i = 0;
        const size_t n = s.size();
        while (i < n) {
            unsigned char c = static_cast<unsigned char>(s[i]);
            if (c < 0x80) { ++i; continue; }
            size_t need = 0;
            if ((c & 0xE0) == 0xC0 && c >= 0xC2) need = 1;
            else if ((c & 0xF0) == 0xE0) need = 2;
            else if ((c & 0xF8) == 0xF0 && c <= 0xF4) need = 3;
            else return false;
            if (i + need >= n) return false;
            for (size_t k = 1; k <= need; ++k) {
                if ((static_cast<unsigned char>(s[i + k]) & 0xC0) != 0x80) return false;
            }
            i += need + 1;
        }
        return true;
    }

    static std::string cp1251ToUtf8(const std::string& s) {
        if (s.empty()) return {};
        int wlen = MultiByteToWideChar(1251, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
        if (wlen <= 0) return s;
        std::wstring ws(static_cast<size_t>(wlen), L'\0');
        MultiByteToWideChar(1251, 0, s.data(), static_cast<int>(s.size()), ws.data(), wlen);
        return wideToUtf8(ws);
    }

    static std::string ensureUtf8(const std::string& body, const std::string& contentType) {
        if (body.empty()) return {};
        std::string ctLow = toLowerAscii(contentType);
        if (ctLow.find("1251") != std::string::npos || ctLow.find("cp1251") != std::string::npos) {
            return cp1251ToUtf8(body);
        }
        if (!isValidUtf8Str(body)) {
            return cp1251ToUtf8(body);
        }
        return body;
    }

    static std::string extractInputUrl(const std::string& rawInput) {
        std::string s = trimAscii(rawInput);
        if (s.empty()) return "";
        // Accept pasted <iframe ... src="...">...</iframe> snippets
        try {
            std::regex reIframe(R"(<iframe[^>]+src=["']([^"']+)["'])", std::regex::icase);
            std::smatch m;
            if (std::regex_search(s, m, reIframe) && m.size() > 1) {
                s = unescapeHtmlAndJs(m[1].str());
            }
        } catch (...) {}
        if (s.rfind("//", 0) == 0) s = "https:" + s;
        std::string low = toLowerAscii(s);
        if (low.rfind("http://", 0) != 0 && low.rfind("https://", 0) != 0) {
            if (s.find('.') != std::string::npos && s.find(' ') == std::string::npos) {
                s = "https://" + s;
            }
        }
        low = toLowerAscii(s);
        if (low.rfind("http://", 0) != 0 && low.rfind("https://", 0) != 0) return "";
        return s;
    }

    static std::string urlOrigin(const std::string& url) {
        size_t sc = url.find("://");
        if (sc == std::string::npos) return "";
        size_t slash = url.find('/', sc + 3);
        return slash == std::string::npos ? url : url.substr(0, slash);
    }

    static std::string resolveRelativeUrl(const std::string& baseUrl, const std::string& rel) {
        std::string r = unescapeHtmlAndJs(rel);
        if (r.empty() || r.rfind("javascript:", 0) == 0 || r.rfind("data:", 0) == 0 || r.rfind("blob:", 0) == 0) return "";
        std::string rLow = toLowerAscii(r);
        if (rLow.rfind("http://", 0) == 0 || rLow.rfind("https://", 0) == 0) return r;
        size_t sc = baseUrl.find("://");
        if (sc == std::string::npos) return r;
        std::string scheme = baseUrl.substr(0, sc);
        if (r.rfind("//", 0) == 0) return scheme + ":" + r;
        std::string origin = urlOrigin(baseUrl);
        if (r[0] == '/') return origin + r;
        size_t q = baseUrl.find('?', sc + 3);
        std::string noQ = q == std::string::npos ? baseUrl : baseUrl.substr(0, q);
        size_t lastSlash = noQ.rfind('/');
        std::string dir = (lastSlash != std::string::npos && lastSlash > sc + 2) ? noQ.substr(0, lastSlash + 1) : (origin + "/");
        return dir + r;
    }

    static std::string makeProxyUrl(const std::string& proxyBase, const std::string& targetUrl, const std::string& refererUrl, const std::string& uaProfile = "web", const std::string& sid = "") {
        if (proxyBase.empty() || targetUrl.empty()) return targetUrl;
        std::string out = proxyBase + "/proxy?u=" + urlEncode(targetUrl);
        if (!refererUrl.empty()) out += "&r=" + urlEncode(refererUrl);
        if (!uaProfile.empty() && uaProfile != "web") out += "&ua=" + urlEncode(uaProfile);
        if (!sid.empty()) out += "&sid=" + urlEncode(sid);
        return out;
    }

    std::string registerProxySession(const std::string& cookie, const std::string& referer, const std::string& origin, const std::string& ua) {
        if (cookie.empty() && origin.empty() && ua.empty()) return "";
        std::lock_guard<std::mutex> lk(sessMtx_);
        ULONGLONG now = GetTickCount64();
        // Prune stale sessions (> 6h)
        for (auto it = sessions_.begin(); it != sessions_.end(); ) {
            if (now - it->second.createdTick > 6ULL * 3600ULL * 1000ULL) it = sessions_.erase(it);
            else ++it;
        }
        std::string sid = "s" + std::to_string(++sessSeq_);
        sessions_[sid] = ProxySession{ cookie, referer, origin, ua, now };
        return sid;
    }

    bool lookupProxySession(const std::string& sid, ProxySession& out) {
        if (sid.empty()) return false;
        std::lock_guard<std::mutex> lk(sessMtx_);
        auto it = sessions_.find(sid);
        if (it == sessions_.end()) return false;
        out = it->second;
        return true;
    }

    static std::wstring userAgentForProfile(const std::string& uaProfile) {
        if (uaProfile == "vr") {
            return L"com.google.android.apps.youtube.vr.oculus/1.61.48 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";
        }
        if (uaProfile == "android") {
            return L"com.google.android.youtube/19.44.38 (Linux; U; Android 14; en_US; Pixel 8 Pro Build/AP2A.240805.005) gzip";
        }
        if (uaProfile == "ios") {
            return L"com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)";
        }
        if (uaProfile == "tv") {
            return L"Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version";
        }
        return L"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    }

    static std::string rewriteHlsPlaylist(const std::string& playlist, const std::string& baseUrl, const std::string& refererUrl, const std::string& proxyBase, const std::string& uaProfile = "web", const std::string& sid = "") {
        if (proxyBase.empty()) return playlist;
        std::istringstream iss(playlist);
        std::ostringstream oss;
        std::string line;
        std::regex reUri(R"(URI=["']([^"']+)["'])", std::regex::icase);
        while (std::getline(iss, line)) {
            if (!line.empty() && line.back() == '\r') line.pop_back();
            std::string trimmed = trimAscii(line);
            if (trimmed.empty()) {
                oss << "\n";
                continue;
            }
            if (trimmed[0] == '#') {
                std::string rebuilt;
                std::sregex_iterator it(line.begin(), line.end(), reUri);
                std::sregex_iterator end;
                size_t last = 0;
                for (; it != end; ++it) {
                    const auto& m = *it;
                    rebuilt.append(line, last, static_cast<size_t>(m.position()) - last);
                    std::string absU = resolveRelativeUrl(baseUrl, m[1].str());
                    if (!absU.empty()) {
                        rebuilt += "URI=\"" + makeProxyUrl(proxyBase, absU, refererUrl, uaProfile, sid) + "\"";
                    } else {
                        rebuilt += m.str();
                    }
                    last = static_cast<size_t>(m.position() + m.length());
                }
                rebuilt.append(line, last, line.size() - last);
                oss << rebuilt << "\n";
            } else {
                std::string absU = resolveRelativeUrl(baseUrl, trimmed);
                oss << (absU.empty() ? trimmed : makeProxyUrl(proxyBase, absU, refererUrl, uaProfile, sid)) << "\n";
            }
        }
        return oss.str();
    }

    static ResolvedMedia resolveFromHtml(const std::string& inputUrl, const std::string& contentType, const std::string& html, const std::string& proxyBase) {
        ResolvedMedia res;
        res.ok = true;
        res.url = inputUrl;
        res.finalUrl = inputUrl;

        std::string urlLow = toLowerAscii(inputUrl);
        std::string ctLow = toLowerAscii(contentType);

        // Extract <title>
        if (!html.empty()) {
            try {
                std::regex reTitle(R"(<title[^>]*>([^<]{1,200})</title>)", std::regex::icase);
                std::smatch tm;
                if (std::regex_search(html, tm, reTitle) && tm.size() > 1) {
                    res.title = unescapeHtmlAndJs(tm[1].str());
                }
            } catch (...) {}
        }

        // 1. Direct HLS / Video / Audio by Content-Type or extension
        if (ctLow.find("mpegurl") != std::string::npos ||
            std::regex_search(urlLow, std::regex(R"(\.m3u8(\?|$|#))"))) {
            res.kind = "hls";
            res.provider = "HLS";
            res.directUrl = inputUrl;
            res.playUrl = makeProxyUrl(proxyBase, inputUrl, urlOrigin(inputUrl) + "/");
            res.embedUrl = res.playUrl;
            return res;
        }
        if (ctLow.rfind("video/", 0) == 0 ||
            std::regex_search(urlLow, std::regex(R"(\.(mp4|webm|ogv|mov|m4v)(\?|$|#))"))) {
            res.kind = "video";
            res.provider = "Video";
            res.directUrl = inputUrl;
            res.playUrl = makeProxyUrl(proxyBase, inputUrl, urlOrigin(inputUrl) + "/");
            res.embedUrl = res.playUrl;
            return res;
        }
        if (ctLow.rfind("audio/", 0) == 0 ||
            std::regex_search(urlLow, std::regex(R"(\.(mp3|ogg|wav|flac|aac|m4a)(\?|$|#))"))) {
            res.kind = "audio";
            res.provider = "Audio";
            res.directUrl = inputUrl;
            res.playUrl = makeProxyUrl(proxyBase, inputUrl, urlOrigin(inputUrl) + "/");
            res.audioDirectUrl = inputUrl;
            res.audioPlayUrl = res.playUrl;
            res.embedUrl = res.playUrl;
            return res;
        }

        // 2. Known video platforms
        std::smatch m;
        // YouTube
        if (std::regex_search(inputUrl, m, std::regex(R"((?:youtube\.com/(?:watch\?(?:.*&)?v=|embed/|shorts/|live/)|youtu\.be/)([A-Za-z0-9_-]{6,15}))", std::regex::icase))) {
            res.kind = "youtube";
            res.provider = "YouTube";
            res.id = m[1].str();
            res.embedUrl = "https://www.youtube.com/embed/" + urlEncode(res.id) + "?enablejsapi=1&rel=0&autoplay=1&playsinline=1";
            res.altEmbedUrl = "https://www.youtube-nocookie.com/embed/" + urlEncode(res.id) + "?enablejsapi=1&rel=0&autoplay=1&playsinline=1";
            return res;
        }
        // Twitch
        if (std::regex_search(inputUrl, m, std::regex(R"(clips\.twitch\.tv/([A-Za-z0-9_-]+))", std::regex::icase))) {
            res.kind = "iframe";
            res.provider = "Twitch Clip";
            res.id = m[1].str();
            res.embedUrl = "https://clips.twitch.tv/embed?clip=" + urlEncode(res.id) + "&parent=telemost.yandex.ru&parent=yandex.ru&parent=127.0.0.1&parent=localhost&autoplay=true";
            return res;
        }
        if (std::regex_search(inputUrl, m, std::regex(R"(twitch\.tv/videos/(\d+))", std::regex::icase))) {
            res.kind = "iframe";
            res.provider = "Twitch VOD";
            res.id = m[1].str();
            res.embedUrl = "https://player.twitch.tv/?video=" + urlEncode(res.id) + "&parent=telemost.yandex.ru&parent=yandex.ru&parent=127.0.0.1&parent=localhost&autoplay=true";
            return res;
        }
        if (std::regex_search(inputUrl, m, std::regex(R"(twitch\.tv/([A-Za-z0-9_]+))", std::regex::icase))) {
            res.kind = "iframe";
            res.provider = "Twitch";
            res.id = m[1].str();
            res.embedUrl = "https://player.twitch.tv/?channel=" + urlEncode(res.id) + "&parent=telemost.yandex.ru&parent=yandex.ru&parent=127.0.0.1&parent=localhost&autoplay=true";
            return res;
        }
        // Kick
        if (std::regex_search(inputUrl, m, std::regex(R"(kick\.com/([A-Za-z0-9_-]+))", std::regex::icase))) {
            res.kind = "iframe";
            res.provider = "Kick";
            res.id = m[1].str();
            res.embedUrl = "https://player.kick.com/" + urlEncode(res.id);
            return res;
        }
        // Rutube (supports public /video/<id>, /shorts/<id>, /play/embed/<id>, and private ?p=<key>)
        if (std::regex_search(inputUrl, m, std::regex(R"(rutube\.ru/(?:video/(?:private/)?|shorts/|play/embed/)([a-zA-Z0-9]+))", std::regex::icase))) {
            res.kind = "iframe";
            res.provider = "Rutube";
            res.id = m[1].str();
            std::string pParam;
            std::smatch pm;
            if (std::regex_search(inputUrl, pm, std::regex(R"([?&]p=([A-Za-z0-9_-]+))"))) {
                pParam = "?p=" + urlEncode(pm[1].str());
            } else if (!html.empty() && std::regex_search(html, pm, std::regex(R"(play/embed/[a-zA-Z0-9]+\?p=([A-Za-z0-9_-]+))"))) {
                pParam = "?p=" + urlEncode(pm[1].str());
            }
            res.embedUrl = "https://rutube.ru/play/embed/" + urlEncode(res.id) + pParam;
            return res;
        }
        // VK Video / Clip (scrapes hash from HTML when present)
        if (std::regex_search(inputUrl, m, std::regex(R"((?:vk\.com|vkvideo\.ru)/(?:[^#]*?(?:video|clip)|z=video)(-?\d+)_(\d+))", std::regex::icase))) {
            res.kind = "iframe";
            res.provider = "VK Video";
            std::string oid = m[1].str();
            std::string vid = m[2].str();
            res.id = oid + "_" + vid;
            std::string hash;
            if (!html.empty()) {
                std::smatch hm;
                std::regex reExt(R"(video_ext\.php\?[^"'\s<>]*oid=)" + oid + R"(&(?:amp;)?id=)" + vid + R"([^"'\s<>]*)", std::regex::icase);
                if (std::regex_search(html, hm, reExt)) {
                    std::string ext = unescapeHtmlAndJs(hm[0].str());
                    std::smatch h2;
                    if (std::regex_search(ext, h2, std::regex(R"(hash=([A-Za-z0-9_-]+))"))) hash = h2[1].str();
                }
                if (hash.empty()) {
                    std::smatch h2;
                    if (std::regex_search(html, h2, std::regex(R"(["']hash["']\s*:\s*["']([A-Za-z0-9_-]{8,32})["'])"))) hash = h2[1].str();
                }
            }
            res.embedUrl = "https://vk.com/video_ext.php?oid=" + urlEncode(oid) + "&id=" + urlEncode(vid) +
                           (hash.empty() ? "" : ("&hash=" + urlEncode(hash))) + "&hd=2&autoplay=1";
            return res;
        }
        // OK.ru
        if (std::regex_search(inputUrl, m, std::regex(R"(ok\.ru/(?:video|live)/(\d+))", std::regex::icase))) {
            res.kind = "iframe";
            res.provider = "OK.ru";
            res.id = m[1].str();
            res.embedUrl = "https://ok.ru/videoembed/" + urlEncode(res.id) + "?autoplay=1";
            return res;
        }
        // Vimeo
        if (std::regex_search(inputUrl, m, std::regex(R"(vimeo\.com/(?:video/)?(\d+))", std::regex::icase))) {
            res.kind = "iframe";
            res.provider = "Vimeo";
            res.id = m[1].str();
            res.embedUrl = "https://player.vimeo.com/video/" + urlEncode(res.id) + "?autoplay=1";
            return res;
        }
        // Dailymotion
        if (std::regex_search(inputUrl, m, std::regex(R"((?:dailymotion\.com/video/|dai\.ly/)([A-Za-z0-9]+))", std::regex::icase))) {
            res.kind = "iframe";
            res.provider = "Dailymotion";
            res.id = m[1].str();
            res.embedUrl = "https://www.dailymotion.com/embed/video/" + urlEncode(res.id) + "?autoplay=1";
            return res;
        }
        // Streamable
        if (std::regex_search(inputUrl, m, std::regex(R"(streamable\.com/(?:e/|o/)?([A-Za-z0-9]+))", std::regex::icase))) {
            res.kind = "iframe";
            res.provider = "Streamable";
            res.id = m[1].str();
            res.embedUrl = "https://streamable.com/e/" + urlEncode(res.id) + "?autoplay=1";
            return res;
        }
        // Coub
        if (std::regex_search(inputUrl, m, std::regex(R"(coub\.com/view/([A-Za-z0-9]+))", std::regex::icase))) {
            res.kind = "iframe";
            res.provider = "Coub";
            res.id = m[1].str();
            res.embedUrl = "https://coub.com/embed/" + urlEncode(res.id) + "?autostart=true&muted=false";
            return res;
        }
        // Kinescope
        if (std::regex_search(inputUrl, m, std::regex(R"(kinescope\.io/(?:embed/)?([A-Za-z0-9-]+))", std::regex::icase))) {
            res.kind = "iframe";
            res.provider = "Kinescope";
            res.id = m[1].str();
            res.embedUrl = "https://kinescope.io/embed/" + urlEncode(res.id);
            return res;
        }

        // 3. Universal HTML video/stream scraper (works on any generic site)
        if (!html.empty()) {
            const std::string htmlUnesc = unescapeHtmlAndJs(html);

            // 3a. <video src="...">, <audio src="...">, or <source src="...">
            try {
                std::regex reTagSrc(R"(<(video|audio|source)[^>]+src=["']([^"']+)["'])", std::regex::icase);
                std::smatch sm;
                if (std::regex_search(htmlUnesc, sm, reTagSrc) && sm.size() > 2) {
                    std::string tag = toLowerAscii(sm[1].str());
                    std::string absU = resolveRelativeUrl(inputUrl, sm[2].str());
                    if (!absU.empty()) {
                        std::string al = toLowerAscii(absU);
                        bool isAud = (tag == "audio") || std::regex_search(al, std::regex(R"(\.(mp3|m4a|ogg|aac|flac|wav)(\?|$|#))"));
                        res.kind = (al.find(".m3u8") != std::string::npos) ? "hls" : (isAud ? "audio" : "video");
                        res.provider = res.kind == "hls" ? "HTML5 HLS" : (isAud ? "HTML5 Audio" : "HTML5 Video");
                        res.directUrl = absU;
                        res.playUrl = makeProxyUrl(proxyBase, absU, inputUrl);
                        if (isAud) {
                            res.audioDirectUrl = absU;
                            res.audioPlayUrl = res.playUrl;
                        }
                        res.embedUrl = res.playUrl;
                        return res;
                    }
                }
            } catch (...) {}

            // 3b. OpenGraph / Twitter meta tags for direct video streams or players
            try {
                std::regex reMeta(R"(<meta[^>]+(?:property|name)=["'](?:og:video:secure_url|og:video:url|og:video|twitter:player:stream|twitter:player)["'][^>]+content=["']([^"']+)["'])", std::regex::icase);
                std::regex reMetaRev(R"(<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:video:secure_url|og:video:url|og:video|twitter:player:stream|twitter:player)["'])", std::regex::icase);
                auto inspectMetaVal = [&](const std::string& rawVal) -> bool {
                    std::string absU = resolveRelativeUrl(inputUrl, rawVal);
                    if (absU.empty()) return false;
                    std::string al = toLowerAscii(absU);
                    if (al.find(".m3u8") != std::string::npos || al.find(".mp4") != std::string::npos || al.find(".webm") != std::string::npos) {
                        res.kind = al.find(".m3u8") != std::string::npos ? "hls" : "video";
                        res.provider = "Meta Stream";
                        res.directUrl = absU;
                        res.playUrl = makeProxyUrl(proxyBase, absU, inputUrl);
                        res.embedUrl = res.playUrl;
                        return true;
                    }
                    if (al.find("embed") != std::string::npos || al.find("player") != std::string::npos || al.find("video_ext") != std::string::npos) {
                        res.kind = "iframe";
                        res.provider = "Embedded Player";
                        res.embedUrl = absU;
                        return true;
                    }
                    return false;
                };
                std::smatch mm;
                if (std::regex_search(htmlUnesc, mm, reMeta) && mm.size() > 1 && inspectMetaVal(mm[1].str())) return res;
                if (std::regex_search(htmlUnesc, mm, reMetaRev) && mm.size() > 1 && inspectMetaVal(mm[1].str())) return res;
            } catch (...) {}

            // 3c. JSON-LD contentUrl / embedUrl or inline JS .m3u8 / .mp4 / .webm / audio stream URLs
            try {
                std::regex reStream(R"((https?://[^"'\s<>\\]+\.(?:m3u8|mp4|webm|mp3|m4a|ogg|aac|flac|wav)(?:\?[^"'\s<>\\]*)?))", std::regex::icase);
                std::sregex_iterator it(htmlUnesc.begin(), htmlUnesc.end(), reStream);
                std::sregex_iterator end;
                for (; it != end; ++it) {
                    std::string cand = (*it)[1].str();
                    std::string cl = toLowerAscii(cand);
                    if (cl.find("preview") != std::string::npos && cl.find("main") == std::string::npos) continue;
                    bool isAud = std::regex_search(cl, std::regex(R"(\.(mp3|m4a|ogg|aac|flac|wav)(\?|$|#))"));
                    res.kind = (cl.find(".m3u8") != std::string::npos) ? "hls" : (isAud ? "audio" : "video");
                    res.provider = res.kind == "hls" ? "Extracted HLS" : (isAud ? "Extracted Audio" : "Extracted MP4");
                    res.directUrl = cand;
                    res.playUrl = makeProxyUrl(proxyBase, cand, inputUrl);
                    if (isAud) {
                        res.audioDirectUrl = cand;
                        res.audioPlayUrl = res.playUrl;
                    }
                    res.embedUrl = res.playUrl;
                    return res;
                }
            } catch (...) {}

            // 3d. Embedded player <iframe> in page (Kodik, Alloha, Sibnet, Ashdi, Aniboom, Kinescope, VK, Rutube, etc.)
            try {
                std::regex reFrame(R"(<iframe[^>]+src=["']([^"']+)["'])", std::regex::icase);
                std::sregex_iterator it(htmlUnesc.begin(), htmlUnesc.end(), reFrame);
                std::sregex_iterator end;
                for (; it != end; ++it) {
                    std::string absU = resolveRelativeUrl(inputUrl, (*it)[1].str());
                    if (absU.empty()) continue;
                    std::string al = toLowerAscii(absU);
                    if (al.find("doubleclick") != std::string::npos || al.find("googlesyndication") != std::string::npos ||
                        al.find("mc.yandex") != std::string::npos || al.find("googletagmanager") != std::string::npos) {
                        continue;
                    }
                    if (al.find("player") != std::string::npos || al.find("embed") != std::string::npos ||
                        al.find("kodik") != std::string::npos || al.find("alloha") != std::string::npos ||
                        al.find("sibnet") != std::string::npos || al.find("ashdi") != std::string::npos ||
                        al.find("aniboom") != std::string::npos || al.find("youtube") != std::string::npos ||
                        al.find("rutube") != std::string::npos || al.find("vk.com") != std::string::npos ||
                        al.find("kinescope") != std::string::npos || al.find("vimeo") != std::string::npos) {
                        res.kind = "iframe";
                        res.provider = "Page Embed";
                        res.embedUrl = absU;
                        return res;
                    }
                }
            } catch (...) {}
        }

        res.kind = "iframe";
        res.provider = "Web";
        res.embedUrl = inputUrl;
        return res;
    }

    static std::string toJson(const ResolvedMedia& r) {
        std::string out = "{\"ok\":";
        out += (r.ok ? "true" : "false");
        out += ",\"kind\":" + jsonEscape(r.kind);
        out += ",\"provider\":" + jsonEscape(r.provider);
        out += ",\"url\":" + jsonEscape(r.url);
        out += ",\"finalUrl\":" + jsonEscape(r.finalUrl);
        out += ",\"embedUrl\":" + jsonEscape(r.embedUrl);
        out += ",\"altEmbedUrl\":" + jsonEscape(r.altEmbedUrl);
        out += ",\"playUrl\":" + jsonEscape(r.playUrl);
        out += ",\"directUrl\":" + jsonEscape(r.directUrl);
        out += ",\"audioDirectUrl\":" + jsonEscape(r.audioDirectUrl);
        out += ",\"audioPlayUrl\":" + jsonEscape(r.audioPlayUrl);
        out += ",\"uaProfile\":" + jsonEscape(r.uaProfile);
        out += ",\"title\":" + jsonEscape(r.title);
        out += ",\"id\":" + jsonEscape(r.id);
        out += ",\"error\":" + jsonEscape(r.error);
        out += ",\"qualities\":[";
        for (size_t i = 0; i < r.qualities.size(); ++i) {
            const auto& q = r.qualities[i];
            if (i > 0) out += ",";
            out += "{\"label\":" + jsonEscape(q.label) +
                   ",\"height\":" + std::to_string(q.height) +
                   ",\"fps\":" + std::to_string(q.fps) +
                   ",\"muxed\":" + (q.muxed ? "true" : "false") +
                   ",\"playUrl\":" + jsonEscape(q.playUrl) +
                   ",\"directUrl\":" + jsonEscape(q.directUrl) +
                   ",\"audioPlayUrl\":" + jsonEscape(q.audioPlayUrl) +
                   ",\"audioDirectUrl\":" + jsonEscape(q.audioDirectUrl) + "}";
        }
        auto appendChoices = [&](const char* key, const std::vector<MediaChoice>& list) {
            out += ",\"" + std::string(key) + "\":[";
            for (size_t i = 0; i < list.size(); ++i) {
                const auto& c = list[i];
                if (i > 0) out += ",";
                out += "{\"id\":" + jsonEscape(c.id) +
                       ",\"label\":" + jsonEscape(c.label) +
                       ",\"url\":" + jsonEscape(c.url) +
                       ",\"group\":" + jsonEscape(c.group) +
                       ",\"active\":" + (c.active ? "true" : "false") + "}";
            }
            out += "]";
        };
        out += "]";
        appendChoices("players", r.players);
        appendChoices("episodes", r.episodes);
        out += "}";
        return out;
    }

    static void extractPlayersAndEpisodesFromHtml(const std::string& baseUrl, const std::string& html, ResolvedMedia& res) {
        if (html.empty()) return;
        std::string un = unescapeHtmlAndJs(html);
        auto stripTags = [](const std::string& raw) {
            std::string t;
            t.reserve(raw.size());
            bool inTag = false;
            for (char c : raw) {
                if (c == '<') inTag = true;
                else if (c == '>') inTag = false;
                else if (!inTag) t.push_back(c);
            }
            return trimAscii(t);
        };
        auto isPlayerLike = [&](const std::string& al) {
            if (al.find("doubleclick") != std::string::npos || al.find("googlesyndication") != std::string::npos ||
                al.find("mc.yandex") != std::string::npos || al.find("googletagmanager") != std::string::npos ||
                al.find("adfox") != std::string::npos) return false;
            return al.find("player") != std::string::npos || al.find("embed") != std::string::npos ||
                   al.find("kodik") != std::string::npos || al.find("alloha") != std::string::npos ||
                   al.find("sibnet") != std::string::npos || al.find("ashdi") != std::string::npos ||
                   al.find("aniboom") != std::string::npos || al.find("collaps") != std::string::npos ||
                   al.find("videocdn") != std::string::npos || al.find("youtube") != std::string::npos ||
                   al.find("rutube") != std::string::npos || al.find("vk.com/video") != std::string::npos ||
                   al.find("vkvideo.ru") != std::string::npos || al.find("kinescope") != std::string::npos ||
                   al.find("vimeo") != std::string::npos || al.find("dzen.ru/embed") != std::string::npos ||
                   al.find("ok.ru/videoembed") != std::string::npos || al.find("video_ext") != std::string::npos;
        };
        auto addPlayer = [&](const std::string& lbl, const std::string& rawU, bool act) {
            if (res.players.size() >= 24) return;
            std::string absU = resolveRelativeUrl(baseUrl, rawU);
            if (absU.empty() || !isPlayerLike(toLowerAscii(absU))) return;
            for (const auto& p : res.players) if (p.url == absU) return;
            std::string cleanLbl = trimAscii(lbl);
            if (cleanLbl.empty()) {
                std::string org = urlOrigin(absU);
                size_t sc = org.find("://");
                cleanLbl = sc != std::string::npos ? org.substr(sc + 3) : ("Плеер #" + std::to_string(res.players.size() + 1));
            }
            MediaChoice mc;
            mc.id = "p" + std::to_string(res.players.size() + 1);
            mc.label = cleanLbl.substr(0, 64);
            mc.url = absU;
            mc.active = act || res.players.empty();
            res.players.push_back(std::move(mc));
        };
        auto addEpisode = [&](const std::string& lbl, const std::string& rawU, const std::string& grp, bool act) {
            if (res.episodes.size() >= 200) return;
            std::string absU = resolveRelativeUrl(baseUrl, rawU);
            if (absU.empty()) return;
            for (const auto& ep : res.episodes) if (ep.url == absU) return;
            std::string cleanLbl = trimAscii(lbl);
            if (cleanLbl.empty()) cleanLbl = "Серия " + std::to_string(res.episodes.size() + 1);
            MediaChoice mc;
            mc.id = "e" + std::to_string(res.episodes.size() + 1);
            mc.label = cleanLbl.substr(0, 64);
            mc.url = absU;
            mc.group = trimAscii(grp).substr(0, 32);
            mc.active = act;
            res.episodes.push_back(std::move(mc));
        };

        try {
            std::regex reFrame(R"(<iframe[^>]+(?:src|data-src)=["']([^"']+)["'][^>]*>)", std::regex::icase);
            std::sregex_iterator it(un.begin(), un.end(), reFrame), end;
            for (; it != end; ++it) {
                addPlayer("", (*it)[1].str(), false);
            }
        } catch (...) {}

        try {
            std::regex reTab(R"(<(?:button|a|li|div|span|option)[^>]+(?:data-player|data-iframe|data-embed|data-link|data-url|data-src)=["']([^"']+)["'][^>]*>([^<]{1,80})</)", std::regex::icase);
            std::sregex_iterator it(un.begin(), un.end(), reTab), end;
            for (; it != end; ++it) {
                std::string tag = (*it)[0].str();
                std::string tl = toLowerAscii(tag);
                std::string u = (*it)[1].str();
                std::string lbl = stripTags((*it)[2].str());
                bool act = (tl.find("active") != std::string::npos || tl.find("selected") != std::string::npos);
                if (isPlayerLike(toLowerAscii(u))) addPlayer(lbl, u, act);
                else if (tl.find("episode") != std::string::npos || tl.find("seria") != std::string::npos || tl.find("series") != std::string::npos) addEpisode(lbl, u, "", act);
            }
        } catch (...) {}

        try {
            std::regex reEpLink(R"(<a[^>]+href=["']([^"']*(?:seriy|episode|ep[-_/]?\d+)[^"']*)["'][^>]*>([^<]{1,64})</a>)", std::regex::icase);
            std::sregex_iterator it(un.begin(), un.end(), reEpLink), end;
            for (; it != end; ++it) {
                addEpisode(stripTags((*it)[2].str()), (*it)[1].str(), "", false);
            }
        } catch (...) {}
    }

    static bool extractYouTubeStream(const std::string& videoId, const std::string& proxyBase, ResolvedMedia& res) {
        if (videoId.empty()) return false;
        auto tryClient = [&](const std::string& uaProf, const std::string& bodyJson) -> bool {
            std::string resp;
            if (!postWinHttpJson(
                    "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
                    bodyJson,
                    "https://www.youtube.com/",
                    L"",
                    userAgentForProfile(uaProf),
                    resp) || resp.empty()) {
                return false;
            }
            if (res.title.empty()) {
                size_t vdPos = 0;
                if (findJsonKeyPos(resp, "videoDetails", vdPos)) {
                    std::string vd = extractJsonObjectSlice(resp, vdPos);
                    std::string t = extractJsonString(vd, "title");
                    if (!t.empty()) res.title = t;
                }
            }
            size_t psPos = 0;
            if (res.error.empty() && findJsonKeyPos(resp, "playabilityStatus", psPos)) {
                std::string ps = extractJsonObjectSlice(resp, psPos);
                std::string stStr = extractJsonString(ps, "status");
                if (!stStr.empty() && stStr != "OK") {
                    std::string rsn = extractJsonString(ps, "reason");
                    if (!rsn.empty()) res.error = rsn;
                }
            }
            size_t sdPos = 0;
            if (!findJsonKeyPos(resp, "streamingData", sdPos)) return false;
            std::string sd = extractJsonObjectSlice(resp, sdPos);
            if (sd.empty()) return false;

            std::string hlsUrl = extractJsonString(sd, "hlsManifestUrl");
            std::string bestVideoUrl;
            int bestVideoScore = -1;
            std::string bestAudioUrl;
            int bestAudioScore = -1;
            struct YtCand {
                int height = 0;
                int fps = 30;
                int codecScore = 0;
                int bitrate = 0;
                bool muxed = false;
                std::string url;
            };
            std::vector<YtCand> rawCands;

            auto scanFormatArray = [&](const std::string& key, bool isMuxed) {
                size_t aPos = 0;
                if (!findJsonKeyPos(sd, key, aPos) || aPos >= sd.size() || sd[aPos] != '[') return;
                size_t p = aPos + 1;
                while (p < sd.size()) {
                    while (p < sd.size() && (sd[p] == ' ' || sd[p] == ',' || sd[p] == '\n' || sd[p] == '\r' || sd[p] == '\t')) ++p;
                    if (p >= sd.size() || sd[p] == ']') break;
                    if (sd[p] != '{') { ++p; continue; }
                    std::string obj = extractJsonObjectSlice(sd, p);
                    if (obj.empty()) break;
                    p += obj.size();
                    std::string u = extractJsonString(obj, "url");
                    if (u.empty()) continue;
                    std::string mime = toLowerAscii(extractJsonString(obj, "mimeType"));
                    int h = extractJsonInt(obj, "height", 0);
                    int fps = extractJsonInt(obj, "fps", 30);
                    int br = extractJsonInt(obj, "bitrate", 0);
                    if (isMuxed && (mime.rfind("video/mp4", 0) == 0 || mime.rfind("video/webm", 0) == 0)) {
                        int score = h * 100 + (mime.rfind("video/mp4", 0) == 0 ? 50 : 0);
                        if (score > bestVideoScore || bestVideoUrl.empty()) {
                            bestVideoScore = score;
                            bestVideoUrl = u;
                        }
                        if (h >= 144) {
                            rawCands.push_back({h, fps, mime.rfind("video/mp4", 0) == 0 ? 40 : 20, br, true, u});
                        }
                    } else if (!isMuxed && mime.rfind("audio/", 0) == 0) {
                        int score = (mime.find("audio/mp4") != std::string::npos ? 10000000 : 5000000) + br;
                        if (score > bestAudioScore) {
                            bestAudioScore = score;
                            bestAudioUrl = u;
                        }
                    } else if (!isMuxed && h >= 144 && (mime.rfind("video/mp4", 0) == 0 || mime.rfind("video/webm", 0) == 0)) {
                        int cScore = 10;
                        if (mime.find("avc1") != std::string::npos) cScore = 50;
                        else if (mime.find("vp9") != std::string::npos || mime.find("vp09") != std::string::npos) cScore = 30;
                        else if (mime.find("av01") != std::string::npos) cScore = 5;
                        rawCands.push_back({h, fps, cScore, br, false, u});
                    }
                }
            };
            scanFormatArray("formats", true);
            scanFormatArray("adaptiveFormats", false);

            if (bestVideoUrl.empty() && hlsUrl.empty() && bestAudioUrl.empty()) return false;

            res.error.clear();
            res.uaProfile = uaProf;
            if (!bestAudioUrl.empty()) {
                res.audioDirectUrl = bestAudioUrl;
                res.audioPlayUrl = makeProxyUrl(proxyBase, bestAudioUrl, "https://www.youtube.com/", uaProf);
            }

            // Build deduplicated sorted quality ladder (2160p .. 240p)
            res.qualities.clear();
            std::vector<YtCand> bestPerBucket;
            for (const auto& c : rawCands) {
                if (!c.muxed && bestAudioUrl.empty()) continue;
                int fpsBucket = (c.fps >= 48) ? 60 : 30;
                auto it = std::find_if(bestPerBucket.begin(), bestPerBucket.end(), [&](const YtCand& x) {
                    return x.height == c.height && ((x.fps >= 48) ? 60 : 30) == fpsBucket;
                });
                auto rankOf = [](const YtCand& x) {
                    return (x.muxed ? 1000000 : 0) + x.codecScore * 1000 + (std::min)(999, x.bitrate / 10000);
                };
                if (it == bestPerBucket.end()) {
                    bestPerBucket.push_back(c);
                } else if (rankOf(c) > rankOf(*it)) {
                    *it = c;
                }
            }
            std::sort(bestPerBucket.begin(), bestPerBucket.end(), [](const YtCand& a, const YtCand& b) {
                if (a.height != b.height) return a.height > b.height;
                return a.fps > b.fps;
            });
            for (const auto& c : bestPerBucket) {
                MediaQuality mq;
                mq.height = c.height;
                mq.fps = c.fps;
                mq.muxed = c.muxed;
                mq.label = std::to_string(c.height) + "p" + (c.fps >= 48 ? std::to_string(c.fps) : "");
                mq.directUrl = c.url;
                mq.playUrl = makeProxyUrl(proxyBase, c.url, "https://www.youtube.com/", uaProf);
                if (!c.muxed && !bestAudioUrl.empty()) {
                    mq.audioDirectUrl = bestAudioUrl;
                    mq.audioPlayUrl = res.audioPlayUrl;
                }
                res.qualities.push_back(std::move(mq));
            }

            if (!bestVideoUrl.empty()) {
                res.kind = "video";
                res.provider = "YouTube";
                res.directUrl = bestVideoUrl;
                res.playUrl = makeProxyUrl(proxyBase, bestVideoUrl, "https://www.youtube.com/", uaProf);
                if (!hlsUrl.empty()) {
                    res.altEmbedUrl = makeProxyUrl(proxyBase, hlsUrl, "https://www.youtube.com/", uaProf);
                }
                if (res.audioDirectUrl.empty()) {
                    res.audioDirectUrl = bestVideoUrl;
                    res.audioPlayUrl = res.playUrl;
                }
                return true;
            }
            if (!hlsUrl.empty()) {
                res.kind = "hls";
                res.provider = "YouTube";
                res.directUrl = hlsUrl;
                res.playUrl = makeProxyUrl(proxyBase, hlsUrl, "https://www.youtube.com/", uaProf);
                if (res.audioDirectUrl.empty()) {
                    res.audioDirectUrl = hlsUrl;
                    res.audioPlayUrl = res.playUrl;
                }
                return true;
            }
            if (!res.qualities.empty()) {
                res.kind = "video";
                res.provider = "YouTube";
                res.directUrl = res.qualities.front().directUrl;
                res.playUrl = res.qualities.front().playUrl;
                return true;
            }
            return false;
        };

        std::string vrBody =
            std::string("{\"context\":{\"client\":{\"clientName\":\"ANDROID_VR\",\"clientVersion\":\"1.61.48\",\"deviceMake\":\"Oculus\",\"deviceModel\":\"Quest 3\",\"osName\":\"Android\",\"osVersion\":\"12L\",\"androidSdkVersion\":32,\"hl\":\"en\",\"gl\":\"US\"}},\"videoId\":") +
            jsonEscape(videoId) + ",\"contentCheckOk\":true,\"racyCheckOk\":true}";
        if (tryClient("vr", vrBody)) return true;

        std::string iosBody =
            std::string("{\"context\":{\"client\":{\"clientName\":\"IOS\",\"clientVersion\":\"20.10.4\",\"deviceMake\":\"Apple\",\"deviceModel\":\"iPhone16,2\",\"osName\":\"iPhone\",\"osVersion\":\"18.3.2.22D82\",\"hl\":\"en\",\"gl\":\"US\"}},\"videoId\":") +
            jsonEscape(videoId) + ",\"contentCheckOk\":true,\"racyCheckOk\":true}";
        if (tryClient("ios", iosBody)) return true;

        std::string andBody =
            std::string("{\"context\":{\"client\":{\"clientName\":\"ANDROID\",\"clientVersion\":\"19.44.38\",\"deviceMake\":\"Google\",\"deviceModel\":\"Pixel 8 Pro\",\"osName\":\"Android\",\"osVersion\":\"14\",\"androidSdkVersion\":34,\"hl\":\"en\",\"gl\":\"US\"}},\"videoId\":") +
            jsonEscape(videoId) + ",\"contentCheckOk\":true,\"racyCheckOk\":true}";
        if (tryClient("android", andBody)) return true;

        std::string tvBody =
            std::string("{\"context\":{\"client\":{\"clientName\":\"TVHTML5_SIMPLY_EMBEDDED_PLAYER\",\"clientVersion\":\"2.0\",\"hl\":\"en\",\"gl\":\"US\"},\"thirdParty\":{\"embedUrl\":\"https://www.youtube.com/\"}},\"videoId\":") +
            jsonEscape(videoId) + ",\"contentCheckOk\":true,\"racyCheckOk\":true}";
        if (tryClient("tv", tvBody)) return true;

        // Fallback via public Piped instances
        static const char* kPiped[] = {
            "https://pipedapi.kavin.rocks/streams/",
            "https://pipedapi.adminforge.de/streams/"
        };
        for (const char* pBaseApi : kPiped) {
            std::string fU, pCt, pBody;
            if (fetchBoundedHttp(std::string(pBaseApi) + urlEncode(videoId), "https://piped.video/", "", fU, pCt, pBody, 1048576) && !pBody.empty()) {
                if (res.title.empty()) {
                    std::string t = extractJsonString(pBody, "title");
                    if (!t.empty()) res.title = t;
                }
                std::string hls = extractJsonString(pBody, "hls");
                if (!hls.empty() && hls.rfind("http", 0) == 0) {
                    res.kind = "hls";
                    res.provider = "YouTube";
                    res.uaProfile = "web";
                    res.directUrl = hls;
                    res.playUrl = makeProxyUrl(proxyBase, hls, "https://piped.video/", "web");
                    res.audioDirectUrl = hls;
                    res.audioPlayUrl = res.playUrl;
                    return true;
                }
            }
        }
        return false;
    }

    static bool extractRutubeStream(const std::string& rutubeId, const std::string& pKey, const std::string& proxyBase, ResolvedMedia& res) {
        if (rutubeId.empty()) return false;
        std::string api = "https://rutube.ru/api/play/options/" + urlEncode(rutubeId) + "/?no_404=true&referer=https%3A%2F%2Frutube.ru";
        if (!pKey.empty()) api += "&p=" + urlEncode(pKey);
        std::string fU, ct, body;
        if (!fetchBoundedHttp(api, "https://rutube.ru/", "", fU, ct, body, 1048576) || body.empty()) return false;
        if (res.title.empty()) {
            std::string t = extractJsonString(body, "title");
            if (!t.empty()) res.title = t;
        }
        std::string m3u8 = extractJsonString(body, "m3u8");
        if (m3u8.empty()) {
            size_t vbPos = 0;
            if (findJsonKeyPos(body, "video_balancer", vbPos)) {
                std::string vb = extractJsonObjectSlice(body, vbPos);
                m3u8 = extractJsonString(vb, "m3u8");
                if (m3u8.empty()) m3u8 = extractJsonString(vb, "default");
            }
        }
        if (m3u8.empty() || m3u8.rfind("http", 0) != 0) return false;
        res.kind = (toLowerAscii(m3u8).find(".m3u8") != std::string::npos) ? "hls" : "video";
        res.provider = "Rutube";
        res.directUrl = m3u8;
        res.playUrl = makeProxyUrl(proxyBase, m3u8, "https://rutube.ru/", "web");
        return true;
    }

    static bool extractVkStream(const std::string& embedOrPageUrl, const std::string& htmlHint, const std::string& proxyBase, ResolvedMedia& res) {
        auto tryParseVkHtml = [&](const std::string& rawBody, const std::string& refOrigin) -> bool {
            if (rawBody.empty()) return false;
            std::string utf = ensureUtf8(rawBody, "");
            std::string un = unescapeHtmlAndJs(utf);
            if (res.title.empty() || res.title.find("VK Video") != std::string::npos || res.title.find("VK Видео") != std::string::npos || res.title == "429 Too Many Requests") {
                std::smatch tm;
                if (std::regex_search(un, tm, std::regex(R"RE("md_title"\s*:\s*"([^"]{2,220})")RE"))) {
                    res.title = unescapeHtmlAndJs(tm[1].str());
                } else if (std::regex_search(un, tm, std::regex(R"RE("title"\s*:\s*"([^"]{2,220})")RE"))) {
                    std::string candT = unescapeHtmlAndJs(tm[1].str());
                    if (candT.find("VK Video") == std::string::npos) res.title = candT;
                }
            }

            struct VkKey { const char* key; int height; const char* label; };
            const VkKey keys[] = {
                {"\"url2160\"", 2160, "2160p"},
                {"\"mp4_2160\"", 2160, "2160p"},
                {"\"url1440\"", 1440, "1440p"},
                {"\"mp4_1440\"", 1440, "1440p"},
                {"\"url1080\"", 1080, "1080p"},
                {"\"mp4_1080\"", 1080, "1080p"},
                {"\"url720\"", 720, "720p"},
                {"\"mp4_720\"", 720, "720p"},
                {"\"url480\"", 480, "480p"},
                {"\"mp4_480\"", 480, "480p"},
                {"\"url360\"", 360, "360p"},
                {"\"mp4_360\"", 360, "360p"},
                {"\"url240\"", 240, "240p"},
                {"\"mp4_240\"", 240, "240p"},
                {"\"url144\"", 144, "144p"},
                {"\"mp4_144\"", 144, "144p"}
            };
            res.qualities.clear();
            for (const auto& vk : keys) {
                size_t kp = un.find(vk.key);
                if (kp != std::string::npos) {
                    size_t col = un.find(':', kp);
                    size_t q1 = col != std::string::npos ? un.find('"', col + 1) : std::string::npos;
                    size_t q2 = q1 != std::string::npos ? un.find('"', q1 + 1) : std::string::npos;
                    if (q1 != std::string::npos && q2 != std::string::npos && q2 > q1) {
                        std::string u = un.substr(q1 + 1, q2 - q1 - 1);
                        if (u.rfind("http", 0) == 0 &&
                            std::none_of(res.qualities.begin(), res.qualities.end(), [&](const MediaQuality& q) { return q.label == vk.label; })) {
                            MediaQuality mq;
                            mq.label = vk.label;
                            mq.height = vk.height;
                            mq.fps = 30;
                            mq.muxed = true;
                            mq.directUrl = u;
                            mq.playUrl = makeProxyUrl(proxyBase, u, refOrigin, "web");
                            res.qualities.push_back(std::move(mq));
                        }
                    }
                }
            }
            std::string hlsCand;
            {
                std::smatch hm;
                if (std::regex_search(un, hm, std::regex(R"(["'](?:hls|hls_fmp4|hls_ondemand|hls_live)["']\s*:\s*["'](https?://[^"']+\.m3u8[^"']*)["'])", std::regex::icase))) {
                    hlsCand = hm[1].str();
                }
            }
            if (!res.qualities.empty()) {
                res.kind = "video";
                res.provider = "VK Video";
                res.directUrl = res.qualities.front().directUrl;
                res.playUrl = res.qualities.front().playUrl;
                if (!hlsCand.empty()) {
                    res.altEmbedUrl = makeProxyUrl(proxyBase, hlsCand, refOrigin, "web");
                }
                return true;
            }
            if (!hlsCand.empty()) {
                res.kind = "hls";
                res.provider = "VK Video";
                res.directUrl = hlsCand;
                res.playUrl = makeProxyUrl(proxyBase, hlsCand, refOrigin, "web");
                return true;
            }
            return false;
        };

        if (tryParseVkHtml(htmlHint, "https://vkvideo.ru/")) return true;

        // Primary VK Video RPC endpoint: POST al_video.php?act=show (returns full MP4 ladder + HLS + CP1251/UTF-8 metadata!)
        if (!res.id.empty()) {
            size_t us = res.id.find('_');
            if (us != std::string::npos) {
                std::string oid = res.id.substr(0, us);
                std::string vid = res.id.substr(us + 1);
                std::string form = "act=show&al=1&autoplay=0&video=" + urlEncode(oid + "_" + vid);
                for (const char* host : { "https://vkvideo.ru", "https://vk.com" }) {
                    std::string rCt, rBody;
                    std::string ref = std::string(host) + "/video" + oid + "_" + vid;
                    if (postWinHttpForm(std::string(host) + "/al_video.php", form, ref,
                                        L"X-Requested-With: XMLHttpRequest\r\n", userAgentForProfile("web"), rCt, rBody) && !rBody.empty()) {
                        if (tryParseVkHtml(ensureUtf8(rBody, rCt), std::string(host) + "/")) return true;
                    }
                }
            }
        }

        // Secondary fallback: video_ext & mobile VK endpoints
        std::vector<std::string> tryUrls = { embedOrPageUrl };
        if (!res.id.empty()) {
            size_t us = res.id.find('_');
            if (us != std::string::npos) {
                std::string oid = res.id.substr(0, us);
                std::string vid = res.id.substr(us + 1);
                tryUrls.push_back("https://vkvideo.ru/video_ext.php?oid=" + urlEncode(oid) + "&id=" + urlEncode(vid) + "&hd=4");
                tryUrls.push_back("https://vk.com/video_ext.php?oid=" + urlEncode(oid) + "&id=" + urlEncode(vid) + "&hd=4");
                tryUrls.push_back("https://m.vkvideo.ru/video" + oid + "_" + vid);
            }
        }
        for (const auto& u : tryUrls) {
            if (u.empty()) continue;
            std::string fU, ct, b2;
            std::string ref = (u.find("vkvideo.ru") != std::string::npos) ? "https://vkvideo.ru/" : "https://vk.com/";
            if (fetchBoundedHttp(u, ref, "", fU, ct, b2, 2097152) && tryParseVkHtml(ensureUtf8(b2, ct), ref)) {
                return true;
            }
        }
        return false;
    }

    static bool extractOkRuStream(const std::string& videoId, const std::string& proxyBase, ResolvedMedia& res) {
        if (videoId.empty()) return false;
        std::string fU, ct, body;
        std::string embUrl = "https://ok.ru/videoembed/" + urlEncode(videoId);
        if (!fetchBoundedHttp(embUrl, "https://ok.ru/", "", fU, ct, body, 2097152) || body.empty()) return false;
        std::string un = unescapeHtmlAndJs(body);
        // Unescape double-encoded OK.ru metadata JSON inside data-options
        un = unescapeHtmlAndJs(un);
        std::smatch hm;
        if (std::regex_search(un, hm, std::regex(R"(["'](?:hlsManifestUrl|ondemandHls|hlsMasterPlaylistUrl)["']\s*:\s*["'](https?://[^"']+)["'])", std::regex::icase))) {
            res.kind = "hls";
            res.provider = "OK.ru";
            res.directUrl = hm[1].str();
            res.playUrl = makeProxyUrl(proxyBase, res.directUrl, "https://ok.ru/", "web");
            return true;
        }
        try {
            std::regex reVid(R"RE(\{"name"\s*:\s*"(ultra|quad|full|hd|sd|low|lowest|mobile)"\s*,\s*"url"\s*:\s*"(https?://[^"]+)")RE", std::regex::icase);
            std::sregex_iterator it(un.begin(), un.end(), reVid), end;
            res.qualities.clear();
            for (; it != end; ++it) {
                std::string nm = toLowerAscii((*it)[1].str());
                std::string u = (*it)[2].str();
                int h = (nm == "ultra") ? 2160 : (nm == "quad") ? 1440 : (nm == "full") ? 1080 : (nm == "hd") ? 720 : (nm == "sd") ? 480 : (nm == "low") ? 360 : 240;
                MediaQuality mq;
                mq.height = h; mq.fps = 30; mq.muxed = true;
                mq.label = std::to_string(h) + "p";
                mq.directUrl = u;
                mq.playUrl = makeProxyUrl(proxyBase, u, "https://ok.ru/", "web");
                res.qualities.push_back(std::move(mq));
            }
            if (!res.qualities.empty()) {
                std::sort(res.qualities.begin(), res.qualities.end(), [](const MediaQuality& a, const MediaQuality& b) { return a.height > b.height; });
                res.kind = "video";
                res.provider = "OK.ru";
                res.directUrl = res.qualities.front().directUrl;
                res.playUrl = res.qualities.front().playUrl;
                return true;
            }
        } catch (...) {}
        return false;
    }

    static bool extractTwitchStream(const std::string& kind, const std::string& id, const std::string& proxyBase, ResolvedMedia& res) {
        if (id.empty()) return false;
        std::string resp;
        if (kind == "clip") {
            std::string q = "{\"operationName\":\"VideoAccessToken_Clip\",\"variables\":{\"slug\":" + jsonEscape(id) +
                            "},\"extensions\":{\"persistedQuery\":{\"version\":1,\"sha256Hash\":\"36b89d2507fce29e5ca551df756d27c1cfe079e2609642b4390aa4c35796eb11\"}}}";
            if (!postWinHttpJson("https://gql.twitch.tv/gql", q, "https://www.twitch.tv/",
                                 L"Client-Id: kimne78kx3ncx6brgo4mv6wki5h1ko\r\n", userAgentForProfile("web"), resp)) {
                return false;
            }
            std::string sig = extractJsonString(resp, "signature");
            std::string tok = extractJsonString(resp, "value");
            std::string src = extractJsonString(resp, "sourceURL");
            if (!src.empty()) {
                if (!sig.empty() && !tok.empty() && src.find("sig=") == std::string::npos) {
                    src += (src.find('?') == std::string::npos ? "?" : "&") + std::string("sig=") + urlEncode(sig) + "&token=" + urlEncode(tok);
                }
                res.kind = "video";
                res.provider = "Twitch Clip";
                res.directUrl = src;
                res.playUrl = makeProxyUrl(proxyBase, src, "https://www.twitch.tv/", "web");
                return true;
            }
            return false;
        }
        bool isVod = (kind == "vod");
        std::string vars = isVod
            ? ("\"isLive\":false,\"login\":\"\",\"isVod\":true,\"vodID\":" + jsonEscape(id) + ",\"playerType\":\"site\"")
            : ("\"isLive\":true,\"login\":" + jsonEscape(toLowerAscii(id)) + ",\"isVod\":false,\"vodID\":\"\",\"playerType\":\"site\"");
        std::string q = "{\"operationName\":\"PlaybackAccessToken_Template\",\"query\":\"query PlaybackAccessToken_Template($login: String!, $isLive: Boolean!, $vodID: ID!, $isVod: Boolean!, $playerType: String!) { streamPlaybackAccessToken(channelName: $login, params: {platform: \\\"web\\\", playerBackend: \\\"mediaplayer\\\", playerType: $playerType}) @include(if: $isLive) { value signature } videoPlaybackAccessToken(id: $vodID, params: {platform: \\\"web\\\", playerBackend: \\\"mediaplayer\\\", playerType: $playerType}) @include(if: $isVod) { value signature } }\",\"variables\":{" + vars + "}}";
        if (!postWinHttpJson("https://gql.twitch.tv/gql", q, "https://www.twitch.tv/",
                             L"Client-Id: kimne78kx3ncx6brgo4mv6wki5h1ko\r\n", userAgentForProfile("web"), resp)) {
            return false;
        }
        std::string sig = extractJsonString(resp, "signature");
        std::string tok = extractJsonString(resp, "value");
        if (sig.empty() || tok.empty()) {
            res.error = isVod ? "twitch_vod_unavailable" : "twitch_offline";
            return false;
        }
        std::string usher = isVod
            ? ("https://usher.ttvnw.net/vod/" + urlEncode(id) + ".m3u8?allow_source=true&sig=" + urlEncode(sig) + "&token=" + urlEncode(tok))
            : ("https://usher.ttvnw.net/api/channel/hls/" + urlEncode(toLowerAscii(id)) + ".m3u8?allow_source=true&fast_bread=true&sig=" + urlEncode(sig) + "&token=" + urlEncode(tok));
        // Probe usher manifest HTTP status so offline channels report clearly instead of mounting a broken stream
        HttpOpenResult probe;
        if (openWinHttpGet(usher, "https://www.twitch.tv/", "", probe, userAgentForProfile("web"))) {
            DWORD st = probe.statusCode;
            closeHttp(probe);
            if (st == 404 || st == 410) {
                res.error = isVod ? "twitch_vod_unavailable" : "twitch_offline";
                return false;
            }
        }
        res.kind = "hls";
        res.provider = isVod ? "Twitch VOD" : "Twitch";
        res.directUrl = usher;
        res.playUrl = makeProxyUrl(proxyBase, usher, "https://www.twitch.tv/", "web");
        return true;
    }

    static std::string& cachedSoundCloudClientId() {
        static std::string cid;
        return cid;
    }
    static std::mutex& soundCloudCidMutex() {
        static std::mutex m;
        return m;
    }

    static std::string acquireSoundCloudClientId(const std::string& htmlHint) {
        {
            std::lock_guard<std::mutex> lk(soundCloudCidMutex());
            if (!cachedSoundCloudClientId().empty()) return cachedSoundCloudClientId();
        }
        std::string found;
        auto scanForCid = [&](const std::string& text) -> std::string {
            try {
                std::smatch sm;
                if (std::regex_search(text, sm, std::regex(R"(client_id\s*[:=]\s*["']([A-Za-z0-9]{20,40})["'])"))) {
                    return sm[1].str();
                }
            } catch (...) {}
            return {};
        };
        if (!htmlHint.empty()) found = scanForCid(htmlHint);
        auto scanScriptsInHtml = [&](const std::string& h) {
            if (!found.empty() || h.empty()) return;
            std::vector<std::string> scripts;
            try {
                std::regex reSc(R"(src=["'](https://a-v2\.sndcdn\.com/assets/[^"']+\.js)["'])", std::regex::icase);
                std::sregex_iterator it(h.begin(), h.end(), reSc);
                std::sregex_iterator end;
                for (; it != end; ++it) scripts.push_back((*it)[1].str());
            } catch (...) {}
            int tried = 0;
            for (auto rit = scripts.rbegin(); rit != scripts.rend() && tried < 6 && found.empty(); ++rit, ++tried) {
                std::string fU, ct, jsBody;
                if (fetchBoundedHttp(*rit, "https://soundcloud.com/", "", fU, ct, jsBody, 1572864) && !jsBody.empty()) {
                    found = scanForCid(jsBody);
                }
            }
        };
        scanScriptsInHtml(htmlHint);
        if (found.empty()) {
            std::string fU, ct, discHtml;
            if (fetchBoundedHttp("https://soundcloud.com/discover", "https://soundcloud.com/", "", fU, ct, discHtml, 1048576)) {
                scanScriptsInHtml(discHtml);
            }
        }
        if (!found.empty()) {
            std::lock_guard<std::mutex> lk(soundCloudCidMutex());
            cachedSoundCloudClientId() = found;
        }
        return found;
    }

    static bool extractSoundCloudStream(const std::string& html, const std::string& pageUrl, const std::string& proxyBase, ResolvedMedia& res) {
        std::string cid = acquireSoundCloudClientId(html);
        if (cid.empty()) {
            res.error = "soundcloud_client_id_unavailable";
            return false;
        }

        // First resolve track metadata + transcodings via SoundCloud API v2
        std::string cleanPageUrl = pageUrl;
        size_t qPos = cleanPageUrl.find('?');
        if (qPos != std::string::npos) cleanPageUrl = cleanPageUrl.substr(0, qPos);

        std::string progUrl, hlsUrl, anyUrl, trackAuth;
        bool sawEncryptedOnly = false;
        std::string rfU, rCt, rBody;
        std::string resolveApi = "https://api-v2.soundcloud.com/resolve?url=" + urlEncode(cleanPageUrl) + "&client_id=" + urlEncode(cid);
        if (!fetchBoundedHttp(resolveApi, "https://soundcloud.com/", "", rfU, rCt, rBody, 524288) || rBody.empty() || rBody.find("\"transcodings\"") == std::string::npos) {
            // Retry once with freshly scraped client_id in case cached one expired
            {
                std::lock_guard<std::mutex> lk(soundCloudCidMutex());
                cachedSoundCloudClientId().clear();
            }
            cid = acquireSoundCloudClientId(html);
            if (!cid.empty()) {
                resolveApi = "https://api-v2.soundcloud.com/resolve?url=" + urlEncode(cleanPageUrl) + "&client_id=" + urlEncode(cid);
                fetchBoundedHttp(resolveApi, "https://soundcloud.com/", "", rfU, rCt, rBody, 524288);
            }
        }
        if (!rBody.empty()) {
            std::string t = extractJsonString(rBody, "title");
            if (!t.empty()) res.title = t;
            trackAuth = extractJsonString(rBody, "track_authorization");
            size_t tcPos = 0;
            if (findJsonKeyPos(rBody, "transcodings", tcPos) && tcPos < rBody.size() && rBody[tcPos] == '[') {
                size_t p = tcPos + 1;
                while (p < rBody.size()) {
                    while (p < rBody.size() && (rBody[p] == ' ' || rBody[p] == ',' || rBody[p] == '\n' || rBody[p] == '\r' || rBody[p] == '\t')) ++p;
                    if (p >= rBody.size() || rBody[p] == ']') break;
                    if (rBody[p] != '{') { ++p; continue; }
                    std::string obj = extractJsonObjectSlice(rBody, p);
                    if (obj.empty()) break;
                    p += obj.size();
                    std::string u = extractJsonString(obj, "url");
                    std::string proto = toLowerAscii(extractJsonString(obj, "protocol"));
                    if (u.empty()) continue;
                    if (proto == "progressive") {
                        if (progUrl.empty()) progUrl = u;
                    } else if (proto == "hls") {
                        if (hlsUrl.empty()) hlsUrl = u;
                    } else if (proto.find("encrypted") != std::string::npos) {
                        sawEncryptedOnly = true;
                    } else if (anyUrl.empty()) {
                        anyUrl = u;
                    }
                }
            }
        }

        // Fallback: look for direct transcoding URL embedded in HTML
        if (progUrl.empty() && hlsUrl.empty() && anyUrl.empty() && !html.empty()) {
            std::string un = unescapeHtmlAndJs(html);
            std::smatch sm;
            if (std::regex_search(un, sm, std::regex(R"((https://api-v2\.soundcloud\.com/media/soundcloud:tracks:[^"'\s<>\\]+/stream/(?:progressive|hls)))", std::regex::icase))) {
                anyUrl = sm[1].str();
            }
        }

        std::string picked = !progUrl.empty() ? progUrl : (!hlsUrl.empty() ? hlsUrl : anyUrl);
        if (picked.empty()) {
            if (sawEncryptedOnly) res.error = "soundcloud_go_drm";
            return false;
        }

        std::string fU, ct, jBody;
        std::string reqU = picked + (picked.find('?') == std::string::npos ? "?" : "&") + "client_id=" + urlEncode(cid);
        if (!trackAuth.empty()) reqU += "&track_authorization=" + urlEncode(trackAuth);
        if (fetchBoundedHttp(reqU, "https://soundcloud.com/", "", fU, ct, jBody, 262144) && !jBody.empty()) {
            std::string audioU = extractJsonString(jBody, "url");
            if (!audioU.empty() && audioU.rfind("http", 0) == 0) {
                bool isHls = (toLowerAscii(audioU).find(".m3u8") != std::string::npos) || (!hlsUrl.empty() && picked == hlsUrl);
                res.kind = isHls ? "hls" : "audio";
                res.provider = "SoundCloud";
                res.directUrl = audioU;
                res.playUrl = makeProxyUrl(proxyBase, audioU, pageUrl, "web");
                res.audioDirectUrl = audioU;
                res.audioPlayUrl = res.playUrl;
                res.error.clear();
                return true;
            }
        }
        return false;
    }

    static bool extractVimeoStream(const std::string& vimeoId, const std::string& proxyBase, ResolvedMedia& res) {
        if (vimeoId.empty()) return false;
        std::string fU, ct, body;
        if (!fetchBoundedHttp("https://player.vimeo.com/video/" + urlEncode(vimeoId) + "/config", "https://vimeo.com/", "", fU, ct, body, 1048576) || body.empty()) {
            return false;
        }
        res.qualities.clear();
        size_t progPos = 0;
        if (findJsonKeyPos(body, "progressive", progPos) && progPos < body.size() && body[progPos] == '[') {
            size_t p = progPos + 1;
            while (p < body.size()) {
                while (p < body.size() && (body[p] == ' ' || body[p] == ',' || body[p] == '\n' || body[p] == '\r' || body[p] == '\t')) ++p;
                if (p >= body.size() || body[p] == ']') break;
                if (body[p] != '{') { ++p; continue; }
                std::string obj = extractJsonObjectSlice(body, p);
                if (obj.empty()) break;
                p += obj.size();
                std::string u = extractJsonString(obj, "url");
                int h = extractJsonInt(obj, "height", 0);
                int fps = extractJsonInt(obj, "fps", 30);
                std::string qLbl = extractJsonString(obj, "quality");
                if (!u.empty() && u.rfind("http", 0) == 0) {
                    MediaQuality mq;
                    mq.height = h;
                    mq.fps = fps;
                    mq.muxed = true;
                    mq.label = !qLbl.empty() ? qLbl : (h > 0 ? (std::to_string(h) + "p") : "MP4");
                    mq.directUrl = u;
                    mq.playUrl = makeProxyUrl(proxyBase, u, "https://vimeo.com/", "web");
                    res.qualities.push_back(std::move(mq));
                }
            }
            std::sort(res.qualities.begin(), res.qualities.end(), [](const MediaQuality& a, const MediaQuality& b) {
                return a.height > b.height;
            });
        }
        if (!res.qualities.empty()) {
            res.kind = "video";
            res.provider = "Vimeo";
            res.directUrl = res.qualities.front().directUrl;
            res.playUrl = res.qualities.front().playUrl;
            return true;
        }
        std::smatch sm;
        if (std::regex_search(body, sm, std::regex(R"(["']url["']\s*:\s*["'](https?://[^"']+\.mp4[^"']*)["'])"))) {
            res.kind = "video";
            res.provider = "Vimeo";
            res.directUrl = unescapeHtmlAndJs(sm[1].str());
            res.playUrl = makeProxyUrl(proxyBase, res.directUrl, "https://vimeo.com/", "web");
            return true;
        }
        return false;
    }

    static std::vector<std::string> searchYouTubeVideoIds(const std::string& query, size_t maxCount = 3) {
        std::vector<std::string> ids;
        if (query.empty()) return ids;
        std::string body =
            std::string("{\"context\":{\"client\":{\"clientName\":\"WEB\",\"clientVersion\":\"2.20250115.01.00\",\"hl\":\"ru\",\"gl\":\"RU\"}},\"query\":") +
            jsonEscape(query) + "}";
        std::string resp;
        if (!postWinHttpJson("https://www.youtube.com/youtubei/v1/search?prettyPrint=false", body,
                             "https://www.youtube.com/", L"", userAgentForProfile("web"), resp) || resp.empty()) {
            return ids;
        }
        auto scan = [&](const char* marker) {
            size_t pos = 0;
            while ((pos = resp.find(marker, pos)) != std::string::npos && ids.size() < maxCount) {
                std::string win = resp.substr(pos, (std::min<size_t>)(400, resp.size() - pos));
                std::string vid = extractJsonString(win, "videoId");
                if (vid.size() == 11 && std::none_of(ids.begin(), ids.end(), [&](const std::string& x) { return x == vid; })) {
                    ids.push_back(vid);
                }
                pos += std::strlen(marker);
            }
        };
        scan("\"videoRenderer\"");
        if (ids.empty()) scan("\"videoId\"");
        return ids;
    }

    static bool searchSoundCloudFirstAudio(const std::string& query, const std::string& proxyBase, ResolvedMedia& res) {
        std::string cid = acquireSoundCloudClientId("");
        if (cid.empty() || query.empty()) return false;
        std::string fU, ct, body;
        std::string api = "https://api-v2.soundcloud.com/search/tracks?q=" + urlEncode(query) + "&client_id=" + urlEncode(cid) + "&limit=3";
        if (!fetchBoundedHttp(api, "https://soundcloud.com/", "", fU, ct, body, 524288) || body.empty()) return false;
        std::string perm = extractJsonString(body, "permalink_url");
        if (!perm.empty()) {
            return extractSoundCloudStream("", perm, proxyBase, res);
        }
        return false;
    }

    static std::string playlistToJson(const ResolvedPlaylist& pl) {
        std::string out = "{\"ok\":";
        out += (pl.ok ? "true" : "false");
        out += ",\"isPlaylist\":";
        out += (pl.isPlaylist ? "true" : "false");
        out += ",\"provider\":" + jsonEscape(pl.provider);
        out += ",\"title\":" + jsonEscape(pl.title);
        out += ",\"error\":" + jsonEscape(pl.error);
        out += ",\"tracks\":[";
        for (size_t i = 0; i < pl.tracks.size(); ++i) {
            const auto& t = pl.tracks[i];
            if (i > 0) out += ",";
            out += "{\"title\":" + jsonEscape(t.title) +
                   ",\"artist\":" + jsonEscape(t.artist) +
                   ",\"url\":" + jsonEscape(t.url) +
                   ",\"searchQuery\":" + jsonEscape(t.searchQuery) +
                   ",\"durationSec\":" + std::to_string(t.durationSec) + "}";
        }
        out += "]}";
        return out;
    }

    std::string resolvePlaylistJson(const std::string& rawInput) {
        if (!running_.load()) start();
        std::string url = extractInputUrl(rawInput);
        ResolvedPlaylist pl;
        if (url.empty()) {
            pl.error = "invalid_url";
            return playlistToJson(pl);
        }
        std::string low = toLowerAscii(url);
        std::smatch m;

        // 1. Spotify Playlist / Album / Track (via public embed __NEXT_DATA__ — zero auth required!)
        if (std::regex_search(url, m, std::regex(R"(open\.spotify\.com/(?:intl-[a-z]+/)?(playlist|album|track)/([A-Za-z0-9]+))", std::regex::icase))) {
            std::string kind = toLowerAscii(m[1].str());
            std::string id = m[2].str();
            pl.provider = "Spotify";
            std::string fU, ct, html;
            if (fetchBoundedHttp("https://open.spotify.com/embed/" + kind + "/" + id, "https://open.spotify.com/", "", fU, ct, html, 2097152) && !html.empty()) {
                size_t nd = html.find("__NEXT_DATA__");
                if (nd != std::string::npos) {
                    size_t gt = html.find('>', nd);
                    size_t endSc = gt != std::string::npos ? html.find("</script>", gt) : std::string::npos;
                    if (gt != std::string::npos && endSc != std::string::npos) {
                        std::string jStr = html.substr(gt + 1, endSc - gt - 1);
                        std::string entTitle = extractJsonString(jStr, "name");
                        if (entTitle.empty()) entTitle = extractJsonString(jStr, "title");
                        pl.title = entTitle;
                        size_t tlPos = 0;
                        if (findJsonKeyPos(jStr, "trackList", tlPos) && tlPos < jStr.size() && jStr[tlPos] == '[') {
                            size_t p = tlPos + 1;
                            while (p < jStr.size() && pl.tracks.size() < 100) {
                                while (p < jStr.size() && (jStr[p] == ' ' || jStr[p] == ',' || jStr[p] == '\n' || jStr[p] == '\r' || jStr[p] == '\t')) ++p;
                                if (p >= jStr.size() || jStr[p] == ']') break;
                                if (jStr[p] != '{') { ++p; continue; }
                                std::string obj = extractJsonObjectSlice(jStr, p);
                                if (obj.empty()) break;
                                p += obj.size();
                                std::string tName = extractJsonString(obj, "title");
                                std::string artist = extractJsonString(obj, "subtitle");
                                int durMs = extractJsonInt(obj, "duration", 0);
                                if (!tName.empty()) {
                                    PlaylistTrack tr;
                                    tr.title = artist.empty() ? tName : (artist + " - " + tName);
                                    tr.artist = artist;
                                    tr.searchQuery = tr.title;
                                    tr.url = "search://" + urlEncode(tr.searchQuery);
                                    tr.durationSec = durMs / 1000;
                                    pl.tracks.push_back(std::move(tr));
                                }
                            }
                        } else if (kind == "track" && !entTitle.empty()) {
                            std::string artist;
                            size_t artPos = 0;
                            if (findJsonKeyPos(jStr, "artists", artPos)) {
                                std::string sub = jStr.substr(artPos, (std::min<size_t>)(600, jStr.size() - artPos));
                                artist = extractJsonString(sub, "name");
                            }
                            PlaylistTrack tr;
                            tr.title = artist.empty() ? entTitle : (artist + " - " + entTitle);
                            tr.artist = artist;
                            tr.searchQuery = tr.title;
                            tr.url = "search://" + urlEncode(tr.searchQuery);
                            tr.durationSec = extractJsonInt(jStr, "duration", 0) / 1000;
                            pl.tracks.push_back(std::move(tr));
                        }
                    }
                }
            }
            if (!pl.tracks.empty()) {
                pl.ok = true;
                pl.isPlaylist = (kind != "track" || pl.tracks.size() > 1);
                return playlistToJson(pl);
            }
        }

        // 2. Yandex Music (Playlists / Albums / Artists / Chart / Single Track — ALL URL patterns)
        if (low.find("music.yandex.") != std::string::npos) {
            pl.provider = "Яндекс Музыка";
            auto extractArtists = [](const std::string& objStr) -> std::string {
                size_t ap = 0;
                if (!findJsonKeyPos(objStr, "artists", ap) || ap >= objStr.size() || objStr[ap] != '[') return "";
                std::string artistsOut;
                size_t p = ap + 1;
                while (p < objStr.size()) {
                    while (p < objStr.size() && (objStr[p] == ' ' || objStr[p] == ',' || objStr[p] == '\n' || objStr[p] == '\r' || objStr[p] == '\t')) ++p;
                    if (p >= objStr.size() || objStr[p] == ']') break;
                    if (objStr[p] != '{') { ++p; continue; }
                    std::string aObj = extractJsonObjectSlice(objStr, p);
                    if (aObj.empty()) break;
                    p += aObj.size();
                    std::string nm = extractJsonString(aObj, "name");
                    if (!nm.empty()) {
                        if (!artistsOut.empty()) artistsOut += ", ";
                        artistsOut += nm;
                    }
                }
                return artistsOut;
            };
            auto parseYmTracksArray = [&](const std::string& jsonStr) {
                size_t tp = 0;
                if (!findJsonKeyPos(jsonStr, "tracks", tp) || tp >= jsonStr.size() || jsonStr[tp] != '[') return;
                std::vector<std::string> bareIds;
                size_t p = tp + 1;
                while (p < jsonStr.size() && (pl.tracks.size() + bareIds.size()) < 150) {
                    while (p < jsonStr.size() && (jsonStr[p] == ' ' || jsonStr[p] == ',' || jsonStr[p] == '\n' || jsonStr[p] == '\r' || jsonStr[p] == '\t')) ++p;
                    if (p >= jsonStr.size() || jsonStr[p] == ']') break;
                    if (jsonStr[p] != '{') { ++p; continue; }
                    std::string obj = extractJsonObjectSlice(jsonStr, p);
                    if (obj.empty()) break;
                    p += obj.size();
                    std::string inner = obj;
                    size_t innerPos = 0;
                    if (findJsonKeyPos(obj, "track", innerPos) && innerPos < obj.size() && obj[innerPos] == '{') {
                        std::string sub = extractJsonObjectSlice(obj, innerPos);
                        if (!sub.empty()) inner = std::move(sub);
                    }
                    std::string tName = extractJsonString(inner, "title");
                    std::string artist = extractArtists(inner);
                    int durMs = extractJsonInt(inner, "durationMs", 0);
                    if (!tName.empty()) {
                        PlaylistTrack tr;
                        tr.title = artist.empty() ? tName : (artist + " - " + tName);
                        tr.artist = artist;
                        tr.searchQuery = tr.title;
                        tr.url = "search://" + urlEncode(tr.searchQuery);
                        tr.durationSec = durMs / 1000;
                        pl.tracks.push_back(std::move(tr));
                    } else {
                        std::string bareId = extractJsonString(inner, "id");
                        if (bareId.empty()) {
                            int idNum = extractJsonInt(inner, "id", 0);
                            if (idNum > 0) bareId = std::to_string(idNum);
                        }
                        if (!bareId.empty()) bareIds.push_back(bareId);
                    }
                }
                // Hydrate bare track IDs in batches via POST /tracks
                for (size_t bi = 0; bi < bareIds.size() && pl.tracks.size() < 150; bi += 50) {
                    std::string form = "track-ids=";
                    for (size_t j = bi; j < (std::min)(bi + 50, bareIds.size()); ++j) {
                        if (j > bi) form += "%2C";
                        form += urlEncode(bareIds[j]);
                    }
                    std::string rCt, rBody;
                    if (postWinHttpForm("https://api.music.yandex.net/tracks", form, "https://music.yandex.ru/",
                                        L"", userAgentForProfile("web"), rCt, rBody) && !rBody.empty()) {
                        size_t rp = 0;
                        if (findJsonKeyPos(rBody, "result", rp) && rp < rBody.size() && rBody[rp] == '[') {
                            size_t q = rp + 1;
                            while (q < rBody.size() && pl.tracks.size() < 150) {
                                while (q < rBody.size() && (rBody[q] == ' ' || rBody[q] == ',' || rBody[q] == '\n' || rBody[q] == '\r' || rBody[q] == '\t')) ++q;
                                if (q >= rBody.size() || rBody[q] == ']') break;
                                if (rBody[q] != '{') { ++q; continue; }
                                std::string tobj = extractJsonObjectSlice(rBody, q);
                                if (tobj.empty()) break;
                                q += tobj.size();
                                std::string tName = extractJsonString(tobj, "title");
                                std::string artist = extractArtists(tobj);
                                int durMs = extractJsonInt(tobj, "durationMs", 0);
                                if (!tName.empty()) {
                                    PlaylistTrack tr;
                                    tr.title = artist.empty() ? tName : (artist + " - " + tName);
                                    tr.artist = artist;
                                    tr.searchQuery = tr.title;
                                    tr.url = "search://" + urlEncode(tr.searchQuery);
                                    tr.durationSec = durMs / 1000;
                                    pl.tracks.push_back(std::move(tr));
                                }
                            }
                        }
                    }
                }
            };

            std::string fU, ct, body;
            if (std::regex_search(url, m, std::regex(R"(music\.yandex\.[a-z]+(?:/iframe)?/users/([^/?#]+)/playlists/(\d+))", std::regex::icase))) {
                std::string api = "https://api.music.yandex.net/users/" + urlEncode(m[1].str()) + "/playlists/" + urlEncode(m[2].str()) + "?rich-tracks=true";
                if (fetchBoundedHttp(api, "https://music.yandex.ru/", "", fU, ct, body, 4194304) && !body.empty()) {
                    pl.title = extractJsonString(body, "title");
                    parseYmTracksArray(body);
                }
            } else if (std::regex_search(url, m, std::regex(R"(music\.yandex\.[a-z]+/(?:iframe/)?(?:album/\d+/)?track/(\d+))", std::regex::icase))) {
                std::string api = "https://api.music.yandex.net/tracks/" + urlEncode(m[1].str());
                if (fetchBoundedHttp(api, "https://music.yandex.ru/", "", fU, ct, body, 1048576) && !body.empty()) {
                    std::string tName = extractJsonString(body, "title");
                    std::string artist = extractArtists(body);
                    if (!tName.empty()) {
                        PlaylistTrack tr;
                        tr.title = artist.empty() ? tName : (artist + " - " + tName);
                        tr.artist = artist;
                        tr.searchQuery = tr.title;
                        tr.url = "search://" + urlEncode(tr.searchQuery);
                        tr.durationSec = extractJsonInt(body, "durationMs", 0) / 1000;
                        pl.tracks.push_back(std::move(tr));
                    }
                }
            } else if (std::regex_search(url, m, std::regex(R"(music\.yandex\.[a-z]+(?:/iframe)?/album/(\d+))", std::regex::icase))) {
                std::string api = "https://api.music.yandex.net/albums/" + urlEncode(m[1].str()) + "/with-tracks";
                if (fetchBoundedHttp(api, "https://music.yandex.ru/", "", fU, ct, body, 4194304) && !body.empty()) {
                    pl.title = extractJsonString(body, "title");
                    size_t vp = 0;
                    if (findJsonKeyPos(body, "volumes", vp) && vp < body.size() && body[vp] == '[') {
                        size_t p = vp + 1;
                        while (p < body.size() && pl.tracks.size() < 150) {
                            while (p < body.size() && (body[p] == ' ' || body[p] == ',' || body[p] == '\n' || body[p] == '\r' || body[p] == '\t')) ++p;
                            if (p >= body.size() || body[p] == ']') break;
                            if (body[p] == '[') {
                                ++p;
                                while (p < body.size() && pl.tracks.size() < 150) {
                                    while (p < body.size() && (body[p] == ' ' || body[p] == ',' || body[p] == '\n' || body[p] == '\r' || body[p] == '\t')) ++p;
                                    if (p >= body.size() || body[p] == ']') { if (p < body.size()) ++p; break; }
                                    if (body[p] != '{') { ++p; continue; }
                                    std::string obj = extractJsonObjectSlice(body, p);
                                    if (obj.empty()) break;
                                    p += obj.size();
                                    std::string tName = extractJsonString(obj, "title");
                                    std::string artist = extractArtists(obj);
                                    if (!tName.empty()) {
                                        PlaylistTrack tr;
                                        tr.title = artist.empty() ? tName : (artist + " - " + tName);
                                        tr.artist = artist;
                                        tr.searchQuery = tr.title;
                                        tr.url = "search://" + urlEncode(tr.searchQuery);
                                        tr.durationSec = extractJsonInt(obj, "durationMs", 0) / 1000;
                                        pl.tracks.push_back(std::move(tr));
                                    }
                                }
                            } else {
                                ++p;
                            }
                        }
                    }
                }
            } else if (std::regex_search(url, m, std::regex(R"(music\.yandex\.[a-z]+(?:/iframe)?/playlists/([A-Za-z0-9._-]+))", std::regex::icase))) {
                std::string api = "https://api.music.yandex.net/playlist/" + urlEncode(m[1].str()) + "?rich-tracks=true";
                if (fetchBoundedHttp(api, "https://music.yandex.ru/", "", fU, ct, body, 4194304) && !body.empty()) {
                    pl.title = extractJsonString(body, "title");
                    parseYmTracksArray(body);
                }
            } else if (std::regex_search(url, m, std::regex(R"(music\.yandex\.[a-z]+/artist/(\d+))", std::regex::icase))) {
                std::string api = "https://api.music.yandex.net/artists/" + urlEncode(m[1].str()) + "/tracks?page-size=60";
                if (fetchBoundedHttp(api, "https://music.yandex.ru/", "", fU, ct, body, 3145728) && !body.empty()) {
                    parseYmTracksArray(body);
                }
            } else if (low.find("/chart") != std::string::npos) {
                if (fetchBoundedHttp("https://api.music.yandex.net/landing3/chart", "https://music.yandex.ru/", "", fU, ct, body, 3145728) && !body.empty()) {
                    pl.title = extractJsonString(body, "title");
                    parseYmTracksArray(body);
                }
            }
            if (!pl.tracks.empty()) {
                pl.ok = true;
                pl.isPlaylist = (pl.tracks.size() > 1 || low.find("/playlists/") != std::string::npos || low.find("/artist/") != std::string::npos || low.find("/chart") != std::string::npos || (low.find("/album/") != std::string::npos && low.find("/track/") == std::string::npos));
                return playlistToJson(pl);
            }
        }

        // 3. SoundCloud Playlists / Sets
        if (low.find("soundcloud.com") != std::string::npos && low.find("/sets/") != std::string::npos) {
            pl.provider = "SoundCloud";
            std::string cid = acquireSoundCloudClientId("");
            if (!cid.empty()) {
                std::string cleanU = url;
                size_t qp = cleanU.find('?');
                if (qp != std::string::npos) cleanU = cleanU.substr(0, qp);
                std::string fU, ct, body;
                if (fetchBoundedHttp("https://api-v2.soundcloud.com/resolve?url=" + urlEncode(cleanU) + "&client_id=" + urlEncode(cid),
                                     "https://soundcloud.com/", "", fU, ct, body, 2097152) && !body.empty()) {
                    pl.title = extractJsonString(body, "title");
                    std::vector<std::string> missingIds;
                    size_t tp = 0;
                    if (findJsonKeyPos(body, "tracks", tp) && tp < body.size() && body[tp] == '[') {
                        size_t p = tp + 1;
                        while (p < body.size() && pl.tracks.size() + missingIds.size() < 80) {
                            while (p < body.size() && (body[p] == ' ' || body[p] == ',' || body[p] == '\n' || body[p] == '\r' || body[p] == '\t')) ++p;
                            if (p >= body.size() || body[p] == ']') break;
                            if (body[p] != '{') { ++p; continue; }
                            std::string obj = extractJsonObjectSlice(body, p);
                            if (obj.empty()) break;
                            p += obj.size();
                            std::string perm = extractJsonString(obj, "permalink_url");
                            std::string tName = extractJsonString(obj, "title");
                            int durMs = extractJsonInt(obj, "duration", 0);
                            if (!perm.empty() && !tName.empty()) {
                                PlaylistTrack tr;
                                tr.title = tName;
                                tr.url = perm;
                                tr.searchQuery = tName;
                                tr.durationSec = durMs / 1000;
                                pl.tracks.push_back(std::move(tr));
                            } else {
                                int tid = extractJsonInt(obj, "id", 0);
                                if (tid > 0) missingIds.push_back(std::to_string(tid));
                            }
                        }
                    }
                    // Hydrate ID-only stub tracks in batches of 40
                    for (size_t bi = 0; bi < missingIds.size(); bi += 40) {
                        std::string idsCsv;
                        for (size_t j = bi; j < (std::min)(bi + 40, missingIds.size()); ++j) {
                            if (!idsCsv.empty()) idsCsv += ",";
                            idsCsv += missingIds[j];
                        }
                        std::string bf, bct, bBody;
                        if (fetchBoundedHttp("https://api-v2.soundcloud.com/tracks?ids=" + urlEncode(idsCsv) + "&client_id=" + urlEncode(cid),
                                             "https://soundcloud.com/", "", bf, bct, bBody, 2097152) && !bBody.empty()) {
                            size_t p = bBody.find('[');
                            if (p != std::string::npos) {
                                ++p;
                                while (p < bBody.size() && pl.tracks.size() < 80) {
                                    while (p < bBody.size() && bBody[p] != '{' && bBody[p] != ']') ++p;
                                    if (p >= bBody.size() || bBody[p] == ']') break;
                                    std::string obj = extractJsonObjectSlice(bBody, p);
                                    if (obj.empty()) break;
                                    p += obj.size();
                                    std::string perm = extractJsonString(obj, "permalink_url");
                                    std::string tName = extractJsonString(obj, "title");
                                    if (!perm.empty() && !tName.empty()) {
                                        PlaylistTrack tr;
                                        tr.title = tName;
                                        tr.url = perm;
                                        tr.searchQuery = tName;
                                        tr.durationSec = extractJsonInt(obj, "duration", 0) / 1000;
                                        pl.tracks.push_back(std::move(tr));
                                    }
                                }
                            }
                        }
                    }
                }
            }
            if (!pl.tracks.empty()) {
                pl.ok = true;
                pl.isPlaylist = true;
                return playlistToJson(pl);
            }
        }

        // 4. YouTube Playlists (youtube.com/playlist?list=... or watch?v=...&list=...)
        if ((low.find("youtube.com/") != std::string::npos || low.find("youtu.be/") != std::string::npos) &&
            std::regex_search(url, m, std::regex(R"([?&]list=([A-Za-z0-9_-]{8,}))", std::regex::icase))) {
            std::string listId = m[1].str();
            pl.provider = "YouTube";
            auto extractYtPlaylistBlob = [&](const std::string& blob) {
                if (blob.empty()) return;
                std::unordered_set<std::string> seenVids;
                auto isVidChar = [](char c) {
                    return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-';
                };
                auto extractTitleNear = [&](const std::string& chunk) -> std::string {
                    size_t tp = 0;
                    if (findJsonKeyPos(chunk, "title", tp)) {
                        std::string sub = chunk.substr(tp, (std::min<size_t>)(500, chunk.size() - tp));
                        std::string t = extractJsonString(sub, "text");
                        if (t.empty()) t = extractJsonString(sub, "simpleText");
                        if (t.empty()) t = extractJsonString(sub, "content");
                        if (!t.empty()) return t;
                    }
                    return extractJsonString(chunk, "label");
                };
                auto scanMarker = [&](const char* marker, bool checkBackward) {
                    size_t mLen = std::strlen(marker);
                    size_t pos = 0;
                    while ((pos = blob.find(marker, pos)) != std::string::npos && pl.tracks.size() < 80) {
                        size_t winStart = pos;
                        size_t winEnd = (std::min)(blob.size(), pos + 2400);
                        std::string win = blob.substr(winStart, winEnd - winStart);
                        std::string vid = extractJsonString(win, "videoId");
                        pos += mLen;
                        if (vid.size() != 11) continue;
                        bool validId = true;
                        for (char c : vid) if (!isVidChar(c)) { validId = false; break; }
                        if (!validId || !seenVids.insert(vid).second) continue;

                        std::string tName = extractTitleNear(win);
                        if (tName.empty() && checkBackward && winStart > 1200) {
                            std::string backWin = blob.substr(winStart - 1200, 1200);
                            tName = extractTitleNear(backWin);
                        }
                        if (tName.empty()) tName = "YouTube " + vid;
                        std::string lenStr = extractJsonString(win, "lengthSeconds");
                        int durSec = lenStr.empty() ? 0 : std::atoi(lenStr.c_str());

                        PlaylistTrack tr;
                        tr.title = tName;
                        tr.url = "https://www.youtube.com/watch?v=" + vid;
                        tr.searchQuery = tName;
                        tr.durationSec = durSec;
                        pl.tracks.push_back(std::move(tr));
                    }
                };
                scanMarker("\"playlistVideoRenderer\"", false);
                if (pl.tracks.empty()) scanMarker("\"playlistPanelVideoRenderer\"", false);
                if (pl.tracks.empty()) scanMarker("\"playlistVideoListRenderer\"", false);
                if (pl.tracks.empty()) scanMarker("\"watchEndpoint\"", true);
            };

            std::string fU, ct, html;
            if (fetchBoundedHttp("https://www.youtube.com/playlist?list=" + urlEncode(listId), "https://www.youtube.com/", "", fU, ct, html, 3145728) && !html.empty()) {
                size_t t0 = html.find("<title>");
                size_t t1 = (t0 != std::string::npos) ? html.find("</title>", t0 + 7) : std::string::npos;
                if (t0 != std::string::npos && t1 != std::string::npos && t1 - (t0 + 7) < 200) {
                    pl.title = unescapeHtmlAndJs(html.substr(t0 + 7, t1 - (t0 + 7)));
                }
                extractYtPlaylistBlob(html);
            }
            if (pl.tracks.empty()) {
                std::string bReq = std::string("{\"context\":{\"client\":{\"clientName\":\"WEB\",\"clientVersion\":\"2.20250115.01.00\",\"hl\":\"ru\",\"gl\":\"RU\"}},\"browseId\":") +
                    jsonEscape("VL" + listId) + "}";
                std::string bResp;
                if (postWinHttpJson("https://www.youtube.com/youtubei/v1/browse?prettyPrint=false", bReq,
                                    "https://www.youtube.com/", L"", userAgentForProfile("web"), bResp) && !bResp.empty()) {
                    extractYtPlaylistBlob(bResp);
                }
            }
            if (!pl.tracks.empty()) {
                pl.ok = true;
                pl.isPlaylist = true;
                return playlistToJson(pl);
            }
        }

        // 5. VK Music Playlists / Albums / User Audios / Single Tracks
        // Supports:
        //   vk.com/audios116963007?section=all&z=audio_playlist-147845620_2457
        //   vk.com/music/playlist/-147845620_2457(_accessHash)
        //   vk.com/music/album/-147845620_2457(_accessHash)
        //   vk.com/audios116963007
        //   vk.com/audio-123_456
        if (low.find("vk.com/") != std::string::npos || low.find("m.vk.com/") != std::string::npos) {
            std::string vkOid, vkPid, vkHash, singleAid;
            std::smatch vm;
            if (std::regex_search(url, vm, std::regex(R"(audio_playlist(-?\d+)_(\d+)(?:(?:%2F|/|_)([A-Za-z0-9]+))?)", std::regex::icase))) {
                vkOid = vm[1].str(); vkPid = vm[2].str(); vkHash = vm[3].str();
            } else if (std::regex_search(url, vm, std::regex(R"(/music/(?:playlist|album)/(-?\d+)_(\d+)(?:_([A-Za-z0-9]+))?)", std::regex::icase))) {
                vkOid = vm[1].str(); vkPid = vm[2].str(); vkHash = vm[3].str();
            } else if (std::regex_search(url, vm, std::regex(R"(/audio(-?\d+)_(\d+))", std::regex::icase))) {
                vkOid = vm[1].str(); singleAid = vm[2].str();
            } else if (std::regex_search(url, vm, std::regex(R"(/audios(-?\d+))", std::regex::icase))) {
                vkOid = vm[1].str(); vkPid = "-1";
            }
            if (!vkOid.empty()) {
                pl.provider = "VK Музыка";
                auto parseVkAudioArray = [&](const std::string& rawJson) -> bool {
                    std::string utf = ensureUtf8(rawJson, "");
                    if (pl.title.empty()) {
                        size_t tp = 0;
                        if (findJsonKeyPos(utf, "title", tp)) {
                            std::string pt = unescapeHtmlAndJs(extractJsonString(utf.substr((std::max<size_t>)(tp, 8) - 8, (std::min<size_t>)(260, utf.size() - ((std::max<size_t>)(tp, 8) - 8))), "title"));
                            if (!pt.empty()) pl.title = pt;
                        }
                    }
                    size_t lp = utf.find("\"list\":[");
                    if (lp == std::string::npos) lp = utf.find("\"list\": [");
                    if (lp == std::string::npos) return false;
                    size_t p = utf.find('[', lp + 6);
                    if (p == std::string::npos) return false;
                    ++p;
                    auto skipWsComma = [&](size_t& idx) {
                        while (idx < utf.size() && (utf[idx] == ' ' || utf[idx] == ',' || utf[idx] == '\n' || utf[idx] == '\r' || utf[idx] == '\t')) ++idx;
                    };
                    auto readJsonStrToken = [&](size_t& idx, std::string& outS) -> bool {
                        if (idx >= utf.size() || utf[idx] != '"') return false;
                        ++idx;
                        std::string raw;
                        while (idx < utf.size()) {
                            char c = utf[idx++];
                            if (c == '\\' && idx < utf.size()) {
                                char esc = utf[idx++];
                                if (esc == '"') raw.push_back('"');
                                else if (esc == '\\') raw.push_back('\\');
                                else if (esc == '/') raw.push_back('/');
                                else if (esc == 'n') raw.push_back(' ');
                                else raw.push_back(esc);
                            } else if (c == '"') {
                                outS = unescapeHtmlAndJs(raw);
                                return true;
                            } else {
                                raw.push_back(c);
                            }
                        }
                        return false;
                    };
                    size_t beforeCount = pl.tracks.size();
                    while (p < utf.size() && pl.tracks.size() < 200) {
                        skipWsComma(p);
                        if (p >= utf.size() || utf[p] == ']') break;
                        if (utf[p] != '[') { ++p; continue; }
                        ++p;
                        int col = 0;
                        std::string trTitle, trArtist;
                        int trDur = 0;
                        while (p < utf.size()) {
                            skipWsComma(p);
                            if (p >= utf.size() || utf[p] == ']') { if (p < utf.size()) ++p; break; }
                            if (utf[p] == '"') {
                                std::string val;
                                readJsonStrToken(p, val);
                                if (col == 3) trTitle = std::move(val);
                                else if (col == 4) trArtist = std::move(val);
                            } else if (utf[p] == '{' || utf[p] == '[') {
                                char openCh = utf[p], closeCh = (openCh == '{') ? '}' : ']';
                                int depth = 0; bool inS = false;
                                while (p < utf.size()) {
                                    char c = utf[p++];
                                    if (c == '"' && (p < 2 || utf[p - 2] != '\\')) inS = !inS;
                                    else if (!inS) {
                                        if (c == openCh) ++depth;
                                        else if (c == closeCh && --depth == 0) break;
                                    }
                                }
                            } else {
                                size_t numS = p;
                                while (p < utf.size() && utf[p] != ',' && utf[p] != ']') ++p;
                                if (col == 5) trDur = std::atoi(utf.substr(numS, p - numS).c_str());
                            }
                            ++col;
                        }
                        if (!trTitle.empty()) {
                            PlaylistTrack tr;
                            tr.artist = trArtist;
                            tr.title = trArtist.empty() ? trTitle : (trArtist + " - " + trTitle);
                            tr.searchQuery = tr.title;
                            tr.url = "search://" + urlEncode(tr.searchQuery);
                            tr.durationSec = trDur;
                            pl.tracks.push_back(std::move(tr));
                        }
                    }
                    return pl.tracks.size() > beforeCount;
                };

                if (!singleAid.empty()) {
                    std::string rCt, rBody;
                    std::string form = "act=reload_audio&al=1&ids=" + urlEncode(vkOid + "_" + singleAid);
                    if (postWinHttpForm("https://vk.com/al_audio.php", form, "https://vk.com/audio" + vkOid + "_" + singleAid,
                                        L"X-Requested-With: XMLHttpRequest\r\n", userAgentForProfile("web"), rCt, rBody)) {
                        // reload_audio returns "data":[[id, owner, url, title, artist, dur...]]
                        size_t dp = rBody.find("\"data\":[");
                        if (dp != std::string::npos) rBody.replace(dp, 8, "\"list\":[");
                        parseVkAudioArray(ensureUtf8(rBody, rCt));
                    }
                } else {
                    std::string form = "act=load_section&al=1&claim=0&is_loading_all=1&offset=0&owner_id=" + urlEncode(vkOid) +
                                       "&playlist_id=" + urlEncode(vkPid) + "&type=playlist";
                    if (!vkHash.empty()) form += "&access_hash=" + urlEncode(vkHash);
                    std::string ref = "https://vk.com/music/playlist/" + vkOid + "_" + vkPid;
                    std::string rCt, rBody;
                    if (postWinHttpForm("https://vk.com/al_audio.php", form, ref,
                                        L"X-Requested-With: XMLHttpRequest\r\n", userAgentForProfile("web"), rCt, rBody) && !rBody.empty()) {
                        parseVkAudioArray(ensureUtf8(rBody, rCt));
                    }
                }
                if (pl.tracks.empty()) {
                    std::string fU, ct, html;
                    std::string fetchU = url;
                    if (fetchU.find("://vk.com/") != std::string::npos) fetchU.replace(fetchU.find("://vk.com/"), 10, "://m.vk.com/");
                    fetchBoundedHttp(fetchU, "https://m.vk.com/", "", fU, ct, html, 2097152);
                    if (!html.empty()) {
                        html = ensureUtf8(html, ct);
                        try {
                            std::smatch tm;
                            if (pl.title.empty() && std::regex_search(html, tm, std::regex(R"(<title[^>]*>([^<]{1,180})</title>)", std::regex::icase))) {
                                pl.title = unescapeHtmlAndJs(tm[1].str());
                            }
                            std::regex reRow(R"(class="[^"]*ai_artist[^"]*"[^>]*>([^<]+)</[^>]+>[\s\S]{0,200}?class="[^"]*ai_title[^"]*"[^>]*>([^<]+)</)", std::regex::icase);
                            std::sregex_iterator it(html.begin(), html.end(), reRow), end;
                            for (; it != end && pl.tracks.size() < 120; ++it) {
                                std::string art = unescapeHtmlAndJs((*it)[1].str());
                                std::string ttl = unescapeHtmlAndJs((*it)[2].str());
                                if (!ttl.empty()) {
                                    PlaylistTrack tr;
                                    tr.artist = art;
                                    tr.title = art.empty() ? ttl : (art + " - " + ttl);
                                    tr.searchQuery = tr.title;
                                    tr.url = "search://" + urlEncode(tr.searchQuery);
                                    pl.tracks.push_back(std::move(tr));
                                }
                            }
                        } catch (...) {}
                    }
                }
                if (!pl.tracks.empty()) {
                    pl.ok = true;
                    pl.isPlaylist = (pl.tracks.size() > 1 || singleAid.empty());
                    return playlistToJson(pl);
                }
                pl.error = "vk_private_or_unavailable";
                return playlistToJson(pl);
            }
        }

        pl.ok = false;
        pl.isPlaylist = false;
        return playlistToJson(pl);
    }

    std::string resolveMediaUrlJson(const std::string& rawInput, int depth = 0, bool audioOnlyMode = false) {
        if (!running_.load()) start();
        std::string trimmed = trimAscii(rawInput);
        std::string pBase = proxyBaseUrl();

        // Support smart audio search URLs (`search://<encoded query>`) used by Spotify / Yandex Music / VK Music bridges!
        if (toLowerAscii(trimmed).rfind("search://", 0) == 0) {
            std::string q = urlDecode(trimmed.substr(9));
            ResolvedMedia sr;
            sr.url = trimmed;
            sr.title = q;
            sr.provider = "Smart Audio";
            std::vector<std::string> ytIds = searchYouTubeVideoIds(q, 3);
            for (const auto& ytId : ytIds) {
                sr.error.clear();
                sr.qualities.clear();
                sr.playUrl.clear();
                sr.directUrl.clear();
                sr.audioPlayUrl.clear();
                sr.audioDirectUrl.clear();
                if (extractYouTubeStream(ytId, pBase, sr)) {
                    sr.ok = true;
                    if (!sr.audioPlayUrl.empty()) {
                        sr.kind = "audio";
                        sr.playUrl = sr.audioPlayUrl;
                        sr.directUrl = sr.audioDirectUrl;
                    }
                    sr.title = q;
                    return toJson(sr);
                }
            }
            if (searchSoundCloudFirstAudio(q, pBase, sr)) {
                sr.ok = true;
                sr.title = q;
                return toJson(sr);
            }
            sr.ok = false;
            sr.error = "audio_search_not_found";
            return toJson(sr);
        }

        std::string url = extractInputUrl(rawInput);
        if (url.empty()) {
            ResolvedMedia bad;
            bad.ok = false;
            bad.error = "invalid_url";
            return toJson(bad);
        }

        // Single-track links from Spotify / Yandex Music / VK Music resolve via metadata -> smart full-track audio bridge
        std::string uLowPre = toLowerAscii(url);
        if (audioOnlyMode && (uLowPre.find("open.spotify.com/") != std::string::npos || uLowPre.find("music.yandex.") != std::string::npos ||
                              uLowPre.find("vk.com/audio") != std::string::npos || uLowPre.find("vk.com/music/") != std::string::npos)) {
            std::string plJson = resolvePlaylistJson(url);
            if (plJson.find("\"ok\":true") != std::string::npos) {
                std::string firstSearch = extractJsonString(plJson, "searchQuery");
                if (!firstSearch.empty()) {
                    return resolveMediaUrlJson("search://" + urlEncode(firstSearch), depth + 1, true);
                }
            }
        }

        std::string finalUrl = url;
        std::string ct;
        std::string html;

        // Fetch initial headers/body (with bounded cap 1.5MB) to inspect Content-Type, redirects, and HTML tags
        fetchBoundedHttp(url, urlOrigin(url) + "/", "", finalUrl, ct, html, 1572864);
        html = ensureUtf8(html, ct);
        std::string effUrl = finalUrl.empty() ? url : finalUrl;
        ResolvedMedia r = resolveFromHtml(effUrl, ct, html, pBase);
        r.url = url;
        r.finalUrl = effUrl;
        extractPlayersAndEpisodesFromHtml(effUrl, html, r);

        // Layer 1: Fast native VLC/yt-dlp-style platform extractors
        bool resolvedDirect = (r.kind == "video" || r.kind == "hls" || r.kind == "audio") && !r.playUrl.empty();
        if (!resolvedDirect) {
            if (r.kind == "youtube" && !r.id.empty()) {
                resolvedDirect = extractYouTubeStream(r.id, pBase, r);
            } else if (r.provider == "Rutube" && !r.id.empty()) {
                std::string pKey;
                std::smatch pm;
                if (std::regex_search(effUrl, pm, std::regex(R"([?&]p=([A-Za-z0-9_-]+))"))) pKey = pm[1].str();
                else if (std::regex_search(r.embedUrl, pm, std::regex(R"([?&]p=([A-Za-z0-9_-]+))"))) pKey = pm[1].str();
                resolvedDirect = extractRutubeStream(r.id, pKey, pBase, r);
            } else if (r.provider == "VK Video") {
                resolvedDirect = extractVkStream(r.embedUrl.empty() ? effUrl : r.embedUrl, html, pBase, r);
            } else if (r.provider == "OK.ru" && !r.id.empty()) {
                resolvedDirect = extractOkRuStream(r.id, pBase, r);
            } else if (r.provider == "Twitch Clip" && !r.id.empty()) {
                resolvedDirect = extractTwitchStream("clip", r.id, pBase, r);
            } else if (r.provider == "Twitch VOD" && !r.id.empty()) {
                resolvedDirect = extractTwitchStream("vod", r.id, pBase, r);
            } else if (r.provider == "Twitch" && !r.id.empty()) {
                resolvedDirect = extractTwitchStream("live", r.id, pBase, r);
            } else if (r.provider == "Vimeo" && !r.id.empty()) {
                resolvedDirect = extractVimeoStream(r.id, pBase, r);
            } else if (toLowerAscii(effUrl).find("soundcloud.com") != std::string::npos) {
                resolvedDirect = extractSoundCloudStream(html, effUrl, pBase, r);
            } else if (depth < 2 && r.kind == "iframe" && !r.embedUrl.empty() && r.embedUrl != effUrl) {
                // Recursive nested iframe crawl (up to 2 hops)
                std::string subF, subCt, subHtml;
                fetchBoundedHttp(r.embedUrl, effUrl, "", subF, subCt, subHtml, 1572864);
                subHtml = ensureUtf8(subHtml, subCt);
                ResolvedMedia sub = resolveFromHtml(subF.empty() ? r.embedUrl : subF, subCt, subHtml, pBase);
                if (sub.players.empty()) sub.players = r.players;
                if (sub.episodes.empty()) sub.episodes = r.episodes;
                if (sub.kind == "video" || sub.kind == "hls" || sub.kind == "audio") {
                    if (sub.title.empty()) sub.title = r.title;
                    sub.url = url;
                    sub.finalUrl = effUrl;
                    return toJson(sub);
                }
                if (sub.kind == "youtube" && !sub.id.empty() && extractYouTubeStream(sub.id, pBase, sub)) {
                    sub.url = url; sub.finalUrl = effUrl; return toJson(sub);
                }
                if (sub.provider == "Rutube" && !sub.id.empty() && extractRutubeStream(sub.id, "", pBase, sub)) {
                    sub.url = url; sub.finalUrl = effUrl; return toJson(sub);
                }
                if (sub.provider == "VK Video" && extractVkStream(sub.embedUrl.empty() ? sub.url : sub.embedUrl, subHtml, pBase, sub)) {
                    sub.url = url; sub.finalUrl = effUrl; return toJson(sub);
                }
            }
        }

        // Layer 2: Universal 0-byte Headless Chromium CDP Network Media Sniffer!
        // Handles arbitrary movie/anime/music websites, obfuscated JS players, nested iframes, VK challenges, etc.
        if (!resolvedDirect && depth == 0 && r.error != "twitch_offline" && r.error != "twitch_vod_unavailable") {
            SniffedMedia sn = sniffMediaViaHeadlessCdp(effUrl, audioOnlyMode, 12000);
            for (const auto& sp : sn.players) {
                if (std::none_of(r.players.begin(), r.players.end(), [&](const MediaChoice& x) { return x.url == sp.url; })) {
                    MediaChoice mc;
                    mc.id = "p" + std::to_string(r.players.size() + 1);
                    mc.label = sp.label;
                    mc.url = sp.url;
                    mc.active = sp.active;
                    r.players.push_back(std::move(mc));
                }
            }
            for (const auto& se : sn.episodes) {
                if (std::none_of(r.episodes.begin(), r.episodes.end(), [&](const MediaChoice& x) { return x.url == se.url; })) {
                    MediaChoice mc;
                    mc.id = "e" + std::to_string(r.episodes.size() + 1);
                    mc.label = se.label;
                    mc.url = se.url;
                    mc.group = se.group;
                    mc.active = se.active;
                    r.episodes.push_back(std::move(mc));
                }
            }
            if (sn.ok && !sn.mediaUrl.empty()) {
                std::string sid = registerProxySession(sn.cookie, sn.referer, sn.origin, sn.userAgent);
                r.ok = true;
                r.error.clear();
                r.kind = sn.kind.empty() ? "hls" : sn.kind;
                if (r.provider == "Web" || r.provider == "Page Embed") {
                    r.provider = (r.kind == "hls") ? "Adaptive HLS" : (r.kind == "audio" ? "Adaptive Audio" : "Adaptive Video");
                }
                if (r.title.empty() && !sn.title.empty()) r.title = sn.title;
                r.directUrl = sn.mediaUrl;
                r.playUrl = makeProxyUrl(pBase, sn.mediaUrl, sn.referer, "web", sid);
                if (r.kind == "audio") {
                    r.audioDirectUrl = sn.mediaUrl;
                    r.audioPlayUrl = r.playUrl;
                }
                r.embedUrl = r.playUrl;
            }
        }

        return toJson(r);
    }

    std::string fetchMediaChunkJson(const std::string& bodyJson) {
        std::string url = extractJsonString(bodyJson, "url");
        std::string ref = extractJsonString(bodyJson, "referer");
        std::string uaProf = extractJsonString(bodyJson, "ua");
        if (uaProf.empty()) uaProf = "web";
        long long start = static_cast<long long>(extractJsonDouble(bodyJson, "start", 0.0));
        if (start < 0) start = 0;
        int len = extractJsonInt(bodyJson, "length", 262144);
        len = std::clamp(len, 1024, 524288);

        std::string uLow = toLowerAscii(url);
        if (uLow.rfind("http://", 0) != 0 && uLow.rfind("https://", 0) != 0) {
            return R"({"ok":false,"error":"invalid_url"})";
        }
        if (ref.empty()) ref = urlOrigin(url) + "/";
        std::string rangeHdr = "bytes=" + std::to_string(start) + "-" + std::to_string(start + len - 1);

        HttpOpenResult h;
        if (!openWinHttpGet(url, ref, rangeHdr, h, userAgentForProfile(uaProf))) {
            return R"({"ok":false,"error":"http_failed"})";
        }
        std::string bytes;
        bytes.reserve(static_cast<size_t>(len));
        char buf[32768];
        DWORD avail = 0;
        while (bytes.size() < static_cast<size_t>(len) && WinHttpQueryDataAvailable(h.hReq, &avail) && avail > 0) {
            DWORD toRead = (std::min)(avail, static_cast<DWORD>(sizeof(buf)));
            if (bytes.size() + toRead > static_cast<size_t>(len)) toRead = static_cast<DWORD>(static_cast<size_t>(len) - bytes.size());
            DWORD rd = 0;
            if (!WinHttpReadData(h.hReq, buf, toRead, &rd) || rd == 0) break;
            bytes.append(buf, rd);
        }
        DWORD stCode = h.statusCode;
        std::string ct = h.contentType;
        std::string cr = h.contentRange;
        std::string cl = h.contentLength;
        closeHttp(h);

        long long totalLen = -1;
        size_t sl = cr.rfind('/');
        if (sl != std::string::npos) {
            std::string tot = cr.substr(sl + 1);
            if (tot != "*") totalLen = std::strtoll(tot.c_str(), nullptr, 10);
        } else if (!cl.empty() && stCode == 200) {
            totalLen = std::strtoll(cl.c_str(), nullptr, 10);
        }
        bool eof = bytes.empty() || (stCode == 200 && static_cast<long long>(bytes.size()) < len) ||
                   (totalLen > 0 && start + static_cast<long long>(bytes.size()) >= totalLen);

        static const char* kB64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        std::string b64;
        b64.reserve(((bytes.size() + 2) / 3) * 4);
        int val = 0, valb = -6;
        for (unsigned char c : bytes) {
            val = (val << 8) + c;
            valb += 8;
            while (valb >= 0) { b64.push_back(kB64[(val >> valb) & 0x3f]); valb -= 6; }
        }
        if (valb > -6) b64.push_back(kB64[((val << 8) >> (valb + 8)) & 0x3f]);
        while (b64.size() % 4) b64.push_back('=');

        return std::string("{\"ok\":true,\"status\":") + std::to_string(stCode) +
               ",\"contentType\":" + jsonEscape(ct) +
               ",\"contentRange\":" + jsonEscape(cr) +
               ",\"totalLength\":" + std::to_string(totalLen) +
               ",\"eof\":" + (eof ? "true" : "false") +
               ",\"dataB64\":" + jsonEscape(b64) + "}";
    }

private:
    struct HttpOpenResult {
        HINTERNET hSess = nullptr;
        HINTERNET hConn = nullptr;
        HINTERNET hReq = nullptr;
        DWORD statusCode = 0;
        std::string finalUrl;
        std::string contentType;
        std::string contentRange;
        std::string contentLength;
    };

    static void closeHttp(HttpOpenResult& h) {
        if (h.hReq) { WinHttpCloseHandle(h.hReq); h.hReq = nullptr; }
        if (h.hConn) { WinHttpCloseHandle(h.hConn); h.hConn = nullptr; }
        if (h.hSess) { WinHttpCloseHandle(h.hSess); h.hSess = nullptr; }
    }

    static std::string extractJsonObjectSlice(const std::string& s, size_t startPos) {
        if (startPos >= s.size() || s[startPos] != '{') return {};
        int depth = 0;
        bool inStr = false;
        size_t i = startPos;
        while (i < s.size()) {
            char c = s[i];
            if (c == '"' && (i == 0 || s[i - 1] != '\\')) inStr = !inStr;
            else if (!inStr) {
                if (c == '{') ++depth;
                else if (c == '}') {
                    if (--depth == 0) return s.substr(startPos, i - startPos + 1);
                }
            }
            ++i;
        }
        return {};
    }

    static HINTERNET openWinHttpSession(const std::wstring& ua) {
        const wchar_t* useUa = ua.empty()
            ? L"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            : ua.c_str();
        HINTERNET s = nullptr;
#ifdef WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY
        s = WinHttpOpen(useUa, WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
#endif
        if (!s) {
            s = WinHttpOpen(useUa, WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
        }
        return s;
    }

    static bool postWinHttpJson(const std::string& url, const std::string& bodyJson, const std::string& referer,
                                const std::wstring& extraHeaders, const std::wstring& ua, std::string& outBody) {
        outBody.clear();
        std::wstring wUrl = utf8ToWide(url);
        URL_COMPONENTS uc{};
        uc.dwStructSize = sizeof(uc);
        wchar_t hostBuf[512]{};
        wchar_t pathBuf[4096]{};
        uc.lpszHostName = hostBuf;
        uc.dwHostNameLength = static_cast<DWORD>(std::size(hostBuf));
        uc.lpszUrlPath = pathBuf;
        uc.dwUrlPathLength = static_cast<DWORD>(std::size(pathBuf));
        if (!WinHttpCrackUrl(wUrl.c_str(), static_cast<DWORD>(wUrl.size()), 0, &uc)) return false;

        HttpOpenResult h;
        h.hSess = openWinHttpSession(ua);
        if (!h.hSess) return false;
        WinHttpSetTimeouts(h.hSess, 5000, 6000, 8000, 12000);
        h.hConn = WinHttpConnect(h.hSess, hostBuf, uc.nPort, 0);
        if (!h.hConn) { closeHttp(h); return false; }
        DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
        h.hReq = WinHttpOpenRequest(h.hConn, L"POST", pathBuf[0] ? pathBuf : L"/", nullptr,
                                    referer.empty() ? WINHTTP_NO_REFERER : utf8ToWide(referer).c_str(),
                                    WINHTTP_DEFAULT_ACCEPT_TYPES, flags);
        if (!h.hReq) { closeHttp(h); return false; }

        std::wstring hdrs = L"Content-Type: application/json\r\n" + extraHeaders;
        WinHttpAddRequestHeaders(h.hReq, hdrs.c_str(), static_cast<DWORD>(hdrs.size()), WINHTTP_ADDREQ_FLAG_ADD);
        if (!WinHttpSendRequest(h.hReq, WINHTTP_NO_ADDITIONAL_HEADERS, 0,
                                const_cast<char*>(bodyJson.data()), static_cast<DWORD>(bodyJson.size()),
                                static_cast<DWORD>(bodyJson.size()), 0) ||
            !WinHttpReceiveResponse(h.hReq, nullptr)) {
            closeHttp(h);
            return false;
        }
        char buf[16384];
        DWORD avail = 0;
        while (outBody.size() < 2097152 && WinHttpQueryDataAvailable(h.hReq, &avail) && avail > 0) {
            DWORD toRead = (std::min)(avail, static_cast<DWORD>(sizeof(buf)));
            DWORD rd = 0;
            if (!WinHttpReadData(h.hReq, buf, toRead, &rd) || rd == 0) break;
            outBody.append(buf, rd);
        }
        closeHttp(h);
        return !outBody.empty();
    }

    static bool postWinHttpForm(const std::string& url, const std::string& formBody, const std::string& referer,
                                const std::wstring& extraHeaders, const std::wstring& ua, std::string& outContentType, std::string& outBody) {
        outBody.clear();
        outContentType.clear();
        std::wstring wUrl = utf8ToWide(url);
        URL_COMPONENTS uc{};
        uc.dwStructSize = sizeof(uc);
        wchar_t hostBuf[512]{};
        wchar_t pathBuf[4096]{};
        uc.lpszHostName = hostBuf;
        uc.dwHostNameLength = static_cast<DWORD>(std::size(hostBuf));
        uc.lpszUrlPath = pathBuf;
        uc.dwUrlPathLength = static_cast<DWORD>(std::size(pathBuf));
        if (!WinHttpCrackUrl(wUrl.c_str(), static_cast<DWORD>(wUrl.size()), 0, &uc)) return false;

        HttpOpenResult h;
        h.hSess = openWinHttpSession(ua);
        if (!h.hSess) return false;
        WinHttpSetTimeouts(h.hSess, 5000, 6000, 8000, 12000);
        h.hConn = WinHttpConnect(h.hSess, hostBuf, uc.nPort, 0);
        if (!h.hConn) { closeHttp(h); return false; }
        DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
        h.hReq = WinHttpOpenRequest(h.hConn, L"POST", pathBuf[0] ? pathBuf : L"/", nullptr,
                                    referer.empty() ? WINHTTP_NO_REFERER : utf8ToWide(referer).c_str(),
                                    WINHTTP_DEFAULT_ACCEPT_TYPES, flags);
        if (!h.hReq) { closeHttp(h); return false; }

        std::wstring hdrs = L"Content-Type: application/x-www-form-urlencoded\r\n" + extraHeaders;
        WinHttpAddRequestHeaders(h.hReq, hdrs.c_str(), static_cast<DWORD>(hdrs.size()), WINHTTP_ADDREQ_FLAG_ADD);
        if (!WinHttpSendRequest(h.hReq, WINHTTP_NO_ADDITIONAL_HEADERS, 0,
                                const_cast<char*>(formBody.data()), static_cast<DWORD>(formBody.size()),
                                static_cast<DWORD>(formBody.size()), 0) ||
            !WinHttpReceiveResponse(h.hReq, nullptr)) {
            closeHttp(h);
            return false;
        }
        DWORD ctLen = 0;
        WinHttpQueryHeaders(h.hReq, WINHTTP_QUERY_CONTENT_TYPE, WINHTTP_HEADER_NAME_BY_INDEX, nullptr, &ctLen, WINHTTP_NO_HEADER_INDEX);
        if (GetLastError() == ERROR_INSUFFICIENT_BUFFER && ctLen > 0) {
            std::wstring wct(ctLen / sizeof(wchar_t), L'\0');
            if (WinHttpQueryHeaders(h.hReq, WINHTTP_QUERY_CONTENT_TYPE, WINHTTP_HEADER_NAME_BY_INDEX, wct.data(), &ctLen, WINHTTP_NO_HEADER_INDEX)) {
                wct.resize(ctLen / sizeof(wchar_t));
                while (!wct.empty() && wct.back() == L'\0') wct.pop_back();
                outContentType = wideToUtf8(wct);
            }
        }
        char buf[16384];
        DWORD avail = 0;
        while (outBody.size() < 3145728 && WinHttpQueryDataAvailable(h.hReq, &avail) && avail > 0) {
            DWORD toRead = (std::min)(avail, static_cast<DWORD>(sizeof(buf)));
            DWORD rd = 0;
            if (!WinHttpReadData(h.hReq, buf, toRead, &rd) || rd == 0) break;
            outBody.append(buf, rd);
        }
        closeHttp(h);
        return !outBody.empty();
    }

    static bool openWinHttpGet(const std::string& url, const std::string& referer, const std::string& rangeHdr, HttpOpenResult& out, const std::wstring& ua = L"", const std::string& cookieHdr = "", const std::string& originHdr = "") {
        std::wstring wUrl = utf8ToWide(url);
        URL_COMPONENTS uc{};
        uc.dwStructSize = sizeof(uc);
        wchar_t hostBuf[512]{};
        wchar_t pathBuf[4096]{};
        uc.lpszHostName = hostBuf;
        uc.dwHostNameLength = static_cast<DWORD>(std::size(hostBuf));
        uc.lpszUrlPath = pathBuf;
        uc.dwUrlPathLength = static_cast<DWORD>(std::size(pathBuf));
        if (!WinHttpCrackUrl(wUrl.c_str(), static_cast<DWORD>(wUrl.size()), 0, &uc)) return false;

        out.hSess = openWinHttpSession(ua);
        if (!out.hSess) return false;
        WinHttpSetTimeouts(out.hSess, 5000, 6000, 8000, 12000);

        out.hConn = WinHttpConnect(out.hSess, hostBuf, uc.nPort, 0);
        if (!out.hConn) { closeHttp(out); return false; }

        DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
        out.hReq = WinHttpOpenRequest(out.hConn, L"GET", pathBuf[0] ? pathBuf : L"/", nullptr,
                                      referer.empty() ? WINHTTP_NO_REFERER : utf8ToWide(referer).c_str(),
                                      WINHTTP_DEFAULT_ACCEPT_TYPES, flags);
        if (!out.hReq) { closeHttp(out); return false; }

        DWORD redirPolicy = WINHTTP_OPTION_REDIRECT_POLICY_ALWAYS;
        WinHttpSetOption(out.hReq, WINHTTP_OPTION_REDIRECT_POLICY, &redirPolicy, sizeof(redirPolicy));

        if (!rangeHdr.empty()) {
            std::wstring wh = L"Range: " + utf8ToWide(rangeHdr);
            WinHttpAddRequestHeaders(out.hReq, wh.c_str(), static_cast<DWORD>(wh.size()), WINHTTP_ADDREQ_FLAG_ADD);
        }
        if (!cookieHdr.empty()) {
            std::wstring wc = L"Cookie: " + utf8ToWide(cookieHdr);
            WinHttpAddRequestHeaders(out.hReq, wc.c_str(), static_cast<DWORD>(wc.size()), WINHTTP_ADDREQ_FLAG_ADD);
        }
        if (!originHdr.empty()) {
            std::wstring wo = L"Origin: " + utf8ToWide(originHdr);
            WinHttpAddRequestHeaders(out.hReq, wo.c_str(), static_cast<DWORD>(wo.size()), WINHTTP_ADDREQ_FLAG_ADD);
        }

        if (!WinHttpSendRequest(out.hReq, WINHTTP_NO_ADDITIONAL_HEADERS, 0, WINHTTP_NO_REQUEST_DATA, 0, 0, 0) ||
            !WinHttpReceiveResponse(out.hReq, nullptr)) {
            closeHttp(out);
            return false;
        }

        DWORD st = 0, stSz = sizeof(st);
        WinHttpQueryHeaders(out.hReq, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                            WINHTTP_HEADER_NAME_BY_INDEX, &st, &stSz, WINHTTP_NO_HEADER_INDEX);
        out.statusCode = st;

        auto readHdrStr = [&](DWORD hdrId) -> std::string {
            DWORD len = 0;
            WinHttpQueryHeaders(out.hReq, hdrId, WINHTTP_HEADER_NAME_BY_INDEX, nullptr, &len, WINHTTP_NO_HEADER_INDEX);
            if (GetLastError() == ERROR_INSUFFICIENT_BUFFER && len > 0) {
                std::wstring ws(len / sizeof(wchar_t), L'\0');
                if (WinHttpQueryHeaders(out.hReq, hdrId, WINHTTP_HEADER_NAME_BY_INDEX, ws.data(), &len, WINHTTP_NO_HEADER_INDEX)) {
                    ws.resize(len / sizeof(wchar_t));
                    while (!ws.empty() && ws.back() == L'\0') ws.pop_back();
                    return wideToUtf8(ws);
                }
            }
            return "";
        };

        out.contentType = readHdrStr(WINHTTP_QUERY_CONTENT_TYPE);
        out.contentRange = readHdrStr(WINHTTP_QUERY_CONTENT_RANGE);
        out.contentLength = readHdrStr(WINHTTP_QUERY_CONTENT_LENGTH);

        DWORD urlLen = 0;
        WinHttpQueryOption(out.hReq, WINHTTP_OPTION_URL, nullptr, &urlLen);
        if (GetLastError() == ERROR_INSUFFICIENT_BUFFER && urlLen > 0) {
            std::wstring wu(urlLen / sizeof(wchar_t), L'\0');
            if (WinHttpQueryOption(out.hReq, WINHTTP_OPTION_URL, wu.data(), &urlLen)) {
                wu.resize(urlLen / sizeof(wchar_t));
                while (!wu.empty() && wu.back() == L'\0') wu.pop_back();
                out.finalUrl = wideToUtf8(wu);
            }
        }
        if (out.finalUrl.empty()) out.finalUrl = url;
        return true;
    }

    static bool fetchBoundedHttp(const std::string& url, const std::string& referer, const std::string& rangeHdr,
                                 std::string& outFinalUrl, std::string& outContentType, std::string& outBody, size_t maxBytes) {
        HttpOpenResult h;
        if (!openWinHttpGet(url, referer, rangeHdr, h)) return false;
        outFinalUrl = h.finalUrl;
        outContentType = h.contentType;
        outBody.clear();

        std::string ctLow = toLowerAscii(h.contentType);
        // If it's direct binary video/audio, don't download body during resolve probe!
        if (ctLow.rfind("video/", 0) == 0 || ctLow.rfind("audio/", 0) == 0) {
            closeHttp(h);
            return true;
        }

        char buf[16384];
        DWORD avail = 0;
        while (outBody.size() < maxBytes && WinHttpQueryDataAvailable(h.hReq, &avail) && avail > 0) {
            DWORD toRead = (std::min)(avail, static_cast<DWORD>(sizeof(buf)));
            if (outBody.size() + toRead > maxBytes) toRead = static_cast<DWORD>(maxBytes - outBody.size());
            DWORD rd = 0;
            if (!WinHttpReadData(h.hReq, buf, toRead, &rd) || rd == 0) break;
            outBody.append(buf, rd);
        }
        closeHttp(h);
        return true;
    }

    static bool sendAll(SOCKET s, const char* data, size_t len) {
        size_t sent = 0;
        while (sent < len) {
            int n = send(s, data + sent, static_cast<int>(len - sent), 0);
            if (n <= 0) return false;
            sent += static_cast<size_t>(n);
        }
        return true;
    }

    void acceptLoop() {
        while (running_.load()) {
            SOCKET ls = static_cast<SOCKET>(listenSock_.load());
            if (ls == INVALID_SOCKET) break;
            sockaddr_in cli{};
            int clen = sizeof(cli);
            SOCKET cs = accept(ls, reinterpret_cast<sockaddr*>(&cli), &clen);
            if (cs == INVALID_SOCKET) break;
            std::thread([this, cs]() { handleClient(cs); }).detach();
        }
    }

    static std::string queryParam(const std::string& qs, const std::string& name) {
        std::string needle = name + "=";
        size_t pos = 0;
        while (pos < qs.size()) {
            size_t amp = qs.find('&', pos);
            std::string part = qs.substr(pos, amp == std::string::npos ? std::string::npos : (amp - pos));
            if (part.rfind(needle, 0) == 0) {
                return urlDecode(part.substr(needle.size()));
            }
            if (amp == std::string::npos) break;
            pos = amp + 1;
        }
        return "";
    }

    void handleClient(SOCKET cs) {
        DWORD tv = 15000;
        setsockopt(cs, SOL_SOCKET, SO_RCVTIMEO, reinterpret_cast<const char*>(&tv), sizeof(tv));

        std::string req;
        req.reserve(2048);
        char buf[4096];
        while (req.find("\r\n\r\n") == std::string::npos && req.size() < 16384) {
            int n = recv(cs, buf, sizeof(buf), 0);
            if (n <= 0) break;
            req.append(buf, n);
        }

        size_t hdrEnd = req.find("\r\n\r\n");
        if (hdrEnd == std::string::npos) {
            closesocket(cs);
            return;
        }

        size_t eol = req.find("\r\n");
        std::string line = req.substr(0, eol);
        std::istringstream iss(line);
        std::string method, fullPath;
        iss >> method >> fullPath;

        if (method == "OPTIONS") {
            const char* optResp =
                "HTTP/1.1 204 No Content\r\n"
                "Access-Control-Allow-Origin: *\r\n"
                "Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n"
                "Access-Control-Allow-Headers: Range\r\n"
                "Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n"
                "Cross-Origin-Resource-Policy: cross-origin\r\n"
                "Connection: close\r\n\r\n";
            sendAll(cs, optResp, std::strlen(optResp));
            closesocket(cs);
            return;
        }

        std::string rangeHdr;
        size_t hPos = eol + 2;
        while (hPos < hdrEnd) {
            size_t next = req.find("\r\n", hPos);
            std::string hLine = req.substr(hPos, next - hPos);
            std::string lowH = toLowerAscii(hLine);
            if (lowH.rfind("range:", 0) == 0) {
                rangeHdr = trimAscii(hLine.substr(6));
            }
            hPos = next + 2;
        }

        std::string route = fullPath;
        std::string qs;
        size_t qPos = fullPath.find('?');
        if (qPos != std::string::npos) {
            route = fullPath.substr(0, qPos);
            qs = fullPath.substr(qPos + 1);
        }

        if (route == "/hls.js") {
            std::string js = getCachedHlsJs();
            if (js.empty()) {
                const char* errResp = "HTTP/1.1 502 Bad Gateway\r\nAccess-Control-Allow-Origin: *\r\nCross-Origin-Resource-Policy: cross-origin\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                sendAll(cs, errResp, std::strlen(errResp));
                closesocket(cs);
                return;
            }
            std::ostringstream hdr;
            hdr << "HTTP/1.1 200 OK\r\n"
                << "Content-Type: application/javascript; charset=utf-8\r\n"
                << "Content-Length: " << js.size() << "\r\n"
                << "Access-Control-Allow-Origin: *\r\n"
                << "Cross-Origin-Resource-Policy: cross-origin\r\n"
                << "Cache-Control: public, max-age=86400\r\n"
                << "Connection: close\r\n\r\n";
            std::string hs = hdr.str();
            sendAll(cs, hs.data(), hs.size());
            sendAll(cs, js.data(), js.size());
            closesocket(cs);
            return;
        }

        std::string targetUrl = queryParam(qs, "u");
        std::string refUrl = queryParam(qs, "r");
        std::string uaProf = queryParam(qs, "ua");
        std::string sid = queryParam(qs, "sid");
        std::string tLow = toLowerAscii(targetUrl);
        if ((tLow.rfind("http://", 0) != 0 && tLow.rfind("https://", 0) != 0) ||
            route != "/proxy") {
            const char* badResp = "HTTP/1.1 400 Bad Request\r\nAccess-Control-Allow-Origin: *\r\nCross-Origin-Resource-Policy: cross-origin\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
            sendAll(cs, badResp, std::strlen(badResp));
            closesocket(cs);
            return;
        }
        std::string cookieHdr, originHdr;
        std::wstring useUa = userAgentForProfile(uaProf);
        ProxySession ps{};
        if (!sid.empty() && lookupProxySession(sid, ps)) {
            cookieHdr = ps.cookie;
            originHdr = ps.origin;
            if (refUrl.empty() && !ps.referer.empty()) refUrl = ps.referer;
            if (!ps.userAgent.empty()) useUa = utf8ToWide(ps.userAgent);
        }
        if (refUrl.empty()) refUrl = urlOrigin(targetUrl) + "/";

        // /proxy: HLS playlist rewriting or streaming byte proxy with Range + Cookie forwarding
        HttpOpenResult h;
        if (!openWinHttpGet(targetUrl, refUrl, rangeHdr, h, useUa, cookieHdr, originHdr)) {
            const char* errResp = "HTTP/1.1 502 Bad Gateway\r\nAccess-Control-Allow-Origin: *\r\nCross-Origin-Resource-Policy: cross-origin\r\nConnection: close\r\n\r\n";
            sendAll(cs, errResp, std::strlen(errResp));
            closesocket(cs);
            return;
        }

        std::string ctLow = toLowerAscii(h.contentType);
        bool isHls = (ctLow.find("mpegurl") != std::string::npos ||
                      toLowerAscii(h.finalUrl).find(".m3u8") != std::string::npos ||
                      tLow.find(".m3u8") != std::string::npos);

        if (isHls) {
            DWORD stCode = h.statusCode ? h.statusCode : 200;
            if (stCode >= 400) {
                closeHttp(h);
                std::ostringstream hdr;
                hdr << "HTTP/1.1 " << stCode << " Error\r\n"
                    << "Access-Control-Allow-Origin: *\r\n"
                    << "Cross-Origin-Resource-Policy: cross-origin\r\n"
                    << "Content-Length: 0\r\n"
                    << "Connection: close\r\n\r\n";
                std::string hs = hdr.str();
                sendAll(cs, hs.data(), hs.size());
                closesocket(cs);
                return;
            }
            std::string pl;
            char pbuf[16384];
            DWORD avail = 0;
            while (pl.size() < 4194304 && WinHttpQueryDataAvailable(h.hReq, &avail) && avail > 0) {
                DWORD toRead = (std::min)(avail, static_cast<DWORD>(sizeof(pbuf)));
                DWORD rd = 0;
                if (!WinHttpReadData(h.hReq, pbuf, toRead, &rd) || rd == 0) break;
                pl.append(pbuf, rd);
            }
            std::string baseForPl = h.finalUrl.empty() ? targetUrl : h.finalUrl;
            closeHttp(h);
            std::string rewritten = rewriteHlsPlaylist(pl, baseForPl, refUrl, proxyBaseUrl(), uaProf, sid);
            std::ostringstream hdr;
            hdr << "HTTP/1.1 200 OK\r\n"
                << "Content-Type: application/vnd.apple.mpegurl\r\n"
                << "Content-Length: " << rewritten.size() << "\r\n"
                << "Access-Control-Allow-Origin: *\r\n"
                << "Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n"
                << "Cross-Origin-Resource-Policy: cross-origin\r\n"
                << "Cache-Control: no-cache\r\n"
                << "Connection: close\r\n\r\n";
            std::string hs = hdr.str();
            sendAll(cs, hs.data(), hs.size());
            if (!rewritten.empty()) sendAll(cs, rewritten.data(), rewritten.size());
            closesocket(cs);
            return;
        }

        std::ostringstream hdr;
        DWORD stCode = h.statusCode ? h.statusCode : 200;
        hdr << "HTTP/1.1 " << stCode << (stCode == 206 ? " Partial Content" : " OK") << "\r\n"
            << "Content-Type: " << (h.contentType.empty() ? "application/octet-stream" : h.contentType) << "\r\n"
            << "Accept-Ranges: bytes\r\n"
            << "Access-Control-Allow-Origin: *\r\n"
            << "Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n"
            << "Cross-Origin-Resource-Policy: cross-origin\r\n";
        if (!h.contentRange.empty()) hdr << "Content-Range: " << h.contentRange << "\r\n";
        if (!h.contentLength.empty()) hdr << "Content-Length: " << h.contentLength << "\r\n";
        hdr << "Connection: close\r\n\r\n";

        std::string hs = hdr.str();
        if (!sendAll(cs, hs.data(), hs.size())) {
            closeHttp(h);
            closesocket(cs);
            return;
        }

        char sbuf[32768];
        DWORD avail = 0;
        while (running_.load() && WinHttpQueryDataAvailable(h.hReq, &avail) && avail > 0) {
            DWORD toRead = (std::min)(avail, static_cast<DWORD>(sizeof(sbuf)));
            DWORD rd = 0;
            if (!WinHttpReadData(h.hReq, sbuf, toRead, &rd) || rd == 0) break;
            if (!sendAll(cs, sbuf, rd)) break;
        }
        closeHttp(h);
        closesocket(cs);
    }

    std::string getCachedHlsJs() {
        std::lock_guard<std::mutex> lk(hlsMtx_);
        if (!hlsJsCache_.empty()) return hlsJsCache_;
        static const char* kCdns[] = {
            "https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js",
            "https://unpkg.com/hls.js@1/dist/hls.min.js",
            "https://cdnjs.cloudflare.com/ajax/libs/hls.js/1.5.13/hls.min.js"
        };
        for (const char* u : kCdns) {
            std::string fU, ct, body;
            if (fetchBoundedHttp(u, "", "", fU, ct, body, 1572864) && body.size() > 50000) {
                hlsJsCache_ = std::move(body);
                return hlsJsCache_;
            }
        }
        return {};
    }

    std::mutex mtx_;
    std::mutex hlsMtx_;
    std::mutex sessMtx_;
    std::map<std::string, ProxySession> sessions_;
    uint64_t sessSeq_ = 0;
    std::string hlsJsCache_;
    std::atomic<bool> running_{false};
    std::atomic<int> port_{0};
    std::atomic<uintptr_t> listenSock_{static_cast<uintptr_t>(INVALID_SOCKET)};
    std::thread acceptThread_;
};

} // namespace tc
