#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <cstdio>
#include <string>
#include <vector>

#include "../native/json_util.h"
#include "../native/portable_format.h"
#include "../native/portable_archive.h"

#pragma comment(lib, "cabinet.lib")

namespace {

bool shouldIncludeRuntimeFile(const std::string& relLower) {
    if (relLower == "telecord.exe" || relLower == "yantrixcord.exe" || relLower == "portableyantrixcord.exe" ||
        relLower == "kimerra.exe" || relLower == "kimerraportable.exe") return false;
    if (relLower == "yandextelemostupdateservice.exe") return false;
    if (relLower.size() >= 4) {
        std::string ext = relLower.substr(relLower.size() - 4);
        if (ext == ".tmp" || ext == ".log" || ext == ".bak") return false;
    }
    return true;
}

} // namespace

int wmain(int argc, wchar_t** argv) {
    if (argc < 4) {
        std::fwprintf(stderr, L"Usage: ytc_packer.exe <stubExe> <telemostDir> <outPortableExe>\n");
        return 1;
    }
    std::wstring stubPath = argv[1];
    std::wstring srcDir = argv[2];
    std::wstring outPath = argv[3];

    HANDLE hStub = CreateFileW(stubPath.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hStub == INVALID_HANDLE_VALUE) {
        std::fwprintf(stderr, L"Cannot open stub EXE: %ls\n", stubPath.c_str());
        return 2;
    }
    LARGE_INTEGER stubSz{};
    GetFileSizeEx(hStub, &stubSz);
    std::vector<uint8_t> stubBytes(static_cast<size_t>(stubSz.QuadPart));
    DWORD rd = 0;
    if (!ReadFile(hStub, stubBytes.data(), static_cast<DWORD>(stubBytes.size()), &rd, nullptr) || rd != stubBytes.size()) {
        CloseHandle(hStub);
        std::fwprintf(stderr, L"Failed reading stub EXE\n");
        return 3;
    }
    CloseHandle(hStub);

    std::wprintf(L"Packing runtime from %ls ...\n", srcDir.c_str());
    std::vector<uint8_t> archiveBytes;
    uint32_t rtCrc = 0, fileCount = 0;
    uint64_t rawBytes = 0;
    if (!tc::prt::writeChunkedArchive(srcDir, shouldIncludeRuntimeFile, archiveBytes, rtCrc, rawBytes, fileCount)) {
        std::fwprintf(stderr, L"Archive compression failed!\n");
        return 4;
    }

    tc::prt::PortableFooter footer{};
    std::memcpy(footer.magic, tc::prt::PORTABLE_FOOTER_MAGIC, 8);
    footer.runtimeOffset = stubBytes.size();
    footer.runtimeSize = archiveBytes.size();
    footer.profileOffset = footer.runtimeOffset + footer.runtimeSize;
    footer.profileSize = 0;
    footer.runtimeCrc = rtCrc;
    footer.profileCrc = 0;
    footer.version = tc::prt::PORTABLE_VERSION;
    footer.reserved = 0;

    HANDLE hOut = CreateFileW(outPath.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hOut == INVALID_HANDLE_VALUE) {
        std::fwprintf(stderr, L"Cannot create output EXE: %ls\n", outPath.c_str());
        return 5;
    }

    auto writeAll = [&](const void* data, size_t len) -> bool {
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
    };

    bool ok = writeAll(stubBytes.data(), stubBytes.size()) &&
              writeAll(archiveBytes.data(), archiveBytes.size()) &&
              writeAll(&footer, sizeof(footer));
    CloseHandle(hOut);

    if (!ok) {
        std::fwprintf(stderr, L"Failed writing %ls\n", outPath.c_str());
        return 6;
    }

    uint64_t totalOut = stubBytes.size() + archiveBytes.size() + sizeof(footer);
    std::printf(
        "PACK_OK files=%u raw=%.1fMB compressed=%.1fMB stub=%.2fMB total=%.1fMB\n",
        fileCount,
        rawBytes / (1024.0 * 1024.0),
        archiveBytes.size() / (1024.0 * 1024.0),
        stubBytes.size() / (1024.0 * 1024.0),
        totalOut / (1024.0 * 1024.0)
    );
    return 0;
}
