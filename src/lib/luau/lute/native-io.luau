--!strict
-- Browser declarations for the native @lute/io adapter.
return (nil :: any) :: {
    read: () -> string,
    write: (...string) -> (),
    ewrite: (...string) -> (),
}
