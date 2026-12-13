import { LUAURC, enabledRules, readConfig } from './luaurc';
import { GLOBALS_FILE } from './definitions';
import createLuauModule from './luau-module.js';
import { luteLibraries } from './lute/libraries';
import type { FFlagCatalog } from '../stores/fflags';
import type { OutputLine } from '../utils/output';
import type {
  LuauWasmModule, ExecuteResult, DiagnosticsResult, AutocompleteResult, HoverResult, LuauLint, CreateLuauModule,
} from './types';

export type SymbolRecord = [line: number, byteColumn: number, name: string, key: string, declaration: number];
type Sources = Record<string, string>;
type Initialization = {
  module: WebAssembly.Module;
  flags: string;
  mode: number;
  newSolver: boolean;
  lints: number[] | 'all';
};

export type WorkerRequest =
  | { type: 'init'; config: Initialization }
  | { type: 'execute'; code: string; input: string; interactive: boolean; fileName: string; sources: Sources }
  | { type: 'getDiagnostics'; fileName: string; definitionsOnly: boolean; code: string; sources: Sources }
  | { type: 'autocomplete'; fileName: string; code: string; line: number; col: number; sources: Sources }
  | { type: 'hover'; fileName: string; code: string; line: number; col: number; sources: Sources }
  | { type: 'symbols'; documents: Sources }
  | { type: 'getModules'; sources: Sources }
  | { type: 'getBytecode'; code: string; optimizationLevel: number; debugLevel: number; outputFormat: number; showRemarks: boolean };

export type StdinReply = { type: 'stdin'; line: string | null };
export type StdinRequest = { type: 'stdinRequested'; requestId: number; output: OutputLine[] };

export type WorkerResponse =
  | { type: 'init'; flags: FFlagCatalog; lints: LuauLint[] }
  | { type: 'execute'; result: ExecuteResult; elapsed: number }
  | { type: 'getDiagnostics'; result: DiagnosticsResult; elapsed: number }
  | { type: 'autocomplete'; result: AutocompleteResult }
  | { type: 'hover'; result: HoverResult }
  | { type: 'symbols'; result: Record<string, SymbolRecord[]> }
  | { type: 'getModules'; result: { modules: string[] } }
  | { type: 'getBytecode'; result: { success: boolean; bytecode: string; error?: string } }
  | { type: 'error'; error: string };

let defaults: Pick<Initialization, 'mode' | 'lints'>;
let catalog: LuauLint[];
let wasm: LuauWasmModule;
let definitionErrors: DiagnosticsResult['diagnostics'] = [];
let analysisSources: Sources = {};
const encoder = new TextEncoder();
let replyToStdin: ((line: string | null) => void) | undefined;

async function initialize(config: Initialization): Promise<WorkerResponse> {
  wasm = await (createLuauModule as CreateLuauModule)({
    instantiateWasm(imports, receiveInstance) {
      const instance = new WebAssembly.Instance(config.module, imports);
      receiveInstance(instance);
      return instance.exports;
    },
  });
  const flags: FFlagCatalog = JSON.parse(wasm.ccall('luau_get_fflag_defaults', 'string', [], []));
  wasm.ccall('luau_set_fflags', null, ['string'], [config.flags]);
  wasm.ccall('luau_set_mode', null, ['number'], [config.mode]);
  wasm.ccall('luau_set_solver', null, ['boolean'], [config.newSolver]);
  const { lints } = JSON.parse(wasm.ccall('luau_get_lints', 'string', [], [])) as { lints: LuauLint[] };
  defaults = { mode: config.mode, lints: config.lints };
  catalog = lints;
  const enabled = config.lints === 'all' ? lints.map(({ code }) => code) : config.lints;
  wasm.ccall('luau_set_lints', null, ['string'], [enabled.join(',')]);

  for (const [name, source] of Object.entries(luteLibraries)) {
    wasm.ccall('luau_add_library', null, ['string', 'string'], [name, source]);
  }
  return { type: 'init', flags, lints };
}

function configureProject(sources: Sources, analysis: boolean) {
  const { aliases, mode, lint } = readConfig(sources[LUAURC], Object.keys(sources), catalog);
  wasm.ccall('luau_set_alias', null, ['string', 'string'], ['', '']);
  for (const [name, path] of aliases)
    wasm.ccall('luau_set_alias', null, ['string', 'string'], [name.toLowerCase(), path]);
  if (analysis) {
    const level = mode === undefined ? defaults.mode : mode === 'strict' ? 1 : mode === 'nocheck' ? 2 : 0;
    wasm.ccall('luau_set_mode', null, ['number'], [level]);
    wasm.ccall('luau_set_lints', null, ['string'], [enabledRules(lint, catalog, defaults.lints).join(',')]);
  }
}

function syncSources(sources: Sources) {
  const entries = Object.entries(sources);
  if (entries.length === Object.keys(analysisSources).length &&
      entries.every(([name, source]) => analysisSources[name] === source)) return;

  if (sources[LUAURC] !== analysisSources[LUAURC]) configureProject(sources, true);
  if (sources[GLOBALS_FILE] !== analysisSources[GLOBALS_FILE]) {
    definitionErrors = JSON.parse(wasm.ccall('luau_set_definitions', 'string', ['string'], [sources[GLOBALS_FILE] ?? '']));
  }
  wasm.ccall('luau_clear_sources', null, [], []);
  for (const [name, content] of entries) {
    if (name === GLOBALS_FILE || name === LUAURC) continue;
    wasm.ccall('luau_set_source', null, ['string', 'string'], [name, content]);
  }
  analysisSources = sources;
}

async function handle(request: Exclude<WorkerRequest, { type: 'init' }>, requestId: number): Promise<WorkerResponse> {
  const start = performance.now();
  if ('sources' in request && request.type !== 'execute') syncSources(request.sources);

  switch (request.type) {
    case 'execute': {
      configureProject(request.sources, false);
      wasm.ccall('luau_clear_modules', null, [], []);
      for (const [name, content] of Object.entries(request.sources)) {
        if (name === GLOBALS_FILE || name === LUAURC) continue;
        wasm.ccall('luau_add_module', null, ['string', 'string'], [name, content]);
      }
      const input = encoder.encode(request.input);
      let waitTime = 0;
      wasm.readStdin = async (output) => {
        const waitingSince = performance.now();
        const line = await new Promise<string | null>((resolve) => {
          replyToStdin = resolve;
          self.postMessage({ type: 'stdinRequested', requestId, output: JSON.parse(output) } satisfies StdinRequest);
        });
        waitTime += performance.now() - waitingSince;
        return line === null ? null : encoder.encode(line + '\n');
      };
      try {
        const result = await wasm.ccall('luau_execute', 'string', ['string', 'array', 'number', 'string', 'boolean'],
          [request.code, input, input.length, request.fileName, request.interactive], { async: true });
        return { type: request.type, result: JSON.parse(result), elapsed: performance.now() - start - waitTime };
      } finally {
        replyToStdin = undefined;
        wasm.readStdin = undefined;
      }
    }
    case 'getDiagnostics': {
      const result: DiagnosticsResult = request.definitionsOnly
        ? { diagnostics: definitionErrors }
        : JSON.parse(wasm.ccall('luau_get_diagnostics', 'string', ['string', 'string'], [request.code, request.fileName]));
      if (!request.definitionsOnly) result.diagnostics.unshift(...definitionErrors);
      return { type: request.type, result, elapsed: performance.now() - start };
    }
    case 'autocomplete': {
      const result = wasm.ccall('luau_autocomplete', 'string', ['string', 'number', 'number', 'string'],
        [request.code, request.line, request.col, request.fileName]);
      return { type: request.type, result: JSON.parse(result) };
    }
    case 'hover': {
      const result = wasm.ccall('luau_hover', 'string', ['string', 'number', 'number', 'string', 'string'],
        [request.code, request.line, request.col, request.fileName, request.sources[GLOBALS_FILE] ?? '']);
      return { type: request.type, result: JSON.parse(result) };
    }
    case 'symbols': {
      const result = Object.fromEntries(Object.entries(request.documents).filter(([file]) => file !== LUAURC).map(([file, source]) =>
        [file, JSON.parse(wasm.ccall('luau_symbols', 'string', ['string'], [source]))]));
      return { type: 'symbols', result };
    }
    case 'getModules': {
      const result = wasm.ccall('luau_get_modules', 'string', [], []);
      return { type: request.type, result: JSON.parse(result) };
    }
    case 'getBytecode': {
      const result = wasm.ccall('luau_dump_bytecode', 'string', ['string', 'number', 'number', 'number', 'number'],
        [request.code, request.optimizationLevel, request.debugLevel, request.outputFormat, Number(request.showRemarks)]);
      return { type: request.type, result: JSON.parse(result) };
    }
  }
}

self.onmessage = async ({ data }: MessageEvent<(WorkerRequest & { requestId: number }) | StdinReply>) => {
  if (data.type === 'stdin') {
    const resolve = replyToStdin;
    replyToStdin = undefined;
    resolve?.(data.line);
    return;
  }
  const { requestId, ...request } = data;
  try {
    const response = request.type === 'init' ? await initialize(request.config) : await handle(request, requestId);
    self.postMessage({ ...response, requestId });
  } catch (error) {
    self.postMessage({
      type: 'error',
      error: error instanceof Error ? error.message : String(error),
      requestId,
    } satisfies WorkerResponse & { requestId: number });
  }
};
