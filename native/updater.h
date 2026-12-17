#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <atomic>
#include <functional>
#include <mutex>
#include <string>
#include <thread>

namespace tc {

static constexpr const char* YT_APP_VERSION = "1.2.0";
static constexpr const char* YT_GITHUB_REPO = "trx7111/Kimerra";
#ifdef YT_PORTABLE
static constexpr bool YT_IS_PORTABLE = true;
static constexpr const char* YT_ASSET_NAME = "KimerraPortable.exe";
static constexpr const char* YT_FALLBACK_ASSET_NAME = "KimerraPortable.exe";
#else
static constexpr bool YT_IS_PORTABLE = false;
static constexpr const char* YT_ASSET_NAME = "Kimerra.exe";
static constexpr const char* YT_FALLBACK_ASSET_NAME = "Kimerra.exe";
#endif

class UpdaterManager {
public:
    ~UpdaterManager();

    std::string checkLatestJson();
    std::string queryUniqueUsersJson(bool alreadyClaimed, const std::string& clientHash, bool forceRefresh = false);
    std::string startDownloadAndApply(
        const std::string& downloadUrl,
        std::function<void()> requestAppQuit,
        std::function<bool(const std::wstring&, std::function<void(int)>)> preparePortableUpdateFn = nullptr
    );
    std::string getProgressJson();

    // Standard Telemost update check & installer for Patch mode (Kimerra.exe)
    std::string checkTelemostPatchUpdateJson(const std::wstring& telemostExePath);
    std::string startTelemostPatchUpdate(
        const std::string& downloadUrl,
        const std::string& expectedSha256,
        std::function<void()> requestAppQuit
    );
    std::string getTelemostPatchProgressJson();

private:
    std::mutex mtx_;
    std::string state_ = "idle"; // idle | downloading | preparing | applying | error
    std::string detail_;
    uint64_t downloadedBytes_ = 0;
    uint64_t totalBytes_ = 0;
    int percent_ = 0;
    std::string errorMsg_;
    std::atomic<bool> busy_{false};
    std::thread worker_;

    std::mutex tmMtx_;
    std::string tmState_ = "idle";
    std::string tmDetail_;
    uint64_t tmDownloadedBytes_ = 0;
    uint64_t tmTotalBytes_ = 0;
    int tmPercent_ = 0;
    std::string tmErrorMsg_;
    std::atomic<bool> tmBusy_{false};
    std::thread tmWorker_;

    std::mutex statsMtx_;
    bool statsClaimedInProc_ = false;
    int64_t cachedTotalUsers_ = -1;
    std::string cachedInstallHash_;
    ULONGLONG statsCacheTick_ = 0;
};

} // namespace tc
