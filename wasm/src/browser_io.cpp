#include "browser_io.h"

#include "lua.h"
#include "lualib.h"

#include <algorithm>
#include <memory>
#include <new>
#include <utility>

namespace BrowserIO
{
namespace
{
char sessionKey;
constexpr const char* fileType = "BrowserFileHandle";

Session& session(lua_State* L)
{
    lua_pushlightuserdata(L, &sessionKey);
    lua_rawget(L, LUA_REGISTRYINDEX);
    auto* value = static_cast<Session*>(lua_tolightuserdata(L, -1));
    lua_pop(L, 1);
    return *value;
}

int readInput(lua_State* L)
{
    if (lua_gettop(L) != 0)
        luaL_error(L, "@lute/io.read does not take a format");
    auto& io = session(L);
    if (io.inputOffset == io.input.size() && io.read)
    {
        std::string line = io.read();
        if (line.empty())
            io.read = nullptr; // EOF remains in effect for the rest of the run.
        lua_pushlstring(L, line.data(), line.size());
        return 1;
    }
    const size_t start = io.inputOffset;
    size_t end = io.input.find_first_of("\r\n", start);
    if (end == std::string_view::npos)
        end = io.input.size();
    else if (io.input[end++] == '\r' && end < io.input.size() && io.input[end] == '\n')
        ++end;
    io.inputOffset = end;
    lua_pushlstring(L, io.input.data() + start, end - start);
    return 1;
}

int writeStream(lua_State* L, bool error)
{
    std::string text;
    for (int i = 1; i <= lua_gettop(L); ++i)
    {
        size_t length;
        const char* part = luaL_checklstring(L, i, &length);
        text.append(part, length);
    }
    if (!text.empty())
        session(L).write(std::move(text), error);
    return 0;
}

int writeOutput(lua_State* L) { return writeStream(L, false); }
int writeError(lua_State* L) { return writeStream(L, true); }

std::string fileName(lua_State* L)
{
    size_t length;
    const char* path = luaL_checklstring(L, 1, &length);
    std::string_view name(path, length);
    if (name.substr(0, 2) == "./")
        name.remove_prefix(2);
    else if (!name.empty() && name.front() == '/')
        name.remove_prefix(1);
    if (name.empty() || name == "." || name == ".." ||
        name.find_first_of("/\\") != std::string_view::npos || name.find('\0') != std::string_view::npos)
        luaL_argerror(L, 1, "expected a file in the playground root");
    return std::string(name);
}

struct File
{
    std::shared_ptr<std::string> contents;
    size_t offset = 0;
    bool readable;
    bool writable;
    bool append;
};

using Files = std::unordered_map<std::string, std::shared_ptr<std::string>>;
char filesKey;

Files& files(lua_State* L)
{
    lua_pushlightuserdata(L, &filesKey);
    lua_rawget(L, LUA_REGISTRYINDEX);
    auto* value = static_cast<Files*>(lua_touserdata(L, -1));
    lua_pop(L, 1);
    return *value;
}

File& checkFile(lua_State* L)
{
    auto& file = *static_cast<File*>(luaL_checkudata(L, 1, fileType));
    if (!file.contents)
        luaL_error(L, "File handle is closed");
    return file;
}

int openFile(lua_State* L)
{
    const std::string name = fileName(L);
    size_t length;
    const char* rawMode = luaL_optlstring(L, 2, "r", &length);
    const std::string_view mode(rawMode, length);
    if (mode.empty() || std::string_view("rwxa").find(mode[0]) == std::string_view::npos ||
        (mode.size() != 1 && (mode.size() != 2 || mode[1] != '+')))
        luaL_argerror(L, 2, "invalid file mode");

    auto& root = files(L);
    auto it = root.find(name);
    if (it == root.end())
    {
        if (mode[0] == 'r')
            luaL_error(L, "File '%s' does not exist", name.c_str());
        it = root.emplace(name, std::make_shared<std::string>()).first;
    }
    else if (mode[0] == 'x')
        luaL_error(L, "File '%s' already exists", name.c_str());

    if (mode[0] == 'w')
        it->second->clear();
    void* memory = lua_newuserdatadtor(L, sizeof(File), [](lua_State*, void* data) { static_cast<File*>(data)->~File(); });
    new (memory) File{it->second, 0, mode[0] == 'r' || mode.size() == 2, mode != "r", mode[0] == 'a'};
    luaL_getmetatable(L, fileType);
    lua_setmetatable(L, -2);
    return 1;
}

int closeFile(lua_State* L)
{
    checkFile(L).contents.reset();
    return 0;
}

int readFile(lua_State* L)
{
    auto& file = checkFile(L);
    if (!file.readable)
        luaL_error(L, "File handle is not readable");
    const auto offset = std::min(file.offset, file.contents->size());
    lua_pushlstring(L, file.contents->data() + offset, file.contents->size() - offset);
    file.offset = std::max(file.offset, file.contents->size());
    return 1;
}

int writeFile(lua_State* L)
{
    auto& file = checkFile(L);
    if (!file.writable)
        luaL_error(L, "File handle is not writable");
    size_t length;
    const char* data = luaL_checklstring(L, 2, &length);
    if (file.append)
        file.offset = file.contents->size();
    if (file.offset > file.contents->size())
        file.contents->resize(file.offset);
    file.contents->replace(file.offset, length, data, length);
    file.offset += length;
    return 0;
}

int exists(lua_State* L)
{
    lua_pushboolean(L, files(L).count(fileName(L)) != 0);
    return 1;
}

int removeFile(lua_State* L)
{
    const auto name = fileName(L);
    if (!files(L).erase(name))
        luaL_error(L, "File '%s' does not exist", name.c_str());
    return 0;
}
}

void attach(lua_State* L, Session& io, const std::unordered_map<std::string, std::string>& seedFiles)
{
    lua_pushlightuserdata(L, &sessionKey);
    lua_pushlightuserdata(L, &io);
    lua_rawset(L, LUA_REGISTRYINDEX);

    lua_pushlightuserdata(L, &filesKey);
    void* memory = lua_newuserdatadtor(L, sizeof(Files), [](lua_State*, void* data) { static_cast<Files*>(data)->~Files(); });
    auto& root = *new (memory) Files;
    for (const auto& [name, contents] : seedFiles)
        root.emplace(name, std::make_shared<std::string>(contents));
    lua_rawset(L, LUA_REGISTRYINDEX);

    luaL_newmetatable(L, fileType);
    lua_pushboolean(L, false);
    lua_setfield(L, -2, "__metatable");
    lua_setreadonly(L, -1, true);
    lua_pop(L, 1);
}

bool loadLibrary(lua_State* L, std::string_view name)
{
    static const luaL_Reg io[] = {
        {"read", readInput}, {"write", writeOutput}, {"ewrite", writeError}, {nullptr, nullptr}
    };
    static const luaL_Reg fs[] = {
        {"open", openFile}, {"close", closeFile}, {"read", readFile}, {"write", writeFile},
        {"exists", exists}, {"remove", removeFile}, {nullptr, nullptr}
    };
    const luaL_Reg* functions = name == "@lute/io" ? io : name == "@lute/fs" ? fs : nullptr;
    if (!functions)
        return false;
    lua_newtable(L);
    luaL_register(L, nullptr, functions);
    lua_setreadonly(L, -1, true);
    return true;
}
}
