#include "portable.h"
#include "portable_format.h"
#include "portable_archive.h"
#include "json_util.h"
#include "../res/resource.h"

#include <objidl.h>
#include <gdiplus.h>
#include <shlobj.h>
#include <tlhelp32.h>
#include <algorithm>
#include <atomic>
#include <cstring>
#include <mutex>
#include <thread>
#include <vector>

namespace tc {

namespace {

struct SplashState {
    std::atomic<bool> running{false};
    std::atomic<bool> redrawPending{false};
    std::atomic<int> percent{0};
    std::mutex mtx;
    std::wstring subtitle = L"Zero-Trace Standalone Edition";
    std::wstring status = L"\u041f\u043e\u0434\u0433\u043e\u0442\u043e\u0432\u043a\u0430 Portable \u0441\u0440\u0435\u0434\u044b...";
    std::atomic<HWND> hwnd{nullptr};
    std::atomic<DWORD> tid{0};
    HANDLE readyEvt = nullptr;
    std::thread th;
};

constexpr UINT WM_SPLASH_REDRAW = WM_APP + 55;

void drawSplash(SplashState* st) {
    st->redrawPending.store(false);
    HWND hwnd = st->hwnd.load();
    if (!hwnd || !IsWindow(hwnd)) return;

    int pct = st->percent.load();
    std::wstring status, subtitle;
    {
        std::lock_guard<std::mutex> lk(st->mtx);
        status = st->status;
        subtitle = st->subtitle;
    }

    const int W = 420, H = 156;
    HDC sdc = GetDC(nullptr);
    HDC mdc = CreateCompatibleDC(sdc);
    BITMAPINFO bmi{};
    bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
    bmi.bmiHeader.biWidth = W;
    bmi.bmiHeader.biHeight = -H;
    bmi.bmiHeader.biPlanes = 1;
    bmi.bmiHeader.biBitCount = 32;
    bmi.bmiHeader.biCompression = BI_RGB;
    void* bits = nullptr;
    HBITMAP hBmp = CreateDIBSection(sdc, &bmi, DIB_RGB_COLORS, &bits, nullptr, 0);
    HGDIOBJ old = SelectObject(mdc, hBmp);
    if (bits) std::memset(bits, 0, static_cast<size_t>(W) * H * 4);

    {
        Gdiplus::Graphics g(mdc);
        g.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
        g.SetTextRenderingHint(Gdiplus::TextRenderingHintAntiAliasGridFit);

        auto roundRect = [](Gdiplus::GraphicsPath& p, float x, float y, float w, float h, float r) {
            float d = r * 2.0f;
            p.AddArc(x, y, d, d, 180.0f, 90.0f);
            p.AddArc(x + w - d, y, d, d, 270.0f, 90.0f);
            p.AddArc(x + w - d, y + h - d, d, d, 0.0f, 90.0f);
            p.AddArc(x, y + h - d, d, d, 90.0f, 90.0f);
            p.CloseFigure();
        };

        Gdiplus::GraphicsPath bg;
        roundRect(bg, 2.0f, 2.0f, static_cast<float>(W - 4), static_cast<float>(H - 4), 14.0f);
        Gdiplus::SolidBrush fill(Gdiplus::Color(246, 22, 23, 28));
        g.FillPath(&fill, &bg);
        Gdiplus::Pen border(Gdiplus::Color(150, 78, 242, 137), 1.4f);
        g.DrawPath(&border, &bg);

        float titleX = 24.0f;
        HMODULE mod = GetModuleHandleW(nullptr);
        HRSRC hr = FindResourceW(mod, MAKEINTRESOURCEW(IDR_LOGO_PNG), RT_RCDATA);
        if (hr) {
            HGLOBAL hg = LoadResource(mod, hr);
            DWORD sz = hg ? SizeofResource(mod, hr) : 0;
            const void* ptr = hg ? LockResource(hg) : nullptr;
            if (ptr && sz > 0) {
                HGLOBAL hMem = GlobalAlloc(GMEM_MOVEABLE, sz);
                if (hMem) {
                    void* dst = GlobalLock(hMem);
                    if (dst) {
                        std::memcpy(dst, ptr, sz);
                        GlobalUnlock(hMem);
                        IStream* stm = nullptr;
                        if (SUCCEEDED(CreateStreamOnHGlobal(hMem, TRUE, &stm)) && stm) {
                            Gdiplus::Bitmap* bmp = Gdiplus::Bitmap::FromStream(stm);
                            if (bmp && bmp->GetLastStatus() == Gdiplus::Ok) {
                                g.SetInterpolationMode(Gdiplus::InterpolationModeHighQualityBicubic);
                                g.DrawImage(bmp, 22.0f, 20.0f, 52.0f, 52.0f);
                                titleX = 86.0f;
                            }
                            delete bmp;
                            stm->Release();
                        } else {
                            GlobalFree(hMem);
                        }
                    } else {
                        GlobalFree(hMem);
                    }
                }
            }
        }

        Gdiplus::FontFamily ff(L"Segoe UI");
        Gdiplus::Font fTitle(&ff, 20.0f, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);
        Gdiplus::Font fSub(&ff, 12.5f, Gdiplus::FontStyleRegular, Gdiplus::UnitPixel);
        Gdiplus::Font fPct(&ff, 12.0f, Gdiplus::FontStyleBold, Gdiplus::UnitPixel);

        Gdiplus::SolidBrush wb(Gdiplus::Color(255, 255, 255, 255));
        Gdiplus::SolidBrush sb(Gdiplus::Color(255, 178, 186, 198));
        Gdiplus::SolidBrush acc(Gdiplus::Color(255, 78, 242, 137));

        g.DrawString(L"Kimerra Portable", -1, &fTitle, Gdiplus::PointF(titleX, 20.0f), &wb);
        g.DrawString(subtitle.c_str(), -1, &fSub, Gdiplus::PointF(titleX + 1.0f, 47.0f), &acc);

        Gdiplus::RectF stRect(24.0f, 84.0f, static_cast<float>(W - 110), 22.0f);
        g.DrawString(status.c_str(), -1, &fSub, stRect, nullptr, &sb);

        std::wstring pctTxt = std::to_wstring(pct) + L"%";
        Gdiplus::StringFormat rsf;
        rsf.SetAlignment(Gdiplus::StringAlignmentFar);
        Gdiplus::RectF pctRect(static_cast<float>(W - 100), 84.0f, 76.0f, 22.0f);
        g.DrawString(pctTxt.c_str(), -1, &fPct, pctRect, &rsf, &wb);

        Gdiplus::GraphicsPath track;
        roundRect(track, 24.0f, 114.0f, static_cast<float>(W - 48), 10.0f, 5.0f);
        Gdiplus::SolidBrush tb(Gdiplus::Color(255, 43, 46, 56));
        g.FillPath(&tb, &track);

        float barW = (std::max)(8.0f, (static_cast<float>(W - 48) * (std::max)(0, (std::min)(100, pct))) / 100.0f);
        if (pct > 0) {
            Gdiplus::GraphicsPath bar;
            roundRect(bar, 24.0f, 114.0f, barW, 10.0f, 5.0f);
            Gdiplus::LinearGradientBrush bb(
                Gdiplus::PointF(24.0f, 114.0f),
                Gdiplus::PointF(24.0f + barW, 114.0f),
                Gdiplus::Color(255, 88, 85, 246),
                Gdiplus::Color(255, 78, 242, 137)
            );
            g.FillPath(&bb, &bar);
        }
    }

    RECT wa{};
    SystemParametersInfoW(SPI_GETWORKAREA, 0, &wa, 0);
    POINT pt{wa.left + ((wa.right - wa.left) - W) / 2, wa.top + ((wa.bottom - wa.top) - H) / 2};
    SIZE sz{W, H};
    POINT src{0, 0};
    BLENDFUNCTION bf{AC_SRC_OVER, 0, 255, AC_SRC_ALPHA};
    UpdateLayeredWindow(hwnd, sdc, &pt, &sz, mdc, &src, 0, &bf, ULW_ALPHA);
    if (!IsWindowVisible(hwnd)) ShowWindow(hwnd, SW_SHOW);

    SelectObject(mdc, old);
    DeleteObject(hBmp);
    DeleteDC(mdc);
    ReleaseDC(nullptr, sdc);
}

LRESULT CALLBACK splashProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    auto* st = reinterpret_cast<SplashState*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
    if (msg == WM_NCCREATE) {
        auto* cs = reinterpret_cast<CREATESTRUCTW*>(lParam);
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(cs->lpCreateParams));
        return TRUE;
    }
    if (msg == WM_SPLASH_REDRAW && st) {
        drawSplash(st);
        return 0;
    }
    if (msg == WM_CLOSE) {
        DestroyWindow(hwnd);
        return 0;
    }
    if (msg == WM_DESTROY) {
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(hwnd, msg, wParam, lParam);
}

void startSplash(SplashState& st) {
    if (st.th.joinable()) st.th.join();
    st.running.store(true);
    st.redrawPending.store(false);
    st.hwnd.store(nullptr);
    st.tid.store(0);
    st.readyEvt = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    st.th = std::thread([&st]() {
        Gdiplus::GdiplusStartupInput gi;
        ULONG_PTR tok = 0;
        Gdiplus::GdiplusStartup(&tok, &gi, nullptr);
        WNDCLASSEXW wc{};
        wc.cbSize = sizeof(wc);
        wc.lpfnWndProc = splashProc;
        wc.hInstance = GetModuleHandleW(nullptr);
        wc.lpszClassName = L"KimerraPortableSplash";
        RegisterClassExW(&wc);
        HWND hw = CreateWindowExW(WS_EX_TOPMOST | WS_EX_LAYERED | WS_EX_TOOLWINDOW,
                                  wc.lpszClassName, L"Kimerra Portable", WS_POPUP,
                                  0, 0, 420, 156, nullptr, nullptr, wc.hInstance, &st);
        st.hwnd.store(hw);
        st.tid.store(GetCurrentThreadId());
        if (st.readyEvt) SetEvent(st.readyEvt);
        drawSplash(&st);
        MSG msg{};
        while (st.running.load() && GetMessageW(&msg, nullptr, 0, 0) > 0) {
            if (msg.message == WM_SPLASH_REDRAW) drawSplash(&st);
            else { TranslateMessage(&msg); DispatchMessageW(&msg); }
        }
        HWND curHw = st.hwnd.exchange(nullptr);
        if (curHw && IsWindow(curHw)) DestroyWindow(curHw);
        UnregisterClassW(wc.lpszClassName, wc.hInstance);
        if (tok) Gdiplus::GdiplusShutdown(tok);
    });
    if (st.readyEvt) {
        WaitForSingleObject(st.readyEvt, 1500);
        CloseHandle(st.readyEvt);
        st.readyEvt = nullptr;
    }
}

void updateSplash(SplashState& st, int pct, const std::wstring& txt) {
    st.percent.store(pct);
    {
        std::lock_guard<std::mutex> lk(st.mtx);
        st.status = txt;
    }
    HWND hw = st.hwnd.load();
    if (hw && !st.redrawPending.exchange(true)) {
        PostMessageW(hw, WM_SPLASH_REDRAW, 0, 0);
    }
}

void stopSplash(SplashState& st) {
    st.running.store(false);
    HWND hw = st.hwnd.load();
    if (hw && IsWindow(hw)) PostMessageW(hw, WM_CLOSE, 0, 0);
    DWORD t = st.tid.load();
    if (t) PostThreadMessageW(t, WM_QUIT, 0, 0);
    if (st.th.joinable()) st.th.join();
    st.tid.store(0);
    st.hwnd.store(nullptr);
}

struct JunctionMapping {
    std::wstring junctionPath;
    std::wstring targetPath;
    std::wstring backupPath;
    std::wstring parentDir;
    bool parentCreated = false;
};

struct HostInstallCheck {
    std::wstring dir;
    bool hadExeBefore = false;
};

struct PortableInternal {
    std::wstring selfExe;
    std::wstring sandboxDir;
    std::wstring hostRegBackup;
    std::string hostRunVal = "<ABSENT>";
    prt::PortableFooter footer{};
    std::vector<JunctionMapping> junctions;
    std::vector<HostInstallCheck> hostInstalls;
    uint64_t appExeSize = 0;
    FILETIME appExeMtime{};
    bool hadHostTelemost = false;
};

PortableInternal g_pi;
SplashState g_closeSplash;

bool getFileSizeAndMtime(const std::wstring& path, uint64_t& outSz, FILETIME& outFt) {
    WIN32_FILE_ATTRIBUTE_DATA fad{};
    if (!GetFileAttributesExW(path.c_str(), GetFileExInfoStandard, &fad)) return false;
    outSz = (static_cast<uint64_t>(fad.nFileSizeHigh) << 32) | fad.nFileSizeLow;
    outFt = fad.ftLastWriteTime;
    return true;
}

bool includeRuntimeRepackFile(const std::string& relLower) {
    if (relLower == "telecord.exe" || relLower == "yantrixcord.exe" || relLower == "portableyantrixcord.exe" ||
        relLower == "kimerra.exe" || relLower == "kimerraportable.exe" || relLower == "kimerraportablestub.exe") return false;
    if (relLower == "yandextelemostupdateservice.exe" || relLower == "service_update.exe" || relLower == "updater.exe") return false;
    if (relLower.rfind("yandex\\telemetry", 0) == 0) return false;
    if (relLower.size() >= 4) {
        std::string ext = relLower.substr(relLower.size() - 4);
        if (ext == ".tmp" || ext == ".log" || ext == ".bak") return false;
    }
    return true;
}

void removeTelemostHostShortcuts() {
    auto cleanDir = [](const std::wstring& dir) {
        if (dir.empty()) return;
        for (const wchar_t* pat : {
                L"\\*\u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442*.lnk",
                L"\\*Telemost*.lnk"
            }) {
            WIN32_FIND_DATAW fd{};
            HANDLE h = FindFirstFileW((dir + pat).c_str(), &fd);
            if (h != INVALID_HANDLE_VALUE) {
                do {
                    if (!(fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)) {
                        DeleteFileW((dir + L"\\" + fd.cFileName).c_str());
                    }
                } while (FindNextFileW(h, &fd));
                FindClose(h);
            }
        }
    };
    wchar_t p[MAX_PATH]{};
    for (int csidl : {CSIDL_DESKTOPDIRECTORY, CSIDL_COMMON_DESKTOPDIRECTORY}) {
        if (SHGetFolderPathW(nullptr, csidl, nullptr, SHGFP_TYPE_CURRENT, p) == S_OK) {
            cleanDir(p);
        }
    }
    for (int csidl : {CSIDL_PROGRAMS, CSIDL_COMMON_PROGRAMS}) {
        if (SHGetFolderPathW(nullptr, csidl, nullptr, SHGFP_TYPE_CURRENT, p) == S_OK) {
            cleanDir(p);
            cleanDir(std::wstring(p) + L"\\Yandex\\Telemost");
            cleanDir(std::wstring(p) + L"\\Yandex");
            RemoveDirectoryW((std::wstring(p) + L"\\Yandex\\Telemost").c_str());
            RemoveDirectoryW((std::wstring(p) + L"\\Yandex").c_str());
        }
    }
}

void deleteKeyIfEmpty(HKEY root, const std::wstring& subKey) {
    HKEY hk = nullptr;
    if (RegOpenKeyExW(root, subKey.c_str(), 0, KEY_READ, &hk) != ERROR_SUCCESS) return;
    DWORD subKeys = 0, vals = 0;
    bool empty = (RegQueryInfoKeyW(hk, nullptr, nullptr, nullptr, &subKeys, nullptr, nullptr, &vals, nullptr, nullptr, nullptr, nullptr) == ERROR_SUCCESS &&
                  subKeys == 0 && vals == 0);
    RegCloseKey(hk);
    if (empty) RegDeleteKeyW(root, subKey.c_str());
}

bool validateTelemostRuntimeDir(const std::wstring& dir) {
    if (dir.empty()) return false;
    auto checkMinSize = [](const std::wstring& path, uint64_t minBytes) -> bool {
        WIN32_FILE_ATTRIBUTE_DATA fad{};
        if (!GetFileAttributesExW(path.c_str(), GetFileExInfoStandard, &fad)) return false;
        if (fad.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) return false;
        uint64_t sz = (static_cast<uint64_t>(fad.nFileSizeHigh) << 32) | fad.nFileSizeLow;
        return sz >= minBytes;
    };
    if (!checkMinSize(dir + L"\\YandexTelemost.exe", 5ULL * 1024 * 1024)) return false;
    if (!checkMinSize(dir + L"\\QtWebEngineProcess.exe", 10ULL * 1024)) return false;
    for (const wchar_t* reqDll : {
            L"Qt6Core.dll", L"Qt6Gui.dll", L"Qt6Widgets.dll",
            L"Qt6Quick.dll", L"Qt6WebEngineCore.dll", L"Qt6Network.dll"
        }) {
        if (!checkMinSize(dir + L"\\" + reqDll, 1024)) return false;
    }
    int dllCount = 0;
    WIN32_FIND_DATAW fd{};
    HANDLE hf = FindFirstFileW((dir + L"\\*.dll").c_str(), &fd);
    if (hf != INVALID_HANDLE_VALUE) {
        do {
            if (!(fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)) ++dllCount;
        } while (FindNextFileW(hf, &fd));
        FindClose(hf);
    }
    return dllCount >= 15;
}

std::wstring findTelemostDirRecursive(const std::wstring& root, int depth) {
    if (depth < 0 || root.empty()) return L"";
    if (prt::pathExistsAny(root + L"\\YandexTelemost.exe")) return root;
    if (depth == 0) return L"";
    WIN32_FIND_DATAW fd{};
    HANDLE h = FindFirstFileW((root + L"\\*").c_str(), &fd);
    if (h == INVALID_HANDLE_VALUE) return L"";
    std::wstring found;
    do {
        if (!(fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)) continue;
        if (wcscmp(fd.cFileName, L".") == 0 || wcscmp(fd.cFileName, L"..") == 0) continue;
        found = findTelemostDirRecursive(root + L"\\" + fd.cFileName, depth - 1);
        if (!found.empty()) break;
    } while (FindNextFileW(h, &fd));
    FindClose(h);
    return found;
}

bool registryKeyHasContent(HKEY root, const std::wstring& subKey) {
    HKEY hk = nullptr;
    if (RegOpenKeyExW(root, subKey.c_str(), 0, KEY_READ, &hk) != ERROR_SUCCESS) return false;
    DWORD subKeys = 0, vals = 0;
    bool hasContent = (RegQueryInfoKeyW(hk, nullptr, nullptr, nullptr, &subKeys, nullptr, nullptr, &vals, nullptr, nullptr, nullptr, nullptr) == ERROR_SUCCESS &&
                       (subKeys > 0 || vals > 0));
    RegCloseKey(hk);
    return hasContent;
}

void removeInstallerFilesInDir(const std::wstring& dir) {
    if (dir.empty()) return;
    for (const wchar_t* pat : {L"\\*.msi", L"\\*.msp"}) {
        WIN32_FIND_DATAW fd{};
        HANDLE h = FindFirstFileW((dir + pat).c_str(), &fd);
        if (h != INVALID_HANDLE_VALUE) {
            do {
                if (!(fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)) {
                    DeleteFileW((dir + L"\\" + fd.cFileName).c_str());
                }
            } while (FindNextFileW(h, &fd));
            FindClose(h);
        }
    }
}

std::string readRunKeyValue() {
    HKEY hRun = nullptr;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, KEY_READ, &hRun) != ERROR_SUCCESS) {
        return "<ABSENT>";
    }
    wchar_t buf[1024]{};
    DWORD sz = sizeof(buf);
    DWORD type = 0;
    LSTATUS st = RegQueryValueExW(hRun, L"Yandex.Telemost", nullptr, &type, reinterpret_cast<BYTE*>(buf), &sz);
    RegCloseKey(hRun);
    if (st != ERROR_SUCCESS || (type != REG_SZ && type != REG_EXPAND_SZ)) return "<ABSENT>";
    return wideToUtf8(buf);
}

void restoreRunKeyValue(const std::string& val) {
    HKEY hRun = nullptr;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, KEY_WRITE, &hRun) != ERROR_SUCCESS) {
        return;
    }
    if (val == "<ABSENT>") {
        RegDeleteValueW(hRun, L"Yandex.Telemost");
    } else {
        std::wstring wv = utf8ToWide(val);
        RegSetValueExW(hRun, L"Yandex.Telemost", 0, REG_SZ,
                       reinterpret_cast<const BYTE*>(wv.c_str()),
                       static_cast<DWORD>((wv.size() + 1) * sizeof(wchar_t)));
    }
    RegCloseKey(hRun);
}

void seedPortableTelemostRegistry() {
    HKEY hKey = nullptr;
    if (RegCreateKeyExW(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", 0, nullptr, 0, KEY_WRITE, nullptr, &hKey, nullptr) == ERROR_SUCCESS) {
        auto setStr = [&](const wchar_t* name, const wchar_t* val) {
            RegSetValueExW(hKey, name, 0, REG_SZ, reinterpret_cast<const BYTE*>(val),
                           static_cast<DWORD>((wcslen(val) + 1) * sizeof(wchar_t)));
        };
        auto setDword = [&](const wchar_t* name, DWORD val) {
            RegSetValueExW(hKey, name, 0, REG_DWORD, reinterpret_cast<const BYTE*>(&val), sizeof(val));
        };
        setStr(L"AutoUpdate", L"false");
        setDword(L"AutoUpdateEnabled", 0);
        setDword(L"SettingsAppUpdateAutoDownload", 0);
        setStr(L"AutostartMode", L"Off");
        setStr(L"AutostartInitialized", L"true");
        setStr(L"CloseAction", L"Quit");
        RegCloseKey(hKey);
    }
}

void blockTelemostSetupMsi(const std::wstring& localYtDir) {
    if (localYtDir.empty()) return;
    std::wstring msiPath = localYtDir + L"\\Setup.msi";
    DWORD attr = GetFileAttributesW(msiPath.c_str());
    if (attr != INVALID_FILE_ATTRIBUTES && !(attr & FILE_ATTRIBUTE_DIRECTORY)) {
        SetFileAttributesW(msiPath.c_str(), FILE_ATTRIBUTE_NORMAL);
        DeleteFileW(msiPath.c_str());
    }
    CreateDirectoryW(msiPath.c_str(), nullptr);
    SetFileAttributesW(msiPath.c_str(), FILE_ATTRIBUTE_READONLY | FILE_ATTRIBUTE_HIDDEN);
}

void removeTelemostSetupMsiBlocker(const std::wstring& localYtDir) {
    if (localYtDir.empty()) return;
    std::wstring msiPath = localYtDir + L"\\Setup.msi";
    DWORD attr = GetFileAttributesW(msiPath.c_str());
    if (attr != INVALID_FILE_ATTRIBUTES) {
        SetFileAttributesW(msiPath.c_str(), FILE_ATTRIBUTE_NORMAL);
        if (attr & FILE_ATTRIBUTE_DIRECTORY) {
            prt::deleteDirRecursiveSafe(msiPath);
        } else {
            DeleteFileW(msiPath.c_str());
        }
    }
}

bool shouldIncludeProfileFile(const std::string& relLower) {
    // Critical: preserve Chromium LevelDB LocalStorage / IndexedDB WAL (*.log), CURRENT, MANIFEST-* and *.ldb
    if (relLower.find("\\local storage\\") != std::string::npos ||
        relLower.find("\\session storage\\") != std::string::npos ||
        relLower.find("\\indexeddb\\") != std::string::npos ||
        relLower.find("\\leveldb\\") != std::string::npos) {
        if (relLower.size() >= 5 && relLower.compare(relLower.size() - 5, 5, "\\lock") == 0) return false;
        return true;
    }
    auto containsSeg = [&](const std::string& s) {
        return relLower.find("\\" + s + "\\") != std::string::npos || relLower.find(s + "\\") == 0;
    };
    if (containsSeg("cache") || containsSeg("gpucache") || containsSeg("code cache") ||
        containsSeg("dawncache") || containsSeg("graphitedawncache") ||
        containsSeg("dawngraphitecache") || containsSeg("dawnwebgpucache") ||
        containsSeg("shadercache") || containsSeg("grshadercache") ||
        containsSeg("cachestorage") || containsSeg("scriptcache") ||
        containsSeg("videodecodestats") || containsSeg("media cache") ||
        containsSeg("component_crx_cache") ||
        containsSeg("dumps") || containsSeg("log") ||
        containsSeg(".sentry-native") || containsSeg("crashpad")) {
        return false;
    }
    if (relLower == "setup.msi" || relLower.find("\\setup.msi") != std::string::npos) return false;
    if (relLower.size() >= 4) {
        std::string ext = relLower.substr(relLower.size() - 4);
        if (ext == ".log" || ext == ".tmp" || ext == ".old" || ext == ".bak" ||
            ext == ".msi" || ext == ".msp" || ext == ".cab" || ext == ".exe" || ext == ".dll") return false;
    }
    return true;
}

bool extractFlushExeAndLaunch(const std::wstring& cfgPath) {
    HMODULE mod = GetModuleHandleW(nullptr);
    HRSRC hr = FindResourceW(mod, MAKEINTRESOURCEW(IDR_FLUSH_EXE), RT_RCDATA);
    if (!hr) return false;
    HGLOBAL hg = LoadResource(mod, hr);
    if (!hg) return false;
    DWORD sz = SizeofResource(mod, hr);
    const void* ptr = LockResource(hg);
    if (!ptr || sz == 0) return false;

    wchar_t tempDir[MAX_PATH]{};
    GetTempPathW(MAX_PATH, tempDir);
    std::wstring flushPath = std::wstring(tempDir) + L"ytc_flush_" + std::to_wstring(GetCurrentProcessId()) + L".exe";
    HANDLE hf = CreateFileW(flushPath.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf == INVALID_HANDLE_VALUE) return false;
    DWORD wr = 0;
    BOOL ok = WriteFile(hf, ptr, sz, &wr, nullptr) && wr == sz;
    CloseHandle(hf);
    if (!ok) { DeleteFileW(flushPath.c_str()); return false; }

    STARTUPINFOW si{};
    si.cb = sizeof(si);
    PROCESS_INFORMATION pi{};
    std::wstring cl = L"\"" + flushPath + L"\" \"" + cfgPath + L"\"";
    if (CreateProcessW(flushPath.c_str(), cl.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr, tempDir, &si, &pi)) {
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
        return true;
    }
    return false;
}

} // namespace

bool initPortableRuntime(HINSTANCE, HICON, PortableSession& session, std::string& outErr) {
    wchar_t selfPath[MAX_PATH]{};
    GetModuleFileNameW(nullptr, selfPath, MAX_PATH);
    g_pi.selfExe = selfPath;

    HANDLE hSelf = CreateFileW(selfPath, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hSelf == INVALID_HANDLE_VALUE) {
        outErr = "Cannot open self executable";
        return false;
    }
    LARGE_INTEGER exeSz{};
    GetFileSizeEx(hSelf, &exeSz);
    if (!prt::readFooterFromFile(hSelf, static_cast<uint64_t>(exeSz.QuadPart), g_pi.footer)) {
        CloseHandle(hSelf);
        outErr = "Portable runtime payload footer not found inside executable";
        return false;
    }

    wchar_t tempBase[MAX_PATH]{};
    GetTempPathW(MAX_PATH, tempBase);
    DWORD pid = GetCurrentProcessId();
    std::wstring sandbox = std::wstring(tempBase) + L"KimerraRT";
    if (prt::pathExistsAny(sandbox)) {
        prt::deleteDirRecursiveSafe(sandbox);
    }
    if (prt::pathExistsAny(sandbox)) {
        sandbox = std::wstring(tempBase) + L"KimerraRT_" + std::to_wstring(pid);
        prt::deleteDirRecursiveSafe(sandbox);
    }
    prt::ensureDirectoryTree(sandbox);
    g_pi.sandboxDir = sandbox;

    session.active = true;
    session.sandboxDir = sandbox;
    session.appDir = sandbox + L"\\app";
    session.profileDir = sandbox + L"\\profile";
    session.telemostExePath = session.appDir + L"\\YandexTelemost.exe";

    SplashState splash;
    startSplash(splash);
    updateSplash(splash, 5, L"\u0420\u0430\u0441\u043f\u0430\u043a\u043e\u0432\u043a\u0430 Yandex Telemost Runtime...");

    bool exOk = prt::extractChunkedArchiveFromHandle(
        hSelf,
        g_pi.footer.runtimeOffset,
        g_pi.footer.runtimeSize,
        g_pi.footer.runtimeCrc,
        session.appDir,
        [&](int pct) {
            updateSplash(splash, (std::min)(82, (pct * 82) / 100), L"\u0420\u0430\u0441\u043f\u0430\u043a\u043e\u0432\u043a\u0430 Yandex Telemost Runtime...");
        }
    );

    if (!exOk || !prt::pathExistsAny(session.telemostExePath)) {
        CloseHandle(hSelf);
        stopSplash(splash);
        prt::deleteDirRecursiveSafe(sandbox);
        outErr = "Failed to extract embedded Telemost runtime";
        return false;
    }

    prt::ensureDirectoryTree(session.profileDir + L"\\local_yt");
    prt::ensureDirectoryTree(session.profileDir + L"\\local_tm");
    prt::ensureDirectoryTree(session.profileDir + L"\\roaming_tm");

    if (g_pi.footer.profileSize > 16) {
        updateSplash(splash, 86, L"\u0412\u043e\u0441\u0441\u0442\u0430\u043d\u043e\u0432\u043b\u0435\u043d\u0438\u0435 \u0432\u0430\u0448\u0438\u0445 \u043d\u0430\u0441\u0442\u0440\u043e\u0435\u043a \u0438 \u0430\u043a\u043a\u0430\u0443\u043d\u0442\u0430...");
        prt::extractChunkedArchiveFromHandle(
            hSelf,
            g_pi.footer.profileOffset,
            g_pi.footer.profileSize,
            g_pi.footer.profileCrc,
            session.profileDir,
            nullptr
        );
    }
    CloseHandle(hSelf);
    blockTelemostSetupMsi(session.profileDir + L"\\local_yt");

    updateSplash(splash, 92, L"\u0418\u0437\u043e\u043b\u044f\u0446\u0438\u044f \u043e\u043a\u0440\u0443\u0436\u0435\u043d\u0438\u044f (Zero-Trace)...");

    // Snapshot host registry & prepare isolated portable registry
    g_pi.hostRegBackup = sandbox + L"\\host_reg.bin";
    bool hostRegExisted = prt::saveRegistryTreeToFile(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", g_pi.hostRegBackup);
    g_pi.hostRunVal = readRunKeyValue();
    RegDeleteTreeW(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost");

    std::wstring savedPortReg = session.profileDir + L"\\reg_tm.bin";
    if (prt::pathExistsAny(savedPortReg)) {
        prt::restoreRegistryTreeFromFile(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", savedPortReg);
    }
    seedPortableTelemostRegistry();

    wchar_t localApp[MAX_PATH]{}, roamApp[MAX_PATH]{};
    SHGetFolderPathW(nullptr, CSIDL_LOCAL_APPDATA, nullptr, SHGFP_TYPE_CURRENT, localApp);
    SHGetFolderPathW(nullptr, CSIDL_APPDATA, nullptr, SHGFP_TYPE_CURRENT, roamApp);

    g_pi.hadHostTelemost = hostRegExisted;
    g_pi.hostInstalls.clear();
    for (const std::wstring& d : {
            std::wstring(L"C:\\Program Files\\Yandex\\YandexTelemost"),
            std::wstring(L"C:\\Program Files (x86)\\Yandex\\YandexTelemost"),
            std::wstring(localApp) + L"\\Yandex\\YandexTelemost",
            std::wstring(localApp) + L"\\Programs\\Yandex\\YandexTelemost"
        }) {
        bool had = prt::pathExistsAny(d + L"\\YandexTelemost.exe");
        if (had) g_pi.hadHostTelemost = true;
        g_pi.hostInstalls.push_back({ d, had });
    }
    getFileSizeAndMtime(session.telemostExePath, g_pi.appExeSize, g_pi.appExeMtime);

    std::wstring localYandexParent = std::wstring(localApp) + L"\\Yandex";
    std::wstring roamYandexParent = std::wstring(roamApp) + L"\\Yandex";
    bool localParentExisted = prt::pathExistsAny(localYandexParent);
    bool roamParentExisted = prt::pathExistsAny(roamYandexParent);
    if (!localParentExisted) prt::ensureDirectoryTree(localYandexParent);
    if (!roamParentExisted) prt::ensureDirectoryTree(roamYandexParent);

    g_pi.junctions.clear();
    g_pi.junctions.push_back({localYandexParent + L"\\Yandex.Telemost", session.profileDir + L"\\local_yt", L"", localYandexParent, !localParentExisted});
    g_pi.junctions.push_back({localYandexParent + L"\\Telemost",        session.profileDir + L"\\local_tm", L"", localYandexParent, !localParentExisted});
    g_pi.junctions.push_back({roamYandexParent  + L"\\Telemost",        session.profileDir + L"\\roaming_tm", L"", roamYandexParent, !roamParentExisted});

    for (size_t i = 0; i < g_pi.junctions.size(); ++i) {
        auto& jm = g_pi.junctions[i];
        if (prt::pathExistsAny(jm.junctionPath)) {
            if (prt::isPathReparsePoint(jm.junctionPath)) {
                prt::removeNtfsJunction(jm.junctionPath);
            } else {
                std::wstring bak = jm.junctionPath + L".ytc_bak_" + std::to_wstring(pid);
                if (MoveFileW(jm.junctionPath.c_str(), bak.c_str())) {
                    jm.backupPath = bak;
                }
            }
        }
        if (!prt::createNtfsJunction(jm.junctionPath, jm.targetPath)) {
            // Rollback cleanly including current index i
            for (size_t j = 0; j <= i; ++j) {
                prt::removeNtfsJunction(g_pi.junctions[j].junctionPath);
                if (!g_pi.junctions[j].backupPath.empty()) {
                    MoveFileW(g_pi.junctions[j].backupPath.c_str(), g_pi.junctions[j].junctionPath.c_str());
                } else if (g_pi.junctions[j].parentCreated && !g_pi.junctions[j].parentDir.empty()) {
                    RemoveDirectoryW(g_pi.junctions[j].parentDir.c_str());
                }
            }
            prt::restoreRegistryTreeFromFile(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", g_pi.hostRegBackup);
            restoreRunKeyValue(g_pi.hostRunVal);
            stopSplash(splash);
            prt::deleteDirRecursiveSafe(sandbox);
            outErr = "Failed creating NTFS isolation junction (requires NTFS AppData volume)";
            return false;
        }
    }

    // Write watchdog manifest & spawn ytc_flush watchdog so even Task Manager termination restores host completely
    std::wstring cfgPath = sandbox + L"\\watchdog.cfg";
    {
        std::string j = "{\"parentPid\":" + std::to_string(pid) +
                        ",\"portableExe\":" + jsonEscape(wideToUtf8(g_pi.selfExe)) +
                        ",\"sandboxDir\":" + jsonEscape(wideToUtf8(sandbox)) +
                        ",\"regBackup\":" + jsonEscape(wideToUtf8(g_pi.hostRegBackup)) +
                        ",\"runVal\":" + jsonEscape(g_pi.hostRunVal) +
                        ",\"hadHostTelemost\":" + (g_pi.hadHostTelemost ? "1" : "0") +
                        ",\"runtimeOffset\":" + jsonEscape(std::to_string(g_pi.footer.runtimeOffset)) +
                        ",\"runtimeSize\":" + jsonEscape(std::to_string(g_pi.footer.runtimeSize)) +
                        ",\"runtimeCrc\":" + jsonEscape(std::to_string(g_pi.footer.runtimeCrc));
        for (size_t i = 0; i < g_pi.junctions.size(); ++i) {
            std::string k = std::to_string(i);
            j += ",\"j" + k + "\":" + jsonEscape(wideToUtf8(g_pi.junctions[i].junctionPath));
            j += ",\"b" + k + "\":" + jsonEscape(wideToUtf8(g_pi.junctions[i].backupPath));
            j += ",\"p" + k + "\":" + jsonEscape(wideToUtf8(g_pi.junctions[i].parentDir));
            j += ",\"c" + k + "\":" + (g_pi.junctions[i].parentCreated ? "1" : "0");
        }
        j += "}";
        HANDLE hf = CreateFileW(cfgPath.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (hf != INVALID_HANDLE_VALUE) {
            DWORD wr = 0;
            WriteFile(hf, j.data(), static_cast<DWORD>(j.size()), &wr, nullptr);
            CloseHandle(hf);
        }
    }
    extractFlushExeAndLaunch(cfgPath);

    updateSplash(splash, 100, L"\u0417\u0430\u043f\u0443\u0441\u043a Kimerra...");
    stopSplash(splash);
    return true;
}

void notifyPortableTelemostPid(const PortableSession&, DWORD) {
}

void showPortableClosingSplash() {
    if (g_closeSplash.running.load()) return;
    g_closeSplash.percent.store(12);
    {
        std::lock_guard<std::mutex> lk(g_closeSplash.mtx);
        g_closeSplash.subtitle = L"Zero-Trace \u2022 \u0417\u0430\u0432\u0435\u0440\u0448\u0435\u043d\u0438\u0435 \u0440\u0430\u0431\u043e\u0442\u044b";
        g_closeSplash.status = L"\u0417\u0430\u043a\u0440\u044b\u0442\u0438\u0435 Kimerra Portable...";
    }
    startSplash(g_closeSplash);
}

void updatePortableClosingSplash(int pct, const std::wstring& status) {
    if (!g_closeSplash.running.load()) return;
    updateSplash(g_closeSplash, pct, status);
}

void hidePortableClosingSplash() {
    if (g_closeSplash.running.load()) {
        stopSplash(g_closeSplash);
    }
}

bool readPortableGpuAccel(const PortableSession& session) {
    if (session.profileDir.empty()) return true;
    std::wstring cfg = session.profileDir + L"\\kimerra_launcher.json";
    HANDLE hf = CreateFileW(cfg.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf == INVALID_HANDLE_VALUE) return true;
    char buf[512]{};
    DWORD rd = 0;
    ReadFile(hf, buf, sizeof(buf) - 1, &rd, nullptr);
    CloseHandle(hf);
    if (rd == 0) return true;
    return extractJsonBool(std::string(buf, rd), "gpuAccel", true);
}

bool writePortableGpuAccel(const PortableSession& session, bool enabled) {
    if (session.profileDir.empty()) return false;
    prt::ensureDirectoryTree(session.profileDir);
    std::wstring cfg = session.profileDir + L"\\kimerra_launcher.json";
    std::string body = std::string("{\"gpuAccel\":") + (enabled ? "true" : "false") + "}";
    HANDLE hf = CreateFileW(cfg.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf == INVALID_HANDLE_VALUE) return false;
    DWORD wr = 0;
    BOOL ok = WriteFile(hf, body.data(), static_cast<DWORD>(body.size()), &wr, nullptr) && wr == body.size();
    CloseHandle(hf);
    return ok != FALSE;
}

static bool writeBinaryBlob(const std::wstring& path, const std::vector<uint8_t>& data) {
    HANDLE hf = CreateFileW(path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf == INVALID_HANDLE_VALUE) return false;
    const uint8_t* p = data.data();
    size_t rem = data.size();
    bool ok = true;
    while (rem > 0) {
        DWORD chunk = static_cast<DWORD>((std::min<size_t>)(rem, 4 * 1024 * 1024));
        DWORD wr = 0;
        if (!WriteFile(hf, p, chunk, &wr, nullptr) || wr != chunk) { ok = false; break; }
        p += wr;
        rem -= wr;
    }
    CloseHandle(hf);
    return ok;
}

bool exportPortableProfileForUpdate(PortableSession& session, const std::wstring& targetNewPortableExe) {
    if (!session.active || session.sandboxDir.empty()) return false;
    session.skipTrailerFlush = true;

    std::wstring flag = session.sandboxDir + L"\\skip_flush.flag";
    HANDLE hf = CreateFileW(flag.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf != INVALID_HANDLE_VALUE) CloseHandle(hf);

    std::wstring savedPortReg = session.profileDir + L"\\reg_tm.bin";
    prt::saveRegistryTreeToFile(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", savedPortReg);

    std::vector<uint8_t> profArch;
    uint32_t profCrc = 0, fc = 0;
    uint64_t raw = 0;
    if (!prt::writeChunkedArchive(session.profileDir, shouldIncludeProfileFile, profArch, profCrc, raw, fc) || profArch.empty()) {
        return false;
    }

    HANDLE hNew = CreateFileW(targetNewPortableExe.c_str(), GENERIC_READ | GENERIC_WRITE, 0, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hNew == INVALID_HANDLE_VALUE) return false;
    LARGE_INTEGER sz{};
    GetFileSizeEx(hNew, &sz);

    prt::PortableFooter nf{};
    bool hasFooter = prt::readFooterFromFile(hNew, static_cast<uint64_t>(sz.QuadPart), nf);
    if (!hasFooter) {
        // Stub-only update (KimerraPortableStub.exe): preserve embedded Telemost runtime without redownloading!
        HANDLE hSelf = CreateFileW(g_pi.selfExe.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (hSelf == INVALID_HANDLE_VALUE) { CloseHandle(hNew); return false; }
        LARGE_INTEGER selfSeek{};
        selfSeek.QuadPart = static_cast<LONGLONG>(g_pi.footer.runtimeOffset);
        SetFilePointerEx(hSelf, selfSeek, nullptr, FILE_BEGIN);

        LARGE_INTEGER dstEnd{};
        dstEnd.QuadPart = sz.QuadPart;
        SetFilePointerEx(hNew, dstEnd, nullptr, FILE_BEGIN);

        std::vector<uint8_t> buf(4 * 1024 * 1024);
        uint64_t rem = g_pi.footer.runtimeSize;
        bool copyOk = true;
        while (rem > 0) {
            DWORD chunk = static_cast<DWORD>((std::min<uint64_t>)(rem, buf.size()));
            DWORD rd = 0, wr = 0;
            if (!ReadFile(hSelf, buf.data(), chunk, &rd, nullptr) || rd == 0) { copyOk = false; break; }
            if (!WriteFile(hNew, buf.data(), rd, &wr, nullptr) || wr != rd) { copyOk = false; break; }
            rem -= rd;
        }
        CloseHandle(hSelf);
        if (!copyOk) { CloseHandle(hNew); return false; }

        std::memcpy(nf.magic, prt::PORTABLE_FOOTER_MAGIC, 8);
        nf.runtimeOffset = static_cast<uint64_t>(sz.QuadPart);
        nf.runtimeSize = g_pi.footer.runtimeSize;
        nf.runtimeCrc = g_pi.footer.runtimeCrc;
        nf.version = prt::PORTABLE_VERSION;
        nf.reserved = 0;
    }

    uint64_t pOff = nf.runtimeOffset + nf.runtimeSize;
    LARGE_INTEGER seekPos{};
    seekPos.QuadPart = static_cast<LONGLONG>(pOff);
    SetFilePointerEx(hNew, seekPos, nullptr, FILE_BEGIN);

    const uint8_t* pp = profArch.data();
    size_t prem = profArch.size();
    while (prem > 0) {
        DWORD chunk = static_cast<DWORD>((std::min<size_t>)(prem, 4 * 1024 * 1024));
        DWORD wr = 0;
        if (!WriteFile(hNew, pp, chunk, &wr, nullptr) || wr != chunk) break;
        pp += wr;
        prem -= wr;
    }
    nf.profileOffset = pOff;
    nf.profileSize = profArch.size();
    nf.profileCrc = profCrc;
    DWORD wr = 0;
    WriteFile(hNew, &nf, sizeof(nf), &wr, nullptr);
    SetEndOfFile(hNew);
    CloseHandle(hNew);
    return true;
}

void finalizePortableRuntime(PortableSession& session, bool relaunchAfterFlush, bool userExplicitQuit) {
    if (!session.active) return;
    updatePortableClosingSplash(24, L"\u0412\u043e\u0441\u0441\u0442\u0430\u043d\u043e\u0432\u043b\u0435\u043d\u0438\u0435 \u0441\u0438\u0441\u0442\u0435\u043c\u043d\u043e\u0433\u043e \u043e\u043a\u0440\u0443\u0436\u0435\u043d\u0438\u044f...");

    auto toLowerW = [](std::wstring s) {
        for (wchar_t& c : s) {
            if (c >= L'A' && c <= L'Z') c = static_cast<wchar_t>(c + 32);
        }
        return s;
    };

    const std::wstring localYtDir = session.profileDir + L"\\local_yt";
    const std::wstring setupMsiPath = localYtDir + L"\\Setup.msi";

    if (!session.skipTrailerFlush) {
        // 1. Wait for ALL Telemost installers (including user-session msiexec.exe) BEFORE touching junctions or Registry
        DWORD mySessionId = 0;
        ProcessIdToSessionId(GetCurrentProcessId(), &mySessionId);

        auto isRealRegularFile = [](const std::wstring& path) -> bool {
            DWORD a = GetFileAttributesW(path.c_str());
            return a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY);
        };
        auto hasTelemostInstallEvidence = [&]() -> bool {
            if (isRealRegularFile(setupMsiPath)) return true;
            for (const auto& hi : g_pi.hostInstalls) {
                if (!hi.hadExeBefore && prt::pathExistsAny(hi.dir)) return true;
            }
            return false;
        };

        auto findRunningTelemostInstaller = [&]() -> bool {
            HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if (snap == INVALID_HANDLE_VALUE) return false;
            PROCESSENTRY32W pe{};
            pe.dwSize = sizeof(pe);
            bool found = false;
            bool evidence = hasTelemostInstallEvidence();
            if (Process32FirstW(snap, &pe)) {
                do {
                    std::wstring exe = toLowerW(pe.szExeFile);
                    if (exe.find(L"yandextelemostsetup") != std::wstring::npos ||
                        exe.find(L"telemostsetup") != std::wstring::npos ||
                        exe == L"service_update.exe" ||
                        exe == L"yandextelemostupdateservice.exe") {
                        found = true;
                        break;
                    }
                    if (exe == L"msiexec.exe" && evidence) {
                        DWORD procSess = 0;
                        if (ProcessIdToSessionId(pe.th32ProcessID, &procSess) && procSess == mySessionId) {
                            found = true;
                            break;
                        }
                    }
                } while (Process32NextW(snap, &pe));
            }
            CloseHandle(snap);
            return found;
        };

        if (findRunningTelemostInstaller()) {
            updatePortableClosingSplash(32, L"\u041e\u0436\u0438\u0434\u0430\u043d\u0438\u0435 \u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043d\u0438\u044f \u0443\u0441\u0442\u0430\u043d\u043e\u0432\u0449\u0438\u043a\u0430 \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442\u0430...");
            DWORD waitStart = GetTickCount();
            while (GetTickCount() - waitStart < 25000 && findRunningTelemostInstaller()) {
                DWORD elapsed = GetTickCount() - waitStart;
                int wpct = 32 + static_cast<int>((elapsed * 6) / 25000);
                updatePortableClosingSplash(wpct, L"\u041e\u0436\u0438\u0434\u0430\u043d\u0438\u0435 \u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043d\u0438\u044f \u0443\u0441\u0442\u0430\u043d\u043e\u0432\u0449\u0438\u043a\u0430 \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442\u0430...");
                Sleep(350);
            }
        }

        // 2. Terminate any host-side Telemost/updater processes outside our sandbox so handles & Registry flush cleanly
        std::wstring sbLower = toLowerW(session.sandboxDir);
        bool killedHostProc = false;
        HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if (snap != INVALID_HANDLE_VALUE) {
            PROCESSENTRY32W pe{};
            pe.dwSize = sizeof(pe);
            if (Process32FirstW(snap, &pe)) {
                do {
                    std::wstring exe = toLowerW(pe.szExeFile);
                    if (exe == L"yandextelemost.exe" || exe == L"qtwebengineprocess.exe" ||
                        exe == L"yandextelemostupdateservice.exe" || exe == L"service_update.exe") {
                        HANDLE hp = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE | SYNCHRONIZE, FALSE, pe.th32ProcessID);
                        if (hp) {
                            wchar_t pathBuf[MAX_PATH]{};
                            DWORD sz = MAX_PATH;
                            bool inSandbox = false;
                            if (QueryFullProcessImageNameW(hp, 0, pathBuf, &sz)) {
                                inSandbox = toLowerW(pathBuf).find(sbLower) != std::wstring::npos;
                            }
                            if (!inSandbox) {
                                TerminateProcess(hp, 0);
                                WaitForSingleObject(hp, 1500);
                                killedHostProc = true;
                            }
                            CloseHandle(hp);
                        }
                    }
                } while (Process32NextW(snap, &pe));
            }
            CloseHandle(snap);
        }
        if (killedHostProc) Sleep(150);

        // 3. Export portable Telemost registry into portable profile (never overwrite non-empty backup with empty tree)
        if (registryKeyHasContent(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost")) {
            std::wstring savedPortReg = session.profileDir + L"\\reg_tm.bin";
            prt::saveRegistryTreeToFile(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", savedPortReg);
        }

        // 4. Absorb any Telemost self-update strictly AFTER validating completeness (Qt6*.dll + >=15 DLLs)
        auto ensureRedistDlls = [&](const std::wstring& dstDir) {
            for (const wchar_t* dll : {
                    L"vcruntime140.dll", L"vcruntime140_1.dll", L"vcruntime140_threads.dll",
                    L"msvcp140.dll", L"msvcp140_1.dll", L"msvcp140_2.dll",
                    L"msvcp140_atomic_wait.dll", L"msvcp140_codecvt_ids.dll",
                    L"concrt140.dll", L"ucrtbase.dll", L"d3dcompiler_47.dll"
                }) {
                std::wstring dstDll = dstDir + L"\\" + dll;
                std::wstring srcDll = session.appDir + L"\\" + dll;
                if (!prt::pathExistsAny(dstDll) && prt::pathExistsAny(srcDll)) {
                    CopyFileW(srcDll.c_str(), dstDll.c_str(), TRUE);
                }
            }
        };

        std::wstring updatedRuntimeDir;
        for (const auto& hi : g_pi.hostInstalls) {
            if (!hi.hadExeBefore && prt::pathExistsAny(hi.dir + L"\\YandexTelemost.exe")) {
                ensureRedistDlls(hi.dir);
                if (validateTelemostRuntimeDir(hi.dir)) {
                    updatedRuntimeDir = hi.dir;
                    break;
                }
            }
        }
        if (updatedRuntimeDir.empty()) {
            uint64_t curSz = 0;
            FILETIME curFt{};
            if (getFileSizeAndMtime(session.telemostExePath, curSz, curFt) &&
                (curSz != g_pi.appExeSize || curFt.dwLowDateTime != g_pi.appExeMtime.dwLowDateTime || curFt.dwHighDateTime != g_pi.appExeMtime.dwHighDateTime)) {
                ensureRedistDlls(session.appDir);
                if (validateTelemostRuntimeDir(session.appDir)) {
                    updatedRuntimeDir = session.appDir;
                }
            }
        }

        if (!updatedRuntimeDir.empty() && validateTelemostRuntimeDir(updatedRuntimeDir)) {
            updatePortableClosingSplash(40, L"\u041e\u0431\u043d\u043e\u0432\u043b\u0435\u043d\u0438\u0435 \u0432\u0441\u0442\u0440\u043e\u0435\u043d\u043d\u043e\u0433\u043e \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442\u0430 \u0432 \u0435\u0434\u0438\u043d\u044b\u0439 \u0444\u0430\u0439\u043b...");
            std::vector<uint8_t> rtArch;
            uint32_t rtCrc = 0, rfc = 0;
            uint64_t rRaw = 0;
            auto onRtPct = [&](int pct) {
                int sp = 40 + (pct * 24) / 100;
                updatePortableClosingSplash(sp, L"\u041e\u0431\u043d\u043e\u0432\u043b\u0435\u043d\u0438\u0435 \u0432\u0441\u0442\u0440\u043e\u0435\u043d\u043d\u043e\u0433\u043e \u0422\u0435\u043b\u0435\u043c\u043e\u0441\u0442\u0430 \u0432 \u0435\u0434\u0438\u043d\u044b\u0439 \u0444\u0430\u0439\u043b...");
            };
            if (prt::writeChunkedArchive(updatedRuntimeDir, includeRuntimeRepackFile, rtArch, rtCrc, rRaw, rfc, onRtPct) && !rtArch.empty()) {
                if (writeBinaryBlob(session.sandboxDir + L"\\new_runtime.bin", rtArch) && !userExplicitQuit) {
                    relaunchAfterFlush = true;
                }
            }
        }
        removeTelemostSetupMsiBlocker(localYtDir);
        removeInstallerFilesInDir(localYtDir);

        // 5. Pack portable profile for fast trailer flush by ytc_flush watchdog
        updatePortableClosingSplash(66, L"\u0421\u043e\u0445\u0440\u0430\u043d\u0435\u043d\u0438\u0435 \u043f\u0440\u043e\u0444\u0438\u043b\u044f \u0438 \u043d\u0430\u0441\u0442\u0440\u043e\u0435\u043a...");
        std::vector<uint8_t> profArch;
        uint32_t profCrc = 0, fc = 0;
        uint64_t raw = 0;
        auto onProfPct = [&](int pct) {
            int sp = 66 + (pct * 20) / 100;
            updatePortableClosingSplash(sp, L"\u0421\u043e\u0445\u0440\u0430\u043d\u0435\u043d\u0438\u0435 \u043f\u0440\u043e\u0444\u0438\u043b\u044f \u0438 \u043d\u0430\u0441\u0442\u0440\u043e\u0435\u043a...");
        };
        if (prt::writeChunkedArchive(session.profileDir, shouldIncludeProfileFile, profArch, profCrc, raw, fc, onProfPct) && !profArch.empty()) {
            writeBinaryBlob(session.sandboxDir + L"\\new_profile.bin", profArch);
        }
    } else {
        removeTelemostSetupMsiBlocker(localYtDir);
    }

    // 6. VERY LAST: Complete Zero-Trace Host Cleanup (install dirs, shortcuts, junctions, Registry)
    updatePortableClosingSplash(88, L"\u041e\u0447\u0438\u0441\u0442\u043a\u0430 \u0441\u043b\u0435\u0434\u043e\u0432 \u042f\u043d\u0434\u0435\u043a\u0441\u0430...");
    for (const auto& hi : g_pi.hostInstalls) {
        if (!hi.hadExeBefore && prt::pathExistsAny(hi.dir)) {
            prt::deleteDirRecursiveSafe(hi.dir);
            size_t slash = hi.dir.find_last_of(L"\\/");
            if (slash != std::wstring::npos) {
                std::wstring p1 = hi.dir.substr(0, slash);
                RemoveDirectoryW(p1.c_str());
                size_t slash2 = p1.find_last_of(L"\\/");
                if (slash2 != std::wstring::npos) {
                    std::wstring p2 = p1.substr(0, slash2);
                    if (toLowerW(p2).ends_with(L"\\programs")) RemoveDirectoryW(p1.c_str());
                }
            }
        }
    }
    if (!g_pi.hadHostTelemost) {
        removeTelemostHostShortcuts();
        RegDeleteTreeW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Yandex.Telemost");
    }

    // Pass 1: Unlink ALL NTFS junctions and restore backups first
    for (const auto& jm : g_pi.junctions) {
        prt::removeNtfsJunction(jm.junctionPath);
        if (!jm.backupPath.empty() && prt::pathExistsAny(jm.backupPath)) {
            if (prt::pathExistsAny(jm.junctionPath)) prt::deleteDirRecursiveSafe(jm.junctionPath);
            MoveFileW(jm.backupPath.c_str(), jm.junctionPath.c_str());
        } else if (!jm.parentCreated && prt::pathExistsAny(jm.junctionPath) && !g_pi.hadHostTelemost) {
            prt::deleteDirRecursiveSafe(jm.junctionPath);
        }
    }
    // Pass 2: Safe to delete newly created empty parent Yandex folders only AFTER all sibling junctions are unlinked
    for (const auto& jm : g_pi.junctions) {
        if (jm.parentCreated && !jm.parentDir.empty() && jm.backupPath.empty()) {
            prt::deleteDirRecursiveSafe(jm.parentDir);
        }
    }

    prt::restoreRegistryTreeFromFile(HKEY_CURRENT_USER, L"Software\\Yandex\\Telemost", g_pi.hostRegBackup);
    deleteKeyIfEmpty(HKEY_CURRENT_USER, L"Software\\Yandex");
    restoreRunKeyValue(g_pi.hostRunVal);

    updatePortableClosingSplash(96, L"\u041e\u0447\u0438\u0441\u0442\u043a\u0430 \u0432\u0440\u0435\u043c\u0435\u043d\u043d\u044b\u0445 \u0444\u0430\u0439\u043b\u043e\u0432...");
    if (relaunchAfterFlush) {
        std::wstring relaunchFlag = session.sandboxDir + L"\\relaunch.flag";
        HANDLE hr = CreateFileW(relaunchFlag.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (hr != INVALID_HANDLE_VALUE) CloseHandle(hr);
    }
    std::wstring cleanFlag = session.sandboxDir + L"\\clean_done.flag";
    HANDLE hf = CreateFileW(cleanFlag.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf != INVALID_HANDLE_VALUE) CloseHandle(hf);
    hidePortableClosingSplash();
    session.active = false;
}

} // namespace tc
