#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <tlhelp32.h>
#include <cstring>
#include <string>
#include <vector>

#include "../native/json_util.h"
#include "../native/portable_format.h"
#include "../native/portable_archive.h"

#pragma comment(lib, "user32.lib")
#pragma comment(lib, "advapi32.lib")
#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "cabinet.lib")

namespace {

std::wstring toLowerW(std::wstring s) {
    if (!s.empty()) CharLowerBuffW(&s[0], static_cast<DWORD>(s.size()));
    return s;
}

void killProcessesInsideDir(const std::wstring& dirLower) {
    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap == INVALID_HANDLE_VALUE) return;
    PROCESSENTRY32W pe{};
    pe.dwSize = sizeof(pe);
    std::vector<DWORD> pids;
    if (Process32FirstW(snap, &pe)) {
        do {
            HANDLE hp = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pe.th32ProcessID);
            if (hp) {
                wchar_t exePath[MAX_PATH]{};
                DWORD len = MAX_PATH;
                if (QueryFullProcessImageNameW(hp, 0, exePath, &len)) {
                    std::wstring pl = toLowerW(exePath);
                    if (pl.find(dirLower) == 0) {
                        pids.push_back(pe.th32ProcessID);
                    }
                }
                CloseHandle(hp);
            }
        } while (Process32NextW(snap, &pe));
    }
    CloseHandle(snap);

    for (DWORD pid : pids) {
        if (pid == GetCurrentProcessId()) continue;
        HANDLE hp = OpenProcess(PROCESS_TERMINATE | SYNCHRONIZE, FALSE, pid);
        if (hp) {
            TerminateProcess(hp, 0);
            WaitForSingleObject(hp, 2000);
            CloseHandle(hp);
        }
    }
}

void restoreRunKey(const std::string& runVal) {
    HKEY hRun = nullptr;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, KEY_WRITE, &hRun) != ERROR_SUCCESS) {
        return;
    }
    if (runVal == "<ABSENT>") {
        RegDeleteValueW(hRun, L"Yandex.Telemost");
    } else {
        std::wstring wv = tc::utf8ToWide(runVal);
        RegSetValueExW(hRun, L"Yandex.Telemost", 0, REG_SZ,
                       reinterpret_cast<const BYTE*>(wv.c_str()),
                       static_cast<DWORD>((wv.size() + 1) * sizeof(wchar_t)));
    }
    RegCloseKey(hRun);
}

bool writeTrailerProfile(
    const std::wstring& portableExe,
    uint64_t runtimeOffset,
    uint64_t runtimeSize,
    uint32_t runtimeCrc,
    const std::wstring& profileBinPath
) {
    HANDLE hProf = CreateFileW(profileBinPath.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hProf == INVALID_HANDLE_VALUE) return false;
    LARGE_INTEGER profSz{};
    GetFileSizeEx(hProf, &profSz);
    if (profSz.QuadPart <= 0 || profSz.QuadPart > 128LL * 1024 * 1024) {
        CloseHandle(hProf);
        return false;
    }
    std::vector<uint8_t> profBytes(static_cast<size_t>(profSz.QuadPart));
    DWORD rd = 0;
    BOOL okRead = ReadFile(hProf, profBytes.data(), static_cast<DWORD>(profBytes.size()), &rd, nullptr) && rd == profBytes.size();
    CloseHandle(hProf);
    if (!okRead) return false;

    uint32_t profCrc = tc::prt::crc32Update(0, profBytes.data(), profBytes.size());

    HANDLE hExe = INVALID_HANDLE_VALUE;
    for (int retry = 0; retry < 25; ++retry) {
        hExe = CreateFileW(portableExe.c_str(), GENERIC_READ | GENERIC_WRITE, 0, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (hExe != INVALID_HANDLE_VALUE) break;
        Sleep(120);
    }
    if (hExe == INVALID_HANDLE_VALUE) return false;

    LARGE_INTEGER exeSz{};
    GetFileSizeEx(hExe, &exeSz);
    tc::prt::PortableFooter curFooter{};
    if (!tc::prt::readFooterFromFile(hExe, static_cast<uint64_t>(exeSz.QuadPart), curFooter)) {
        CloseHandle(hExe);
        return false;
    }
    // Safety guard: never clobber if updater already replaced the EXE with a newer runtime
    if (curFooter.runtimeOffset != runtimeOffset || curFooter.runtimeSize != runtimeSize || curFooter.runtimeCrc != runtimeCrc) {
        CloseHandle(hExe);
        return false;
    }

    uint64_t profileOffset = runtimeOffset + runtimeSize;
    LARGE_INTEGER seekPos{};
    seekPos.QuadPart = static_cast<LONGLONG>(profileOffset);
    if (!SetFilePointerEx(hExe, seekPos, nullptr, FILE_BEGIN)) {
        CloseHandle(hExe);
        return false;
    }

    const uint8_t* p = profBytes.data();
    size_t rem = profBytes.size();
    bool okWrite = true;
    while (rem > 0) {
        DWORD chunk = static_cast<DWORD>((std::min<size_t>)(rem, 4 * 1024 * 1024));
        DWORD wr = 0;
        if (!WriteFile(hExe, p, chunk, &wr, nullptr) || wr != chunk) {
            okWrite = false;
            break;
        }
        p += wr;
        rem -= wr;
    }

    if (okWrite) {
        tc::prt::PortableFooter newFooter = curFooter;
        newFooter.profileOffset = profileOffset;
        newFooter.profileSize = profBytes.size();
        newFooter.profileCrc = profCrc;
        DWORD wr = 0;
        okWrite = WriteFile(hExe, &newFooter, sizeof(newFooter), &wr, nullptr) && wr == sizeof(newFooter);
        if (okWrite) SetEndOfFile(hExe);
    }
    CloseHandle(hExe);
    return okWrite;
}

} // namespace

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int) {
    int argc = 0;
    LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    if (!argv || argc < 2) {
        if (argv) LocalFree(argv);
        return 1;
    }
    std::wstring cfgPath = argv[1];
    LocalFree(argv);

    HANDLE hf = CreateFileW(cfgPath.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf == INVALID_HANDLE_VALUE) return 2;
    LARGE_INTEGER sz{};
    GetFileSizeEx(hf, &sz);
    std::string cfg(static_cast<size_t>(sz.QuadPart), '\0');
    DWORD rd = 0;
    ReadFile(hf, cfg.data(), static_cast<DWORD>(cfg.size()), &rd, nullptr);
    CloseHandle(hf);

    DWORD parentPid = static_cast<DWORD>(tc::extractJsonInt(cfg, "parentPid", 0));
    std::wstring portableExe = tc::utf8ToWide(tc::extractJsonString(cfg, "portableExe"));
    std::wstring sandboxDir = tc::utf8ToWide(tc::extractJsonString(cfg, "sandboxDir"));
    std::wstring regBackup = tc::utf8ToWide(tc::extractJsonString(cfg, "regBackup"));
    std::string runVal = tc::extractJsonString(cfg, "runVal");
    uint64_t runtimeOffset = _strtoui64(tc::extractJsonString(cfg, "runtimeOffset").c_str(), nullptr, 10);
    uint64_t runtimeSize = _strtoui64(tc::extractJsonString(cfg, "runtimeSize").c_str(), nullptr, 10);
    uint32_t runtimeCrc = static_cast<uint32_t>(_strtoui64(tc::extractJsonString(cfg, "runtimeCrc").c_str(), nullptr, 10));

    struct JuncRec { std::wstring path; std::wstring backup; std::wstring parentDir; int parentCreated; };
    std::vector<JuncRec> juncs;
    for (int i = 0; i < 3; ++i) {
        std::string k = std::to_string(i);
        JuncRec jr;
        jr.path = tc::utf8ToWide(tc::extractJsonString(cfg, "j" + k));
        jr.backup = tc::utf8ToWide(tc::extractJsonString(cfg, "b" + k));
        jr.parentDir = tc::utf8ToWide(tc::extractJsonString(cfg, "p" + k));
        jr.parentCreated = tc::extractJsonInt(cfg, "c" + k, 0);
        if (!jr.path.empty()) juncs.push_back(std::move(jr));
    }

    if (parentPid != 0) {
        HANDLE hParent = OpenProcess(SYNCHRONIZE, FALSE, parentPid);
        if (hParent) {
            WaitForSingleObject(hParent, INFINITE);
            CloseHandle(hParent);
        }
    }

    // Brief grace period for Telemost children to finish exiting, then enforce zero-trace cleanup
    Sleep(150);
    std::wstring cleanFlag = sandboxDir + L"\\clean_done.flag";
    bool parentCleaned = tc::prt::pathExistsAny(cleanFlag);
    if (!parentCleaned) {
        if (!sandboxDir.empty()) {
            killProcessesInsideDir(toLowerW(sandboxDir));
        }
        for (const auto& j : juncs) {
            tc::prt::removeNtfsJunction(j.path);
            if (!j.backup.empty() && tc::prt::pathExistsAny(j.backup)) {
                MoveFileW(j.backup.c_str(), j.path.c_str());
            } else if (j.parentCreated && !j.parentDir.empty()) {
                RemoveDirectoryW(j.parentDir.c_str()); // Removes only if empty
            }
        }
        if (!regBackup.empty()) {
            tc::prt::restoreRegistryTreeFromFile(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", regBackup);
        }
        restoreRunKey(runVal);
    }

    std::wstring newProfile = sandboxDir + L"\\new_profile.bin";
    std::wstring skipFlush = sandboxDir + L"\\skip_flush.flag";
    if (tc::prt::pathExistsAny(newProfile) && !tc::prt::pathExistsAny(skipFlush)) {
        writeTrailerProfile(portableExe, runtimeOffset, runtimeSize, runtimeCrc, newProfile);
    }

    // Remove entire sandbox directory from %TEMP% (0 leftover files)
    if (!sandboxDir.empty()) {
        for (int attempt = 0; attempt < 5; ++attempt) {
            tc::prt::deleteDirRecursiveSafe(sandboxDir);
            if (!tc::prt::pathExistsAny(sandboxDir)) break;
            Sleep(120);
        }
    }

    // Self-delete this watchdog copy in %TEMP%
    wchar_t selfPath[MAX_PATH]{};
    GetModuleFileNameW(nullptr, selfPath, MAX_PATH);
    std::wstring selfCmd = L"cmd.exe /c ping -n 2 127.0.0.1 >nul & del /f /q \"" + std::wstring(selfPath) + L"\"";
    STARTUPINFOW si{};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    PROCESS_INFORMATION pi{};
    if (CreateProcessW(nullptr, selfCmd.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi)) {
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
    }
    return 0;
}
