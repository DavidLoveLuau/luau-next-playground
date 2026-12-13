import { LUAURC, readConfig } from './luaurc';
import { GLOBALS_FILE } from './definitions';
// This module and settings.ts share the existing lint catalog promise.
import { get, writable } from 'svelte/store';
import {
  entryPoint, activeFile, appendOutput, clearOutput, getActiveFileContent, getAllFiles, scriptInput, lastAction, setExecutionTime, setRunning,
} from '$lib/stores/playground';
import { settings, type PlaygroundSettings } from '$lib/stores/settings';
import { fflagCatalog, serializedFFlags } from '$lib/stores/fflags';
import { isEmbed } from '$lib/stores/embed';
import type { HoverResult, LuauDiagnostic, LuauCompletion, LuauLint } from './types';
import type { StdinReply, StdinRequest, WorkerRequest, WorkerResponse } from './luau.worker';
import LuauWorker from './luau.worker?worker';

declare const __wasmPromises: { luau: Promise<ArrayBuffer> } | undefined;

const CANCELLED = 'Cancelled';
const STOPPED = 'Execution stopped';
const stdinWaiting = writable(false);
export const waitingForInput = { subscribe: stdinWaiting.subscribe };

export function sendInput(line: string | null) {
  const session = workers.execution;
  if (!session || !get(stdinWaiting)) return;
  stdinWaiting.set(false);
  session.worker.postMessage({ type: 'stdin', line } satisfies StdinReply);
}

let resolveLints: (value: LuauLint[]) => void;
export const getAllLints = new Promise<LuauLint[]>((resolve) => { resolveLints = resolve; });

let wasmModule: Promise<WebAssembly.Module> | undefined;
let usePreload = true;
function getCompiledWasmModule() {
  wasmModule ??= (async () => {
    const bytes = typeof __wasmPromises !== 'undefined' && usePreload
      ? await __wasmPromises.luau
      : await fetch(new URL('./wasm/luau.wasm', document.baseURI)).then((response) => {
        if (!response.ok) throw new Error('Failed to load Luau WASM');
        return response.arrayBuffer();
      });
    return WebAssembly.compile(bytes);
  })().catch((error) => {
    usePreload = false;
    wasmModule = undefined;
    throw error;
  });
  return wasmModule;
}

type Response<T extends WorkerRequest> = Extract<WorkerResponse, { type: T['type'] }>;
type Pending = { resolve: (response: WorkerResponse) => void; reject: (error: Error) => void };
type Session = {
  worker: Worker;
  ready: Promise<void>;
  pending: Map<number, Pending>;
  nextId: number;
  error?: Error;
};

const workers: { analysis?: Session; execution?: Session } = {};
type WorkerKind = keyof typeof workers;

function terminate(kind: WorkerKind, message: string, session = workers[kind]) {
  if (!session || session !== workers[kind]) return;
  delete workers[kind];
  if (kind === 'execution') stdinWaiting.set(false);
  session.error = new Error(message);
  session.worker.terminate();
  for (const { reject } of session.pending.values()) reject(session.error);
  session.pending.clear();
}

function post<T extends WorkerRequest>(session: Session, request: T): Promise<Response<T>> {
  if (session.error) return Promise.reject(session.error);
  const requestId = session.nextId++;
  return new Promise((resolve, reject) => {
    session.pending.set(requestId, { resolve: resolve as Pending['resolve'], reject });
    try {
      session.worker.postMessage({ ...request, requestId });
    } catch (error) {
      session.pending.delete(requestId);
      reject(error);
    }
  });
}

function startWorker(kind: WorkerKind): Session {
  const worker = new LuauWorker();
  const flags = get(serializedFFlags);
  const { mode, solver, lints } = get(settings);
  const session: Session = { worker, ready: Promise.resolve(), pending: new Map(), nextId: 0 };
  workers[kind] = session;

  worker.onmessage = ({ data }: MessageEvent<(WorkerResponse & { requestId: number }) | StdinRequest>) => {
    const pending = session.pending.get(data.requestId);
    if (!pending) return;
    if (data.type === 'stdinRequested') {
      for (const line of data.output) appendOutput(line);
      stdinWaiting.set(true);
      return;
    }
    session.pending.delete(data.requestId);
    if (data.type === 'error') pending.reject(new Error(data.error));
    else pending.resolve(data);
  };
  worker.onerror = (error) => terminate(kind, error.message || 'Luau Worker failed', session);
  worker.onmessageerror = () => terminate(kind, 'Luau Worker message could not be decoded', session);

  session.ready = (async () => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const module = await getCompiledWasmModule();
      if (session.error) throw session.error;
      timeout = setTimeout(() => terminate(kind, 'Luau Worker initialization timed out', session), 10_000);
      const response = await post(session, {
        type: 'init',
        config: { module, flags, lints, newSolver: solver === 'new', mode: mode === 'strict' ? 1 : mode === 'nocheck' ? 2 : 0 },
      });
      if (session.error) throw session.error;
      if (!get(fflagCatalog)) fflagCatalog.set(response.flags);
      resolveLints(response.lints);
    } catch (error) {
      terminate(kind, errorMessage(error), session);
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  })();
  return session;
}

let subscriptionsReady = false;
let currentAction: WorkerKind | undefined;
let currentRunId = 0;

function cancelAction() {
  ++currentRunId;
  currentAction = undefined;
  setRunning(false);
}

function syncConfiguration() {
  if (subscriptionsReady) return;
  subscriptionsReady = true;

  let currentFlags = get(serializedFFlags);
  serializedFFlags.subscribe((flags) => {
    if (flags === currentFlags) return;
    currentFlags = flags;
    terminate('analysis', CANCELLED);
    terminate('execution', CANCELLED);
    if (currentAction) {
      cancelAction();
      appendOutput({ type: 'warn', text: 'Cancelled because FFlags changed' });
    }
  });

  const analysisSettings = ({ mode, solver, lints }: PlaygroundSettings) => JSON.stringify([mode, solver, lints]);
  let currentSettings = analysisSettings(get(settings));
  settings.subscribe((next) => {
    const config = analysisSettings(next);
    if (config === currentSettings) return;
    currentSettings = config;
    terminate('analysis', CANCELLED);
    if (currentAction === 'analysis') cancelAction();
  });
}

function getWorker(kind: WorkerKind) {
  syncConfiguration();
  return workers[kind] ?? startWorker(kind);
}

async function request<T extends WorkerRequest>(kind: WorkerKind, message: T): Promise<Response<T>> {
  const session = getWorker(kind);
  await session.ready;
  const response = await post(session, message);
  if (session.error) throw session.error;
  return response;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export async function loadLuauWasm() {
  await getWorker('analysis').ready;
}

export function stopExecution() {
  if (!currentAction) return;
  terminate(currentAction, STOPPED);
  cancelAction();
  appendOutput({ type: 'warn', text: STOPPED });
}

async function readDiagnostics(code: string, includeGlobals = false) {
  const files = getAllFiles();
  const fileName = get(activeFile);
  const configOnly = fileName === LUAURC;
  const configSource = configOnly ? code : files[LUAURC];
  const configDiagnostics: LuauDiagnostic[] = [];
  if ((includeGlobals || configOnly) && configSource !== undefined) {
    await loadLuauWasm();
    for (const issue of readConfig(configSource, Object.keys(files), await getAllLints).issues) {
      const lines = configSource.slice(0, issue.from).split('\n');
      const startCol = new TextEncoder().encode(lines.at(-1)).length;
      configDiagnostics.push({
        moduleName: LUAURC, kind: 'error', type: 'Config', code: 0,
        message: issue.message, severity: issue.severity,
        startLine: lines.length - 1, startCol, endLine: lines.length - 1, endCol: startCol + 1,
      });
    }
  }
  if (configOnly) return { diagnostics: configDiagnostics, elapsed: 0 };
  const definitionsOnly = fileName === GLOBALS_FILE;
  const response = await request('analysis', { type: 'getDiagnostics', fileName, definitionsOnly, code, sources: files });
  const diagnostics = response.result.diagnostics.filter((diag) => diag.moduleName === GLOBALS_FILE
    ? definitionsOnly || includeGlobals
    : !diag.moduleName || diag.moduleName === fileName);
  return { diagnostics: [...configDiagnostics, ...diagnostics], elapsed: response.elapsed };
}

function reportAnalysisError(error: unknown) {
  if (errorMessage(error) !== CANCELLED && errorMessage(error) !== STOPPED) console.error('[Luau]', error);
}

export async function getDiagnostics(code: string): Promise<{ diagnostics: LuauDiagnostic[]; elapsed: number }> {
  try {
    return await readDiagnostics(code);
  } catch (error) {
    reportAnalysisError(error);
    return { diagnostics: [], elapsed: 0 };
  }
}

export async function getAutocomplete(code: string, line: number, col: number): Promise<LuauCompletion[]> {
  try {
    const { result } = await request('analysis', { type: 'autocomplete', fileName: get(activeFile), code, line, col, sources: getAllFiles() });
    return result.items;
  } catch (error) {
    reportAnalysisError(error);
    return [];
  }
}

export async function getHover(code: string, line: number, col: number): Promise<HoverResult | null> {
  try {
    const { result } = await request('analysis', { type: 'hover', fileName: get(activeFile), code, line, col, sources: getAllFiles() });
    return result;
  } catch (error) {
    reportAnalysisError(error);
    return null;
  }
}

export async function getAvailableModules(): Promise<string[]> {
  try {
    const { result } = await request('analysis', { type: 'getModules', sources: getAllFiles() });
    return result.modules;
  } catch (error) {
    reportAnalysisError(error);
    return [];
  }
}

function startAction(kind: WorkerKind) {
  if (currentAction === 'analysis') terminate('analysis', CANCELLED);
  terminate('execution', CANCELLED);
  currentAction = kind;
  clearOutput();
  lastAction.set(kind === 'execution' ? 'Run' : 'Check');
  setRunning(true);
  return ++currentRunId;
}

function finishAction(id: number) {
  if (currentRunId !== id) return;
  if (currentAction === 'execution') terminate('execution', 'Execution complete');
  currentAction = undefined;
  setRunning(false);
}

export async function runCode() {
  const runFile = get(entryPoint) || get(activeFile);
  if (!runFile) return;
  if ([LUAURC, GLOBALS_FILE].includes(runFile)) return checkCode();
  const id = startAction('execution');
  const fileName = runFile;
  appendOutput({ type: 'log', isHeader: true, text: 'Running ' + fileName + '...' });

  try {
    const input = get(scriptInput);
    const { result, elapsed } = await request('execution', {
      type: 'execute', fileName, code: getAllFiles()[fileName], input, interactive: !input && !get(isEmbed), sources: getAllFiles(),
    });
    if (currentRunId !== id) return;
    setExecutionTime(elapsed);
    for (const line of result.prints ?? []) appendOutput(line);
    if (!result.success && result.error) {
      for (const text of result.error.split('\n')) appendOutput({ type: 'error', text });
    }
  } catch (error) {
    if (currentRunId === id) appendOutput({ type: 'error', text: errorMessage(error) });
  } finally {
    finishAction(id);
  }
}

export async function checkCode() {
  if (!get(activeFile)) return;
  const id = startAction('analysis');
  const fileName = get(activeFile);
  appendOutput({ type: 'log', isHeader: true, text: 'Type checking ' + fileName + '...' });

  try {
    const { diagnostics, elapsed } = await readDiagnostics(getActiveFileContent(), true);
    if (currentRunId !== id) return;
    setExecutionTime(elapsed);

    if (diagnostics.length === 0) {
      appendOutput({ type: 'log', text: '✓ No type errors found' });
      return;
    }

    const errors = diagnostics.filter((diag) => diag.severity === 'error').length;
    const warnings = diagnostics.filter((diag) => diag.severity === 'warning').length;
    const summary = [];
    if (errors) summary.push(errors + (errors === 1 ? ' error' : ' errors'));
    if (warnings) summary.push(warnings + (warnings === 1 ? ' warning' : ' warnings'));
    appendOutput({ type: 'log', text: 'Found ' + summary.join(', ') + ':' });

    for (const diag of diagnostics) {
      const file = diag.moduleName === LUAURC ? LUAURC : diag.moduleName === GLOBALS_FILE ? GLOBALS_FILE : fileName;
      const location = file + '(' + (diag.startLine + 1) + ', ' + (diag.startCol + 1) + ')';
      const type = diag.severity === 'error' ? 'error' : diag.severity === 'warning' ? 'warn' : 'log';
      appendOutput({ type, text: location + ': ' + diag.type + ': ' + diag.message, location: { file, line: diag.startLine + 1, byteColumn: diag.startCol } });
    }
  } catch (error) {
    if (currentRunId === id) appendOutput({ type: 'error', text: errorMessage(error) });
  } finally {
    finishAction(id);
  }
}

export async function getBytecode(
  code: string,
  optimizationLevel = 2,
  debugLevel = 2,
  outputFormat = 0,
  showRemarks = false,
) {
  try {
    if (get(activeFile) === LUAURC) return { success: true, bytecode: '' };
    const { result } = await request('analysis', { type: 'getBytecode', code, optimizationLevel, debugLevel, outputFormat, showRemarks });
    return result;
  } catch (error) {
    return { success: false, bytecode: '', error: errorMessage(error) };
  }
}

export type { LuauDiagnostic, LuauCompletion, ExecuteResult } from './types';

export async function collectSymbols(documents: Record<string, string>) {
  return (await request('analysis', { type: 'symbols', documents })).result;
}
