#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <atomic>
#include <string>

namespace tc {

class AudioDeafener {
public:
    AudioDeafener() = default;
    ~AudioDeafener();

    void setTargetRootPid(DWORD pid);
    bool setDeafened(bool deafened);
    bool isDeafened() const { return deafened_.load(); }

    std::string listAudioDevicesJson();
    bool setMicVolume(const std::string& deviceId, int percent);
    bool setAppVolume(int percent);
    int getAppVolume() const { return appVolume_.load(); }
    bool setDefaultAudioDevice(const std::string& deviceId);

private:
    DWORD rootPid_ = 0;
    std::atomic<bool> deafened_{false};
    std::atomic<int> appVolume_{100};
};

} // namespace tc
