#include "audio_deafen.h"
#include "json_util.h"
#include <mmdeviceapi.h>
#include <audiopolicy.h>
#include <endpointvolume.h>
#include <functiondiscoverykeys_devpkey.h>
#include <tlhelp32.h>
#include <algorithm>
#include <cmath>
#include <unordered_set>
#include <vector>

namespace tc {

namespace {

// Undocumented Windows PolicyConfig interface for switching default audio endpoints
struct DECLSPEC_UUID("870af99c-171d-4f9e-af0d-e63df40c2bc9") PolicyConfigClientCoClass;

interface DECLSPEC_UUID("f8679f50-850a-41cf-9c72-430f290290c8") IPolicyConfig : public IUnknown {
public:
    virtual HRESULT STDMETHODCALLTYPE GetMixFormat(PCWSTR, void**) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetDeviceFormat(PCWSTR, INT, void**) = 0;
    virtual HRESULT STDMETHODCALLTYPE ResetDeviceFormat(PCWSTR) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetDeviceFormat(PCWSTR, void*, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetProcessingPeriod(PCWSTR, INT, PINT64, PINT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetProcessingPeriod(PCWSTR, PINT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetShareMode(PCWSTR, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetShareMode(PCWSTR, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetPropertyValue(PCWSTR, const PROPERTYKEY&, PROPVARIANT*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetPropertyValue(PCWSTR, const PROPERTYKEY&, PROPVARIANT*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetDefaultEndpoint(PCWSTR wszDeviceId, ERole eRole) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetEndpointVisibility(PCWSTR, INT) = 0;
};

interface DECLSPEC_UUID("568b9108-44bf-40b4-9006-86afe5b5a620") IPolicyConfigVista : public IUnknown {
public:
    virtual HRESULT STDMETHODCALLTYPE GetMixFormat(PCWSTR, void**) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetDeviceFormat(PCWSTR, INT, void**) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetDeviceFormat(PCWSTR, void*, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetProcessingPeriod(PCWSTR, INT, PINT64, PINT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetProcessingPeriod(PCWSTR, PINT64) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetShareMode(PCWSTR, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetShareMode(PCWSTR, void*) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetPropertyValue(PCWSTR, const PROPERTYKEY&, PROPVARIANT*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetPropertyValue(PCWSTR, const PROPERTYKEY&, PROPVARIANT*) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetDefaultEndpoint(PCWSTR wszDeviceId, ERole eRole) = 0;
    virtual HRESULT STDMETHODCALLTYPE SetEndpointVisibility(PCWSTR, INT) = 0;
};

std::string getDeviceIdUtf8(IMMDevice* dev) {
    if (!dev) return {};
    LPWSTR wid = nullptr;
    std::string out;
    if (SUCCEEDED(dev->GetId(&wid)) && wid) {
        out = wideToUtf8(wid);
        CoTaskMemFree(wid);
    }
    return out;
}

std::string getDeviceFriendlyName(IMMDevice* dev) {
    if (!dev) return {};
    IPropertyStore* props = nullptr;
    std::string name;
    if (SUCCEEDED(dev->OpenPropertyStore(STGM_READ, &props)) && props) {
        PROPVARIANT pv;
        PropVariantInit(&pv);
        if (SUCCEEDED(props->GetValue(PKEY_Device_FriendlyName, &pv)) && pv.vt == VT_LPWSTR && pv.pwszVal) {
            name = wideToUtf8(pv.pwszVal);
        }
        PropVariantClear(&pv);
        props->Release();
    }
    return name;
}

std::string enumerateFlowJson(IMMDeviceEnumerator* en, EDataFlow flow, const std::string& defId) {
    std::string arr = "[";
    IMMDeviceCollection* col = nullptr;
    if (SUCCEEDED(en->EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE, &col)) && col) {
        UINT count = 0;
        col->GetCount(&count);
        bool first = true;
        for (UINT i = 0; i < count; ++i) {
            IMMDevice* dev = nullptr;
            if (FAILED(col->Item(i, &dev)) || !dev) continue;
            std::string id = getDeviceIdUtf8(dev);
            std::string name = getDeviceFriendlyName(dev);
            int volPct = 100;
            bool muted = false;
            IAudioEndpointVolume* epv = nullptr;
            if (SUCCEEDED(dev->Activate(__uuidof(IAudioEndpointVolume), CLSCTX_ALL, nullptr,
                                        reinterpret_cast<void**>(&epv))) && epv) {
                float scal = 1.0f;
                if (SUCCEEDED(epv->GetMasterVolumeLevelScalar(&scal))) {
                    volPct = std::clamp(static_cast<int>(std::round(scal * 100.0f)), 0, 100);
                }
                BOOL bm = FALSE;
                if (SUCCEEDED(epv->GetMute(&bm))) muted = (bm != FALSE);
                epv->Release();
            }
            dev->Release();
            if (id.empty()) continue;
            if (!first) arr.push_back(',');
            first = false;
            arr += "{\"id\":" + jsonEscape(id) +
                   ",\"name\":" + jsonEscape(name.empty() ? "Аудиоустройство" : name) +
                   ",\"isDefault\":" + (id == defId ? "true" : "false") +
                   ",\"volume\":" + std::to_string(volPct) +
                   ",\"muted\":" + (muted ? "true" : "false") + "}";
        }
        col->Release();
    }
    arr += "]";
    return arr;
}

} // namespace

static std::unordered_set<DWORD> collectProcessTree(DWORD rootPid) {
    std::unordered_set<DWORD> pids;
    if (rootPid == 0) return pids;
    pids.insert(rootPid);

    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap == INVALID_HANDLE_VALUE) return pids;

    std::vector<PROCESSENTRY32W> entries;
    PROCESSENTRY32W pe{};
    pe.dwSize = sizeof(pe);
    if (Process32FirstW(snap, &pe)) {
        do {
            entries.push_back(pe);
        } while (Process32NextW(snap, &pe));
    }
    CloseHandle(snap);

    bool added = true;
    while (added) {
        added = false;
        for (const auto& e : entries) {
            if (pids.count(e.th32ParentProcessID) && !pids.count(e.th32ProcessID)) {
                pids.insert(e.th32ProcessID);
                added = true;
            }
        }
    }
    return pids;
}

AudioDeafener::~AudioDeafener() {
    if (deafened_.load()) {
        setDeafened(false);
    }
    if (appVolume_.load() != 100) {
        setAppVolume(100);
    }
}

void AudioDeafener::setTargetRootPid(DWORD pid) {
    rootPid_ = pid;
}

bool AudioDeafener::setDeafened(bool deafened) {
    deafened_.store(deafened);
    if (rootPid_ == 0) return false;

    HRESULT hrInit = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    bool shouldUninit = SUCCEEDED(hrInit);

    auto pids = collectProcessTree(rootPid_);
    bool anyTouched = false;

    IMMDeviceEnumerator* enumerator = nullptr;
    HRESULT hr = CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL,
                                  __uuidof(IMMDeviceEnumerator), reinterpret_cast<void**>(&enumerator));
    if (SUCCEEDED(hr) && enumerator) {
        IMMDeviceCollection* devices = nullptr;
        hr = enumerator->EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, &devices);
        if (SUCCEEDED(hr) && devices) {
            UINT devCount = 0;
            devices->GetCount(&devCount);
            for (UINT d = 0; d < devCount; ++d) {
                IMMDevice* dev = nullptr;
                if (FAILED(devices->Item(d, &dev)) || !dev) continue;

                IAudioSessionManager2* mgr = nullptr;
                if (SUCCEEDED(dev->Activate(__uuidof(IAudioSessionManager2), CLSCTX_ALL, nullptr,
                                            reinterpret_cast<void**>(&mgr))) && mgr) {
                    IAudioSessionEnumerator* sessEnum = nullptr;
                    if (SUCCEEDED(mgr->GetSessionEnumerator(&sessEnum)) && sessEnum) {
                        int count = 0;
                        sessEnum->GetCount(&count);
                        for (int i = 0; i < count; ++i) {
                            IAudioSessionControl* ctrl = nullptr;
                            if (FAILED(sessEnum->GetSession(i, &ctrl)) || !ctrl) continue;

                            IAudioSessionControl2* ctrl2 = nullptr;
                            if (SUCCEEDED(ctrl->QueryInterface(__uuidof(IAudioSessionControl2),
                                                               reinterpret_cast<void**>(&ctrl2))) && ctrl2) {
                                DWORD sessPid = 0;
                                if (SUCCEEDED(ctrl2->GetProcessId(&sessPid)) && pids.count(sessPid)) {
                                    ISimpleAudioVolume* vol = nullptr;
                                    if (SUCCEEDED(ctrl2->QueryInterface(__uuidof(ISimpleAudioVolume),
                                                                        reinterpret_cast<void**>(&vol))) && vol) {
                                        if (SUCCEEDED(vol->SetMute(deafened ? TRUE : FALSE, nullptr))) {
                                            anyTouched = true;
                                        }
                                        vol->Release();
                                    }
                                }
                                ctrl2->Release();
                            }
                            ctrl->Release();
                        }
                        sessEnum->Release();
                    }
                    mgr->Release();
                }
                dev->Release();
            }
            devices->Release();
        }
        enumerator->Release();
    }

    if (shouldUninit) CoUninitialize();
    return anyTouched || !deafened;
}

bool AudioDeafener::setAppVolume(int percent) {
    int clamped = std::clamp(percent, 0, 100);
    appVolume_.store(clamped);
    if (rootPid_ == 0) return false;

    HRESULT hrInit = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    bool shouldUninit = SUCCEEDED(hrInit);

    auto pids = collectProcessTree(rootPid_);
    bool anyTouched = false;
    float level = static_cast<float>(clamped) / 100.0f;

    IMMDeviceEnumerator* enumerator = nullptr;
    HRESULT hr = CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL,
                                  __uuidof(IMMDeviceEnumerator), reinterpret_cast<void**>(&enumerator));
    if (SUCCEEDED(hr) && enumerator) {
        IMMDeviceCollection* devices = nullptr;
        hr = enumerator->EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, &devices);
        if (SUCCEEDED(hr) && devices) {
            UINT devCount = 0;
            devices->GetCount(&devCount);
            for (UINT d = 0; d < devCount; ++d) {
                IMMDevice* dev = nullptr;
                if (FAILED(devices->Item(d, &dev)) || !dev) continue;

                IAudioSessionManager2* mgr = nullptr;
                if (SUCCEEDED(dev->Activate(__uuidof(IAudioSessionManager2), CLSCTX_ALL, nullptr,
                                            reinterpret_cast<void**>(&mgr))) && mgr) {
                    IAudioSessionEnumerator* sessEnum = nullptr;
                    if (SUCCEEDED(mgr->GetSessionEnumerator(&sessEnum)) && sessEnum) {
                        int count = 0;
                        sessEnum->GetCount(&count);
                        for (int i = 0; i < count; ++i) {
                            IAudioSessionControl* ctrl = nullptr;
                            if (FAILED(sessEnum->GetSession(i, &ctrl)) || !ctrl) continue;

                            IAudioSessionControl2* ctrl2 = nullptr;
                            if (SUCCEEDED(ctrl->QueryInterface(__uuidof(IAudioSessionControl2),
                                                               reinterpret_cast<void**>(&ctrl2))) && ctrl2) {
                                DWORD sessPid = 0;
                                if (SUCCEEDED(ctrl2->GetProcessId(&sessPid)) && pids.count(sessPid)) {
                                    ISimpleAudioVolume* vol = nullptr;
                                    if (SUCCEEDED(ctrl2->QueryInterface(__uuidof(ISimpleAudioVolume),
                                                                        reinterpret_cast<void**>(&vol))) && vol) {
                                        if (SUCCEEDED(vol->SetMasterVolume(level, nullptr))) {
                                            anyTouched = true;
                                        }
                                        vol->Release();
                                    }
                                }
                                ctrl2->Release();
                            }
                            ctrl->Release();
                        }
                        sessEnum->Release();
                    }
                    mgr->Release();
                }
                dev->Release();
            }
            devices->Release();
        }
        enumerator->Release();
    }

    if (shouldUninit) CoUninitialize();
    return anyTouched;
}

std::string AudioDeafener::listAudioDevicesJson() {
    HRESULT hrInit = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    bool shouldUninit = SUCCEEDED(hrInit);

    std::string defIn, defCommIn, defOut, defCommOut;
    std::string inputsJson = "[]", outputsJson = "[]";

    IMMDeviceEnumerator* en = nullptr;
    if (SUCCEEDED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL,
                                   __uuidof(IMMDeviceEnumerator), reinterpret_cast<void**>(&en))) && en) {
        IMMDevice* dIn = nullptr;
        if (SUCCEEDED(en->GetDefaultAudioEndpoint(eCapture, eConsole, &dIn)) && dIn) {
            defIn = getDeviceIdUtf8(dIn);
            dIn->Release();
        }
        IMMDevice* dCommIn = nullptr;
        if (SUCCEEDED(en->GetDefaultAudioEndpoint(eCapture, eCommunications, &dCommIn)) && dCommIn) {
            defCommIn = getDeviceIdUtf8(dCommIn);
            dCommIn->Release();
        }
        if (defIn.empty()) defIn = defCommIn;
        if (defCommIn.empty()) defCommIn = defIn;

        IMMDevice* dOut = nullptr;
        if (SUCCEEDED(en->GetDefaultAudioEndpoint(eRender, eConsole, &dOut)) && dOut) {
            defOut = getDeviceIdUtf8(dOut);
            dOut->Release();
        }
        IMMDevice* dCommOut = nullptr;
        if (SUCCEEDED(en->GetDefaultAudioEndpoint(eRender, eCommunications, &dCommOut)) && dCommOut) {
            defCommOut = getDeviceIdUtf8(dCommOut);
            dCommOut->Release();
        }
        if (defOut.empty()) defOut = defCommOut;
        if (defCommOut.empty()) defCommOut = defOut;

        inputsJson = enumerateFlowJson(en, eCapture, defIn);
        outputsJson = enumerateFlowJson(en, eRender, defOut);
        en->Release();
    }

    if (shouldUninit) CoUninitialize();
    return std::string("{\"ok\":true,\"appVolume\":") + std::to_string(appVolume_.load()) +
           ",\"defaultInput\":" + jsonEscape(defIn) +
           ",\"defaultCommInput\":" + jsonEscape(defCommIn) +
           ",\"defaultOutput\":" + jsonEscape(defOut) +
           ",\"defaultCommOutput\":" + jsonEscape(defCommOut) +
           ",\"inputs\":" + inputsJson +
           ",\"outputs\":" + outputsJson + "}";
}

bool AudioDeafener::setMicVolume(const std::string& deviceId, int percent) {
    int clamped = std::clamp(percent, 0, 100);
    float scalar = static_cast<float>(clamped) / 100.0f;
    HRESULT hrInit = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    bool shouldUninit = SUCCEEDED(hrInit);

    bool ok = false;
    IMMDeviceEnumerator* en = nullptr;
    if (SUCCEEDED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL,
                                   __uuidof(IMMDeviceEnumerator), reinterpret_cast<void**>(&en))) && en) {
        IMMDevice* dev = nullptr;
        if (!deviceId.empty()) {
            std::wstring wId = utf8ToWide(deviceId);
            en->GetDevice(wId.c_str(), &dev);
        } else {
            if (FAILED(en->GetDefaultAudioEndpoint(eCapture, eCommunications, &dev))) {
                en->GetDefaultAudioEndpoint(eCapture, eConsole, &dev);
            }
        }
        if (dev) {
            IAudioEndpointVolume* epv = nullptr;
            if (SUCCEEDED(dev->Activate(__uuidof(IAudioEndpointVolume), CLSCTX_ALL, nullptr,
                                        reinterpret_cast<void**>(&epv))) && epv) {
                if (clamped > 0) epv->SetMute(FALSE, nullptr);
                ok = SUCCEEDED(epv->SetMasterVolumeLevelScalar(scalar, nullptr));
                epv->Release();
            }
            dev->Release();
        }
        en->Release();
    }

    if (shouldUninit) CoUninitialize();
    return ok;
}

bool AudioDeafener::setDefaultAudioDevice(const std::string& deviceId) {
    if (deviceId.empty()) return false;
    std::wstring wId = utf8ToWide(deviceId);
    HRESULT hrInit = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    bool shouldUninit = SUCCEEDED(hrInit);

    bool ok = false;
    IPolicyConfig* pc = nullptr;
    HRESULT hr = CoCreateInstance(__uuidof(PolicyConfigClientCoClass), nullptr, CLSCTX_ALL,
                                  __uuidof(IPolicyConfig), reinterpret_cast<void**>(&pc));
    if (SUCCEEDED(hr) && pc) {
        HRESULT hr1 = pc->SetDefaultEndpoint(wId.c_str(), eConsole);
        HRESULT hr2 = pc->SetDefaultEndpoint(wId.c_str(), eCommunications);
        ok = SUCCEEDED(hr1) || SUCCEEDED(hr2);
        pc->Release();
    } else {
        IPolicyConfigVista* pcv = nullptr;
        hr = CoCreateInstance(__uuidof(PolicyConfigClientCoClass), nullptr, CLSCTX_ALL,
                              __uuidof(IPolicyConfigVista), reinterpret_cast<void**>(&pcv));
        if (SUCCEEDED(hr) && pcv) {
            HRESULT hr1 = pcv->SetDefaultEndpoint(wId.c_str(), eConsole);
            HRESULT hr2 = pcv->SetDefaultEndpoint(wId.c_str(), eCommunications);
            ok = SUCCEEDED(hr1) || SUCCEEDED(hr2);
            pcv->Release();
        }
    }

    // Guarantee selected capture endpoint is not muted at OS level
    if (ok) {
        IMMDeviceEnumerator* en = nullptr;
        if (SUCCEEDED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL,
                                       __uuidof(IMMDeviceEnumerator), reinterpret_cast<void**>(&en))) && en) {
            IMMDevice* dev = nullptr;
            if (SUCCEEDED(en->GetDevice(wId.c_str(), &dev)) && dev) {
                IMMEndpoint* ep = nullptr;
                EDataFlow flow = eRender;
                if (SUCCEEDED(dev->QueryInterface(__uuidof(IMMEndpoint), reinterpret_cast<void**>(&ep))) && ep) {
                    ep->GetDataFlow(&flow);
                    ep->Release();
                }
                if (flow == eCapture) {
                    IAudioEndpointVolume* epv = nullptr;
                    if (SUCCEEDED(dev->Activate(__uuidof(IAudioEndpointVolume), CLSCTX_ALL, nullptr,
                                                reinterpret_cast<void**>(&epv))) && epv) {
                        epv->SetMute(FALSE, nullptr);
                        float curVol = 1.0f;
                        if (SUCCEEDED(epv->GetMasterVolumeLevelScalar(&curVol)) && curVol < 0.02f) {
                            epv->SetMasterVolumeLevelScalar(0.85f, nullptr);
                        }
                        epv->Release();
                    }
                }
                dev->Release();
            }
            en->Release();
        }
    }

    if (shouldUninit) CoUninitialize();
    return ok;
}

} // namespace tc
