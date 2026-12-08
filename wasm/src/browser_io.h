#pragma once

#include <cstddef>
#include <string>
#include <string_view>
#include <unordered_map>

struct lua_State;

namespace BrowserIO
{
using Write = void (*)(std::string, bool);

struct Session
{
    std::string_view input;
    Write write;
    std::string (*read)();
    size_t inputOffset = 0;
};

void attach(lua_State* L, Session& session, const std::unordered_map<std::string, std::string>& seedFiles);
bool loadLibrary(lua_State* L, std::string_view name);
}
