#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <compressapi.h>
#include <array>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

namespace tc::prt {

static constexpr char PORTABLE_FOOTER_MAGIC[8] = {'Y','T','C','P','R','T','0','1'};
static constexpr char ARCHIVE_MAGIC[8]         = {'Y','T','C','A','R','0','0','1'};
static constexpr char ARCHIVE_MAGIC_FAST[8]    = {'Y','T','C','A','R','0','0','2'};
static constexpr uint32_t PORTABLE_VERSION = 1;

#pragma pack(push, 1)
struct PortableFooter {
    char magic[8];
    uint64_t runtimeOffset;
    uint64_t runtimeSize;
    uint64_t profileOffset;
    uint64_t profileSize;
    uint32_t runtimeCrc;
    uint32_t profileCrc;
    uint32_t version;
    uint32_t reserved;
};
#pragma pack(pop)

inline const std::array<uint32_t, 256>& crc32Table() {
    static const std::array<uint32_t, 256> tbl = []() {
        std::array<uint32_t, 256> t{};
        for (uint32_t i = 0; i < 256; ++i) {
            uint32_t c = i;
            for (int k = 0; k < 8; ++k) {
                c = (c & 1u) ? ((c >> 1) ^ 0xEDB88320u) : (c >> 1);
            }
            t[i] = c;
        }
        return t;
    }();
    return tbl;
}

inline uint32_t crc32Update(uint32_t crc, const void* data, size_t len) {
    const auto& tbl = crc32Table();
    uint32_t c = ~crc;
    const auto* p = static_cast<const uint8_t*>(data);
    for (size_t i = 0; i < len; ++i) {
        c = tbl[(c ^ p[i]) & 0xFFu] ^ (c >> 8);
    }
    return ~c;
}

inline bool readFooterFromFile(HANDLE hFile, uint64_t fileSize, PortableFooter& outFooter) {
    if (hFile == INVALID_HANDLE_VALUE || fileSize < sizeof(PortableFooter)) return false;
    LARGE_INTEGER pos{};
    pos.QuadPart = static_cast<LONGLONG>(fileSize - sizeof(PortableFooter));
    if (!SetFilePointerEx(hFile, pos, nullptr, FILE_BEGIN)) return false;
    DWORD rd = 0;
    if (!ReadFile(hFile, &outFooter, sizeof(PortableFooter), &rd, nullptr) || rd != sizeof(PortableFooter)) {
        return false;
    }
    return std::memcmp(outFooter.magic, PORTABLE_FOOTER_MAGIC, 8) == 0 &&
           outFooter.version == PORTABLE_VERSION &&
           outFooter.runtimeOffset + outFooter.runtimeSize <= fileSize - sizeof(PortableFooter) &&
           outFooter.profileOffset >= outFooter.runtimeOffset + outFooter.runtimeSize &&
           outFooter.profileOffset + outFooter.profileSize <= fileSize - sizeof(PortableFooter);
}

inline bool compressWithAlgorithm(DWORD alg, const uint8_t* raw, size_t rawLen, std::vector<uint8_t>& outComp, DWORD blockSize = 0) {
    outComp.clear();
    COMPRESSOR_HANDLE hComp = nullptr;
    if (!CreateCompressor(alg, nullptr, &hComp)) return false;
    if (blockSize > 0) {
        SetCompressorInformation(hComp, COMPRESS_INFORMATION_CLASS_BLOCK_SIZE, &blockSize, sizeof(blockSize));
    }
    SIZE_T compCap = 0;
    Compress(hComp, raw, rawLen, nullptr, 0, &compCap);
    if (GetLastError() != ERROR_INSUFFICIENT_BUFFER || compCap == 0) {
        CloseCompressor(hComp);
        return false;
    }
    outComp.resize(compCap);
    SIZE_T compActual = 0;
    BOOL ok = Compress(hComp, raw, rawLen, outComp.data(), compCap, &compActual);
    CloseCompressor(hComp);
    if (!ok) {
        outComp.clear();
        return false;
    }
    outComp.resize(compActual);
    return true;
}

inline bool decompressWithAlgorithm(DWORD alg, const uint8_t* comp, size_t compLen, size_t expectedRawLen, std::vector<uint8_t>& outRaw) {
    outRaw.clear();
    DECOMPRESSOR_HANDLE hDec = nullptr;
    if (!CreateDecompressor(alg, nullptr, &hDec)) return false;
    outRaw.resize(expectedRawLen);
    SIZE_T decActual = 0;
    BOOL ok = Decompress(hDec, comp, compLen, outRaw.data(), expectedRawLen, &decActual);
    CloseDecompressor(hDec);
    if (!ok || decActual != expectedRawLen) {
        outRaw.clear();
        return false;
    }
    return true;
}

inline bool compressLzmsBuffer(const uint8_t* raw, size_t rawLen, std::vector<uint8_t>& outComp) {
    // 64 MB solid LZMS block size dramatically shrinks Qt6/Chromium x64 PE binaries
    return compressWithAlgorithm(COMPRESS_ALGORITHM_LZMS, raw, rawLen, outComp, 64u * 1024u * 1024u);
}

inline bool decompressLzmsBuffer(const uint8_t* comp, size_t compLen, size_t expectedRawLen, std::vector<uint8_t>& outRaw) {
    return decompressWithAlgorithm(COMPRESS_ALGORITHM_LZMS, comp, compLen, expectedRawLen, outRaw);
}

inline bool compressFastBuffer(const uint8_t* raw, size_t rawLen, std::vector<uint8_t>& outComp) {
    return compressWithAlgorithm(COMPRESS_ALGORITHM_XPRESS_HUFF, raw, rawLen, outComp);
}

inline bool decompressFastBuffer(const uint8_t* comp, size_t compLen, size_t expectedRawLen, std::vector<uint8_t>& outRaw) {
    return decompressWithAlgorithm(COMPRESS_ALGORITHM_XPRESS_HUFF, comp, compLen, expectedRawLen, outRaw);
}

} // namespace tc::prt
