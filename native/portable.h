#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <string>
#include <vector>

namespace tc {

struct PortableSession {
    bool active = false;
    std::wstring sandboxDir;
    std::wstring appDir;
    std::wstring profileDir;
    std::wstring telemostExePath;
    std::wstring envOverrides;
    bool skipTrailerFlush = false;
};

bool initPortableRuntime(HINSTANCE hInst, HICON appIcon, PortableSession& session, std::string& outErr);
void notifyPortableTelemostPid(const PortableSession& session, DWORD telemostPid);
bool exportPortableProfileForUpdate(PortableSession& session, const std::wstring& targetNewPortableExe);
void finalizePortableRuntime(PortableSession& session, bool relaunchAfterFlush = false, bool userExplicitQuit = true);

void showPortableClosingSplash();
void updatePortableClosingSplash(int pct, const std::wstring& status);
void hidePortableClosingSplash();

bool readPortableGpuAccel(const PortableSession& session);
bool writePortableGpuAccel(const PortableSession& session, bool enabled);

} // namespace tc
