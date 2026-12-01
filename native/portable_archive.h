#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <winioctl.h>
#include <compressapi.h>
#include <shlobj.h>
#include <algorithm>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <functional>
#include <string>
#include <thread>
#include <vector>

#include "json_util.h"
#include "portable_format.h"

namespace tc::prt {

#ifndef IO_REPARSE_TAG_MOUNT_POINT
#define IO_REPARSE_TAG_MOUNT_POINT (0xA0000003L)
#endif
#ifndef FSCTL_SET_REPARSE_POINT
#define FSCTL_SET_REPARSE_POINT 0x000900A4
#endif
#ifndef FSCTL_DELETE_REPARSE_POINT
#define FSCTL_DELETE_REPARSE_POINT 0x000900AC
#endif

struct YtReparseDataBuffer {
    DWORD ReparseTag;
    WORD  ReparseDataLength;
    WORD  Reserved;
    WORD  SubstituteNameOffset;
    WORD  SubstituteNameLength;
    WORD  PrintNameOffset;
    WORD  PrintNameLength;
    WCHAR PathBuffer[1];
};

inline bool isPathReparsePoint(const std::wstring& path) {
    DWORD attr = GetFileAttributesW(path.c_str());
    return attr != INVALID_FILE_ATTRIBUTES && (attr & FILE_ATTRIBUTE_REPARSE_POINT) != 0;
}

inline bool pathExistsAny(const std::wstring& path) {
    return GetFileAttributesW(path.c_str()) != INVALID_FILE_ATTRIBUTES;
}

inline bool ensureDirectoryTree(const std::wstring& dir) {
    if (dir.empty()) return false;
    DWORD attr = GetFileAttributesW(dir.c_str());
    if (attr != INVALID_FILE_ATTRIBUTES && (attr & FILE_ATTRIBUTE_DIRECTORY)) return true;
    size_t pos = 0;
    while ((pos = dir.find_first_of(L"\\/", pos + 1)) != std::wstring::npos) {
        std::wstring sub = dir.substr(0, pos);
        if (sub.size() >= 2 && sub.back() == L':') continue;
        if (!pathExistsAny(sub)) CreateDirectoryW(sub.c_str(), nullptr);
    }
    return CreateDirectoryW(dir.c_str(), nullptr) || GetLastError() == ERROR_ALREADY_EXISTS;
}

inline void deleteDirRecursiveSafe(const std::wstring& path) {
    DWORD attr = GetFileAttributesW(path.c_str());
    if (attr == INVALID_FILE_ATTRIBUTES) return;
    if (attr & FILE_ATTRIBUTE_REPARSE_POINT) {
        // NEVER traverse inside a junction/symlink — remove only the link itself!
        RemoveDirectoryW(path.c_str());
        return;
    }
    if (!(attr & FILE_ATTRIBUTE_DIRECTORY)) {
        SetFileAttributesW(path.c_str(), FILE_ATTRIBUTE_NORMAL);
        DeleteFileW(path.c_str());
        return;
    }
    WIN32_FIND_DATAW fd{};
    HANDLE hFind = FindFirstFileW((path + L"\\*").c_str(), &fd);
    if (hFind != INVALID_HANDLE_VALUE) {
        do {
            if (wcscmp(fd.cFileName, L".") == 0 || wcscmp(fd.cFileName, L"..") == 0) continue;
            std::wstring child = path + L"\\" + fd.cFileName;
            if (fd.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) {
                RemoveDirectoryW(child.c_str());
            } else if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
                deleteDirRecursiveSafe(child);
            } else {
                SetFileAttributesW(child.c_str(), FILE_ATTRIBUTE_NORMAL);
                DeleteFileW(child.c_str());
            }
        } while (FindNextFileW(hFind, &fd));
        FindClose(hFind);
    }
    SetFileAttributesW(path.c_str(), FILE_ATTRIBUTE_NORMAL);
    RemoveDirectoryW(path.c_str());
}

inline bool createNtfsJunction(const std::wstring& junctionPath, const std::wstring& targetPath) {
    ensureDirectoryTree(targetPath);
    std::wstring cleanTarget = targetPath;
    while (cleanTarget.size() > 3 && (cleanTarget.back() == L'\\' || cleanTarget.back() == L'/')) {
        cleanTarget.pop_back();
    }
    if (!CreateDirectoryW(junctionPath.c_str(), nullptr) && GetLastError() != ERROR_ALREADY_EXISTS) {
        return false;
    }
    HANDLE hDir = CreateFileW(
        junctionPath.c_str(),
        GENERIC_WRITE,
        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
        nullptr,
        OPEN_EXISTING,
        FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS,
        nullptr
    );
    if (hDir == INVALID_HANDLE_VALUE) {
        RemoveDirectoryW(junctionPath.c_str());
        return false;
    }

    std::wstring subName = L"\\??\\" + cleanTarget;
    std::wstring prtName = cleanTarget;
    WORD subBytes = static_cast<WORD>(subName.size() * sizeof(wchar_t));
    WORD prtBytes = static_cast<WORD>(prtName.size() * sizeof(wchar_t));
    size_t hdrBytes = offsetof(YtReparseDataBuffer, PathBuffer);
    size_t bufSize = hdrBytes + subBytes + 2 + prtBytes + 2;
    std::vector<uint8_t> buf(bufSize, 0);
    auto* rdb = reinterpret_cast<YtReparseDataBuffer*>(buf.data());
    rdb->ReparseTag = IO_REPARSE_TAG_MOUNT_POINT;
    rdb->ReparseDataLength = static_cast<WORD>(8 + subBytes + 2 + prtBytes + 2);
    rdb->Reserved = 0;
    rdb->SubstituteNameOffset = 0;
    rdb->SubstituteNameLength = subBytes;
    rdb->PrintNameOffset = static_cast<WORD>(subBytes + 2);
    rdb->PrintNameLength = prtBytes;
    std::memcpy(rdb->PathBuffer, subName.c_str(), subBytes);
    std::memcpy(reinterpret_cast<uint8_t*>(rdb->PathBuffer) + subBytes + 2, prtName.c_str(), prtBytes);

    DWORD bytesRet = 0;
    BOOL ok = DeviceIoControl(
        hDir,
        FSCTL_SET_REPARSE_POINT,
        buf.data(),
        static_cast<DWORD>(buf.size()),
        nullptr,
        0,
        &bytesRet,
        nullptr
    );
    CloseHandle(hDir);
    if (!ok) {
        RemoveDirectoryW(junctionPath.c_str());
        return false;
    }
    return true;
}

inline void removeNtfsJunction(const std::wstring& junctionPath) {
    if (!pathExistsAny(junctionPath)) return;
    if (!isPathReparsePoint(junctionPath)) return;
    HANDLE hDir = CreateFileW(
        junctionPath.c_str(),
        GENERIC_WRITE,
        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
        nullptr,
        OPEN_EXISTING,
        FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS,
        nullptr
    );
    if (hDir != INVALID_HANDLE_VALUE) {
        REPARSE_GUID_DATA_BUFFER rgdb{};
        rgdb.ReparseTag = IO_REPARSE_TAG_MOUNT_POINT;
        DWORD br = 0;
        DeviceIoControl(hDir, FSCTL_DELETE_REPARSE_POINT, &rgdb, REPARSE_GUID_DATA_BUFFER_HEADER_SIZE, nullptr, 0, &br, nullptr);
        CloseHandle(hDir);
    }
    RemoveDirectoryW(junctionPath.c_str());
}

// --- Pure Win32 Registry Serialization ---
// Format: "YTREG01\0" then recursive key records:
//   uint32 subkeyNameLen + utf8 name + uint32 valCount + values[uint32 nameLen + utf8 name + uint32 type + uint32 dataLen + data] + uint32 childCount + children[...]

inline void regSerializeKey(HKEY hKey, const std::string& keyNameUtf8, std::vector<uint8_t>& out) {
    auto writeU32 = [&](uint32_t v) {
        const uint8_t* p = reinterpret_cast<const uint8_t*>(&v);
        out.insert(out.end(), p, p + 4);
    };
    auto writeBytes = [&](const void* d, size_t n) {
        const uint8_t* p = static_cast<const uint8_t*>(d);
        out.insert(out.end(), p, p + n);
    };

    writeU32(static_cast<uint32_t>(keyNameUtf8.size()));
    if (!keyNameUtf8.empty()) writeBytes(keyNameUtf8.data(), keyNameUtf8.size());

    DWORD numSubKeys = 0, maxSubKeyLen = 0, numValues = 0, maxValNameLen = 0, maxValLen = 0;
    RegQueryInfoKeyW(hKey, nullptr, nullptr, nullptr, &numSubKeys, &maxSubKeyLen, nullptr,
                     &numValues, &maxValNameLen, &maxValLen, nullptr, nullptr);

    std::vector<wchar_t> valNameBuf(maxValNameLen + 4);
    std::vector<uint8_t> valDataBuf(maxValLen + 4);
    struct ValRec { std::string name; DWORD type; std::vector<uint8_t> data; };
    std::vector<ValRec> vals;
    for (DWORD i = 0; i < numValues; ++i) {
        DWORD vLen = static_cast<DWORD>(valNameBuf.size());
        DWORD dLen = static_cast<DWORD>(valDataBuf.size());
        DWORD type = 0;
        if (RegEnumValueW(hKey, i, valNameBuf.data(), &vLen, nullptr, &type, valDataBuf.data(), &dLen) == ERROR_SUCCESS) {
            ValRec rec;
            rec.name = wideToUtf8(std::wstring(valNameBuf.data(), vLen));
            rec.type = type;
            rec.data.assign(valDataBuf.data(), valDataBuf.data() + dLen);
            vals.push_back(std::move(rec));
        }
    }

    writeU32(static_cast<uint32_t>(vals.size()));
    for (const auto& v : vals) {
        writeU32(static_cast<uint32_t>(v.name.size()));
        if (!v.name.empty()) writeBytes(v.name.data(), v.name.size());
        writeU32(v.type);
        writeU32(static_cast<uint32_t>(v.data.size()));
        if (!v.data.empty()) writeBytes(v.data.data(), v.data.size());
    }

    std::vector<wchar_t> skBuf(maxSubKeyLen + 4);
    std::vector<std::wstring> subNames;
    for (DWORD i = 0; i < numSubKeys; ++i) {
        DWORD skLen = static_cast<DWORD>(skBuf.size());
        if (RegEnumKeyExW(hKey, i, skBuf.data(), &skLen, nullptr, nullptr, nullptr, nullptr) == ERROR_SUCCESS) {
            subNames.emplace_back(skBuf.data(), skLen);
        }
    }

    size_t countPos = out.size();
    writeU32(0);
    uint32_t writtenChildren = 0;
    for (const auto& sk : subNames) {
        HKEY hChild = nullptr;
        if (RegOpenKeyExW(hKey, sk.c_str(), 0, KEY_READ, &hChild) == ERROR_SUCCESS) {
            regSerializeKey(hChild, wideToUtf8(sk), out);
            RegCloseKey(hChild);
            ++writtenChildren;
        }
    }
    std::memcpy(out.data() + countPos, &writtenChildren, 4);
}

inline bool saveRegistryTreeToFile(HKEY root, const std::wstring& subKey, const std::wstring& outFile) {
    HKEY hKey = nullptr;
    if (RegOpenKeyExW(root, subKey.c_str(), 0, KEY_READ, &hKey) != ERROR_SUCCESS) {
        return false; // Key does not exist
    }
    std::vector<uint8_t> buf = {'Y','T','R','E','G','0','1','\0'};
    regSerializeKey(hKey, "", buf);
    RegCloseKey(hKey);

    HANDLE hf = CreateFileW(outFile.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf == INVALID_HANDLE_VALUE) return false;
    DWORD wr = 0;
    BOOL ok = WriteFile(hf, buf.data(), static_cast<DWORD>(buf.size()), &wr, nullptr) && wr == buf.size();
    CloseHandle(hf);
    return ok != FALSE;
}

inline bool regDeserializeKey(HKEY hParent, bool isRoot, const uint8_t* data, size_t len, size_t& pos) {
    auto readU32 = [&](uint32_t& out) -> bool {
        if (pos + 4 > len) return false;
        std::memcpy(&out, data + pos, 4);
        pos += 4;
        return true;
    };

    uint32_t nameLen = 0;
    if (!readU32(nameLen) || pos + nameLen > len) return false;
    std::string kName(reinterpret_cast<const char*>(data + pos), nameLen);
    pos += nameLen;

    HKEY hTarget = hParent;
    bool closeTarget = false;
    if (!isRoot) {
        std::wstring wk = utf8ToWide(kName);
        if (RegCreateKeyExW(hParent, wk.c_str(), 0, nullptr, 0, KEY_WRITE, nullptr, &hTarget, nullptr) != ERROR_SUCCESS) {
            return false;
        }
        closeTarget = true;
    }

    uint32_t valCount = 0;
    if (!readU32(valCount)) {
        if (closeTarget) RegCloseKey(hTarget);
        return false;
    }
    for (uint32_t i = 0; i < valCount; ++i) {
        uint32_t vnLen = 0, vType = 0, vdLen = 0;
        if (!readU32(vnLen) || pos + vnLen > len) { if (closeTarget) RegCloseKey(hTarget); return false; }
        std::string vn(reinterpret_cast<const char*>(data + pos), vnLen);
        pos += vnLen;
        if (!readU32(vType) || !readU32(vdLen) || pos + vdLen > len) { if (closeTarget) RegCloseKey(hTarget); return false; }
        std::wstring wvn = utf8ToWide(vn);
        RegSetValueExW(hTarget, wvn.c_str(), 0, vType, vdLen ? (data + pos) : nullptr, vdLen);
        pos += vdLen;
    }

    uint32_t childCount = 0;
    if (!readU32(childCount)) {
        if (closeTarget) RegCloseKey(hTarget);
        return false;
    }
    for (uint32_t i = 0; i < childCount; ++i) {
        if (!regDeserializeKey(hTarget, false, data, len, pos)) {
            if (closeTarget) RegCloseKey(hTarget);
            return false;
        }
    }
    if (closeTarget) RegCloseKey(hTarget);
    return true;
}

inline bool restoreRegistryTreeFromFile(HKEY root, const std::wstring& subKey, const std::wstring& inFile) {
    RegDeleteTreeW(root, subKey.c_str());
    HANDLE hf = CreateFileW(inFile.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf == INVALID_HANDLE_VALUE) {
        // No snapshot means host had no key -> clean up parent if completely empty
        size_t sl = subKey.find_last_of(L'\\');
        if (sl != std::wstring::npos) {
            RegDeleteKeyW(root, subKey.substr(0, sl).c_str());
        }
        return true;
    }
    LARGE_INTEGER sz{};
    GetFileSizeEx(hf, &sz);
    if (sz.QuadPart < 8 || sz.QuadPart > 16 * 1024 * 1024) {
        CloseHandle(hf);
        return false;
    }
    std::vector<uint8_t> buf(static_cast<size_t>(sz.QuadPart));
    DWORD rd = 0;
    BOOL ok = ReadFile(hf, buf.data(), static_cast<DWORD>(buf.size()), &rd, nullptr) && rd == buf.size();
    CloseHandle(hf);
    if (!ok || std::memcmp(buf.data(), "YTREG01\0", 8) != 0) return false;

    HKEY hRoot = nullptr;
    if (RegCreateKeyExW(root, subKey.c_str(), 0, nullptr, 0, KEY_WRITE, nullptr, &hRoot, nullptr) != ERROR_SUCCESS) {
        return false;
    }
    size_t pos = 8;
    bool res = regDeserializeKey(hRoot, true, buf.data(), buf.size(), pos);
    RegCloseKey(hRoot);
    return res;
}

// --- Chunked LZMS Archive Writer & Reader ---
struct ArchiveEntry {
    std::wstring absPath;
    std::string relPathUtf8;
    uint64_t size = 0;
};

inline void collectFilesRecursive(
    const std::wstring& rootDir,
    const std::wstring& relPrefix,
    const std::function<bool(const std::string& relLower)>& filterFn,
    std::vector<ArchiveEntry>& out
) {
    std::wstring searchDir = relPrefix.empty() ? rootDir : (rootDir + L"\\" + relPrefix);
    WIN32_FIND_DATAW fd{};
    HANDLE hFind = FindFirstFileW((searchDir + L"\\*").c_str(), &fd);
    if (hFind == INVALID_HANDLE_VALUE) return;
    do {
        if (wcscmp(fd.cFileName, L".") == 0 || wcscmp(fd.cFileName, L"..") == 0) continue;
        if (fd.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) continue;
        std::wstring nextRel = relPrefix.empty() ? std::wstring(fd.cFileName) : (relPrefix + L"\\" + fd.cFileName);
        std::string nextRelUtf8 = wideToUtf8(nextRel);
        std::string nextRelLower = nextRelUtf8;
        std::transform(nextRelLower.begin(), nextRelLower.end(), nextRelLower.begin(),
                       [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
        if (filterFn && !filterFn(nextRelLower)) continue;

        if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
            collectFilesRecursive(rootDir, nextRel, filterFn, out);
        } else {
            uint64_t fsz = (static_cast<uint64_t>(fd.nFileSizeHigh) << 32) | fd.nFileSizeLow;
            ArchiveEntry ae;
            ae.absPath = searchDir + L"\\" + fd.cFileName;
            ae.relPathUtf8 = std::move(nextRelUtf8);
            ae.size = fsz;
            out.push_back(std::move(ae));
        }
    } while (FindNextFileW(hFind, &fd));
    FindClose(hFind);
}

inline bool writeChunkedArchive(
    const std::wstring& sourceDir,
    const std::function<bool(const std::string& relLower)>& filterFn,
    std::vector<uint8_t>& outArchiveBytes,
    uint32_t& outCrc,
    uint64_t& outRawBytes,
    uint32_t& outFileCount,
    const std::function<void(int percent)>& onProgress = nullptr
) {
    outArchiveBytes.clear();
    outCrc = 0;
    outRawBytes = 0;
    outFileCount = 0;

    std::vector<ArchiveEntry> entries;
    collectFilesRecursive(sourceDir, L"", filterFn, entries);
    outFileCount = static_cast<uint32_t>(entries.size());

    // Build raw serialized stream of all entries
    std::vector<uint8_t> rawStream;
    size_t readDone = 0;
    for (const auto& e : entries) {
        ++readDone;
        if (onProgress && !entries.empty() && (readDone % 8 == 0 || readDone == entries.size())) {
            onProgress(static_cast<int>((readDone * 40) / entries.size()));
        }
        HANDLE hf = CreateFileW(e.absPath.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (hf == INVALID_HANDLE_VALUE) continue;
        uint16_t pLen = static_cast<uint16_t>(e.relPathUtf8.size());
        uint64_t fSize = e.size;
        rawStream.insert(rawStream.end(), reinterpret_cast<const uint8_t*>(&pLen), reinterpret_cast<const uint8_t*>(&pLen) + 2);
        rawStream.insert(rawStream.end(), e.relPathUtf8.begin(), e.relPathUtf8.end());
        rawStream.insert(rawStream.end(), reinterpret_cast<const uint8_t*>(&fSize), reinterpret_cast<const uint8_t*>(&fSize) + 8);
        size_t oldSz = rawStream.size();
        rawStream.resize(oldSz + static_cast<size_t>(fSize));
        uint64_t remain = fSize;
        size_t off = oldSz;
        while (remain > 0) {
            DWORD chunk = static_cast<DWORD>((std::min<uint64_t>)(remain, 4 * 1024 * 1024));
            DWORD rd = 0;
            if (!ReadFile(hf, rawStream.data() + off, chunk, &rd, nullptr) || rd == 0) break;
            off += rd;
            remain -= rd;
        }
        CloseHandle(hf);
    }

    outRawBytes = rawStream.size();
    const size_t CHUNK_SZ = 8 * 1024 * 1024;
    uint32_t chunkCount = rawStream.empty() ? 0 : static_cast<uint32_t>((rawStream.size() + CHUNK_SZ - 1) / CHUNK_SZ);

    std::vector<uint32_t> chunkRawSizes(chunkCount, 0);
    std::vector<std::vector<uint8_t>> compChunks(chunkCount);
    std::atomic<uint32_t> nextChunk{0};
    std::atomic<uint32_t> doneChunks{0};
    std::atomic<bool> compFailed{false};
    unsigned nThreads = (std::max)(1u, (std::min)(8u, chunkCount));
    std::vector<std::thread> workers;
    workers.reserve(nThreads);
    for (unsigned ti = 0; ti < nThreads; ++ti) {
        workers.emplace_back([&]() {
            while (!compFailed.load()) {
                uint32_t ci = nextChunk.fetch_add(1);
                if (ci >= chunkCount) break;
                size_t start = static_cast<size_t>(ci) * CHUNK_SZ;
                size_t len = (std::min)(CHUNK_SZ, rawStream.size() - start);
                chunkRawSizes[ci] = static_cast<uint32_t>(len);
                if (!compressFastBuffer(rawStream.data() + start, len, compChunks[ci])) {
                    compFailed.store(true);
                    break;
                }
                uint32_t dc = doneChunks.fetch_add(1) + 1;
                if (onProgress && chunkCount > 0) {
                    onProgress(40 + static_cast<int>((dc * 55) / chunkCount));
                }
            }
        });
    }
    for (auto& w : workers) w.join();
    if (compFailed.load()) return false;

    size_t totalArchSz = 16;
    for (uint32_t ci = 0; ci < chunkCount; ++ci) totalArchSz += 8 + compChunks[ci].size();
    outArchiveBytes.reserve(totalArchSz);
    outArchiveBytes.insert(outArchiveBytes.end(), ARCHIVE_MAGIC_FAST, ARCHIVE_MAGIC_FAST + 8);
    outArchiveBytes.insert(outArchiveBytes.end(), reinterpret_cast<const uint8_t*>(&outFileCount), reinterpret_cast<const uint8_t*>(&outFileCount) + 4);
    outArchiveBytes.insert(outArchiveBytes.end(), reinterpret_cast<const uint8_t*>(&chunkCount), reinterpret_cast<const uint8_t*>(&chunkCount) + 4);

    for (uint32_t ci = 0; ci < chunkCount; ++ci) {
        uint32_t r32 = chunkRawSizes[ci];
        uint32_t c32 = static_cast<uint32_t>(compChunks[ci].size());
        outArchiveBytes.insert(outArchiveBytes.end(), reinterpret_cast<const uint8_t*>(&r32), reinterpret_cast<const uint8_t*>(&r32) + 4);
        outArchiveBytes.insert(outArchiveBytes.end(), reinterpret_cast<const uint8_t*>(&c32), reinterpret_cast<const uint8_t*>(&c32) + 4);
        outArchiveBytes.insert(outArchiveBytes.end(), compChunks[ci].begin(), compChunks[ci].end());
    }
    outCrc = crc32Update(0, outArchiveBytes.data(), outArchiveBytes.size());
    if (onProgress) onProgress(100);
    return true;
}

inline bool extractChunkedArchiveFromHandle(
    HANDLE hFile,
    uint64_t offset,
    uint64_t size,
    uint32_t expectedCrc,
    const std::wstring& destDir,
    const std::function<void(int percent)>& onProgress = nullptr
) {
    if (size < 16) return false;
    LARGE_INTEGER li{};
    li.QuadPart = static_cast<LONGLONG>(offset);
    if (!SetFilePointerEx(hFile, li, nullptr, FILE_BEGIN)) return false;

    std::vector<uint8_t> arch(static_cast<size_t>(size));
    uint64_t remain = size;
    size_t pos = 0;
    uint32_t runningCrc = 0;
    while (remain > 0) {
        DWORD toRead = static_cast<DWORD>((std::min<uint64_t>)(remain, 8 * 1024 * 1024));
        DWORD rd = 0;
        if (!ReadFile(hFile, arch.data() + pos, toRead, &rd, nullptr) || rd == 0) return false;
        if (expectedCrc != 0) {
            runningCrc = crc32Update(runningCrc, arch.data() + pos, rd);
        }
        pos += rd;
        remain -= rd;
        if (onProgress && size > 0) {
            onProgress(1 + static_cast<int>((pos * 19) / size));
        }
    }
    if (expectedCrc != 0 && runningCrc != expectedCrc) {
        return false;
    }
    bool isFast = (std::memcmp(arch.data(), ARCHIVE_MAGIC_FAST, 8) == 0);
    bool isLegacy = (std::memcmp(arch.data(), ARCHIVE_MAGIC, 8) == 0);
    if (!isFast && !isLegacy) return false;

    uint32_t fileCount = 0, chunkCount = 0;
    std::memcpy(&fileCount, arch.data() + 8, 4);
    std::memcpy(&chunkCount, arch.data() + 12, 4);

    size_t ap = 16;
    struct ChunkSlice { uint32_t rawSz; uint32_t compSz; size_t compOff; };
    std::vector<ChunkSlice> chunks(chunkCount);
    uint64_t totalRawExpected = 0;
    for (uint32_t ci = 0; ci < chunkCount; ++ci) {
        if (ap + 8 > arch.size()) return false;
        uint32_t r32 = 0, c32 = 0;
        std::memcpy(&r32, arch.data() + ap, 4);
        std::memcpy(&c32, arch.data() + ap + 4, 4);
        ap += 8;
        if (ap + c32 > arch.size()) return false;
        chunks[ci] = { r32, c32, ap };
        totalRawExpected += r32;
        ap += c32;
    }

    std::vector<std::vector<uint8_t>> decChunks(chunkCount);
    std::atomic<uint32_t> nextChunk{0};
    std::atomic<uint32_t> doneChunks{0};
    std::atomic<bool> decFailed{false};
    unsigned nThreads = (std::max)(1u, (std::min)(8u, chunkCount));
    std::vector<std::thread> workers;
    workers.reserve(nThreads);
    for (unsigned ti = 0; ti < nThreads; ++ti) {
        workers.emplace_back([&]() {
            while (!decFailed.load()) {
                uint32_t ci = nextChunk.fetch_add(1);
                if (ci >= chunkCount) break;
                bool okDec = isFast
                    ? decompressFastBuffer(arch.data() + chunks[ci].compOff, chunks[ci].compSz, chunks[ci].rawSz, decChunks[ci])
                    : decompressLzmsBuffer(arch.data() + chunks[ci].compOff, chunks[ci].compSz, chunks[ci].rawSz, decChunks[ci]);
                if (!okDec) {
                    decFailed.store(true);
                    break;
                }
                uint32_t dc = doneChunks.fetch_add(1) + 1;
                if (onProgress && chunkCount > 0) {
                    onProgress(20 + static_cast<int>((dc * 36) / chunkCount));
                }
            }
        });
    }
    for (auto& w : workers) w.join();
    if (decFailed.load()) return false;

    std::vector<uint8_t> rawStream;
    rawStream.reserve(static_cast<size_t>(totalRawExpected));
    for (uint32_t ci = 0; ci < chunkCount; ++ci) {
        rawStream.insert(rawStream.end(), decChunks[ci].begin(), decChunks[ci].end());
        std::vector<uint8_t>().swap(decChunks[ci]);
    }

    ensureDirectoryTree(destDir);
    struct ParsedFile { std::wstring outPath; size_t dataOff; uint64_t size; };
    std::vector<ParsedFile> files;
    files.reserve(fileCount);
    std::vector<std::wstring> dirsToEnsure;
    uint64_t totalFileBytes = 0;
    size_t rp = 0;
    while (rp + 2 <= rawStream.size()) {
        uint16_t pLen = 0;
        std::memcpy(&pLen, rawStream.data() + rp, 2);
        rp += 2;
        if (rp + pLen + 8 > rawStream.size()) return false;
        std::string relUtf8(reinterpret_cast<const char*>(rawStream.data() + rp), pLen);
        rp += pLen;
        uint64_t fSize = 0;
        std::memcpy(&fSize, rawStream.data() + rp, 8);
        rp += 8;
        if (rp + fSize > rawStream.size()) return false;

        std::wstring outPath = destDir + L"\\" + utf8ToWide(relUtf8);
        size_t slash = outPath.find_last_of(L"\\/");
        if (slash != std::wstring::npos) dirsToEnsure.push_back(outPath.substr(0, slash));
        files.push_back({ std::move(outPath), rp, fSize });
        totalFileBytes += fSize;
        rp += static_cast<size_t>(fSize);
    }

    std::sort(dirsToEnsure.begin(), dirsToEnsure.end());
    dirsToEnsure.erase(std::unique(dirsToEnsure.begin(), dirsToEnsure.end()), dirsToEnsure.end());
    for (const auto& d : dirsToEnsure) {
        ensureDirectoryTree(d);
    }

    std::atomic<size_t> nextFile{0};
    std::atomic<uint64_t> bytesWritten{0};
    std::atomic<int> lastPct{56};
    std::atomic<bool> writeFailed{false};
    unsigned nWrite = (std::max)(1u, (std::min)(2u, static_cast<unsigned>(files.size())));
    std::vector<std::thread> wThreads;
    wThreads.reserve(nWrite);
    for (unsigned wi = 0; wi < nWrite; ++wi) {
        wThreads.emplace_back([&]() {
            while (!writeFailed.load()) {
                size_t idx = nextFile.fetch_add(1);
                if (idx >= files.size()) break;
                const auto& pf = files[idx];
                HANDLE hf = CreateFileW(pf.outPath.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
                if (hf == INVALID_HANDLE_VALUE) {
                    writeFailed.store(true);
                    break;
                }
                uint64_t fRem = pf.size;
                size_t fOff = pf.dataOff;
                while (fRem > 0) {
                    DWORD chunk = static_cast<DWORD>((std::min<uint64_t>)(fRem, 4 * 1024 * 1024));
                    DWORD wr = 0;
                    if (!WriteFile(hf, rawStream.data() + fOff, chunk, &wr, nullptr) || wr != chunk) {
                        writeFailed.store(true);
                        break;
                    }
                    fOff += wr;
                    fRem -= wr;
                    uint64_t bw = bytesWritten.fetch_add(wr) + wr;
                    if (onProgress && totalFileBytes > 0) {
                        int pct = 56 + static_cast<int>((bw * 44) / totalFileBytes);
                        int prev = lastPct.load();
                        if (pct > prev && lastPct.compare_exchange_weak(prev, pct)) {
                            onProgress(pct);
                        }
                    }
                }
                CloseHandle(hf);
            }
        });
    }
    for (auto& wt : wThreads) wt.join();
    if (!writeFailed.load() && onProgress) onProgress(100);
    return !writeFailed.load();
}

} // namespace tc::prt
