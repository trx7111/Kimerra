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
    std::wstring envOverrides; // Wait: junctions handle APPDATA/LOCALAPPDATA transparently, plus we isolate TEMP
    bool skipTrailerFlush = false;
};

bool initPortableRuntime(HINSTANCE hInst, HICON appIcon, PortableSession& session, std::string& outErr);
void notifyPortableTelemostPid(const PortableSession& session, DWORD telemostPid);
bool exportPortableProfileForUpdate(PortableSession& session, const std::wstring& targetNewPortableExe);
void finalizePortableRuntime(PortableSession& session);

} // namespace tc
