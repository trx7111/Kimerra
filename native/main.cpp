#define WIN32_LEAN_AND_MEAN
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <shellapi.h>
#include <tlhelp32.h>
#include <mmsystem.h>

#include <atomic>
#include <string>
#include <vector>
#include <cstdio>

#include "../res/resource.h"
#include "json_util.h"
#include "audio_deafen.h"
#include "call_window.h"
#include "cdp_client.h"
#include "hotkeys.h"
#include "overlay.h"
#include "stream_preview.h"
#include "hd_stream.h"
#include "game_detect.h"
#include "remote_input.h"
#include "updater.h"
#include "media_proxy.h"
#ifdef YT_PORTABLE
#include "portable.h"
#pragma comment(lib, "cabinet.lib")
#endif

#pragma comment(lib, "ws2_32.lib")
#pragma comment(lib, "winhttp.lib")
#pragma comment(lib, "user32.lib")
#pragma comment(lib, "gdi32.lib")
#pragma comment(lib, "gdiplus.lib")
#pragma comment(lib, "dwmapi.lib")
#pragma comment(lib, "winmm.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "oleaut32.lib")
#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "advapi32.lib")
#pragma comment(lib, "uiautomationcore.lib")
#pragma comment(lib, "d3d11.lib")
#pragma comment(lib, "dxgi.lib")
#pragma comment(lib, "mfplat.lib")
#pragma comment(lib, "mfuuid.lib")
#pragma comment(lib, "mf.lib")
#pragma comment(lib, "propsys.lib")
#pragma comment(lib, "bcrypt.lib")

namespace {

int allocateEphemeralPort() {
    SOCKET s = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (s == INVALID_SOCKET) return 0;
    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    addr.sin_port = 0;
    int port = 0;
    if (bind(s, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) == 0) {
        int len = sizeof(addr);
        if (getsockname(s, reinterpret_cast<sockaddr*>(&addr), &len) == 0) {
            port = ntohs(addr.sin_port);
        }
    }
    closesocket(s);
    return port;
}

bool fileExists(const std::wstring& path) {
    DWORD attr = GetFileAttributesW(path.c_str());
    return attr != INVALID_FILE_ATTRIBUTES && !(attr & FILE_ATTRIBUTE_DIRECTORY);
}

std::wstring findTelemostExe() {
    wchar_t selfPath[MAX_PATH]{};
    GetModuleFileNameW(nullptr, selfPath, MAX_PATH);
    std::wstring dir(selfPath);
    size_t slash = dir.find_last_of(L"\\/");
    if (slash != std::wstring::npos) {
        std::wstring sameDir = dir.substr(0, slash + 1) + L"YandexTelemost.exe";
        if (fileExists(sameDir)) return sameDir;
    }

    const wchar_t* pf = L"C:\\Program Files\\Yandex\\YandexTelemost\\YandexTelemost.exe";
    if (fileExists(pf)) return pf;

    wchar_t localApp[MAX_PATH]{};
    if (GetEnvironmentVariableW(L"LOCALAPPDATA", localApp, MAX_PATH) > 0) {
        std::wstring p = std::wstring(localApp) + L"\\Yandex\\YandexTelemost\\YandexTelemost.exe";
        if (fileExists(p)) return p;
    }
    return {};
}

void terminateExistingTelemost() {
    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap == INVALID_HANDLE_VALUE) return;
    PROCESSENTRY32W pe{};
    pe.dwSize = sizeof(pe);
    std::vector<DWORD> tmPids;
    std::vector<std::pair<DWORD, DWORD>> qtChildren;
    if (Process32FirstW(snap, &pe)) {
        do {
            if (_wcsicmp(pe.szExeFile, L"YandexTelemost.exe") == 0) {
                tmPids.push_back(pe.th32ProcessID);
            } else if (_wcsicmp(pe.szExeFile, L"QtWebEngineProcess.exe") == 0) {
                qtChildren.emplace_back(pe.th32ProcessID, pe.th32ParentProcessID);
            }
        } while (Process32NextW(snap, &pe));
    }
    CloseHandle(snap);

    if (tmPids.empty()) return;

    struct TrayPurgeCtx {
        const std::vector<DWORD>* pids;
    } tctx{&tmPids};
    EnumWindows([](HWND hw, LPARAM lp) -> BOOL {
        auto* ctx = reinterpret_cast<TrayPurgeCtx*>(lp);
        DWORD wpid = 0;
        GetWindowThreadProcessId(hw, &wpid);
        for (DWORD p : *ctx->pids) {
            if (p == wpid) {
                NOTIFYICONDATAW nid{};
                nid.cbSize = sizeof(nid);
                nid.hWnd = hw;
                for (UINT uid = 0; uid < 8; ++uid) {
                    nid.uID = uid;
                    Shell_NotifyIconW(NIM_DELETE, &nid);
                }
                break;
            }
        }
        return TRUE;
    }, reinterpret_cast<LPARAM>(&tctx));

    std::vector<DWORD> pids = tmPids;
    for (const auto& ch : qtChildren) {
        for (DWORD p : tmPids) {
            if (ch.second == p) {
                pids.push_back(ch.first);
                break;
            }
        }
    }
    for (DWORD pid : pids) {
        HANDLE hp = OpenProcess(PROCESS_TERMINATE | SYNCHRONIZE, FALSE, pid);
        if (hp) {
            TerminateProcess(hp, 0);
            WaitForSingleObject(hp, 2000);
            CloseHandle(hp);
        }
    }
}

void terminateProcessTree(DWORD rootPid) {
    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    std::vector<DWORD> childPids;
    if (snap != INVALID_HANDLE_VALUE) {
        PROCESSENTRY32W pe{};
        pe.dwSize = sizeof(pe);
        if (Process32FirstW(snap, &pe)) {
            do {
                if (pe.th32ParentProcessID == rootPid && pe.th32ProcessID != rootPid) {
                    childPids.push_back(pe.th32ProcessID);
                }
            } while (Process32NextW(snap, &pe));
        }
        CloseHandle(snap);
    }
    for (DWORD cpid : childPids) {
        HANDLE hp = OpenProcess(PROCESS_TERMINATE | SYNCHRONIZE, FALSE, cpid);
        if (hp) {
            TerminateProcess(hp, 0);
            WaitForSingleObject(hp, 1500);
            CloseHandle(hp);
        }
    }
    HANDLE rp = OpenProcess(PROCESS_TERMINATE | SYNCHRONIZE, FALSE, rootPid);
    if (rp) {
        TerminateProcess(rp, 0);
        WaitForSingleObject(rp, 2000);
        CloseHandle(rp);
    }
}

std::string readClipboardUtf8() {
    std::string out;
    if (!OpenClipboard(nullptr)) return out;
    HANDLE hData = GetClipboardData(CF_UNICODETEXT);
    if (hData) {
        const wchar_t* wstr = static_cast<const wchar_t*>(GlobalLock(hData));
        if (wstr) {
            out = tc::wideToUtf8(wstr);
            GlobalUnlock(hData);
        }
    }
    CloseClipboard();
    return out;
}

bool writeClipboardUtf8(const std::string& utf8) {
    std::wstring w = tc::utf8ToWide(utf8);
    HWND hw = CreateWindowExW(0, L"STATIC", L"", 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, GetModuleHandleW(nullptr), nullptr);
    bool opened = false;
    for (int i = 0; i < 4; ++i) {
        if (OpenClipboard(hw)) { opened = true; break; }
        Sleep(5);
    }
    if (!opened) {
        if (hw) DestroyWindow(hw);
        return false;
    }
    EmptyClipboard();
    size_t bytes = (w.size() + 1) * sizeof(wchar_t);
    HGLOBAL hMem = GlobalAlloc(GMEM_MOVEABLE, bytes);
    bool ok = false;
    if (hMem) {
        void* p = GlobalLock(hMem);
        if (p) {
            memcpy(p, w.c_str(), bytes);
            GlobalUnlock(hMem);
            if (SetClipboardData(CF_UNICODETEXT, hMem)) {
                ok = true;
            } else {
                GlobalFree(hMem);
            }
        } else {
            GlobalFree(hMem);
        }
    }
    CloseClipboard();
    if (hw) DestroyWindow(hw);
    return ok;
}

std::wstring getSelfExePath() {
    wchar_t p[MAX_PATH]{};
    GetModuleFileNameW(nullptr, p, MAX_PATH);
    return p;
}

bool readAutoStartPref() {
    HKEY hRun = nullptr;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, KEY_READ, &hRun) != ERROR_SUCCESS) {
        return false;
    }
    wchar_t buf[1024]{};
    DWORD sz = sizeof(buf), type = 0;
    LSTATUS st = RegQueryValueExW(hRun, L"Kimerra", nullptr, &type, reinterpret_cast<BYTE*>(buf), &sz);
    RegCloseKey(hRun);
    return (st == ERROR_SUCCESS && (type == REG_SZ || type == REG_EXPAND_SZ) && buf[0] != 0);
}

bool writeAutoStartPref(bool enabled) {
    HKEY hRun = nullptr;
    if (RegCreateKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, nullptr, 0, KEY_WRITE, nullptr, &hRun, nullptr) != ERROR_SUCCESS) {
        return false;
    }
    LSTATUS st = ERROR_SUCCESS;
    if (enabled) {
        std::wstring cmd = L"\"" + getSelfExePath() + L"\"";
        st = RegSetValueExW(hRun, L"Kimerra", 0, REG_SZ,
                            reinterpret_cast<const BYTE*>(cmd.c_str()),
                            static_cast<DWORD>((cmd.size() + 1) * sizeof(wchar_t)));
    } else {
        st = RegDeleteValueW(hRun, L"Kimerra");
        if (st == ERROR_FILE_NOT_FOUND) st = ERROR_SUCCESS;
    }
    RegCloseKey(hRun);
    return st == ERROR_SUCCESS;
}

bool readPatchGpuAccelPref() {
    HKEY hKey = nullptr;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Kimerra", 0, KEY_READ, &hKey) != ERROR_SUCCESS) {
        return true;
    }
    DWORD val = 1, sz = sizeof(val), type = 0;
    LSTATUS st = RegQueryValueExW(hKey, L"GpuAccel", nullptr, &type, reinterpret_cast<BYTE*>(&val), &sz);
    RegCloseKey(hKey);
    if (st == ERROR_SUCCESS && type == REG_DWORD) return val != 0;
    return true;
}

bool writePatchGpuAccelPref(bool enabled) {
    HKEY hKey = nullptr;
    if (RegCreateKeyExW(HKEY_CURRENT_USER, L"Software\\Kimerra", 0, nullptr, 0, KEY_WRITE, nullptr, &hKey, nullptr) != ERROR_SUCCESS) {
        return false;
    }
    DWORD val = enabled ? 1u : 0u;
    LSTATUS st = RegSetValueExW(hKey, L"GpuAccel", 0, REG_DWORD, reinterpret_cast<const BYTE*>(&val), sizeof(val));
    RegCloseKey(hKey);
    return st == ERROR_SUCCESS;
}

bool readPatchBlockYmNotifPref() {
    HKEY hKey = nullptr;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Kimerra", 0, KEY_READ, &hKey) != ERROR_SUCCESS) {
        return true;
    }
    DWORD val = 1, sz = sizeof(val), type = 0;
    LSTATUS st = RegQueryValueExW(hKey, L"BlockYmNotifications", nullptr, &type, reinterpret_cast<BYTE*>(&val), &sz);
    RegCloseKey(hKey);
    if (st == ERROR_SUCCESS && type == REG_DWORD) return val != 0;
    return true;
}

bool writePatchBlockYmNotifPref(bool blocked) {
    HKEY hKey = nullptr;
    if (RegCreateKeyExW(HKEY_CURRENT_USER, L"Software\\Kimerra", 0, nullptr, 0, KEY_WRITE, nullptr, &hKey, nullptr) != ERROR_SUCCESS) {
        return false;
    }
    DWORD val = blocked ? 1u : 0u;
    LSTATUS st = RegSetValueExW(hKey, L"BlockYmNotifications", 0, REG_DWORD, reinterpret_cast<const BYTE*>(&val), sizeof(val));
    RegCloseKey(hKey);
    return st == ERROR_SUCCESS;
}

void applyTelemostRegistryPrefs(bool blockNotifs) {
    HKEY hRoot = nullptr;
    if (RegCreateKeyExW(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", 0, nullptr, 0, KEY_READ | KEY_WRITE, nullptr, &hRoot, nullptr) != ERROR_SUCCESS) {
        return;
    }
    const wchar_t* quitVal = L"Quit";
    RegSetValueExW(hRoot, L"CloseAction", 0, REG_SZ, reinterpret_cast<const BYTE*>(quitVal), static_cast<DWORD>((wcslen(quitVal) + 1) * sizeof(wchar_t)));
    DWORD fbVal = 999;
    RegSetValueExW(hRoot, L"FeedbackWindowCounter", 0, REG_DWORD, reinterpret_cast<const BYTE*>(&fbVal), sizeof(fbVal));
    const wchar_t* falseVal = L"false";
    RegSetValueExW(hRoot, L"ShowRemoteScreencastFullscreen", 0, REG_SZ, reinterpret_cast<const BYTE*>(falseVal), static_cast<DWORD>((wcslen(falseVal) + 1) * sizeof(wchar_t)));

    const wchar_t* valStr = blockNotifs ? L"false" : L"true";
    const DWORD byteLen = static_cast<DWORD>((wcslen(valStr) + 1) * sizeof(wchar_t));
    DWORD idx = 0;
    wchar_t subName[256]{};
    DWORD subLen = 256;
    while (RegEnumKeyExW(hRoot, idx, subName, &subLen, nullptr, nullptr, nullptr, nullptr) == ERROR_SUCCESS) {
        HKEY hSub = nullptr;
        if (RegOpenKeyExW(hRoot, subName, 0, KEY_SET_VALUE, &hSub) == ERROR_SUCCESS) {
            RegSetValueExW(hSub, L"ReceiveNotifications", 0, REG_SZ, reinterpret_cast<const BYTE*>(valStr), byteLen);
            RegSetValueExW(hSub, L"ShowMessageText", 0, REG_SZ, reinterpret_cast<const BYTE*>(valStr), byteLen);
            RegSetValueExW(hSub, L"SoundNotifications", 0, REG_SZ, reinterpret_cast<const BYTE*>(valStr), byteLen);
            RegCloseKey(hSub);
        }
        ++idx;
        subLen = 256;
    }
    RegCloseKey(hRoot);
}

std::wstring buildChildEnvironment(int cdpPort, bool gpuAccel, const std::wstring& tempOverride = L"") {
    wchar_t* envBlock = GetEnvironmentStringsW();
    std::vector<std::wstring> vars;
    std::wstring keyPrefix = L"QTWEBENGINE_REMOTE_DEBUGGING=";

    if (envBlock) {
        const wchar_t* p = envBlock;
        while (*p) {
            std::wstring entry(p);
            bool skip = (_wcsnicmp(entry.c_str(), keyPrefix.c_str(), keyPrefix.size()) == 0) ||
                        (_wcsnicmp(entry.c_str(), L"QTWEBENGINE_CHROMIUM_FLAGS=", 27) == 0);
            if (!tempOverride.empty() &&
                (_wcsnicmp(entry.c_str(), L"TEMP=", 5) == 0 || _wcsnicmp(entry.c_str(), L"TMP=", 4) == 0)) {
                skip = true;
            }
            if (!skip) {
                vars.push_back(entry);
            }
            p += entry.size() + 1;
        }
        FreeEnvironmentStringsW(envBlock);
    }

    vars.push_back(keyPrefix + L"127.0.0.1:" + std::to_wstring(cdpPort));
    if (!tempOverride.empty()) {
        CreateDirectoryW(tempOverride.c_str(), nullptr);
        vars.push_back(L"TEMP=" + tempOverride);
        vars.push_back(L"TMP=" + tempOverride);
    }

    // Bind CDP strictly to loopback and disable SSDP/mDNS UPnP sockets so Windows Firewall stays silent;
    // also prevent Chromium window occlusion / background throttling when Kimerra is minimized or occluded
    std::wstring flags =
        L"--remote-debugging-address=127.0.0.1 "
        L"--autoplay-policy=no-user-gesture-required "
        L"--disable-notifications "
        L"--disable-features=MediaRouter,DialMediaRouteProvider,GlobalMediaControls,WebRtcHideLocalIpsWithMdns,CalculateNativeWinOcclusion "
        L"--disable-renderer-backgrounding --disable-background-timer-throttling "
        L"--disable-backgrounding-occluded-windows --disable-ipc-flooding-protection "
        L"--disable-component-update --no-pings";
    if (gpuAccel) {
        flags += L" --enable-gpu-rasterization --ignore-gpu-blocklist";
    } else {
        flags += L" --disable-gpu --disable-gpu-compositing --disable-gpu-rasterization";
    }
    vars.push_back(L"QTWEBENGINE_CHROMIUM_FLAGS=" + flags);

    std::wstring out;
    for (const auto& v : vars) {
        out.append(v);
        out.push_back(L'\0');
    }
    out.push_back(L'\0');
    return out;
}

std::wstring getForwardedArgs() {
    int argc = 0;
    LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    std::wstring args;
    if (argv) {
        for (int i = 1; i < argc; ++i) {
            if (!args.empty()) args.push_back(L' ');
            std::wstring a(argv[i]);
            if (a.find(L' ') != std::wstring::npos) {
                args += L"\"" + a + L"\"";
            } else {
                args += a;
            }
        }
        LocalFree(argv);
    }
    return args;
}

} // namespace

int WINAPI wWinMain(HINSTANCE hInst, HINSTANCE, PWSTR, int) {
    // Single instance guard (shared between Patch and Portable)
    HANDLE hMutex = CreateMutexW(nullptr, TRUE, L"Local\\KimerraUnifiedInstanceMutex");
    if (GetLastError() == ERROR_ALREADY_EXISTS) {
        HWND existing = nullptr;
        EnumWindows([](HWND hw, LPARAM lp) -> BOOL {
            if (GetWindow(hw, GW_OWNER) != nullptr) return TRUE;
            wchar_t cls[128]{};
            GetClassNameW(hw, cls, 128);
            if (!wcsstr(cls, L"QWindow")) return TRUE;
            wchar_t title[256]{};
            GetWindowTextW(hw, title, 256);
            if (wcsstr(title, L"Kimerra") && wcsstr(title, L"\u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442")) {
                *reinterpret_cast<HWND*>(lp) = hw;
                return FALSE;
            }
            return TRUE;
        }, reinterpret_cast<LPARAM>(&existing));
        if (existing) {
            ShowWindow(existing, SW_SHOW);
            if (IsIconic(existing)) ShowWindow(existing, SW_RESTORE);
            SetForegroundWindow(existing);
        }
        if (hMutex) CloseHandle(hMutex);
        return 0;
    }

    WSADATA wsa{};
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) {
        if (hMutex) CloseHandle(hMutex);
        return 1;
    }

    HICON appIcon = static_cast<HICON>(LoadImageW(hInst, MAKEINTRESOURCEW(IDI_APPICON), IMAGE_ICON, 32, 32, LR_DEFAULTCOLOR));
    if (!appIcon) appIcon = LoadIconW(hInst, MAKEINTRESOURCEW(IDI_APPICON));
    HICON appIconSmall = static_cast<HICON>(LoadImageW(hInst, MAKEINTRESOURCEW(IDI_APPICON), IMAGE_ICON, 16, 16, LR_DEFAULTCOLOR));
    if (!appIconSmall) appIconSmall = appIcon;

    // Load embedded JS & CSS strictly from memory resources (zero files written to disk)
    std::string jsPayload = tc::loadResourceUtf8(IDR_PAYLOAD_JS);
    std::string cssPayload = tc::loadResourceUtf8(IDR_PAYLOAD_CSS);
    if (jsPayload.empty() || cssPayload.empty()) {
        MessageBoxW(nullptr, L"Embedded Kimerra resources missing.", L"Kimerra", MB_OK | MB_ICONERROR);
        WSACleanup();
        if (hMutex) CloseHandle(hMutex);
        return 1;
    }

    // Ensure any running Telemost releases files/profile before portable isolation or launch
    terminateExistingTelemost();

#ifdef YT_PORTABLE
    tc::PortableSession portableSession;
    std::string portErr;
    if (!tc::initPortableRuntime(hInst, appIcon, portableSession, portErr)) {
        MessageBoxW(nullptr,
                    tc::utf8ToWide("\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0438\u043d\u0438\u0446\u0438\u0430\u043b\u0438\u0437\u0438\u0440\u043e\u0432\u0430\u0442\u044c KimerraPortable:\n" + portErr).c_str(),
                    L"Kimerra Portable", MB_OK | MB_ICONERROR);
        WSACleanup();
        if (hMutex) CloseHandle(hMutex);
        return 1;
    }
    std::wstring telemostExe = portableSession.telemostExePath;
    std::wstring childTempOverride = portableSession.sandboxDir + L"\\tmp";
#else
    std::wstring telemostExe = findTelemostExe();
    if (telemostExe.empty()) {
        MessageBoxW(nullptr,
                    L"\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u043d\u0430\u0439\u0442\u0438 YandexTelemost.exe.\n\u041f\u043e\u043c\u0435\u0441\u0442\u0438\u0442\u0435 Kimerra.exe \u0432 \u043f\u0430\u043f\u043a\u0443 \u0441 \u042f\u043d\u0434\u0435\u043a\u0441 \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442\u043e\u043c.",
                    L"Kimerra", MB_OK | MB_ICONERROR);
        WSACleanup();
        if (hMutex) CloseHandle(hMutex);
        return 1;
    }
    std::wstring childTempOverride;
#endif

    int cdpPort = allocateEphemeralPort();
    if (cdpPort == 0) {
#ifdef YT_PORTABLE
        tc::finalizePortableRuntime(portableSession);
#endif
        WSACleanup();
        if (hMutex) CloseHandle(hMutex);
        return 1;
    }

    tc::MediaProxyServer mediaProxy;
    mediaProxy.start();

    std::string bootstrapScript =
        std::string("window.__TC_NATIVE__={mode:\"cdp\",version:\"") + tc::YT_APP_VERSION +
        "\",appName:\"Kimerra\",isPortable:" + (tc::YT_IS_PORTABLE ? "true" : "false") +
        ",mediaProxyPort:" + std::to_string(mediaProxy.port()) +
        ",repo:\"" + tc::YT_GITHUB_REPO + "\"};\n" +
        "window.__TC_CSS__=" + tc::jsonEscape(cssPayload) + ";\n" +
        jsPayload;

#ifdef YT_PORTABLE
    bool gpuAccelPref = tc::readPortableGpuAccel(portableSession);
    bool blockYmNotifPref = tc::readPortableBlockYmNotif(portableSession);
#else
    bool gpuAccelPref = readPatchGpuAccelPref();
    bool blockYmNotifPref = readPatchBlockYmNotifPref();
#endif
    applyTelemostRegistryPrefs(blockYmNotifPref);
    std::wstring env = buildChildEnvironment(cdpPort, gpuAccelPref, childTempOverride);
    std::wstring extraArgs = getForwardedArgs();
    std::wstring cmdLine = L"\"" + telemostExe + L"\"" + (extraArgs.empty() ? L"" : L" " + extraArgs);

    std::wstring workDir = telemostExe.substr(0, telemostExe.find_last_of(L"\\/"));
    STARTUPINFOW si{};
    si.cb = sizeof(si);
    PROCESS_INFORMATION pi{};

    HANDLE hJob = CreateJobObjectW(nullptr, nullptr);
    if (hJob) {
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION jeli{};
        jeli.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(hJob, JobObjectExtendedLimitInformation, &jeli, sizeof(jeli));
    }

    BOOL ok = CreateProcessW(
        telemostExe.c_str(),
        cmdLine.data(),
        nullptr,
        nullptr,
        FALSE,
        CREATE_UNICODE_ENVIRONMENT,
        env.data(),
        workDir.c_str(),
        &si,
        &pi
    );

    if (!ok) {
        if (hJob) CloseHandle(hJob);
#ifdef YT_PORTABLE
        tc::finalizePortableRuntime(portableSession);
#endif
        MessageBoxW(nullptr, L"\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0437\u0430\u043f\u0443\u0441\u0442\u0438\u0442\u044c YandexTelemost.exe.", L"Kimerra", MB_OK | MB_ICONERROR);
        WSACleanup();
        if (hMutex) CloseHandle(hMutex);
        return 1;
    }

    if (hJob) {
        AssignProcessToJobObject(hJob, pi.hProcess);
    }

    tc::UpdaterManager updater;

    bool timerActive = false;
    auto applyPerfBoost = [&](bool enabled) {
        HANDLE hp = OpenProcess(PROCESS_SET_INFORMATION, FALSE, pi.dwProcessId);
        if (hp) {
            SetPriorityClass(hp, enabled ? ABOVE_NORMAL_PRIORITY_CLASS : NORMAL_PRIORITY_CLASS);
            CloseHandle(hp);
        }
        if (enabled && !timerActive) {
            timeBeginPeriod(1);
            timerActive = true;
        } else if (!enabled && timerActive) {
            timeEndPeriod(1);
            timerActive = false;
        }
    };
    applyPerfBoost(true);

    tc::AudioDeafener deafener;
    deafener.setTargetRootPid(pi.dwProcessId);

    std::atomic<bool> quitRequested{false};
    std::atomic<bool> restartRequested{false};

    tc::CallWindowManager callMgr;
    callMgr.start(pi.dwProcessId, appIcon, appIconSmall, [&]() { quitRequested.store(true); });

    tc::OverlayManager overlay;
    overlay.start();

    tc::StreamPreviewManager streamPreview;
    streamPreview.start();

    tc::HdStreamManager hdStream;
    hdStream.start(appIcon);

    tc::CdpInjector cdp;
    overlay.setActionCallback([&](const std::string& act, const std::string& guid) {
        cdp.evalJs("window.__tcOverlayAction && window.__tcOverlayAction(" + tc::jsonEscape(act) + "," + tc::jsonEscape(guid) + ")");
    });
    tc::HotkeyManager hotkeys;
    tc::GameDetector gameDetector;
    tc::RemoteInputInjector remoteInput;
    hdStream.setRemoteInput(&remoteInput);
    hdStream.setEvalCallback([&](const std::string& js) { cdp.evalJs(js); });
    hotkeys.start(
        [&](const std::string& action, bool isDown) {
            if (isDown && action == "toggle_window") {
                callMgr.toggleMainWindowVisibility();
                return;
            }
            if (isDown && action == "toggle_overlay") {
                overlay.toggleEnabled();
                cdp.evalJs("window.__tcHotkeyFired && window.__tcHotkeyFired(\"toggle_overlay\",true," + overlay.getStatusJson() + ")");
                return;
            }
            if (isDown && action == "toggle_overlay_lock") {
                overlay.toggleLocked();
                cdp.evalJs("window.__tcHotkeyFired && window.__tcHotkeyFired(\"toggle_overlay_lock\",true," + overlay.getStatusJson() + ")");
                return;
            }
            cdp.evalJs("window.__tcHotkeyFired && window.__tcHotkeyFired(" + tc::jsonEscape(action) + "," + (isDown ? "true" : "false") + ")");
        },
        [&](UINT vk, UINT mods, const std::string& label) {
            cdp.evalJs(
                "window.__tcHotkeyCaptured && window.__tcHotkeyCaptured({vk:" + std::to_string(vk) +
                ",modifiers:" + std::to_string(mods) + ",label:" + tc::jsonEscape(label) + "})"
            );
        },
        pi.dwProcessId
    );

    cdp.start(cdpPort, bootstrapScript, [&](const std::string& path, const std::string& body) -> std::string {
        if (path == "/api/status") {
            auto st = callMgr.getStatus();
            return std::string("{\"ok\":true,\"mainWindowFound\":") + (st.mainWindowFound ? "true" : "false") +
                   ",\"callWindowOpen\":" + (st.callWindowOpen ? "true" : "false") +
                   ",\"docked\":" + (st.docked ? "true" : "false") +
                   ",\"isScreenSharing\":" + (st.isScreenSharing ? "true" : "false") +
                   ",\"screencastKnown\":" + (st.screencastKnown ? "true" : "false") +
                   ",\"hasCallChildDialog\":" + (st.hasCallChildDialog ? "true" : "false") +
                   ",\"micToggleOn\":" + std::to_string(st.micToggleOn) +
                   ",\"camToggleOn\":" + std::to_string(st.camToggleOn) +
                   ",\"participantsBadge\":" + std::to_string(st.participantsBadge) +
                   ",\"deafened\":" + (deafener.isDeafened() ? "true" : "false") +
                   ",\"trayMode\":" + tc::jsonEscape(st.trayMode) +
                   ",\"callTitle\":" + tc::jsonEscape(st.callTitle) + "}";
        }
        if (path == "/api/deafen") {
            bool deaf = tc::extractJsonBool(body, "deafened", false);
            bool okD = deafener.setDeafened(deaf);
            return std::string("{\"ok\":") + (okD ? "true" : "false") +
                   ",\"deafened\":" + (deaf ? "true" : "false") + "}";
        }
        if (path == "/api/call/action") {
            std::string action = tc::extractJsonString(body, "action");
            if (action.empty()) return R"({"ok":false,"error":"invalid_action"})";
            return callMgr.performAction(action);
        }
        if (path == "/api/call/dock") {
            tc::DockConfig cfg;
            cfg.enabled = tc::extractJsonBool(body, "enabled", false);
            cfg.occluded = tc::extractJsonBool(body, "occluded", false);
            cfg.x = tc::extractJsonInt(body, "x", 0);
            cfg.y = tc::extractJsonInt(body, "y", 0);
            cfg.w = tc::extractJsonInt(body, "w", 0);
            cfg.h = tc::extractJsonInt(body, "h", 0);
            cfg.cssX = tc::extractJsonDouble(body, "cssX", 0.0);
            cfg.cssY = tc::extractJsonDouble(body, "cssY", 0.0);
            cfg.cssW = tc::extractJsonDouble(body, "cssW", 0.0);
            cfg.cssH = tc::extractJsonDouble(body, "cssH", 0.0);
            cfg.vw = tc::extractJsonDouble(body, "vw", 0.0);
            cfg.vh = tc::extractJsonDouble(body, "vh", 0.0);
            cfg.cropTop = tc::extractJsonInt(body, "cropTop", 0);
            cfg.cropBottom = tc::extractJsonInt(body, "cropBottom", 0);
            cfg.cornerRadius = tc::extractJsonInt(body, "cornerRadius", 0);
            cfg.dpr = tc::extractJsonDouble(body, "dpr", 1.0);
            if (cfg.dpr < 0.75 || cfg.dpr > 4.0) cfg.dpr = 1.0;
            cfg.dragging = tc::extractJsonBool(body, "dragging", false);
            callMgr.setDockConfig(cfg);
            return R"({"ok":true})";
        }
        if (path == "/api/hotkeys") {
            hotkeys.setHotkeysFromJson(body);
            return R"({"ok":true})";
        }
        if (path == "/api/overlay/config") {
            overlay.setConfigFromJson(body);
            return overlay.getStatusJson();
        }
        if (path == "/api/overlay/state") {
            overlay.setStateFromJson(body);
            return R"({"ok":true})";
        }
        if (path == "/api/overlay/interactive") {
            overlay.setInteractiveStateFromJson(body);
            return R"({"ok":true})";
        }
        if (path == "/api/overlay/status") {
            return overlay.getStatusJson();
        }
        if (path == "/api/perf") {
            bool en = tc::extractJsonBool(body, "enabled", true);
            applyPerfBoost(en);
            return std::string("{\"ok\":true,\"enabled\":") + (en ? "true" : "false") + "}";
        }
        if (path == "/api/call/uia-dump") {
            return callMgr.dumpUiaControls();
        }
        if (path == "/api/windows/list") {
            return streamPreview.listCapturableWindowsJson(pi.dwProcessId, callMgr.getMainHwnd());
        }
        if (path == "/api/preview/set") {
            return streamPreview.setPreviewFromJson(body, callMgr.getMainHwnd());
        }
        if (path == "/api/hdstream/sources") {
            return hdStream.listSourcesJson(pi.dwProcessId);
        }
        if (path == "/api/hdstream/monitors") {
            return hdStream.listMonitorsJson();
        }
        if (path == "/api/hdstream/start") {
            tc::HdCaptureConfig hcfg;
            hcfg.sourceId = tc::extractJsonString(body, "sourceId");
            hcfg.width = tc::extractJsonInt(body, "width", 1920);
            hcfg.height = tc::extractJsonInt(body, "height", 1080);
            hcfg.fps = tc::extractJsonInt(body, "fps", 60);
            hcfg.bitrateKbps = tc::extractJsonInt(body, "bitrateKbps", 14000);
            hcfg.qualityMode = tc::extractJsonString(body, "qualityMode");
            hcfg.nativeQuality = tc::extractJsonBool(body, "nativeQuality", false);
            hcfg.audio = tc::extractJsonBool(body, "audio", true);
            hcfg.showCursor = tc::extractJsonBool(body, "showCursor", true);
            return hdStream.startCapture(hcfg, cdp.getCdpPort(), cdp.getActiveWsUrl());
        }
        if (path == "/api/hdstream/switch-source") {
            std::string srcId = tc::extractJsonString(body, "sourceId");
            bool okS = hdStream.switchSource(srcId);
            return std::string("{\"ok\":") + (okS ? "true" : "false") + "}";
        }
        if (path == "/api/hdstream/stop") {
            remoteInput.disableAndRelease();
            return hdStream.stopCapture();
        }
        if (path == "/api/hdstream/keyframe") {
            hdStream.requestKeyframe();
            return R"({"ok":true})";
        }
        if (path == "/api/hdstream/dock") {
            return R"({"ok":true})";
        }
        if (path == "/api/hdstream/status") {
            return hdStream.getStatusJson();
        }
        if (path == "/api/audio/devices") {
            return deafener.listAudioDevicesJson();
        }
        if (path == "/api/audio/set-mic-volume") {
            std::string devId = tc::extractJsonString(body, "deviceId");
            int vol = tc::extractJsonInt(body, "volume", 100);
            bool okV = deafener.setMicVolume(devId, vol);
            return std::string("{\"ok\":") + (okV ? "true" : "false") + "}";
        }
        if (path == "/api/audio/set-app-volume") {
            int vol = tc::extractJsonInt(body, "volume", 100);
            bool okV = deafener.setAppVolume(vol);
            return std::string("{\"ok\":") + (okV ? "true" : "false") + ",\"appVolume\":" + std::to_string(deafener.getAppVolume()) + "}";
        }
        if (path == "/api/audio/set-default-device") {
            std::string devId = tc::extractJsonString(body, "deviceId");
            bool okD = deafener.setDefaultAudioDevice(devId);
            return std::string("{\"ok\":") + (okD ? "true" : "false") + "}";
        }
        if (path == "/api/fetch-image") {
            std::string imgUrl = tc::extractJsonString(body, "url");
            return tc::fetchUrlAsImageDataUrlJson(imgUrl);
        }
        if (path == "/api/media/resolve") {
            std::string mUrl = tc::extractJsonString(body, "url");
            std::string mode = tc::extractJsonString(body, "mode");
            return mediaProxy.resolveMediaUrlJson(mUrl, 0, mode == "dj" || mode == "audio");
        }
        if (path == "/api/media/resolve-playlist") {
            std::string mUrl = tc::extractJsonString(body, "url");
            return mediaProxy.resolvePlaylistJson(mUrl);
        }
        if (path == "/api/media/chunk") {
            return mediaProxy.fetchMediaChunkJson(body);
        }
        if (path == "/api/auth/ready") {
            callMgr.setAuthReady(true);
            return R"({"ok":true})";
        }
        if (path == "/api/window/fullscreen") {
            bool enabled = tc::extractJsonBool(body, "enabled", false);
            bool ok = callMgr.setMainFullscreen(enabled);
            return std::string("{\"ok\":") + (ok ? "true" : "false") +
                   ",\"fullscreen\":" + (callMgr.isMainFullscreen() ? "true" : "false") + "}";
        }
        if (path == "/api/activity/current") {
            return gameDetector.detectCurrentJson();
        }
        if (path == "/api/interactive/state") {
            remoteInput.setConfigFromJson(body);
            return std::string("{\"ok\":true,\"active\":") + (remoteInput.isActive() ? "true" : "false") + "}";
        }
        if (path == "/api/interactive/input") {
            return remoteInput.injectJson(body);
        }
        if (path == "/api/interactive/release-all") {
            remoteInput.releaseAll();
            return R"({"ok":true})";
        }
        if (path == "/api/clipboard/get") {
            return std::string("{\"ok\":true,\"text\":") + tc::jsonEscape(readClipboardUtf8()) + "}";
        }
        if (path == "/api/clipboard/set") {
            std::string text = tc::extractJsonString(body, "text");
            bool okC = writeClipboardUtf8(text);
            return std::string("{\"ok\":") + (okC ? "true" : "false") + "}";
        }
        if (path == "/api/telemost/set-notif-prefs") {
            bool blocked = tc::extractJsonBool(body, "blocked", true);
            blockYmNotifPref = blocked;
#ifdef YT_PORTABLE
            tc::writePortableBlockYmNotif(portableSession, blocked);
#else
            writePatchBlockYmNotifPref(blocked);
#endif
            applyTelemostRegistryPrefs(blocked);
            return std::string("{\"ok\":true,\"blocked\":") + (blocked ? "true" : "false") + "}";
        }
        if (path == "/api/ui/classic-mode") {
            bool classic = tc::extractJsonBool(body, "classic", false);
            callMgr.setClassicMode(classic);
            return std::string("{\"ok\":true,\"classic\":") + (classic ? "true" : "false") + "}";
        }
        if (path == "/api/ui/open-emoji-picker") {
            HWND mh = callMgr.getMainHwnd();
            if (mh && IsWindow(mh)) {
                SetForegroundWindow(mh);
            }
            INPUT inputs[4]{};
            inputs[0].type = INPUT_KEYBOARD;
            inputs[0].ki.wVk = VK_LWIN;
            inputs[1].type = INPUT_KEYBOARD;
            inputs[1].ki.wVk = VK_OEM_PERIOD;
            inputs[2].type = INPUT_KEYBOARD;
            inputs[2].ki.wVk = VK_OEM_PERIOD;
            inputs[2].ki.dwFlags = KEYEVENTF_KEYUP;
            inputs[3].type = INPUT_KEYBOARD;
            inputs[3].ki.wVk = VK_LWIN;
            inputs[3].ki.dwFlags = KEYEVENTF_KEYUP;
            UINT sent = SendInput(4, inputs, sizeof(INPUT));
            return std::string("{\"ok\":") + (sent == 4 ? "true" : "false") + "}";
        }
        if (path == "/api/open-url") {
            std::string url = tc::extractJsonString(body, "url");
            if (url.rfind("https://github.com/trx7111/Kimerra", 0) != 0) {
                return R"({"ok":false,"error":"blocked_url"})";
            }
            std::wstring wurl = tc::utf8ToWide(url);
            HINSTANCE hi = ShellExecuteW(nullptr, L"open", wurl.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
            bool ok = reinterpret_cast<INT_PTR>(hi) > 32;
            return std::string("{\"ok\":") + (ok ? "true" : "false") + "}";
        }
        if (path == "/api/updater/check") {
            return updater.checkLatestJson();
        }
        if (path == "/api/stats/users") {
            bool claimed = tc::extractJsonBool(body, "alreadyClaimed", false);
            std::string clientHash = tc::extractJsonString(body, "clientHash");
            bool force = tc::extractJsonBool(body, "force", false);
            return updater.queryUniqueUsersJson(claimed, clientHash, force);
        }
        if (path == "/api/updater/progress") {
            return updater.getProgressJson();
        }
        if (path == "/api/updater/install") {
            std::string dlUrl = tc::extractJsonString(body, "downloadUrl");
            return updater.startDownloadAndApply(
                dlUrl,
                [&]() { quitRequested.store(true); },
#ifdef YT_PORTABLE
                [&](const std::wstring& newExe, std::function<void(int)> onSubPct) -> bool {
                    return tc::exportPortableProfileForUpdate(portableSession, newExe, onSubPct);
                }
#else
                nullptr
#endif
            );
        }
        if (path == "/api/telemost/update-check") {
#ifdef YT_PORTABLE
            return tc::checkTelemostPortableUpdate(portableSession);
#else
            return updater.checkTelemostPatchUpdateJson(telemostExe);
#endif
        }
        if (path == "/api/telemost/update-progress") {
#ifdef YT_PORTABLE
            return tc::getTelemostPortableUpdateProgress();
#else
            return updater.getTelemostPatchProgressJson();
#endif
        }
        if (path == "/api/telemost/update-install") {
            std::string dlUrl = tc::extractJsonString(body, "downloadUrl");
            std::string sha = tc::extractJsonString(body, "sha256");
#ifdef YT_PORTABLE
            return tc::startTelemostPortableUpdate(portableSession, dlUrl, sha, [&]() {
                restartRequested.store(true);
                quitRequested.store(true);
            });
#else
            return updater.startTelemostPatchUpdate(dlUrl, sha, [&]() {
                quitRequested.store(true);
            });
#endif
        }
        if (path == "/api/system/prefs") {
            size_t tmpPos = 0;
            if (tc::findJsonKeyPos(body, "gpuAccel", tmpPos)) {
                bool g = tc::extractJsonBool(body, "gpuAccel", gpuAccelPref);
#ifdef YT_PORTABLE
                tc::writePortableGpuAccel(portableSession, g);
#else
                writePatchGpuAccelPref(g);
#endif
                gpuAccelPref = g;
            }
            if (tc::findJsonKeyPos(body, "autoStart", tmpPos)) {
                bool a = tc::extractJsonBool(body, "autoStart", false);
                writeAutoStartPref(a);
            }
            return std::string("{\"ok\":true,\"gpuAccel\":") + (gpuAccelPref ? "true" : "false") +
                   ",\"autoStart\":" + (readAutoStartPref() ? "true" : "false") +
                   ",\"isPortable\":" + (tc::YT_IS_PORTABLE ? "true" : "false") + "}";
        }
        if (path == "/api/app/restart") {
            restartRequested.store(true);
            quitRequested.store(true);
            return R"({"ok":true})";
        }
        if (path == "/api/app/quit") {
            quitRequested.store(true);
            return R"({"ok":true})";
        }
        return R"({"ok":false,"error":"not_found"})";
    });

    // Watchdog loop: cleanly detect app exit, tray quit, or explicit /api/app/quit
    while (WaitForSingleObject(pi.hProcess, 120) == WAIT_TIMEOUT) {
        if (quitRequested.load() || callMgr.isAppClosing()) {
#ifdef YT_PORTABLE
            tc::showPortableClosingSplash();
#endif
            if (quitRequested.load()) {
                auto stNow = callMgr.getStatus();
                if (stNow.callWindowOpen) {
                    callMgr.performAction("leave");
                    Sleep(120);
                }
            }
            overlay.stop();
            streamPreview.stop();
            remoteInput.disableAndRelease();
            hdStream.stop();
            callMgr.removeAllTrayIcons();
            callMgr.restoreAndPause();
            hotkeys.stop();
            cdp.stop();
            if (quitRequested.load()) {
                HWND mh = callMgr.getMainHwnd();
                if (mh && IsWindow(mh)) PostMessageW(mh, WM_CLOSE, 0, 0);
            }
            bool exitedCleanly = false;
            for (int w = 0; w < 8; ++w) {
#ifdef YT_PORTABLE
                tc::updatePortableClosingSplash(14 + w, L"\u0417\u0430\u0432\u0435\u0440\u0448\u0435\u043d\u0438\u0435 Yandex Telemost...");
#endif
                if (WaitForSingleObject(pi.hProcess, 100) == WAIT_OBJECT_0) {
                    exitedCleanly = true;
                    break;
                }
            }
            if (!exitedCleanly) {
                terminateProcessTree(pi.dwProcessId);
                WaitForSingleObject(pi.hProcess, 800);
            }
            callMgr.removeAllTrayIcons();
            break;
        }
    }

    // Clean teardown: restore audio & window styles, stop background threads
#ifdef YT_PORTABLE
    tc::showPortableClosingSplash();
    tc::updatePortableClosingSplash(28, L"\u041e\u0441\u0442\u0430\u043d\u043e\u0432\u043a\u0430 \u0441\u043b\u0443\u0436\u0431 Kimerra...");
#endif
    if (hJob) {
        CloseHandle(hJob);
        hJob = nullptr;
    }
    if (timerActive) {
        timeEndPeriod(1);
        timerActive = false;
    }
    deafener.setDeafened(false);
    overlay.stop();
    streamPreview.stop();
    remoteInput.disableAndRelease();
    mediaProxy.stop();
    hdStream.stop();
    hotkeys.stop();
    cdp.stop();
    callMgr.stop();

    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    if (hJob) CloseHandle(hJob);
#ifdef YT_PORTABLE
    tc::finalizePortableRuntime(portableSession, restartRequested.load(), quitRequested.load());
#endif
    WSACleanup();
    if (hMutex) CloseHandle(hMutex);
#ifndef YT_PORTABLE
    if (restartRequested.load()) {
        std::wstring selfExe = getSelfExePath();
        STARTUPINFOW rsi{};
        rsi.cb = sizeof(rsi);
        PROCESS_INFORMATION rpi{};
        std::wstring cmd = L"\"" + selfExe + L"\"";
        if (CreateProcessW(selfExe.c_str(), cmd.data(), nullptr, nullptr, FALSE, 0, nullptr, nullptr, &rsi, &rpi)) {
            CloseHandle(rpi.hThread);
            CloseHandle(rpi.hProcess);
        }
    }
#endif
    return 0;
}
