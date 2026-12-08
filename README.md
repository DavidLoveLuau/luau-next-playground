# Luau Playground

A browser-based Luau code playground with execution and IDE features.

![Luau Playground](https://img.shields.io/badge/Luau-Playground-blue)

## Features

- **Code Execution**: Run Luau code directly in the browser via WebAssembly
- **Type Checking**: Type check Luau code directly in the browser via WebAssembly
- **Syntax Highlighting**: Full Luau syntax support with light/dark themes
- **IDE Features**: 
  - Real-time diagnostics (type errors, lint warnings)
  - Autocomplete with type information
  - Hover tooltips for type inspection
- **Multi-file Support**: Create and manage multiple files with tabs
- **Sharing**: Compress and share playground state via URL
- **Mobile Friendly**: Responsive design that works on phones and tablets
- **Bytecode View**: View the bytecode of the compiled code

## Stack

- **Frontend**: Svelte 5 + Vite
- **Editor**: CodeMirror 6 with custom Luau language mode
- **Runtime**: Luau compiled to WebAssembly

## Local build

Use Node.js 24, CMake 3.21+, Ninja, and Emscripten SDK 4.0.23. The tested Luau-Next revision is `cdbde3404832cbee3e73c25aebcf160c5f5d5498`, based on Luau 0.748. Set `LUAU_SOURCE_DIR` to your Luau-Next checkout and `EMSDK` to your Emscripten SDK directory. Install and activate SDK version `4.0.23`, then run these commands from the playground repository root.

```powershell
npm ci
npm run build
npm run check
npm test
npm run test:browser
npm run preview
```

Open the Local address printed by Vite. If dependencies are already installed, start at `npm run build`. On Windows, close the playground dev server before reinstalling dependencies because it can hold native dependencies open. The browser test uses installed Edge by default. Set `BROWSER_CHANNEL=chrome` in your environment to use Chrome. For development, run `npm run build:wasm` after changing the fork or bridge, then `npm run dev`.

The production output is `dist/`. Serve it over HTTP(S) with `.wasm` served as `application/wasm`. Assets use relative paths for GitHub Pages project URLs. GitHub Actions packages the checked-in WASM and its paired loader. Regenerate both with the local build after changing the fork or bridge.

## FFlags

The browser lists the boolean flags linked into its WebAssembly build. Defaults come from the fork's CLI policy, including the experimental flags it leaves off. Settings, Run, Check, and Bytecode use the same local overrides. Reset clears them. The playground continues to read the existing saved settings and keeps flags as browser preferences. Shared URLs still use the existing format.

## Lute in the browser

The bundled sources are from Lute `v1.0.1-nightly.20261205` (`adbad029d3864298e2d23773e1108146bab94183`), which uses Luau 0.748. **Try example** loads a program that reads two Input lines, writes `greeting.txt` and prints its contents. With Input empty at Run, each read waits for a line. Use Enter or **Send** to submit a line and **End input** to signal EOF. **Stop execution** cancels a waiting run. Input filled before Run is read as a batch, followed by EOF. Embeds lack the Input panel and always return EOF. The editor tabs seed a new virtual root for each Run. Writes and deletes affect only that run's copy.

| Import | Available API |
| --- | --- |
| `@std/io` | `input(prompt?)`, `write(...)`, `ewrite(...)`. Input returns one line without its terminator. |
| `@lute/io` | `read()`, `write(...)`, `ewrite(...)`. Read returns one line with its terminator if present, or an empty string after EOF. LF, CRLF and CR are supported. Output and errors appear in Output. |
| `@std/fs` | `open`, `read`, `write`, `close`, `exists`, `remove`, `readFileToString`, `writeStringToFile`. |
| `@lute/fs` | `open`, `read`, `write`, `close`, `exists`, `remove`. File modes are `r`, `w`, `x`, `a` and their `+` variants. |
| `@std/json`, `@std/stringext`, `@std/tableext` | The upstream Luau implementations and their exports. |

Upstream `@std/fs` also depends on `@std/path`, `@std/system` and `@batteries/collections/deque`. The browser adapter exposes the subset above over its virtual filesystem. It takes string names for regular files in a flat root (`file.txt`, `./file.txt`, `/file.txt`). Directory operations, metadata, links, watchers and buffer-offset reads are unavailable. The project still supports `require("./file")` for editor modules. A file written during Run is data for the filesystem APIs.

Imports outside the table report a module resolution error. This covers the OS and process APIs, TCP/UDP and servers, Lute's network client and libuv scheduler, system clocks exposed by Lute, native/host filesystem operations, package loading, and other native extensions. The browser build runs without a backend.

The bundled source is distributed under the Lute license. [Pinned release](https://github.com/luau-lang/lute/releases/tag/v1.0.1-nightly.20261205) · [License](public/wasm/LUTE-LICENSE.txt).

## API

### URL Parameters

#### Share State (Hash)

Share playground state via URL hash:

```
https://play.luau.org/#<compressed-state>
```

The state is LZ-String compressed and versioned JSON:

v2:
- `c`: Optional single file code contents, mutually exclusive with `f`
- `f`: Optional object mapping filenames to content, mutually exclusive with `c`
- `a`: Currently active filename, optional if only one file exists
- `v: 2`: Version number for compatibility
- `s`: Optional and partial (all properties are optional) compiler/type-checking settings
  - `mode`: `"strict"` | `"nonstrict"` | `"nocheck"`
  - `solver`: `"new"` | `"old"`
  - `lints`: `number[] | "all"` e.g. -> `[1,2,3,4]` or `"all"`
  - `optimizationLevel`: `0` | `1` | `2`
  - `debugLevel`: `0` | `1` | `2`
  - `compilerRemarks`: `boolean`
- `b`: Optional boolean to show bytecode panel, default false

v1:
- `files`: Object mapping filenames to content
- `active`: Currently active filename
- `v: 1`: Version number for compatibility
- `settings`: Optional compiler/type-checking settings
  - `mode`: `"strict"` | `"nonstrict"` | `"nocheck"`
  - `solver`: `"new"` | `"old"`
  - `optimizationLevel`: `0` | `1` | `2`
  - `debugLevel`: `0` | `1` | `2`
  - `compilerRemarks`: `boolean`
- `showBytecode`: Optional boolean to show bytecode panel

#### Embed Mode (Query Parameters)

Embed the playground in an iframe with a minimal UI:

```
https://play.luau.org/?embed=true#<compressed-state>
```

Query parameters:
- `embed=true`: Enables embed mode (hides settings, bytecode toggle, share button)
- `theme=light|dark`: Force a specific theme (defaults to `auto` which follows system preference)
- `controls=icons`: Use icon labels instead of text (defaults to text)
- `expandId`: Id of the host checkbox that grows the frame. Present only when the code is taller than the collapsed height (set by generated snippets)

Embeds always include a copy button for the active file. When the embed contains a single
file there is no tab bar — the controls float over the editor instead.

#### Expandable embeds

An iframe cannot resize itself, so the frame's height belongs to the host page. When the
code does not fit the requested height, the generated snippet brings a checkbox and a
stylesheet that grow the frame. The expand button is inside the frame, first in the
action row (expand, copy, open, check, then play), and posts a message that checks the
box:

```html
<div class="luau-embed" style="--luau-collapsed: 400px; --luau-expanded: 828px;">
  <input class="luau-embed-toggle" id="luau-embed-k3f9qa" type="checkbox">
  <iframe src="https://play.luau.org/?embed=true&expandId=luau-embed-k3f9qa#<state>"></iframe>
  <script>/* sets the checkbox when the frame posts luau-embed-expand */</script>
</div>
```

The expanded height is measured from the code when the snippet is generated — line count
against the editor's line height, plus the tab bar for multi-file embeds — and capped at
`80vh`. Code that already fits gets a plain iframe with no toggle. Editing the code inside
an embed does not change these heights; regenerate the snippet to update them.
