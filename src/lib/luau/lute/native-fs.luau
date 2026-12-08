--!strict
-- Browser declarations for the native @lute/fs adapter.
export type HandleMode = "r" | "w" | "x" | "a" | "r+" | "w+" | "x+" | "a+"
-- Luau has no public userdata type. Only open() can produce this handle.
export type FileHandle = { _fileHandle: never }

return (nil :: any) :: {
    open: (path: string, mode: HandleMode?) -> FileHandle,
    close: (FileHandle) -> (),
    read: (FileHandle) -> string,
    write: (FileHandle, string) -> (),
    exists: (path: string) -> boolean,
    remove: (path: string) -> (),
}
