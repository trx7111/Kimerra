#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <psapi.h>
#include <algorithm>
#include <cctype>
#include <cwctype>
#include <mutex>
#include <string>
#include <unordered_map>
#include <vector>
#include "json_util.h"

namespace tc {

struct DetectedGame {
    bool active = false;
    std::string id;
    std::string name;
    std::string exe;
};

class GameDetector {
public:
    static std::string toLowerAscii(std::string s) {
        for (char& ch : s) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
        return s;
    }

    static std::string wideToUtf8(const std::wstring& ws) {
        if (ws.empty()) return "";
        int n = WideCharToMultiByte(CP_UTF8, 0, ws.data(), static_cast<int>(ws.size()), nullptr, 0, nullptr, nullptr);
        if (n <= 0) return "";
        std::string out(static_cast<size_t>(n), '\0');
        WideCharToMultiByte(CP_UTF8, 0, ws.data(), static_cast<int>(ws.size()), &out[0], n, nullptr, nullptr);
        return out;
    }

    static std::string sanitizeId(const std::string& s) {
        std::string out;
        out.reserve(s.size());
        for (unsigned char c : s) {
            if (std::isalnum(c)) out.push_back(static_cast<char>(std::tolower(c)));
            else if (!out.empty() && out.back() != '_') out.push_back('_');
        }
        while (!out.empty() && out.back() == '_') out.pop_back();
        return out.empty() ? "game" : out;
    }

    static const std::unordered_map<std::string, std::pair<std::string, std::string>>& curatedMap() {
        static const std::unordered_map<std::string, std::pair<std::string, std::string>> m = {
            {"cs2.exe", {"cs2", "Counter-Strike 2"}},
            {"dota2.exe", {"dota2", "Dota 2"}},
            {"valorant-win64-shipping.exe", {"valorant", "VALORANT"}},
            {"valorant.exe", {"valorant", "VALORANT"}},
            {"league of legends.exe", {"lol", "League of Legends"}},
            {"gta5.exe", {"gtav", "Grand Theft Auto V"}},
            {"gta5_enhanced.exe", {"gtav", "GTA V Enhanced"}},
            {"playgtav.exe", {"gtav", "Grand Theft Auto V"}},
            {"rdr2.exe", {"rdr2", "Red Dead Redemption 2"}},
            {"cyberpunk2077.exe", {"cyberpunk", "Cyberpunk 2077"}},
            {"rustclient.exe", {"rust", "Rust"}},
            {"escapefromtarkov.exe", {"tarkov", "Escape from Tarkov"}},
            {"tslgame.exe", {"pubg", "PUBG: BATTLEGROUNDS"}},
            {"r5apex.exe", {"apex", "Apex Legends"}},
            {"r5apex_dx12.exe", {"apex", "Apex Legends"}},
            {"fortniteclient-win64-shipping.exe", {"fortnite", "Fortnite"}},
            {"worldoftanks.exe", {"wot", "World of Tanks"}},
            {"aces.exe", {"warthunder", "War Thunder"}},
            {"eldenring.exe", {"eldenring", "Elden Ring"}},
            {"bg3.exe", {"bg3", "Baldur's Gate 3"}},
            {"bg3_dx11.exe", {"bg3", "Baldur's Gate 3"}},
            {"helldivers2.exe", {"helldivers2", "Helldivers 2"}},
            {"project8.exe", {"deadlock", "Deadlock"}},
            {"deadlock.exe", {"deadlock", "Deadlock"}},
            {"overwatch.exe", {"overwatch", "Overwatch 2"}},
            {"rainbowsix.exe", {"r6", "Rainbow Six Siege"}},
            {"rainbowsix_vulkan.exe", {"r6", "Rainbow Six Siege"}},
            {"wow.exe", {"wow", "World of Warcraft"}},
            {"wowclassic.exe", {"wow", "WoW Classic"}},
            {"genshinimpact.exe", {"genshin", "Genshin Impact"}},
            {"starrail.exe", {"hsr", "Honkai: Star Rail"}},
            {"zenlesszonezero.exe", {"zzz", "Zenless Zone Zero"}},
            {"minecraft.windows.exe", {"minecraft", "Minecraft"}},
            {"robloxplayerbeta.exe", {"roblox", "Roblox"}},
            {"pathofexilesteam.exe", {"poe", "Path of Exile"}},
            {"pathofexile_x64.exe", {"poe", "Path of Exile"}},
            {"pathofexile2steam.exe", {"poe2", "Path of Exile 2"}},
            {"pathofexile2_x64.exe", {"poe2", "Path of Exile 2"}},
            {"diablo iv.exe", {"diablo4", "Diablo IV"}},
            {"stalker2-win64-shipping.exe", {"stalker2", "S.T.A.L.K.E.R. 2"}},
            {"witcher3.exe", {"witcher3", "The Witcher 3"}},
            {"factorio.exe", {"factorio", "Factorio"}},
            {"terraria.exe", {"terraria", "Terraria"}},
            {"phasmophobia.exe", {"phasmophobia", "Phasmophobia"}},
            {"lethal company.exe", {"lethal", "Lethal Company"}},
            {"dayz_x64.exe", {"dayz", "DayZ"}},
            {"arma3_x64.exe", {"arma3", "Arma 3"}},
            {"arma3.exe", {"arma3", "Arma 3"}},
            {"valheim.exe", {"valheim", "Valheim"}},
            {"palworld-win64-shipping.exe", {"palworld", "Palworld"}},
            {"deadbydaylight-win64-shipping.exe", {"dbd", "Dead by Daylight"}},
            {"rocketleague.exe", {"rl", "Rocket League"}},
            {"fc24.exe", {"fc24", "EA SPORTS FC 24"}},
            {"fc25.exe", {"fc25", "EA SPORTS FC 25"}},
            {"eurotrucks2.exe", {"ets2", "Euro Truck Simulator 2"}},
            {"amtrucks.exe", {"ats", "American Truck Simulator"}},
            {"beamng.drive.x64.exe", {"beamng", "BeamNG.drive"}},
            {"warframe.x64.exe", {"warframe", "Warframe"}},
            {"destiny2.exe", {"destiny2", "Destiny 2"}},
            {"osu!.exe", {"osu", "osu!"}},
            {"left4dead2.exe", {"l4d2", "Left 4 Dead 2"}},
            {"tf_win64.exe", {"tf2", "Team Fortress 2"}},
            {"gmod.exe", {"gmod", "Garry's Mod"}},
            {"hoi4.exe", {"hoi4", "Hearts of Iron IV"}},
            {"eu4.exe", {"eu4", "Europa Universalis IV"}},
            {"stellaris.exe", {"stellaris", "Stellaris"}},
            {"rimworldwin64.exe", {"rimworld", "RimWorld"}},
            {"factorygame-win64-shipping.exe", {"satisfactory", "Satisfactory"}},
            {"factorygamesteam-win64-shipping.exe", {"satisfactory", "Satisfactory"}},
            {"cod.exe", {"cod", "Call of Duty"}},
            {"bf2042.exe", {"bf2042", "Battlefield 2042"}},
            {"subnautica.exe", {"subnautica", "Subnautica"}},
            {"sonsoftheforest.exe", {"sotf", "Sons Of The Forest"}},
            {"stardew valley.exe", {"stardew", "Stardew Valley"}},
            {"hades.exe", {"hades", "Hades"}},
            {"hades2.exe", {"hades2", "Hades II"}},
            {"hollow_knight.exe", {"hollowknight", "Hollow Knight"}},
            {"vrchat.exe", {"vrchat", "VRChat"}},
            {"among us.exe", {"amongus", "Among Us"}},
            {"sotgame.exe", {"sot", "Sea of Thieves"}},
            {"nms.exe", {"nms", "No Man's Sky"}},
            {"blackdesert64.exe", {"bdo", "Black Desert"}}
        };
        return m;
    }

    static bool isIgnoredHelperExe(const std::string& exeLower) {
        static const char* kSkip[] = {
            "launcher", "unins", "crash", "updater", "setup", "install",
            "redist", "easyanticheat", "battleye", "webview", "bootstrap",
            "cef", "reporter", "overlay", "steam", "epicgameslauncher",
            "riotclient", "battle.net", "origin", "eaapp"
        };
        for (const char* s : kSkip) {
            if (exeLower.find(s) != std::string::npos) return true;
        }
        return false;
    }

    static DetectedGame matchGameProcess(const std::string& exeNameUtf8, const std::string& fullPathUtf8, const std::string& winTitleUtf8 = "") {
        std::string exeLower = toLowerAscii(exeNameUtf8);
        std::string pathLower = toLowerAscii(fullPathUtf8);
        std::string titleLower = toLowerAscii(winTitleUtf8);

        if (exeLower.empty() || isIgnoredHelperExe(exeLower)) return {};

        const auto& m = curatedMap();
        auto it = m.find(exeLower);
        if (it != m.end()) {
            return { true, it->second.first, it->second.second, exeNameUtf8 };
        }

        if ((exeLower == "javaw.exe" || exeLower == "java.exe") && titleLower.find("minecraft") != std::string::npos) {
            return { true, "minecraft", "Minecraft", exeNameUtf8 };
        }

        // Known game store library folder heuristic
        static const char* kRoots[] = {
            "\\steamapps\\common\\",
            "\\epic games\\",
            "\\riot games\\",
            "\\gog galaxy\\games\\",
            "\\xboxgames\\"
        };
        for (const char* marker : kRoots) {
            size_t pos = pathLower.find(marker);
            if (pos != std::string::npos) {
                size_t start = pos + std::strlen(marker);
                size_t end = fullPathUtf8.find_first_of("\\/", start);
                if (end != std::string::npos && end > start) {
                    std::string folderName = fullPathUtf8.substr(start, end - start);
                    std::string fLower = toLowerAscii(folderName);
                    if (fLower.find("steamworks") == std::string::npos &&
                        fLower.find("redist") == std::string::npos &&
                        fLower.find("proton") == std::string::npos &&
                        !folderName.empty()) {
                        return { true, sanitizeId(folderName), folderName, exeNameUtf8 };
                    }
                }
            }
        }
        return {};
    }

    std::string detectCurrentJson() {
        DWORD now = GetTickCount();
        {
            std::lock_guard<std::mutex> lk(mtx_);
            if (hasCache_ && (now - lastTick_ < 3800)) {
                return formatJson(cached_);
            }
        }

        DetectedGame found = scanWindowsNow();
        {
            std::lock_guard<std::mutex> lk(mtx_);
            cached_ = found;
            hasCache_ = true;
            lastTick_ = now;
            return formatJson(cached_);
        }
    }

private:
    struct ScanCtx {
        DWORD selfPid = 0;
        DetectedGame match;
    };

    static DetectedGame scanWindowsNow() {
        ScanCtx ctx{};
        ctx.selfPid = GetCurrentProcessId();
        EnumWindows([](HWND hwnd, LPARAM lp) -> BOOL {
            auto* sc = reinterpret_cast<ScanCtx*>(lp);
            if (!IsWindowVisible(hwnd)) return TRUE;
            if (GetWindowTextLengthW(hwnd) <= 0) return TRUE;

            DWORD pid = 0;
            GetWindowThreadProcessId(hwnd, &pid);
            if (!pid || pid == sc->selfPid) return TRUE;

            HANDLE hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
            if (!hProc) return TRUE;
            wchar_t pathBuf[MAX_PATH * 2]{};
            DWORD pathLen = MAX_PATH * 2;
            bool gotPath = QueryFullProcessImageNameW(hProc, 0, pathBuf, &pathLen) != FALSE;
            CloseHandle(hProc);
            if (!gotPath || pathLen == 0) return TRUE;

            std::string fullPath = wideToUtf8(std::wstring(pathBuf, pathLen));
            size_t sl = fullPath.find_last_of("\\/");
            std::string exeName = (sl != std::string::npos) ? fullPath.substr(sl + 1) : fullPath;

            wchar_t titleBuf[256]{};
            GetWindowTextW(hwnd, titleBuf, 255);
            std::string winTitle = wideToUtf8(titleBuf);

            DetectedGame g = matchGameProcess(exeName, fullPath, winTitle);
            if (g.active) {
                sc->match = std::move(g);
                return FALSE;
            }
            return TRUE;
        }, reinterpret_cast<LPARAM>(&ctx));
        return ctx.match;
    }

    static std::string formatJson(const DetectedGame& g) {
        if (!g.active) return R"({"ok":true,"active":false})";
        return std::string("{\"ok\":true,\"active\":true,\"id\":") + tc::jsonEscape(g.id) +
               ",\"name\":" + tc::jsonEscape(g.name) +
               ",\"exe\":" + tc::jsonEscape(g.exe) + "}";
    }

    std::mutex mtx_;
    DetectedGame cached_{};
    bool hasCache_ = false;
    DWORD lastTick_ = 0;
};

} // namespace tc
