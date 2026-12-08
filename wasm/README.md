# WebAssembly bridge

Build from the playground root with `npm run build:wasm`. See the [build requirements](../README.md#local-build). CMake uses the fork checkout directly and puts intermediate files in `wasm/build`. The output is `public/wasm/luau.wasm` plus its paired Emscripten loader in `src/lib/luau/luau-module.js`.

Each worker initializes the same WASM module independently. Initialization reads `luau_get_fflag_defaults()` before applying `luau_set_fflags()`, then sets the analysis mode, solver and lints. The linked fork provides the boolean flag registry and CLI defaults. The TypeScript store persists explicit overrides using the existing `luau-next-design-fflags` key. A flag change terminates both workers. The next request initializes the worker with current settings and supplies its editor sources. Analysis and Bytecode use the analysis worker. A Run uses a separate worker and VM.

The Luau require adapter uses the existing flat editor module resolver and exposes the bundled `@std` and `@lute` modules to both the VM and the type checker. The native browser adapter in `src/browser_io.cpp` owns stdin consumption and file handles. Each VM starts with copies of the editor files in its virtual root. `luau_execute` takes the source, UTF-8 input bytes and byte count, the active filename, and whether stdin is interactive. The bridge flushes pending output to the worker before waiting for a line using Emscripten Asyncify. The worker forwards the prompt and wait state to the UI and resumes the same VM when a line or EOF arrives. The final JSON result contains the remaining Output entries and any runtime error.

VM bytecode and the IR and assembly text printers use the fork's compiler and CodeGen. Native JIT execution is excluded from the WebAssembly build.
