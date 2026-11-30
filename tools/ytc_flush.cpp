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
            WaitForSingleObject(hp, 1500);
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

bool readFileAll(const std::wstring& path, std::vector<uint8_t>& out, uint64_t maxBytes) {
    out.clear();
    HANDLE hf = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf == INVALID_HANDLE_VALUE) return false;
    LARGE_INTEGER sz{};
    GetFileSizeEx(hf, &sz);
    if (sz.QuadPart <= 0 || static_cast<uint64_t>(sz.QuadPart) > maxBytes) {
        CloseHandle(hf);
        return false;
    }
    out.resize(static_cast<size_t>(sz.QuadPart));
    size_t pos = 0;
    uint64_t rem = static_cast<uint64_t>(sz.QuadPart);
    while (rem > 0) {
        DWORD chunk = static_cast<DWORD>((std::min<uint64_t>)(rem, 8 * 1024 * 1024));
        DWORD rd = 0;
        if (!ReadFile(hf, out.data() + pos, chunk, &rd, nullptr) || rd == 0) {
            CloseHandle(hf);
            out.clear();
            return false;
        }
        pos += rd;
        rem -= rd;
    }
    CloseHandle(hf);
    return true;
}

bool writeAllHandle(HANDLE hOut, const void* data, size_t len) {
    const auto* p = static_cast<const uint8_t*>(data);
    size_t rem = len;
    while (rem > 0) {
        DWORD chunk = static_cast<DWORD>((std::min<size_t>)(rem, 8 * 1024 * 1024));
        DWORD wr = 0;
        if (!WriteFile(hOut, p, chunk, &wr, nullptr) || wr != chunk) return false;
        p += wr;
        rem -= wr;
    }
    return true;
}

bool writeFullRuntimeAndProfile(
    const std::wstring& portableExe,
    uint64_t expectedRuntimeOffset,
    uint64_t expectedRuntimeSize,
    uint32_t expectedRuntimeCrc,
    const std::wstring& runtimeBinPath,
    const std::wstring& profileBinPath
) {
    std::vector<uint8_t> rtBytes;
    if (!readFileAll(runtimeBinPath, rtBytes, 1024ULL * 1024 * 1024)) return false;
    uint32_t newRtCrc = tc::prt::crc32Update(0, rtBytes.data(), rtBytes.size());

    std::vector<uint8_t> profBytes;
    bool hasNewProf = readFileAll(profileBinPath, profBytes, 128ULL * 1024 * 1024);

    HANDLE hOld = INVALID_HANDLE_VALUE;
    for (int retry = 0; retry < 30; ++retry) {
        hOld = CreateFileW(portableExe.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (hOld != INVALID_HANDLE_VALUE) break;
        Sleep(40);
    }
    if (hOld == INVALID_HANDLE_VALUE) return false;

    LARGE_INTEGER oldSz{};
    GetFileSizeEx(hOld, &oldSz);
    tc::prt::PortableFooter curFooter{};
    if (!tc::prt::readFooterFromFile(hOld, static_cast<uint64_t>(oldSz.QuadPart), curFooter) ||
        curFooter.runtimeOffset != expectedRuntimeOffset ||
        curFooter.runtimeSize != expectedRuntimeSize ||
        curFooter.runtimeCrc != expectedRuntimeCrc) {
        CloseHandle(hOld);
        return false;
    }

    if (!hasNewProf && curFooter.profileSize > 0) {
        profBytes.resize(static_cast<size_t>(curFooter.profileSize));
        LARGE_INTEGER ps{};
        ps.QuadPart = static_cast<LONGLONG>(curFooter.profileOffset);
        SetFilePointerEx(hOld, ps, nullptr, FILE_BEGIN);
        size_t pos = 0;
        uint64_t rem = curFooter.profileSize;
        while (rem > 0) {
            DWORD chunk = static_cast<DWORD>((std::min<uint64_t>)(rem, 4 * 1024 * 1024));
            DWORD rd = 0;
            if (!ReadFile(hOld, profBytes.data() + pos, chunk, &rd, nullptr) || rd == 0) { profBytes.clear(); break; }
            pos += rd;
            rem -= rd;
        }
    }

    std::vector<uint8_t> stubBytes(static_cast<size_t>(curFooter.runtimeOffset));
    LARGE_INTEGER zeroPos{};
    SetFilePointerEx(hOld, zeroPos, nullptr, FILE_BEGIN);
    size_t sPos = 0;
    uint64_t sRem = curFooter.runtimeOffset;
    bool okStub = true;
    while (sRem > 0) {
        DWORD chunk = static_cast<DWORD>((std::min<uint64_t>)(sRem, 4 * 1024 * 1024));
        DWORD rd = 0;
        if (!ReadFile(hOld, stubBytes.data() + sPos, chunk, &rd, nullptr) || rd == 0) { okStub = false; break; }
        sPos += rd;
        sRem -= rd;
    }
    CloseHandle(hOld);
    if (!okStub) return false;

    std::wstring tmpExe = portableExe + L".rt_tmp";
    HANDLE hOut = CreateFileW(tmpExe.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hOut == INVALID_HANDLE_VALUE) return false;

    tc::prt::PortableFooter nf = curFooter;
    nf.runtimeOffset = stubBytes.size();
    nf.runtimeSize = rtBytes.size();
    nf.runtimeCrc = newRtCrc;
    nf.profileOffset = nf.runtimeOffset + nf.runtimeSize;
    nf.profileSize = profBytes.size();
    nf.profileCrc = profBytes.empty() ? 0 : tc::prt::crc32Update(0, profBytes.data(), profBytes.size());

    bool okWrite = writeAllHandle(hOut, stubBytes.data(), stubBytes.size()) &&
                   writeAllHandle(hOut, rtBytes.data(), rtBytes.size()) &&
                   (profBytes.empty() || writeAllHandle(hOut, profBytes.data(), profBytes.size())) &&
                   writeAllHandle(hOut, &nf, sizeof(nf));
    CloseHandle(hOut);
    if (!okWrite) {
        DeleteFileW(tmpExe.c_str());
        return false;
    }

    for (int retry = 0; retry < 30; ++retry) {
        if (MoveFileExW(tmpExe.c_str(), portableExe.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
            return true;
        }
        Sleep(50);
    }
    DeleteFileW(tmpExe.c_str());
    return false;
}

bool writeTrailerProfile(
    const std::wstring& portableExe,
    uint64_t runtimeOffset,
    uint64_t runtimeSize,
    uint32_t runtimeCrc,
    const std::wstring& profileBinPath
) {
    std::vector<uint8_t> profBytes;
    if (!readFileAll(profileBinPath, profBytes, 128ULL * 1024 * 1024)) return false;

    uint32_t profCrc = tc::prt::crc32Update(0, profBytes.data(), profBytes.size());

    HANDLE hExe = INVALID_HANDLE_VALUE;
    for (int retry = 0; retry < 30; ++retry) {
        hExe = CreateFileW(portableExe.c_str(), GENERIC_READ | GENERIC_WRITE, 0, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (hExe != INVALID_HANDLE_VALUE) break;
        Sleep(40);
    }
    if (hExe == INVALID_HANDLE_VALUE) return false;

    LARGE_INTEGER exeSz{};
    GetFileSizeEx(hExe, &exeSz);
    tc::prt::PortableFooter curFooter{};
    if (!tc::prt::readFooterFromFile(hExe, static_cast<uint64_t>(exeSz.QuadPart), curFooter)) {
        CloseHandle(hExe);
        return false;
    }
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

    bool okWrite = writeAllHandle(hExe, profBytes.data(), profBytes.size());
    if (okWrite) {
        tc::prt::PortableFooter newFooter = curFooter;
        newFooter.profileOffset = profileOffset;
        newFooter.profileSize = profBytes.size();
        newFooter.profileCrc = profCrc;
        okWrite = writeAllHandle(hExe, &newFooter, sizeof(newFooter));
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

    Sleep(30);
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
                RemoveDirectoryW(j.parentDir.c_str());
            }
        }
        if (!regBackup.empty()) {
            tc::prt::restoreRegistryTreeFromFile(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", regBackup);
        }
        restoreRunKey(runVal);
    }

    std::wstring newRuntime = sandboxDir + L"\\new_runtime.bin";
    std::wstring newProfile = sandboxDir + L"\\new_profile.bin";
    std::wstring skipFlush = sandboxDir + L"\\skip_flush.flag";
    bool shouldRelaunch = !sandboxDir.empty() && tc::prt::pathExistsAny(sandboxDir + L"\\relaunch.flag");
    if (!tc::prt::pathExistsAny(skipFlush)) {
        if (tc::prt::pathExistsAny(newRuntime)) {
            writeFullRuntimeAndProfile(portableExe, runtimeOffset, runtimeSize, runtimeCrc, newRuntime, newProfile);
        } else if (tc::prt::pathExistsAny(newProfile)) {
            writeTrailerProfile(portableExe, runtimeOffset, runtimeSize, runtimeCrc, newProfile);
        }
    }

    if (!sandboxDir.empty()) {
        for (int attempt = 0; attempt < 6; ++attempt) {
            tc::prt::deleteDirRecursiveSafe(sandboxDir);
            if (!tc::prt::pathExistsAny(sandboxDir)) break;
            Sleep(45);
        }
    }

    if (shouldRelaunch && !portableExe.empty()) {
        STARTUPINFOW rsi{};
        rsi.cb = sizeof(rsi);
        PROCESS_INFORMATION rpi{};
        std::wstring cmd = L"\"" + portableExe + L"\"";
        if (CreateProcessW(portableExe.c_str(), cmd.data(), nullptr, nullptr, FALSE, 0, nullptr, nullptr, &rsi, &rpi)) {
            CloseHandle(rpi.hThread);
            CloseHandle(rpi.hProcess);
        }
    }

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
