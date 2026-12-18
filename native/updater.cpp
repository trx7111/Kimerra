#include "updater.h"
#include "json_util.h"
#ifdef YT_PORTABLE
#include "portable_format.h"
#endif
#include <winhttp.h>
#include <shellapi.h>
#include <bcrypt.h>
#include <algorithm>
#include <cstdio>
#include <cstring>
#include <vector>

#pragma comment(lib, "version.lib")

namespace tc {

namespace {

int parseSemverParts(const std::string& v, int parts[3], bool* outPre = nullptr) {
    parts[0] = parts[1] = parts[2] = 0;
    if (outPre) *outPre = false;
    std::string s = v;
    if (!s.empty() && (s[0] == 'v' || s[0] == 'V')) s = s.substr(1);
    int idx = 0;
    size_t i = 0;
    while (i < s.size() && idx < 3) {
        if (s[i] >= '0' && s[i] <= '9') {
            int val = 0;
            while (i < s.size() && s[i] >= '0' && s[i] <= '9') {
                val = val * 10 + (s[i] - '0');
                ++i;
            }
            parts[idx++] = val;
        } else {
            if (s[i] == '-') {
                if (outPre) *outPre = true;
                break;
            }
            if (s[i] == '+') break;
            ++i;
        }
    }
    while (i < s.size()) {
        if (s[i] == '-') {
            if (outPre) *outPre = true;
            break;
        }
        if (s[i] == '+') break;
        ++i;
    }
    return idx;
}

int compareSemver(const std::string& a, const std::string& b) {
    int pa[3]{}, pb[3]{};
    bool aPre = false, bPre = false;
    parseSemverParts(a, pa, &aPre);
    parseSemverParts(b, pb, &bPre);
    for (int i = 0; i < 3; ++i) {
        if (pa[i] != pb[i]) return (pa[i] > pb[i]) ? 1 : -1;
    }
    if (aPre != bPre) return aPre ? -1 : 1;
    return 0;
}

std::string escapeCmdPct(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 8);
    for (char c : s) {
        if (c == '%') out += "%%";
        else out.push_back(c);
    }
    return out;
}

std::string stripLeadingV(const std::string& v) {
    if (!v.empty() && (v[0] == 'v' || v[0] == 'V')) return v.substr(1);
    return v;
}

bool httpGetHttps(const std::wstring& url, std::string& outBody, int& outStatus) {
    outBody.clear();
    outStatus = 0;
    URL_COMPONENTSW uc{};
    uc.dwStructSize = sizeof(uc);
    wchar_t host[256]{};
    wchar_t path[2048]{};
    uc.lpszHostName = host;
    uc.dwHostNameLength = 255;
    uc.lpszUrlPath = path;
    uc.dwUrlPathLength = 2047;
    if (!WinHttpCrackUrl(url.c_str(), static_cast<DWORD>(url.size()), 0, &uc)) return false;

    HINTERNET hSess = WinHttpOpen(L"Kimerra/1.2.1", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, nullptr, nullptr, 0);
    if (!hSess) return false;
    WinHttpSetTimeouts(hSess, 6000, 6000, 10000, 15000);
    DWORD redir = WINHTTP_OPTION_REDIRECT_POLICY_ALWAYS;
    WinHttpSetOption(hSess, WINHTTP_OPTION_REDIRECT_POLICY, &redir, sizeof(redir));

    HINTERNET hConn = WinHttpConnect(hSess, host, uc.nPort, 0);
    bool ok = false;
    if (hConn) {
        DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
        HINTERNET hReq = WinHttpOpenRequest(hConn, L"GET", path, nullptr, nullptr, nullptr, flags);
        if (hReq) {
            const wchar_t* hdrs = L"Accept: application/vnd.github+json\r\nX-GitHub-Api-Version: 2022-11-28\r\n";
            if (WinHttpSendRequest(hReq, hdrs, static_cast<DWORD>(-1L), nullptr, 0, 0, 0) &&
                WinHttpReceiveResponse(hReq, nullptr)) {
                DWORD status = 0, stSz = sizeof(status);
                WinHttpQueryHeaders(hReq, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &status, &stSz, nullptr);
                outStatus = static_cast<int>(status);
                DWORD avail = 0;
                while (WinHttpQueryDataAvailable(hReq, &avail) && avail > 0 && outBody.size() < 4 * 1024 * 1024) {
                    std::vector<char> buf(avail);
                    DWORD read = 0;
                    if (WinHttpReadData(hReq, buf.data(), avail, &read) && read > 0) {
                        outBody.append(buf.data(), read);
                    } else {
                        break;
                    }
                }
                ok = (status >= 200 && status < 300);
            }
            WinHttpCloseHandle(hReq);
        }
        WinHttpCloseHandle(hConn);
    }
    WinHttpCloseHandle(hSess);
    return ok;
}

bool httpGetWebRedirectLocation(const std::wstring& url, std::string& outLocation) {
    outLocation.clear();
    URL_COMPONENTSW uc{};
    uc.dwStructSize = sizeof(uc);
    wchar_t host[256]{};
    wchar_t path[2048]{};
    uc.lpszHostName = host;
    uc.dwHostNameLength = 255;
    uc.lpszUrlPath = path;
    uc.dwUrlPathLength = 2047;
    if (!WinHttpCrackUrl(url.c_str(), static_cast<DWORD>(url.size()), 0, &uc)) return false;

    HINTERNET hSess = WinHttpOpen(L"Kimerra/1.2.1", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, nullptr, nullptr, 0);
    if (!hSess) return false;
    WinHttpSetTimeouts(hSess, 5000, 5000, 6000, 8000);
    DWORD noRedir = WINHTTP_OPTION_REDIRECT_POLICY_NEVER;
    WinHttpSetOption(hSess, WINHTTP_OPTION_REDIRECT_POLICY, &noRedir, sizeof(noRedir));

    HINTERNET hConn = WinHttpConnect(hSess, host, uc.nPort, 0);
    bool ok = false;
    if (hConn) {
        DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
        HINTERNET hReq = WinHttpOpenRequest(hConn, L"HEAD", path, nullptr, nullptr, nullptr, flags);
        if (hReq) {
            if (WinHttpSendRequest(hReq, nullptr, 0, nullptr, 0, 0, 0) &&
                WinHttpReceiveResponse(hReq, nullptr)) {
                DWORD locSz = 0;
                WinHttpQueryHeaders(hReq, WINHTTP_QUERY_LOCATION, nullptr, nullptr, &locSz, nullptr);
                if (GetLastError() == ERROR_INSUFFICIENT_BUFFER && locSz > 0) {
                    std::vector<wchar_t> buf(locSz / sizeof(wchar_t) + 2, 0);
                    if (WinHttpQueryHeaders(hReq, WINHTTP_QUERY_LOCATION, nullptr, buf.data(), &locSz, nullptr)) {
                        outLocation = wideToUtf8(buf.data());
                        ok = !outLocation.empty();
                    }
                }
            }
            WinHttpCloseHandle(hReq);
        }
        WinHttpCloseHandle(hConn);
    }
    WinHttpCloseHandle(hSess);
    return ok;
}

uint64_t extractJsonUint64(const std::string& json, const std::string& key, uint64_t defVal = 0) {
    size_t p = 0;
    if (!findJsonKeyPos(json, key, p)) return defVal;
    char* end = nullptr;
    unsigned long long v = std::strtoull(json.c_str() + p, &end, 10);
    if (end == json.c_str() + p) return defVal;
    return static_cast<uint64_t>(v);
}

bool isDirWritable(const std::wstring& dir) {
    std::wstring testFile = dir + L"\\.ytc_write_probe_" + std::to_wstring(GetCurrentProcessId());
    HANDLE h = CreateFileW(testFile.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_HIDDEN | FILE_FLAG_DELETE_ON_CLOSE, nullptr);
    if (h != INVALID_HANDLE_VALUE) {
        CloseHandle(h);
        return true;
    }
    return false;
}

std::string sha256Hex16(const std::string& input) {
    BCRYPT_ALG_HANDLE hAlg = nullptr;
    BCRYPT_HASH_HANDLE hHash = nullptr;
    std::string hex;
    if (BCryptOpenAlgorithmProvider(&hAlg, BCRYPT_SHA256_ALGORITHM, nullptr, 0) == 0) {
        DWORD objLen = 0, dataLen = 0;
        if (BCryptGetProperty(hAlg, BCRYPT_OBJECT_LENGTH, reinterpret_cast<PUCHAR>(&objLen), sizeof(objLen), &dataLen, 0) == 0 && objLen > 0) {
            std::vector<UCHAR> obj(objLen);
            if (BCryptCreateHash(hAlg, &hHash, obj.data(), objLen, nullptr, 0, 0) == 0) {
                BCryptHashData(hHash, reinterpret_cast<PUCHAR>(const_cast<char*>(input.data())), static_cast<ULONG>(input.size()), 0);
                UCHAR digest[32]{};
                if (BCryptFinishHash(hHash, digest, sizeof(digest), 0) == 0) {
                    static const char* kHex = "0123456789abcdef";
                    for (int i = 0; i < 8; ++i) {
                        hex.push_back(kHex[(digest[i] >> 4) & 0xF]);
                        hex.push_back(kHex[digest[i] & 0xF]);
                    }
                }
                BCryptDestroyHash(hHash);
            }
        }
        BCryptCloseAlgorithmProvider(hAlg, 0);
    }
    if (hex.empty()) {
        uint64_t fnv = 14695981039346656037ULL;
        for (unsigned char c : input) {
            fnv ^= c;
            fnv *= 1099511628211ULL;
        }
        char buf[17]{};
        std::snprintf(buf, sizeof(buf), "%016llx", static_cast<unsigned long long>(fnv));
        hex = buf;
    }
    return hex;
}

std::string getAnonInstallHash() {
    std::string rawId;
    HKEY hKey = nullptr;
    if (RegOpenKeyExW(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Cryptography", 0, KEY_READ | KEY_WOW64_64KEY, &hKey) == ERROR_SUCCESS) {
        wchar_t buf[256]{};
        DWORD sz = sizeof(buf), type = 0;
        if (RegQueryValueExW(hKey, L"MachineGuid", nullptr, &type, reinterpret_cast<BYTE*>(buf), &sz) == ERROR_SUCCESS &&
            (type == REG_SZ || type == REG_EXPAND_SZ)) {
            rawId = wideToUtf8(buf);
        }
        RegCloseKey(hKey);
    }
    if (rawId.empty()) {
        wchar_t comp[MAX_COMPUTERNAME_LENGTH + 1]{};
        DWORD cSz = MAX_COMPUTERNAME_LENGTH + 1;
        GetComputerNameW(comp, &cSz);
        DWORD serial = 0;
        GetVolumeInformationW(L"C:\\", nullptr, 0, &serial, nullptr, nullptr, nullptr, 0);
        rawId = wideToUtf8(comp) + ":" + std::to_string(serial);
    }
    return sha256Hex16("kimerra-v1-anon:" + rawId);
}

int64_t extractJsonInt64Loose(const std::string& json, const std::string& key, int64_t defVal = -1) {
    size_t p = 0;
    if (!findJsonKeyPos(json, key, p)) return defVal;
    if (p < json.size() && json[p] == '"') ++p;
    char* end = nullptr;
    long long v = std::strtoll(json.c_str() + p, &end, 10);
    if (end == json.c_str() + p) return defVal;
    return static_cast<int64_t>(v);
}

bool isAllowedDownloadUrl(const std::string& url) {
    const std::string prefix1 = std::string("https://github.com/") + YT_GITHUB_REPO + "/";
    if (url.rfind(prefix1, 0) == 0) return true;
    if (url.rfind("https://objects.githubusercontent.com/", 0) == 0) return true;
    if (url.rfind("https://release-assets.githubusercontent.com/", 0) == 0) return true;
    return false;
}

} // namespace

UpdaterManager::~UpdaterManager() {
    if (worker_.joinable()) worker_.detach();
    if (tmWorker_.joinable()) tmWorker_.detach();
}

std::string UpdaterManager::checkLatestJson() {
    std::wstring apiUrl = L"https://api.github.com/repos/" + utf8ToWide(YT_GITHUB_REPO) + L"/releases/latest";
    std::string body;
    int status = 0;
    bool ok = httpGetHttps(apiUrl, body, status);
    if (!ok || body.empty()) {
        // Fallback: rate-limit-free GitHub web redirect (/releases/latest -> /releases/tag/vX.Y.Z)
        std::wstring webLatestUrl = L"https://github.com/" + utf8ToWide(YT_GITHUB_REPO) + L"/releases/latest";
        std::string loc;
        if (httpGetWebRedirectLocation(webLatestUrl, loc)) {
            size_t tagPos = loc.find("/releases/tag/");
            if (tagPos != std::string::npos) {
                std::string tag = loc.substr(tagPos + 14);
                size_t q = tag.find_first_of("?#/\r\n");
                if (q != std::string::npos) tag = tag.substr(0, q);
                std::string latestVer = stripLeadingV(tag);
                std::string dlUrl = std::string("https://github.com/") + YT_GITHUB_REPO + "/releases/download/" + tag + "/" + YT_ASSET_NAME;
                std::string relUrl = std::string("https://github.com/") + YT_GITHUB_REPO + "/releases/tag/" + tag;
                bool hasUpdate = (!latestVer.empty() && compareSemver(latestVer, YT_APP_VERSION) > 0);
                return std::string("{\"ok\":true,\"currentVersion\":") + jsonEscape(YT_APP_VERSION) +
                       ",\"latestVersion\":" + jsonEscape(latestVer) +
                       ",\"tagName\":" + jsonEscape(tag) +
                       ",\"hasUpdate\":" + (hasUpdate ? "true" : "false") +
                       ",\"isPortable\":" + (YT_IS_PORTABLE ? "true" : "false") +
                       ",\"assetName\":" + jsonEscape(YT_ASSET_NAME) +
                       ",\"assetSize\":0" +
                       ",\"downloadUrl\":" + jsonEscape(dlUrl) +
                       ",\"releaseUrl\":" + jsonEscape(relUrl) +
                       ",\"publishedAt\":\"\"" +
                       ",\"changelog\":\"\"" +
                       ",\"repo\":" + jsonEscape(YT_GITHUB_REPO) + "}";
            }
        }
        std::string err = (status == 404)
            ? "\u0420\u0435\u043b\u0438\u0437\u044b \u043d\u0430 GitHub \u043f\u043e\u043a\u0430 \u043d\u0435 \u043e\u043f\u0443\u0431\u043b\u0438\u043a\u043e\u0432\u0430\u043d\u044b"
            : ("\u041e\u0448\u0438\u0431\u043a\u0430 \u0437\u0430\u043f\u0440\u043e\u0441\u0430 \u043a GitHub (HTTP " + std::to_string(status) + ")");
        return std::string("{\"ok\":false,\"currentVersion\":") + jsonEscape(YT_APP_VERSION) +
               ",\"latestVersion\":\"\"" +
               ",\"hasUpdate\":false,\"isPortable\":" + (YT_IS_PORTABLE ? "true" : "false") +
               ",\"assetName\":" + jsonEscape(YT_ASSET_NAME) +
               ",\"repo\":" + jsonEscape(YT_GITHUB_REPO) +
               ",\"error\":" + jsonEscape(err) + "}";
    }

    std::string tag = extractJsonString(body, "tag_name");
    std::string latestVer = stripLeadingV(tag);
    std::string changelog = extractJsonString(body, "body");
    std::string releaseUrl = extractJsonString(body, "html_url");
    std::string publishedAt = extractJsonString(body, "published_at");

    // Scan "assets":[ ... ] array for matching asset name (prefer stub for Portable)
    std::string downloadUrl;
    uint64_t assetSize = 0;
    std::string matchedAssetName = YT_ASSET_NAME;
    std::string fbDownloadUrl;
    uint64_t fbAssetSize = 0;
    size_t assetsPos = 0;
    if (findJsonKeyPos(body, "assets", assetsPos) && assetsPos < body.size() && body[assetsPos] == '[') {
        size_t pos = assetsPos + 1;
        int arrDepth = 1;
        while (pos < body.size() && arrDepth > 0) {
            while (pos < body.size()) {
                char c = body[pos];
                if (c == ']') { arrDepth = 0; break; }
                if (c == '{') break;
                ++pos;
            }
            if (arrDepth == 0 || pos >= body.size()) break;
            size_t objStart = pos;
            int objDepth = 0;
            bool inStr = false;
            while (pos < body.size()) {
                char c = body[pos];
                if (c == '"') {
                    int bs = 0;
                    for (size_t k = pos; k > objStart && body[k - 1] == '\\'; --k) ++bs;
                    if ((bs & 1) == 0) inStr = !inStr;
                } else if (!inStr) {
                    if (c == '{') ++objDepth;
                    else if (c == '}') {
                        if (--objDepth == 0) { ++pos; break; }
                    }
                }
                ++pos;
            }
            std::string obj = body.substr(objStart, pos - objStart);
            std::string name = extractJsonString(obj, "name");
            if (_stricmp(name.c_str(), YT_ASSET_NAME) == 0) {
                downloadUrl = extractJsonString(obj, "browser_download_url");
                assetSize = extractJsonUint64(obj, "size", 0);
                matchedAssetName = name;
                break;
            }
            if (_stricmp(name.c_str(), YT_FALLBACK_ASSET_NAME) == 0) {
                fbDownloadUrl = extractJsonString(obj, "browser_download_url");
                fbAssetSize = extractJsonUint64(obj, "size", 0);
            }
        }
    }
    if (downloadUrl.empty() && !fbDownloadUrl.empty()) {
        downloadUrl = fbDownloadUrl;
        assetSize = fbAssetSize;
        matchedAssetName = YT_FALLBACK_ASSET_NAME;
    }

    bool hasUpdate = (!latestVer.empty() && compareSemver(latestVer, YT_APP_VERSION) > 0 && !downloadUrl.empty());
    return std::string("{\"ok\":true,\"currentVersion\":") + jsonEscape(YT_APP_VERSION) +
           ",\"latestVersion\":" + jsonEscape(latestVer) +
           ",\"tagName\":" + jsonEscape(tag) +
           ",\"hasUpdate\":" + (hasUpdate ? "true" : "false") +
           ",\"isPortable\":" + (YT_IS_PORTABLE ? "true" : "false") +
           ",\"assetName\":" + jsonEscape(matchedAssetName) +
           ",\"assetSize\":" + std::to_string(assetSize) +
           ",\"downloadUrl\":" + jsonEscape(downloadUrl) +
           ",\"releaseUrl\":" + jsonEscape(releaseUrl) +
           ",\"publishedAt\":" + jsonEscape(publishedAt) +
           ",\"changelog\":" + jsonEscape(changelog) +
           ",\"repo\":" + jsonEscape(YT_GITHUB_REPO) + "}";
}

std::string UpdaterManager::getProgressJson() {
    std::lock_guard<std::mutex> lk(mtx_);
    return std::string("{\"ok\":true,\"state\":") + jsonEscape(state_) +
           ",\"detail\":" + jsonEscape(detail_) +
           ",\"downloadedBytes\":" + std::to_string(downloadedBytes_) +
           ",\"totalBytes\":" + std::to_string(totalBytes_) +
           ",\"percent\":" + std::to_string(percent_) +
           ",\"error\":" + jsonEscape(errorMsg_) + "}";
}

std::string UpdaterManager::queryUniqueUsersJson(bool alreadyClaimed, const std::string& clientHash, bool forceRefresh) {
    std::lock_guard<std::mutex> lk(statsMtx_);
    if (cachedInstallHash_.empty()) {
        cachedInstallHash_ = getAnonInstallHash();
    }
    const std::string installHash = cachedInstallHash_;
    ULONGLONG now = GetTickCount64();

    if (!forceRefresh && statsClaimedInProc_ && cachedTotalUsers_ >= 0 && (now - statsCacheTick_) < 300000ULL) {
        return std::string("{\"ok\":true,\"totalUsers\":") + std::to_string(cachedTotalUsers_) +
               ",\"installHash\":" + jsonEscape(installHash) + ",\"counted\":true}";
    }

    const std::wstring base = L"https://countapi.mileshilliard.com/api/v1/";
    const std::string totalKey = "kimerra_total_users_v1";
    const std::string userKey = "kimerra_u_" + installHash;

    int64_t totalUsers = -1;
    bool needClaimCheck = !statsClaimedInProc_ && (!alreadyClaimed || clientHash != installHash);

    if (needClaimCheck) {
        std::string uBody;
        int uStatus = 0;
        if (httpGetHttps(base + L"hit/" + utf8ToWide(userKey), uBody, uStatus)) {
            int64_t claimVal = extractJsonInt64Loose(uBody, "value", -1);
            if (claimVal == 1) {
                std::string tBody;
                int tStatus = 0;
                if (httpGetHttps(base + L"hit/" + utf8ToWide(totalKey), tBody, tStatus)) {
                    totalUsers = extractJsonInt64Loose(tBody, "value", -1);
                }
            } else if (claimVal > 1) {
                std::string tBody;
                int tStatus = 0;
                if (httpGetHttps(base + L"get/" + utf8ToWide(totalKey), tBody, tStatus)) {
                    totalUsers = extractJsonInt64Loose(tBody, "value", -1);
                } else if (tStatus == 404) {
                    if (httpGetHttps(base + L"hit/" + utf8ToWide(totalKey), tBody, tStatus)) {
                        totalUsers = extractJsonInt64Loose(tBody, "value", -1);
                    }
                }
            }
            if (totalUsers >= 0) {
                statsClaimedInProc_ = true;
            }
        }
    }

    if (totalUsers < 0) {
        std::string tBody;
        int tStatus = 0;
        if (httpGetHttps(base + L"get/" + utf8ToWide(totalKey), tBody, tStatus)) {
            totalUsers = extractJsonInt64Loose(tBody, "value", -1);
            if (totalUsers >= 0 && alreadyClaimed && clientHash == installHash) {
                statsClaimedInProc_ = true;
            }
        }
    }

    if (totalUsers < 0) {
        if (cachedTotalUsers_ >= 0) {
            return std::string("{\"ok\":true,\"totalUsers\":") + std::to_string(cachedTotalUsers_) +
                   ",\"installHash\":" + jsonEscape(installHash) + ",\"counted\":" + (statsClaimedInProc_ ? "true" : "false") + "}";
        }
        return std::string("{\"ok\":false,\"totalUsers\":0,\"installHash\":") + jsonEscape(installHash) +
               ",\"counted\":false,\"error\":\"counter_unreachable\"}";
    }

    cachedTotalUsers_ = totalUsers;
    statsCacheTick_ = now;
    return std::string("{\"ok\":true,\"totalUsers\":") + std::to_string(totalUsers) +
           ",\"installHash\":" + jsonEscape(installHash) +
           ",\"counted\":" + ((statsClaimedInProc_ || (alreadyClaimed && clientHash == installHash)) ? "true" : "false") + "}";
}

std::string UpdaterManager::startDownloadAndApply(
    const std::string& downloadUrl,
    std::function<void()> requestAppQuit,
    std::function<bool(const std::wstring&, std::function<void(int)>)> preparePortableUpdateFn
) {
    if (!isAllowedDownloadUrl(downloadUrl)) {
        return R"({"ok":false,"error":"Untrusted download URL"})";
    }
    if (busy_.exchange(true)) {
        return R"({"ok":false,"error":"Update already in progress"})";
    }
    {
        std::lock_guard<std::mutex> lk(mtx_);
        state_ = "downloading";
        detail_ = "\u0421\u043a\u0430\u0447\u0438\u0432\u0430\u043d\u0438\u0435 \u043e\u0431\u043d\u043e\u0432\u043b\u0435\u043d\u0438\u044f \u0441 GitHub...";
        downloadedBytes_ = 0;
        totalBytes_ = 0;
        percent_ = 0;
        errorMsg_.clear();
    }
    if (worker_.joinable()) worker_.join();

    worker_ = std::thread([this, downloadUrl, requestAppQuit, preparePortableUpdateFn]() {
        auto fail = [&](const std::string& msg) {
            std::lock_guard<std::mutex> lk(mtx_);
            state_ = "error";
            errorMsg_ = msg;
            busy_.store(false);
        };

        wchar_t tempDir[MAX_PATH]{};
        GetTempPathW(MAX_PATH, tempDir);
        DWORD pid = GetCurrentProcessId();
        std::wstring tempExe = std::wstring(tempDir) + L"ytc_upd_" + std::to_wstring(pid) + L".exe";

        auto parseContentRangeTotal = [](const std::wstring& cr, uint64_t& outTotal) -> bool {
            size_t slash = cr.rfind(L'/');
            if (slash == std::wstring::npos || slash + 1 >= cr.size()) return false;
            wchar_t* end = nullptr;
            unsigned long long v = std::wcstoull(cr.c_str() + slash + 1, &end, 10);
            if (!end || end == cr.c_str() + slash + 1 || v == 0) return false;
            outTotal = static_cast<uint64_t>(v);
            return true;
        };

        auto httpGetRangeBytes = [&](const std::string& targetUrl, uint64_t startByte, uint64_t endByte, std::vector<uint8_t>& outBytes, uint64_t& outTotalLen, DWORD& outStatus) -> bool {
            outBytes.clear();
            outTotalLen = 0;
            outStatus = 0;
            std::wstring wurl = utf8ToWide(targetUrl);
            URL_COMPONENTSW uc{};
            uc.dwStructSize = sizeof(uc);
            wchar_t host[256]{};
            wchar_t path[2048]{};
            uc.lpszHostName = host;
            uc.dwHostNameLength = 255;
            uc.lpszUrlPath = path;
            uc.dwUrlPathLength = 2047;
            if (!WinHttpCrackUrl(wurl.c_str(), static_cast<DWORD>(wurl.size()), 0, &uc)) return false;
            HINTERNET hSess = WinHttpOpen(L"Kimerra/1.2.1", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, nullptr, nullptr, 0);
            if (!hSess) return false;
            WinHttpSetTimeouts(hSess, 8000, 10000, 15000, 30000);
            DWORD redir = WINHTTP_OPTION_REDIRECT_POLICY_ALWAYS;
            WinHttpSetOption(hSess, WINHTTP_OPTION_REDIRECT_POLICY, &redir, sizeof(redir));

            bool ok = false;
            HINTERNET hConn = WinHttpConnect(hSess, host, uc.nPort, 0);
            if (hConn) {
                DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
                HINTERNET hReq = WinHttpOpenRequest(hConn, L"GET", path, nullptr, nullptr, nullptr, flags);
                if (hReq) {
                    std::wstring rngHdr = L"Range: bytes=" + std::to_wstring(startByte) + L"-" + std::to_wstring(endByte) + L"\r\n";
                    if (WinHttpSendRequest(hReq, rngHdr.c_str(), static_cast<DWORD>(rngHdr.size()), nullptr, 0, 0, 0) &&
                        WinHttpReceiveResponse(hReq, nullptr)) {
                        DWORD status = 0, stSz = sizeof(status);
                        WinHttpQueryHeaders(hReq, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &status, &stSz, nullptr);
                        outStatus = status;
                        wchar_t crBuf[256]{};
                        DWORD crSz = sizeof(crBuf);
                        if (WinHttpQueryHeaders(hReq, WINHTTP_QUERY_CUSTOM, const_cast<wchar_t*>(L"Content-Range"), crBuf, &crSz, nullptr)) {
                            parseContentRangeTotal(crBuf, outTotalLen);
                        }
                        if (status == 206) {
                            DWORD avail = 0;
                            while (WinHttpQueryDataAvailable(hReq, &avail) && avail > 0 && outBytes.size() < 4 * 1024 * 1024) {
                                std::vector<uint8_t> buf(avail);
                                DWORD read = 0;
                                if (WinHttpReadData(hReq, buf.data(), avail, &read) && read > 0) {
                                    outBytes.insert(outBytes.end(), buf.begin(), buf.begin() + read);
                                } else break;
                            }
                            ok = !outBytes.empty();
                        }
                    }
                    WinHttpCloseHandle(hReq);
                }
                WinHttpCloseHandle(hConn);
            }
            WinHttpCloseHandle(hSess);
            return ok;
        };

        auto tryDownloadUrl = [&](const std::string& targetUrl, DWORD& outStatus, bool useRange = false, uint64_t rangeEndInclusive = 0) -> bool {
            outStatus = 0;
            std::wstring wurl = utf8ToWide(targetUrl);
            URL_COMPONENTSW uc{};
            uc.dwStructSize = sizeof(uc);
            wchar_t host[256]{};
            wchar_t path[2048]{};
            uc.lpszHostName = host;
            uc.dwHostNameLength = 255;
            uc.lpszUrlPath = path;
            uc.dwUrlPathLength = 2047;
            if (!WinHttpCrackUrl(wurl.c_str(), static_cast<DWORD>(wurl.size()), 0, &uc)) {
                return false;
            }
            HINTERNET hSess = WinHttpOpen(L"Kimerra/1.2.1", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, nullptr, nullptr, 0);
            if (!hSess) return false;
            WinHttpSetTimeouts(hSess, 8000, 10000, 15000, 60000);
            DWORD redir = WINHTTP_OPTION_REDIRECT_POLICY_ALWAYS;
            WinHttpSetOption(hSess, WINHTTP_OPTION_REDIRECT_POLICY, &redir, sizeof(redir));

            bool ok = false;
            uint64_t totalDownloaded = 0;
            HINTERNET hConn = WinHttpConnect(hSess, host, uc.nPort, 0);
            if (hConn) {
                DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
                HINTERNET hReq = WinHttpOpenRequest(hConn, L"GET", path, nullptr, nullptr, nullptr, flags);
                if (hReq) {
                    std::wstring hdrs;
                    if (useRange) {
                        hdrs = L"Range: bytes=0-" + std::to_wstring(rangeEndInclusive) + L"\r\n";
                    }
                    if (WinHttpSendRequest(hReq, hdrs.empty() ? nullptr : hdrs.c_str(),
                                           hdrs.empty() ? 0 : static_cast<DWORD>(hdrs.size()), nullptr, 0, 0, 0) &&
                        WinHttpReceiveResponse(hReq, nullptr)) {
                        DWORD status = 0, stSz = sizeof(status);
                        WinHttpQueryHeaders(hReq, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &status, &stSz, nullptr);
                        outStatus = status;
                        uint64_t contentLen = 0;
                        wchar_t clBuf[64]{};
                        DWORD clSz = sizeof(clBuf);
                        if (WinHttpQueryHeaders(hReq, WINHTTP_QUERY_CONTENT_LENGTH, nullptr, clBuf, &clSz, nullptr)) {
                            contentLen = _wcstoui64(clBuf, nullptr, 10);
                        }
                        {
                            std::lock_guard<std::mutex> lk(mtx_);
                            totalBytes_ = useRange ? (rangeEndInclusive + 1) : contentLen;
                        }
                        bool statusOk = useRange ? (status == 206) : (status >= 200 && status < 300);
                        if (statusOk) {
                            HANDLE hFile = CreateFileW(tempExe.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
                            if (hFile != INVALID_HANDLE_VALUE) {
                                std::vector<char> buf(65536);
                                bool ioErr = false;
                                while (true) {
                                    DWORD avail = 0;
                                    if (!WinHttpQueryDataAvailable(hReq, &avail)) { ioErr = true; break; }
                                    if (avail == 0) break;
                                    if (avail > buf.size()) avail = static_cast<DWORD>(buf.size());
                                    DWORD read = 0;
                                    if (!WinHttpReadData(hReq, buf.data(), avail, &read)) { ioErr = true; break; }
                                    if (read == 0) break;
                                    DWORD wr = 0;
                                    if (!WriteFile(hFile, buf.data(), read, &wr, nullptr) || wr != read) { ioErr = true; break; }
                                    totalDownloaded += wr;
                                    std::lock_guard<std::mutex> lk(mtx_);
                                    downloadedBytes_ = totalDownloaded;
                                    const uint64_t dlCap = preparePortableUpdateFn ? 72 : 95;
                                    if (totalBytes_ > 0) {
                                        percent_ = static_cast<int>((std::min<uint64_t>)(dlCap, (downloadedBytes_ * dlCap) / totalBytes_));
                                    } else {
                                        // Smooth asymptotic estimate if Content-Length was omitted
                                        uint64_t est = (downloadedBytes_ * dlCap) / (downloadedBytes_ + 2 * 1024 * 1024);
                                        percent_ = static_cast<int>((std::min<uint64_t>)(dlCap - 1, est));
                                    }
                                }
                                CloseHandle(hFile);
                                ok = !ioErr && totalDownloaded > 200 * 1024 &&
                                     (contentLen == 0 || totalDownloaded == contentLen) &&
                                     (!useRange || totalDownloaded == rangeEndInclusive + 1);
                            }
                        }
                    }
                    WinHttpCloseHandle(hReq);
                }
                WinHttpCloseHandle(hConn);
            }
            WinHttpCloseHandle(hSess);
            return ok;
        };

        DWORD dlStatus = 0;
        bool dlOk = false;
#ifdef YT_PORTABLE
        // Stream only the lightweight PE stub (~1.4 MB) directly out of KimerraPortable.exe via HTTP Range
        {
            std::vector<uint8_t> headProbe, tailBytes;
            uint64_t totalRemoteLen = 0;
            if (httpGetRangeBytes(downloadUrl, 0, 63, headProbe, totalRemoteLen, dlStatus) &&
                totalRemoteLen > sizeof(prt::PortableFooter) + 200 * 1024) {
                uint64_t footerStart = totalRemoteLen - sizeof(prt::PortableFooter);
                uint64_t unusedTotal = 0;
                if (httpGetRangeBytes(downloadUrl, footerStart, totalRemoteLen - 1, tailBytes, unusedTotal, dlStatus) &&
                    tailBytes.size() == sizeof(prt::PortableFooter)) {
                    prt::PortableFooter rf{};
                    std::memcpy(&rf, tailBytes.data(), sizeof(rf));
                    if (std::memcmp(rf.magic, prt::PORTABLE_FOOTER_MAGIC, 8) == 0 &&
                        rf.runtimeOffset >= 200ULL * 1024 &&
                        rf.runtimeOffset <= 25ULL * 1024 * 1024 &&
                        rf.runtimeOffset < totalRemoteLen) {
                        dlOk = tryDownloadUrl(downloadUrl, dlStatus, true, rf.runtimeOffset - 1);
                    }
                }
            }
        }
#endif
        if (!dlOk) {
            dlOk = tryDownloadUrl(downloadUrl, dlStatus, false, 0);
        }

        if (!dlOk) {
            DeleteFileW(tempExe.c_str());
            return fail("\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0441\u043a\u0430\u0447\u0430\u0442\u044c \u0444\u0430\u0439\u043b \u043e\u0431\u043d\u043e\u0432\u043b\u0435\u043d\u0438\u044f");
        }

        // Verify MZ header
        {
            HANDLE hChk = CreateFileW(tempExe.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
            char mz[2]{};
            DWORD r = 0;
            bool validPe = (hChk != INVALID_HANDLE_VALUE && ReadFile(hChk, mz, 2, &r, nullptr) && r == 2 && mz[0] == 'M' && mz[1] == 'Z');
            if (hChk != INVALID_HANDLE_VALUE) CloseHandle(hChk);
            if (!validPe) {
                DeleteFileW(tempExe.c_str());
                return fail("\u0421\u043a\u0430\u0447\u0430\u043d\u043d\u044b\u0439 \u0444\u0430\u0439\u043b \u043f\u043e\u0432\u0440\u0435\u0436\u0434\u0451\u043d");
            }
        }

        if (preparePortableUpdateFn) {
            {
                std::lock_guard<std::mutex> lk(mtx_);
                state_ = "preparing";
                detail_ = "\u041f\u0435\u0440\u0435\u043d\u043e\u0441 \u043f\u0440\u043e\u0444\u0438\u043b\u044f \u0438 \u0432\u0441\u0442\u0440\u043e\u0435\u043d\u043d\u043e\u0433\u043e \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442\u0430...";
                percent_ = 72;
            }
            bool prepOk = preparePortableUpdateFn(tempExe, [this](int subPct) {
                std::lock_guard<std::mutex> lk(mtx_);
                int clamped = (std::max)(0, (std::min)(100, subPct));
                percent_ = 72 + (clamped * 26) / 100;
            });
            if (!prepOk) {
                DeleteFileW(tempExe.c_str());
                return fail("\u041e\u0448\u0438\u0431\u043a\u0430 \u043f\u0435\u0440\u0435\u043d\u043e\u0441\u0430 \u043f\u0440\u043e\u0444\u0438\u043b\u044f \u0438 runtime");
            }
        }

        {
            std::lock_guard<std::mutex> lk(mtx_);
            state_ = "applying";
            detail_ = "\u041f\u0440\u0438\u043c\u0435\u043d\u0435\u043d\u0438\u0435 \u043e\u0431\u043d\u043e\u0432\u043b\u0435\u043d\u0438\u044f \u0438 \u043f\u0435\u0440\u0435\u0437\u0430\u043f\u0443\u0441\u043a...";
            percent_ = 100;
        }

        wchar_t selfPath[MAX_PATH]{};
        GetModuleFileNameW(nullptr, selfPath, MAX_PATH);
        std::wstring selfStr(selfPath);
        std::wstring selfDir = selfStr.substr(0, selfStr.find_last_of(L"\\/"));
        bool writableSelfDir = isDirWritable(selfDir);

        std::wstring cmdPath = std::wstring(tempDir) + L"ytc_apply_upd_" + std::to_wstring(pid) + L".cmd";
        {
            std::string sTemp = escapeCmdPct(wideToUtf8(tempExe));
            std::string sSelf = escapeCmdPct(wideToUtf8(selfStr));
            std::string launchLine = writableSelfDir
                ? ("start \"\" \"" + sSelf + "\"\r\n")
                : ("explorer.exe \"" + sSelf + "\"\r\n");
            std::string script =
                "@echo off\r\n"
                "chcp 65001 >nul\r\n"
                "setlocal\r\n"
                "for /L %%i in (1,1,90) do (\r\n"
                "  tasklist /FI \"PID eq " + std::to_string(pid) + "\" 2>nul | find \"" + std::to_string(pid) + "\" >nul\r\n"
                "  if errorlevel 1 goto :doreplace\r\n"
                "  ping -n 2 127.0.0.1 >nul\r\n"
                ")\r\n"
                ":doreplace\r\n"
                "for /L %%i in (1,1,40) do (\r\n"
                "  copy /Y \"" + sTemp + "\" \"" + sSelf + "\" >nul 2>&1\r\n"
                "  if not errorlevel 1 goto :launched\r\n"
                "  move /Y \"" + sTemp + "\" \"" + sSelf + "\" >nul 2>&1\r\n"
                "  if not errorlevel 1 goto :launched_moved\r\n"
                "  ping -n 2 127.0.0.1 >nul\r\n"
                ")\r\n"
                "goto :cleanup\r\n"
                ":launched\r\n"
                "del /f /q \"" + sTemp + "\" >nul 2>&1\r\n"
                ":launched_moved\r\n" +
                launchLine +
                ":cleanup\r\n"
                "del /f /q \"%~f0\" >nul 2>&1\r\n";
            HANDLE hf = CreateFileW(cmdPath.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
            if (hf != INVALID_HANDLE_VALUE) {
                DWORD wr = 0;
                WriteFile(hf, script.data(), static_cast<DWORD>(script.size()), &wr, nullptr);
                CloseHandle(hf);
            }
        }

        bool launched = false;
        if (writableSelfDir) {
            STARTUPINFOW si{};
            si.cb = sizeof(si);
            si.dwFlags = STARTF_USESHOWWINDOW;
            si.wShowWindow = SW_HIDE;
            PROCESS_INFORMATION pi{};
            std::wstring cl = L"cmd.exe /c \"" + cmdPath + L"\"";
            if (CreateProcessW(nullptr, cl.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr, tempDir, &si, &pi)) {
                CloseHandle(pi.hThread);
                CloseHandle(pi.hProcess);
                launched = true;
            }
        } else {
            std::wstring params = L"/c \"" + cmdPath + L"\"";
            SHELLEXECUTEINFOW sei{};
            sei.cbSize = sizeof(sei);
            sei.lpVerb = L"runas";
            sei.lpFile = L"cmd.exe";
            sei.lpParameters = params.c_str();
            sei.lpDirectory = tempDir;
            sei.nShow = SW_HIDE;
            if (ShellExecuteExW(&sei)) {
                if (sei.hProcess) CloseHandle(sei.hProcess);
                launched = true;
            }
        }

        if (!launched) {
            DeleteFileW(cmdPath.c_str());
            DeleteFileW(tempExe.c_str());
            return fail("\u041e\u0442\u043c\u0435\u043d\u0435\u043d\u043e \u0438\u043b\u0438 \u043d\u0435\u0442 \u043f\u0440\u0430\u0432 \u0434\u043b\u044f \u0437\u0430\u043f\u0438\u0441\u0438");
        }

        if (requestAppQuit) requestAppQuit();
    });

    return R"({"ok":true})";
}

namespace {

void parseVer4Upd(const std::string& v, int out[4]) {
    out[0] = out[1] = out[2] = out[3] = 0;
    int idx = 0;
    size_t i = 0;
    while (i < v.size() && idx < 4) {
        if (v[i] >= '0' && v[i] <= '9') {
            int val = 0;
            while (i < v.size() && v[i] >= '0' && v[i] <= '9') { val = val * 10 + (v[i] - '0'); ++i; }
            out[idx++] = val;
        } else { ++i; }
    }
}

int compareVer4Upd(const std::string& a, const std::string& b) {
    int pa[4]{}, pb[4]{};
    parseVer4Upd(a, pa);
    parseVer4Upd(b, pb);
    for (int i = 0; i < 4; ++i) {
        if (pa[i] != pb[i]) return (pa[i] > pb[i]) ? 1 : -1;
    }
    return 0;
}

bool isTrustedYandexMsiUrl(const std::string& url) {
    return url.rfind("https://disk.cdn.yandex.net/", 0) == 0 ||
           url.rfind("https://downloader.disk.yandex.", 0) == 0 ||
           url.rfind("https://cloud-api.yandex.net/", 0) == 0;
}

std::string readPeFileVersionStr(const std::wstring& exePath) {
    if (exePath.empty()) return "";
    DWORD dummy = 0;
    DWORD sz = GetFileVersionInfoSizeW(exePath.c_str(), &dummy);
    if (sz == 0) return "";
    std::vector<uint8_t> data(sz);
    if (!GetFileVersionInfoW(exePath.c_str(), 0, sz, data.data())) return "";
    VS_FIXEDFILEINFO* ffi = nullptr;
    UINT ffiLen = 0;
    if (!VerQueryValueW(data.data(), L"\\", reinterpret_cast<void**>(&ffi), &ffiLen) || !ffi) return "";
    char buf[64]{};
    std::snprintf(buf, sizeof(buf), "%u.%u.%u.%u",
                  HIWORD(ffi->dwFileVersionMS), LOWORD(ffi->dwFileVersionMS),
                  HIWORD(ffi->dwFileVersionLS), LOWORD(ffi->dwFileVersionLS));
    return buf;
}

std::string computeFileSha256Hex(const std::wstring& path) {
    HANDLE hf = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf == INVALID_HANDLE_VALUE) return {};
    BCRYPT_ALG_HANDLE hAlg = nullptr;
    BCRYPT_HASH_HANDLE hHash = nullptr;
    std::string hex;
    if (BCryptOpenAlgorithmProvider(&hAlg, BCRYPT_SHA256_ALGORITHM, nullptr, 0) == 0) {
        DWORD objLen = 0, dl = 0;
        if (BCryptGetProperty(hAlg, BCRYPT_OBJECT_LENGTH, reinterpret_cast<PUCHAR>(&objLen), sizeof(objLen), &dl, 0) == 0 && objLen > 0) {
            std::vector<UCHAR> obj(objLen);
            if (BCryptCreateHash(hAlg, &hHash, obj.data(), objLen, nullptr, 0, 0) == 0) {
                std::vector<UCHAR> buf(256 * 1024);
                DWORD rd = 0;
                bool ioOk = true;
                while (ReadFile(hf, buf.data(), static_cast<DWORD>(buf.size()), &rd, nullptr)) {
                    if (rd == 0) break;
                    if (BCryptHashData(hHash, buf.data(), rd, 0) != 0) { ioOk = false; break; }
                }
                UCHAR digest[32]{};
                if (ioOk && BCryptFinishHash(hHash, digest, sizeof(digest), 0) == 0) {
                    static const char* kHex = "0123456789abcdef";
                    for (int i = 0; i < 32; ++i) {
                        hex.push_back(kHex[(digest[i] >> 4) & 0xF]);
                        hex.push_back(kHex[digest[i] & 0xF]);
                    }
                }
                BCryptDestroyHash(hHash);
            }
        }
        BCryptCloseAlgorithmProvider(hAlg, 0);
    }
    CloseHandle(hf);
    return hex;
}

} // namespace

std::string g_lastTmCurVer;

std::string UpdaterManager::checkTelemostPatchUpdateJson(const std::wstring& telemostExePath) {
    std::string curVer = readPeFileVersionStr(telemostExePath);
    if (!curVer.empty()) {
        std::lock_guard<std::mutex> lk(tmMtx_);
        g_lastTmCurVer = curVer;
    }
    std::wstring ua = L"YandexTelemost/" + utf8ToWide(curVer.empty() ? "3.9.3.10846" : curVer);
    HINTERNET hSess = WinHttpOpen(ua.c_str(), WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, nullptr, nullptr, 0);
    if (!hSess) {
        return std::string("{\"ok\":false,\"isPortable\":false,\"currentVersion\":") + jsonEscape(curVer) + ",\"error\":\"winhttp_init_failed\"}";
    }
    WinHttpSetTimeouts(hSess, 6000, 6000, 10000, 15000);
    DWORD redir = WINHTTP_OPTION_REDIRECT_POLICY_ALWAYS;
    WinHttpSetOption(hSess, WINHTTP_OPTION_REDIRECT_POLICY, &redir, sizeof(redir));

    std::string body;
    int httpSt = 0;
    HINTERNET hConn = WinHttpConnect(hSess, L"cloud-api.yandex.net", INTERNET_DEFAULT_HTTPS_PORT, 0);
    if (hConn) {
        HINTERNET hReq = WinHttpOpenRequest(hConn, L"GET", L"/v1/telemost/clients/v3-win64/installer?channel=stable",
                                            nullptr, nullptr, nullptr, WINHTTP_FLAG_SECURE);
        if (hReq) {
            if (WinHttpSendRequest(hReq, nullptr, 0, nullptr, 0, 0, 0) && WinHttpReceiveResponse(hReq, nullptr)) {
                DWORD st = 0, stSz = sizeof(st);
                WinHttpQueryHeaders(hReq, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &st, &stSz, nullptr);
                httpSt = static_cast<int>(st);
                DWORD avail = 0;
                while (WinHttpQueryDataAvailable(hReq, &avail) && avail > 0 && body.size() < 256 * 1024) {
                    std::vector<char> buf(avail);
                    DWORD rd = 0;
                    if (WinHttpReadData(hReq, buf.data(), avail, &rd) && rd > 0) body.append(buf.data(), rd);
                    else break;
                }
            }
            WinHttpCloseHandle(hReq);
        }
        WinHttpCloseHandle(hConn);
    }
    WinHttpCloseHandle(hSess);

    if (httpSt != 200 || body.empty()) {
        return std::string("{\"ok\":false,\"isPortable\":false,\"currentVersion\":") + jsonEscape(curVer) +
               ",\"error\":\"yandex_api_http_" + std::to_string(httpSt) + "\"}";
    }
    std::string dlUrl = extractJsonString(body, "file");
    std::string latestVer = extractJsonString(body, "version");
    std::string sha256 = extractJsonString(body, "sha256");
    uint64_t sizeBytes = extractJsonUint64(body, "size", 0);
    bool hasUpd = !latestVer.empty() && !dlUrl.empty() && isTrustedYandexMsiUrl(dlUrl) &&
                  (curVer.empty() || compareVer4Upd(latestVer, curVer) > 0);
    return std::string("{\"ok\":true,\"isPortable\":false,\"currentVersion\":") + jsonEscape(curVer) +
           ",\"latestVersion\":" + jsonEscape(latestVer) +
           ",\"hasUpdate\":" + (hasUpd ? "true" : "false") +
           ",\"downloadUrl\":" + jsonEscape(dlUrl) +
           ",\"sha256\":" + jsonEscape(sha256) +
           ",\"size\":" + std::to_string(sizeBytes) + "}";
}

std::string UpdaterManager::getTelemostPatchProgressJson() {
    std::lock_guard<std::mutex> lk(tmMtx_);
    return std::string("{\"ok\":true,\"state\":") + jsonEscape(tmState_) +
           ",\"detail\":" + jsonEscape(tmDetail_) +
           ",\"percent\":" + std::to_string(tmPercent_) +
           ",\"downloadedBytes\":" + std::to_string(tmDownloadedBytes_) +
           ",\"totalBytes\":" + std::to_string(tmTotalBytes_) +
           ",\"error\":" + jsonEscape(tmErrorMsg_) + "}";
}

std::string UpdaterManager::startTelemostPatchUpdate(
    const std::string& downloadUrl,
    const std::string& expectedSha256,
    std::function<void()> requestAppQuit
) {
    if (!isTrustedYandexMsiUrl(downloadUrl)) {
        return R"({"ok":false,"error":"Untrusted Yandex installer URL"})";
    }
    if (tmBusy_.exchange(true)) {
        return R"({"ok":false,"error":"Telemost update already in progress"})";
    }
    {
        std::lock_guard<std::mutex> lk(tmMtx_);
        tmState_ = "downloading";
        tmDetail_ = "\u0421\u043a\u0430\u0447\u0438\u0432\u0430\u043d\u0438\u0435 \u043e\u0444\u0438\u0446\u0438\u0430\u043b\u044c\u043d\u043e\u0433\u043e \u043f\u0430\u043a\u0435\u0442\u0430 \u042f\u043d\u0434\u0435\u043a\u0441 \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442\u0430...";
        tmErrorMsg_.clear();
        tmPercent_ = 0;
        tmDownloadedBytes_ = 0;
        tmTotalBytes_ = 0;
    }
    if (tmWorker_.joinable()) tmWorker_.join();

    tmWorker_ = std::thread([this, downloadUrl, expectedSha256, requestAppQuit]() {
        wchar_t tempDir[MAX_PATH]{};
        GetTempPathW(MAX_PATH, tempDir);
        DWORD pid = GetCurrentProcessId();
        std::wstring msiPath = std::wstring(tempDir) + L"ytc_tm_setup_" + std::to_wstring(pid) + L".msi";
        auto fail = [&](const std::string& msg) {
            DeleteFileW(msiPath.c_str());
            std::lock_guard<std::mutex> lk(tmMtx_);
            tmState_ = "error";
            tmErrorMsg_ = msg;
            tmBusy_.store(false);
        };

        std::wstring wurl = utf8ToWide(downloadUrl);
        URL_COMPONENTSW uc{};
        uc.dwStructSize = sizeof(uc);
        wchar_t host[256]{}, urlPath[2048]{};
        uc.lpszHostName = host; uc.dwHostNameLength = 255;
        uc.lpszUrlPath = urlPath; uc.dwUrlPathLength = 2047;
        if (!WinHttpCrackUrl(wurl.c_str(), static_cast<DWORD>(wurl.size()), 0, &uc)) {
            return fail("\u041d\u0435\u043a\u043e\u0440\u0440\u0435\u043a\u0442\u043d\u044b\u0439 URL \u0443\u0441\u0442\u0430\u043d\u043e\u0432\u0449\u0438\u043a\u0430");
        }
        std::string curVerUa;
        {
            std::lock_guard<std::mutex> lk(tmMtx_);
            curVerUa = g_lastTmCurVer.empty() ? "3.9.3.10846" : g_lastTmCurVer;
        }
        std::wstring tmUa = L"YandexTelemost/" + utf8ToWide(curVerUa);
        HINTERNET hSess = WinHttpOpen(tmUa.c_str(), WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, nullptr, nullptr, 0);
        if (!hSess) return fail("\u041e\u0448\u0438\u0431\u043a\u0430 WinHTTP");
        WinHttpSetTimeouts(hSess, 8000, 10000, 15000, 60000);
        DWORD redir = WINHTTP_OPTION_REDIRECT_POLICY_ALWAYS;
        WinHttpSetOption(hSess, WINHTTP_OPTION_REDIRECT_POLICY, &redir, sizeof(redir));

        bool dlOk = false;
        HINTERNET hConn = WinHttpConnect(hSess, host, uc.nPort, 0);
        if (hConn) {
            DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
            HINTERNET hReq = WinHttpOpenRequest(hConn, L"GET", urlPath, nullptr, nullptr, nullptr, flags);
            if (hReq) {
                if (WinHttpSendRequest(hReq, nullptr, 0, nullptr, 0, 0, 0) && WinHttpReceiveResponse(hReq, nullptr)) {
                    DWORD st = 0, stSz = sizeof(st);
                    WinHttpQueryHeaders(hReq, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &st, &stSz, nullptr);
                    uint64_t contentLen = 0;
                    wchar_t clBuf[64]{};
                    DWORD clSz = sizeof(clBuf);
                    if (WinHttpQueryHeaders(hReq, WINHTTP_QUERY_CONTENT_LENGTH, nullptr, clBuf, &clSz, nullptr)) {
                        contentLen = _wcstoui64(clBuf, nullptr, 10);
                    }
                    {
                        std::lock_guard<std::mutex> lk(tmMtx_);
                        tmTotalBytes_ = contentLen;
                    }
                    if (st >= 200 && st < 300) {
                        HANDLE hMsi = CreateFileW(msiPath.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
                        if (hMsi != INVALID_HANDLE_VALUE) {
                            std::vector<char> buf(131072);
                            uint64_t got = 0;
                            bool ioErr = false;
                            while (true) {
                                DWORD avail = 0;
                                if (!WinHttpQueryDataAvailable(hReq, &avail)) { ioErr = true; break; }
                                if (avail == 0) break;
                                if (avail > buf.size()) avail = static_cast<DWORD>(buf.size());
                                DWORD rd = 0;
                                if (!WinHttpReadData(hReq, buf.data(), avail, &rd)) { ioErr = true; break; }
                                if (rd == 0) break;
                                DWORD wr = 0;
                                if (!WriteFile(hMsi, buf.data(), rd, &wr, nullptr) || wr != rd) { ioErr = true; break; }
                                got += wr;
                                std::lock_guard<std::mutex> lk(tmMtx_);
                                tmDownloadedBytes_ = got;
                                if (contentLen > 0) tmPercent_ = static_cast<int>((std::min<uint64_t>)(86, (got * 86) / contentLen));
                            }
                            CloseHandle(hMsi);
                            dlOk = !ioErr && got > 20 * 1024 * 1024 && (contentLen == 0 || got == contentLen);
                        }
                    }
                }
                WinHttpCloseHandle(hReq);
            }
            WinHttpCloseHandle(hConn);
        }
        WinHttpCloseHandle(hSess);
        if (!dlOk) return fail("\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0441\u043a\u0430\u0447\u0430\u0442\u044c \u043f\u0430\u043a\u0435\u0442 \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442\u0430");

        if (!expectedSha256.empty()) {
            {
                std::lock_guard<std::mutex> lk(tmMtx_);
                tmState_ = "verifying";
                tmDetail_ = "\u041f\u0440\u043e\u0432\u0435\u0440\u043a\u0430 \u0446\u0435\u043b\u043e\u0441\u0442\u043d\u043e\u0441\u0442\u0438 SHA-256...";
                tmPercent_ = 90;
            }
            std::string actualSha = computeFileSha256Hex(msiPath);
            std::string expLower = expectedSha256;
            for (char& c : expLower) { if (c >= 'A' && c <= 'Z') c = static_cast<char>(c + 32); }
            if (actualSha.empty() || actualSha != expLower) {
                return fail("\u041e\u0448\u0438\u0431\u043a\u0430 \u043f\u0440\u043e\u0432\u0435\u0440\u043a\u0438 SHA-256 \u0441\u043a\u0430\u0447\u0430\u043d\u043d\u043e\u0433\u043e \u043f\u0430\u043a\u0435\u0442\u0430");
            }
        }

        // Launch standard Yandex Telemost MSI update script (waits for Kimerra/Telemost exit, runs official msiexec /i, cleans MSI, relaunches Kimerra)
        wchar_t selfPath[MAX_PATH]{};
        GetModuleFileNameW(nullptr, selfPath, MAX_PATH);
        std::wstring cmdPath = std::wstring(tempDir) + L"ytc_tm_patch_" + std::to_wstring(pid) + L".cmd";
        {
            std::string sMsi = escapeCmdPct(wideToUtf8(msiPath));
            std::string sSelf = escapeCmdPct(wideToUtf8(selfPath));
            std::string script =
                "@echo off\r\n"
                "chcp 65001 >nul\r\n"
                "setlocal\r\n"
                "for /L %%i in (1,1,60) do (\r\n"
                "  tasklist /FI \"PID eq " + std::to_string(pid) + "\" 2>nul | find \"" + std::to_string(pid) + "\" >nul\r\n"
                "  if errorlevel 1 goto :runmsi\r\n"
                "  ping -n 2 127.0.0.1 >nul\r\n"
                ")\r\n"
                ":runmsi\r\n"
                "taskkill /T /F /IM YandexTelemost.exe >nul 2>&1\r\n"
                "msiexec.exe /i \"" + sMsi + "\" /passive /norestart\r\n"
                "set \"EC=%errorlevel%\"\r\n"
                "if \"%EC%\"==\"0\" del /f /q \"" + sMsi + "\" >nul 2>&1\r\n"
                "if \"%EC%\"==\"3010\" del /f /q \"" + sMsi + "\" >nul 2>&1\r\n"
                "explorer.exe \"" + sSelf + "\"\r\n"
                "del /f /q \"%~f0\" >nul 2>&1\r\n";
            HANDLE hf = CreateFileW(cmdPath.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
            if (hf != INVALID_HANDLE_VALUE) {
                DWORD wr = 0;
                WriteFile(hf, script.data(), static_cast<DWORD>(script.size()), &wr, nullptr);
                CloseHandle(hf);
            }
        }

        std::wstring params = L"/c \"" + cmdPath + L"\"";
        SHELLEXECUTEINFOW sei{};
        sei.cbSize = sizeof(sei);
        sei.lpVerb = L"runas";
        sei.lpFile = L"cmd.exe";
        sei.lpParameters = params.c_str();
        sei.lpDirectory = tempDir;
        sei.nShow = SW_HIDE;
        if (!ShellExecuteExW(&sei)) {
            DeleteFileW(cmdPath.c_str());
            return fail("\u041e\u0442\u043c\u0435\u043d\u0435\u043d\u043e \u043f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u0435\u043c \u0438\u043b\u0438 \u043d\u0435\u0442 \u043f\u0440\u0430\u0432 \u0434\u043b\u044f \u043e\u0431\u043d\u043e\u0432\u043b\u0435\u043d\u0438\u044f");
        }
        if (sei.hProcess) CloseHandle(sei.hProcess);

        {
            std::lock_guard<std::mutex> lk(tmMtx_);
            tmState_ = "applying";
            tmDetail_ = "\u0417\u0430\u043f\u0443\u0441\u043a \u0448\u0442\u0430\u0442\u043d\u043e\u0433\u043e \u043e\u0431\u043d\u043e\u0432\u043b\u0435\u043d\u0438\u044f \u042f\u043d\u0434\u0435\u043a\u0441 \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442\u0430...";
            tmPercent_ = 100;
        }
        if (requestAppQuit) requestAppQuit();
    });

    return R"({"ok":true})";
}

} // namespace tc
