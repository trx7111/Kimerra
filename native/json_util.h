#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <string>
#include <vector>
#include <cstdint>
#include <cstdio>
#include <cctype>

namespace tc {

inline std::string jsonEscape(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 16);
    out.push_back('"');
    for (unsigned char c : s) {
        switch (c) {
            case '"':  out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\b': out += "\\b"; break;
            case '\f': out += "\\f"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:
                if (c < 0x20) {
                    char buf[8];
                    std::snprintf(buf, sizeof(buf), "\\u%04x", c);
                    out += buf;
                } else {
                    out.push_back(static_cast<char>(c));
                }
        }
    }
    out.push_back('"');
    return out;
}

inline std::string wideToUtf8(const std::wstring& w) {
    if (w.empty()) return {};
    int sz = WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), nullptr, 0, nullptr, nullptr);
    if (sz <= 0) return {};
    std::string out(sz, '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), out.data(), sz, nullptr, nullptr);
    return out;
}

inline std::wstring utf8ToWide(const std::string& s) {
    if (s.empty()) return {};
    int sz = MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
    if (sz <= 0) return {};
    std::wstring out(sz, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), out.data(), sz);
    return out;
}

inline std::string loadResourceUtf8(int resId) {
    HMODULE mod = GetModuleHandleW(nullptr);
    HRSRC hr = FindResourceW(mod, MAKEINTRESOURCEW(resId), RT_RCDATA);
    if (!hr) return {};
    HGLOBAL hg = LoadResource(mod, hr);
    if (!hg) return {};
    DWORD sz = SizeofResource(mod, hr);
    const char* ptr = static_cast<const char*>(LockResource(hg));
    if (!ptr || sz == 0) return {};
    return std::string(ptr, sz);
}

inline bool findJsonKeyPos(const std::string& json, const std::string& key, size_t& valStart) {
    size_t i = 0;
    const size_t n = json.size();
    while (i < n) {
        if (json[i] == '"') {
            size_t strStart = i + 1;
            ++i;
            bool escaped = false;
            std::string tok;
            while (i < n) {
                char c = json[i++];
                if (escaped) {
                    tok.push_back(c);
                    escaped = false;
                } else if (c == '\\') {
                    escaped = true;
                } else if (c == '"') {
                    break;
                } else {
                    tok.push_back(c);
                }
            }
            size_t p = i;
            while (p < n && std::isspace(static_cast<unsigned char>(json[p]))) ++p;
            if (p < n && json[p] == ':') {
                // Only match unescaped exact key (or check raw substring when no escapes existed)
                if (tok == key || (i - 1 >= strStart && json.compare(strStart, i - 1 - strStart, key) == 0)) {
                    ++p;
                    while (p < n && std::isspace(static_cast<unsigned char>(json[p]))) ++p;
                    valStart = p;
                    return true;
                }
            }
        } else {
            ++i;
        }
    }
    return false;
}

inline bool decodeHex4(const std::string& s, size_t pos, uint16_t& out) {
    if (pos + 4 > s.size()) return false;
    uint16_t v = 0;
    for (int i = 0; i < 4; ++i) {
        char c = s[pos + i];
        v <<= 4;
        if (c >= '0' && c <= '9') v |= static_cast<uint16_t>(c - '0');
        else if (c >= 'a' && c <= 'f') v |= static_cast<uint16_t>(10 + (c - 'a'));
        else if (c >= 'A' && c <= 'F') v |= static_cast<uint16_t>(10 + (c - 'A'));
        else return false;
    }
    out = v;
    return true;
}

inline void appendUtf8Cp(std::string& out, uint32_t cp) {
    if (cp <= 0x7F) {
        out.push_back(static_cast<char>(cp));
    } else if (cp <= 0x7FF) {
        out.push_back(static_cast<char>(0xC0 | ((cp >> 6) & 0x1F)));
        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    } else if (cp <= 0xFFFF) {
        out.push_back(static_cast<char>(0xE0 | ((cp >> 12) & 0x0F)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    } else if (cp <= 0x10FFFF) {
        out.push_back(static_cast<char>(0xF0 | ((cp >> 18) & 0x07)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 0x3F)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    }
}

inline std::string extractJsonString(const std::string& json, const std::string& key) {
    size_t p = 0;
    if (!findJsonKeyPos(json, key, p)) return {};
    if (p >= json.size() || json[p] != '"') return {};
    ++p;
    std::string out;
    while (p < json.size()) {
        char c = json[p++];
        if (c == '"') break;
        if (c == '\\' && p < json.size()) {
            char e = json[p++];
            switch (e) {
                case '"': out.push_back('"'); break;
                case '\\': out.push_back('\\'); break;
                case '/': out.push_back('/'); break;
                case 'b': out.push_back('\b'); break;
                case 'f': out.push_back('\f'); break;
                case 'n': out.push_back('\n'); break;
                case 'r': out.push_back('\r'); break;
                case 't': out.push_back('\t'); break;
                case 'u': {
                    uint16_t u1 = 0;
                    if (decodeHex4(json, p, u1)) {
                        p += 4;
                        uint32_t cp = u1;
                        if (u1 >= 0xD800 && u1 <= 0xDBFF && p + 6 <= json.size() &&
                            json[p] == '\\' && json[p + 1] == 'u') {
                            uint16_t u2 = 0;
                            if (decodeHex4(json, p + 2, u2) && u2 >= 0xDC00 && u2 <= 0xDFFF) {
                                p += 6;
                                cp = 0x10000 + (((u1 - 0xD800) << 10) | (u2 - 0xDC00));
                            }
                        }
                        appendUtf8Cp(out, cp);
                    } else {
                        out.push_back('u');
                    }
                    break;
                }
                default: out.push_back(e); break;
            }
        } else {
            out.push_back(c);
        }
    }
    return out;
}

inline bool extractJsonBool(const std::string& json, const std::string& key, bool defVal = false) {
    size_t p = 0;
    if (!findJsonKeyPos(json, key, p)) return defVal;
    if (json.compare(p, 4, "true") == 0) return true;
    if (json.compare(p, 5, "false") == 0) return false;
    return defVal;
}

inline int extractJsonInt(const std::string& json, const std::string& key, int defVal = 0) {
    size_t p = 0;
    if (!findJsonKeyPos(json, key, p)) return defVal;
    char* end = nullptr;
    long v = std::strtol(json.c_str() + p, &end, 10);
    if (end == json.c_str() + p) return defVal;
    return static_cast<int>(v);
}

inline double extractJsonDouble(const std::string& json, const std::string& key, double defVal = 0.0) {
    size_t p = 0;
    if (!findJsonKeyPos(json, key, p)) return defVal;
    char* end = nullptr;
    double v = std::strtod(json.c_str() + p, &end);
    if (end == json.c_str() + p) return defVal;
    return v;
}

} // namespace tc
