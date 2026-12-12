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
#include <mutex>
#include <regex>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

#include "json_util.h"

namespace tc {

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

    static std::string makeProxyUrl(const std::string& proxyBase, const std::string& targetUrl, const std::string& refererUrl, const std::string& uaProfile = "web") {
        if (proxyBase.empty() || targetUrl.empty()) return targetUrl;
        std::string out = proxyBase + "/proxy?u=" + urlEncode(targetUrl);
        if (!refererUrl.empty()) out += "&r=" + urlEncode(refererUrl);
        if (!uaProfile.empty() && uaProfile != "web") out += "&ua=" + urlEncode(uaProfile);
        return out;
    }

    static std::wstring userAgentForProfile(const std::string& uaProfile) {
        if (uaProfile == "vr") {
            return L"com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";
        }
        if (uaProfile == "android") {
            return L"com.google.android.youtube/19.29.37 (Linux; U; Android 14; en_US; Pixel 8 Pro Build/AP2A.240805.005) gzip";
        }
        if (uaProfile == "ios") {
            return L"com.google.ios.youtube/20.03.02 (iPhone16,2; U; CPU iOS 18_2_1 like Mac OS X;)";
        }
        if (uaProfile == "tv") {
            return L"Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version";
        }
        return L"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    }

    static std::string rewriteHlsPlaylist(const std::string& playlist, const std::string& baseUrl, const std::string& refererUrl, const std::string& proxyBase, const std::string& uaProfile = "web") {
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
                        rebuilt += "URI=\"" + makeProxyUrl(proxyBase, absU, refererUrl, uaProfile) + "\"";
                    } else {
                        rebuilt += m.str();
                    }
                    last = static_cast<size_t>(m.position() + m.length());
                }
                rebuilt.append(line, last, line.size() - last);
                oss << rebuilt << "\n";
            } else {
                std::string absU = resolveRelativeUrl(baseUrl, trimmed);
                oss << (absU.empty() ? trimmed : makeProxyUrl(proxyBase, absU, refererUrl, uaProfile)) << "\n";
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
        out += "]}";
        return out;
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
            std::string("{\"context\":{\"client\":{\"clientName\":\"ANDROID_VR\",\"clientVersion\":\"1.60.19\",\"deviceMake\":\"Oculus\",\"deviceModel\":\"Quest 3\",\"osName\":\"Android\",\"osVersion\":\"12L\",\"androidSdkVersion\":32,\"hl\":\"en\",\"gl\":\"US\"}},\"videoId\":") +
            jsonEscape(videoId) + ",\"contentCheckOk\":true,\"racyCheckOk\":true}";
        if (tryClient("vr", vrBody)) return true;

        std::string andBody =
            std::string("{\"context\":{\"client\":{\"clientName\":\"ANDROID\",\"clientVersion\":\"19.29.37\",\"deviceMake\":\"Google\",\"deviceModel\":\"Pixel 8 Pro\",\"osName\":\"Android\",\"osVersion\":\"14\",\"androidSdkVersion\":34,\"hl\":\"en\",\"gl\":\"US\"}},\"videoId\":") +
            jsonEscape(videoId) + ",\"contentCheckOk\":true,\"racyCheckOk\":true}";
        if (tryClient("android", andBody)) return true;

        std::string iosBody =
            std::string("{\"context\":{\"client\":{\"clientName\":\"IOS\",\"clientVersion\":\"20.03.02\",\"deviceMake\":\"Apple\",\"deviceModel\":\"iPhone16,2\",\"osName\":\"iPhone\",\"osVersion\":\"18.2.1.22C161\",\"hl\":\"en\",\"gl\":\"US\"}},\"videoId\":") +
            jsonEscape(videoId) + ",\"contentCheckOk\":true,\"racyCheckOk\":true}";
        if (tryClient("ios", iosBody)) return true;

        std::string tvBody =
            std::string("{\"context\":{\"client\":{\"clientName\":\"TVHTML5_SIMPLY_EMBEDDED_PLAYER\",\"clientVersion\":\"2.0\",\"hl\":\"en\",\"gl\":\"US\"},\"thirdParty\":{\"embedUrl\":\"https://www.youtube.com/\"}},\"videoId\":") +
            jsonEscape(videoId) + ",\"contentCheckOk\":true,\"racyCheckOk\":true}";
        if (tryClient("tv", tvBody)) return true;

        // Fallback via public Piped instance
        std::string fU, pCt, pBody;
        if (fetchBoundedHttp("https://pipedapi.kavin.rocks/streams/" + urlEncode(videoId), "https://piped.video/", "", fU, pCt, pBody, 1048576) && !pBody.empty()) {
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
        std::string body = htmlHint;
        std::string srcUrl = embedOrPageUrl;
        if (body.empty() || (body.find("url720") == std::string::npos && body.find("url480") == std::string::npos && body.find("\"hls\"") == std::string::npos)) {
            std::string fU, ct, b2;
            if (fetchBoundedHttp(srcUrl, "https://vk.com/", "", fU, ct, b2, 2097152) && !b2.empty()) {
                body = b2;
            }
        }
        if (body.empty()) return false;
        std::string un = unescapeHtmlAndJs(body);
        struct VkKey { const char* key; int height; const char* label; };
        const VkKey keys[] = {
            {"\"url1080\"", 1080, "1080p"},
            {"\"url720\"", 720, "720p"},
            {"\"url480\"", 480, "480p"},
            {"\"url360\"", 360, "360p"},
            {"\"url240\"", 240, "240p"}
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
                    if (u.rfind("http", 0) == 0) {
                        MediaQuality mq;
                        mq.label = vk.label;
                        mq.height = vk.height;
                        mq.fps = 30;
                        mq.muxed = true;
                        mq.directUrl = u;
                        mq.playUrl = makeProxyUrl(proxyBase, u, "https://vk.com/", "web");
                        res.qualities.push_back(std::move(mq));
                    }
                }
            }
        }
        if (!res.qualities.empty()) {
            res.kind = "video";
            res.provider = "VK Video";
            res.directUrl = res.qualities.front().directUrl;
            res.playUrl = res.qualities.front().playUrl;
            return true;
        }
        std::smatch hm;
        if (std::regex_search(un, hm, std::regex(R"(["']hls["']\s*:\s*["'](https?://[^"']+\.m3u8[^"']*)["'])", std::regex::icase))) {
            res.kind = "hls";
            res.provider = "VK Video";
            res.directUrl = hm[1].str();
            res.playUrl = makeProxyUrl(proxyBase, res.directUrl, "https://vk.com/", "web");
            return true;
        }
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

        std::string progUrl, hlsUrl, anyUrl;
        bool sawEncryptedOnly = false;
        std::string rfU, rCt, rBody;
        std::string resolveApi = "https://api-v2.soundcloud.com/resolve?url=" + urlEncode(cleanPageUrl) + "&client_id=" + urlEncode(cid);
        if (fetchBoundedHttp(resolveApi, "https://soundcloud.com/", "", rfU, rCt, rBody, 524288) && !rBody.empty()) {
            std::string t = extractJsonString(rBody, "title");
            if (!t.empty()) res.title = t;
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

    std::string resolveMediaUrlJson(const std::string& rawInput, int depth = 0) {
        if (!running_.load()) start();
        std::string url = extractInputUrl(rawInput);
        if (url.empty()) {
            ResolvedMedia bad;
            bad.ok = false;
            bad.error = "invalid_url";
            return toJson(bad);
        }

        std::string pBase = proxyBaseUrl();
        std::string finalUrl = url;
        std::string ct;
        std::string html;

        // Fetch initial headers/body (with bounded cap 1.5MB) to inspect Content-Type, redirects, and HTML tags
        fetchBoundedHttp(url, urlOrigin(url) + "/", "", finalUrl, ct, html, 1572864);
        std::string effUrl = finalUrl.empty() ? url : finalUrl;
        ResolvedMedia r = resolveFromHtml(effUrl, ct, html, pBase);
        r.url = url;
        r.finalUrl = effUrl;

        // Attempt direct-stream extraction so QWebEngineView plays native <video>/<audio> even when cross-origin iframes are restricted
        if (r.kind == "youtube" && !r.id.empty()) {
            extractYouTubeStream(r.id, pBase, r);
        } else if (r.provider == "Rutube" && !r.id.empty()) {
            std::string pKey;
            std::smatch pm;
            if (std::regex_search(effUrl, pm, std::regex(R"([?&]p=([A-Za-z0-9_-]+))"))) pKey = pm[1].str();
            else if (std::regex_search(r.embedUrl, pm, std::regex(R"([?&]p=([A-Za-z0-9_-]+))"))) pKey = pm[1].str();
            extractRutubeStream(r.id, pKey, pBase, r);
        } else if (r.provider == "VK Video") {
            extractVkStream(r.embedUrl.empty() ? effUrl : r.embedUrl, html, pBase, r);
        } else if (r.provider == "Twitch Clip" && !r.id.empty()) {
            extractTwitchStream("clip", r.id, pBase, r);
        } else if (r.provider == "Twitch VOD" && !r.id.empty()) {
            extractTwitchStream("vod", r.id, pBase, r);
        } else if (r.provider == "Twitch" && !r.id.empty()) {
            extractTwitchStream("live", r.id, pBase, r);
        } else if (r.provider == "Vimeo" && !r.id.empty()) {
            extractVimeoStream(r.id, pBase, r);
        } else if (toLowerAscii(effUrl).find("soundcloud.com") != std::string::npos) {
            extractSoundCloudStream(html, effUrl, pBase, r);
        } else if (depth == 0 && r.kind == "iframe" && r.provider == "Page Embed" && !r.embedUrl.empty() && r.embedUrl != effUrl) {
            std::string subF, subCt, subHtml;
            fetchBoundedHttp(r.embedUrl, effUrl, "", subF, subCt, subHtml, 1572864);
            ResolvedMedia sub = resolveFromHtml(subF.empty() ? r.embedUrl : subF, subCt, subHtml, pBase);
            if (sub.kind == "video" || sub.kind == "hls" || sub.kind == "audio") {
                if (sub.title.empty()) sub.title = r.title;
                sub.url = url;
                sub.finalUrl = effUrl;
                return toJson(sub);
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

    static bool openWinHttpGet(const std::string& url, const std::string& referer, const std::string& rangeHdr, HttpOpenResult& out, const std::wstring& ua = L"") {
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
        std::string tLow = toLowerAscii(targetUrl);
        if ((tLow.rfind("http://", 0) != 0 && tLow.rfind("https://", 0) != 0) ||
            route != "/proxy") {
            const char* badResp = "HTTP/1.1 400 Bad Request\r\nAccess-Control-Allow-Origin: *\r\nCross-Origin-Resource-Policy: cross-origin\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
            sendAll(cs, badResp, std::strlen(badResp));
            closesocket(cs);
            return;
        }
        if (refUrl.empty()) refUrl = urlOrigin(targetUrl) + "/";

        // /proxy: HLS playlist rewriting or streaming byte proxy with Range forwarding
        HttpOpenResult h;
        if (!openWinHttpGet(targetUrl, refUrl, rangeHdr, h, userAgentForProfile(uaProf))) {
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
            std::string rewritten = rewriteHlsPlaylist(pl, baseForPl, refUrl, proxyBaseUrl(), uaProf);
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
    std::string hlsJsCache_;
    std::atomic<bool> running_{false};
    std::atomic<int> port_{0};
    std::atomic<uintptr_t> listenSock_{static_cast<uintptr_t>(INVALID_SOCKET)};
    std::thread acceptThread_;
};

} // namespace tc
