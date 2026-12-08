--!strict
-- Browser subset of @std/fs. Paths are strings in the playground's virtual root.
local native = require("@lute/fs")

export type HandleMode = native.HandleMode
export type File = native.FileHandle

local function readFileToString(path: string): string
    local file = native.open(path, "r")
    local contents = native.read(file)
    native.close(file)
    return contents
end

local function writeStringToFile(path: string, contents: string)
    local file = native.open(path, "w+")
    native.write(file, contents)
    native.close(file)
end

return table.freeze({
    open = native.open,
    close = native.close,
    read = native.read,
    write = native.write,
    exists = native.exists,
    remove = native.remove,
    readFileToString = readFileToString,
    writeStringToFile = writeStringToFile,
})
