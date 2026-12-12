import { GLOBALS_FILE } from '$lib/luau/definitions';
import { LUAURC, configTemplate } from '$lib/luau/luaurc';
import { writable, get } from 'svelte/store';
import { parseStateFromHash } from '$lib/utils/decode';
import type { OutputLine } from '$lib/utils/output';
import { DEFAULT_FILENAME, PLAYGROUND_STORAGE_KEY } from '$lib/constants';
import { detectEmbedMode } from '$lib/stores/embed';

// Re-export for backwards compatibility
export type { OutputLine };

export interface PlaygroundState {
  files: Record<string, string>;
  activeFile: string;
  output: OutputLine[];
  isRunning: boolean;
}

interface PersistedPlaygroundState {
  entry?: string;
  tabs?: string[];
  folders?: string[];
  files: Record<string, string>;
  activeFile: string;
}

// Default initial code
const defaultCode = `-- Welcome to the Luau Playground!
-- Write your code here and click Run

local function greet(name: string): string
    return \`Hello, {name}!\`
end

print(greet("World"))

-- Try some Luau features:
local numbers = {1, 2, 3, 4, 5}
local sum = 0
for _, n in numbers do
    sum += n
end
print("Sum:", sum)
`;

// Shared drafts live in the current tab. A reload keeps the draft without
// replacing the user's local project or changing a newly opened Playground.
const shared = typeof window !== 'undefined' && (!!parseStateFromHash(window.location.hash) || history.state?.sharedDraft === true);
function projectStorage() {
  return shared ? sessionStorage : localStorage;
}
function loadFromStorage(): PersistedPlaygroundState | null {
  if (typeof window === 'undefined') return null;
  if (detectEmbedMode()) return null;

  try {
    const stored = projectStorage().getItem(PLAYGROUND_STORAGE_KEY);
    if (!stored) return null;

    const parsed = JSON.parse(stored) as Partial<PersistedPlaygroundState>;
    if (!parsed.files || typeof parsed.files !== 'object') return null;
    if (typeof parsed.activeFile !== 'string') return null;

    const fileNames = Object.keys(parsed.files);
    if (fileNames.length === 0) return null;
    if (parsed.activeFile && !Object.hasOwn(parsed.files,parsed.activeFile)) return null;
    return { entry: parsed.entry, folders: parsed.folders, tabs: parsed.tabs, files: parsed.files as Record<string, string>, activeFile: parsed.activeFile };
  } catch {
    return null;
  }
}

// Load initial state from URL if available
function getInitialState(): PersistedPlaygroundState {
  const defaultState = { files: { [DEFAULT_FILENAME]: defaultCode }, activeFile: DEFAULT_FILENAME };
  
  if (typeof window === 'undefined') {
    return defaultState;
  }
  
  const state = parseStateFromHash(window.location.hash);
  if (state && Object.keys(state.files).length > 0 && state.active in state.files) {
    return { entry: state.entry, folders: state.folders, files: state.files, activeFile: state.active };
  }

  if (detectEmbedMode()) {
    return defaultState;
  }

  return loadFromStorage() ?? defaultState;
}

const initialState = getInitialState();
export const entryPoint = writable(initialState.entry && Object.hasOwn(initialState.files,initialState.entry) ? initialState.entry : '');
export const pathStyle = writable<import('../luau/modulePaths').PathStyle>('alias');
try {
  const value = localStorage.getItem('requireStyle');
  if (value === 'relative' || value === 'alias') pathStyle.set(value);
  pathStyle.subscribe(style => { try { localStorage.setItem('requireStyle',style); } catch {} });
} catch {}
export const errorFiles = writable(new Set<string>());
export const saveError = writable(false);


// Stores - initialized with URL state if available
export const files = writable<Record<string, string>>(initialState.files);
// Explicit directories survive even after their last file is removed.
export const folders = writable<string[]>(Array.isArray(initialState.folders)
  ? initialState.folders.filter(path => typeof path === 'string' && path.length > 0) : []);
const restored = Array.isArray(initialState.tabs)
  ? initialState.tabs.filter(name => Object.hasOwn(initialState.files, name))
  : Object.keys(initialState.files);
export const tabs = writable([...new Set([...restored, ...(initialState.activeFile ? [initialState.activeFile] : [])])]);
export const scriptInput = writable('');
export const activeFile = writable<string>(initialState.activeFile);
export const output = writable<OutputLine[]>([]);
export const isRunning = writable<boolean>(false);
export const lastAction = writable<'Run' | 'Check' | null>(null);
export const executionTime = writable<number | null>(null);
export const indentSpaces = 4;
export const cursorColumn = writable(1);
export const cursorLine = writable<number>(1);

export function setExecutionTime(ms: number | null) {
  executionTime.set(ms);
}

function debounce(fn: () => void, ms: number): () => void {
  let t: ReturnType<typeof setTimeout> | null = null;
  return () => {
    if (t) clearTimeout(t);
    t = setTimeout(() => {
      t = null;
      fn();
    }, ms);
  };
}

function saveToStorage(): void {
  if (typeof window === 'undefined') return;
  if (detectEmbedMode()) return;

  try {
    const f = get(files);
    const a = get(activeFile);
    const fileNames = Object.keys(f);
    if (fileNames.length === 0) return;
    if (a && !Object.hasOwn(f,a)) return;

    const state: PersistedPlaygroundState = {
      entry: get(entryPoint),
      folders: get(folders),
      tabs: get(tabs),
      files: f,
      activeFile: a,
    };

    projectStorage().setItem(PLAYGROUND_STORAGE_KEY, JSON.stringify(state));
    saveError.set(false);
  } catch {
    saveError.set(true);
  }
}

// Persist editor state (files + active file) between reloads
if (typeof window !== 'undefined' && !detectEmbedMode()) {
  const scheduleSave = debounce(saveToStorage, 250);
  entryPoint.subscribe(scheduleSave);
  folders.subscribe(scheduleSave);
  tabs.subscribe(scheduleSave);
  window.addEventListener('pagehide', saveToStorage);
  files.subscribe(() => scheduleSave());
  activeFile.subscribe(() => scheduleSave());
}

// Actions
export function filePath(input: string) {
  return input === LUAURC || input.endsWith('.luau') ? input : input + '.luau';
}

export function addFolder(path: string) {
  if (path === LUAURC || !validPath(path)) return;
  folders.update(paths => [...paths, path]);
}

export function validPath(name: string, previous?: string) {
  if (/[\x00-\x1f"']/.test(name) || name.endsWith('/.luaurc') || name.endsWith('/.luaurc.luau')) return false;
  const parts = name.split('/');
  if (parts.some(part => part === '__proto__' || part === 'constructor' || part === 'prototype' || !part.trim() || part === '.' || part === '..' || part.includes('\\'))) return false;
  if (parts[0].startsWith('@') || parts.at(-1) === '.luau') return false;
  if (get(folders).some(path => path === name || path.startsWith(name + '/'))) return false;
  return !Object.keys(get(files)).some(path => path !== previous &&
    (path === name || path.startsWith(name + '/') || name.startsWith(path + '/')));
}

export function addFile(name: string, content?: string) {
  if (!validPath(name)) return;
  const template = name === LUAURC ? configTemplate
    : name === GLOBALS_FILE ? '-- Use export type to share types across files.\n' : '-- New file\n';
  files.update(f => ({ ...f, [name]: content ?? template }));
  setActiveFile(name);
}

const closed: string[] = [];
export function reopenTab() {
  while (closed.length) {
    const path = closed.pop()!;
    if (Object.hasOwn(get(files),path)) return setActiveFile(path);
  }
}
export function closeTab(name: string) {
  const open = get(tabs);
  if (!open.includes(name)) return;
  closed.push(name);
  if (closed.length > 50) closed.shift();
  const next = open.filter(path => path !== name);
  tabs.set(next);
  if (get(activeFile) === name) activeFile.set(next[Math.min(open.indexOf(name), next.length - 1)] ?? '');
}

function inside(path: string, root: string) {
  return path === root || path.startsWith(root + '/');
}

let deleted: { sources: Record<string,string>; dirs: string[]; open: string[]; entry: string } | undefined;
export function removePaths(paths: string[]) {
  const chosen = (name:string) => paths.some(path => inside(name,path));
  const sources = Object.fromEntries(Object.entries(get(files)).filter(([name]) => chosen(name)));
  const dirs = get(folders).filter(chosen);
  if (Object.keys(sources).length === Object.keys(get(files)).length) return alert('Keep at least one project file.');
  if (!confirm('Delete ' + paths.join(', ') + '?')) return;
  deleted = { sources, dirs, open:get(tabs).filter(chosen), entry:chosen(get(entryPoint)) ? get(entryPoint) : '' };
  deleted.open.forEach(closeTab);
  if (deleted.entry) entryPoint.set('');
  folders.update(all => all.filter(name => !chosen(name)));
  files.update(all => Object.fromEntries(Object.entries(all).filter(([name]) => !chosen(name))));
}
export function undoDelete() {
  if (!deleted) return;
  if (![...Object.keys(deleted.sources),...deleted.dirs].every(name => validPath(name))) return alert('Cannot restore over existing paths.');
  files.set({...get(files), ...deleted.sources});
  folders.set([...get(folders), ...deleted.dirs]);
  deleted.open.forEach(setActiveFile);
  if (!get(entryPoint)) entryPoint.set(deleted.entry);
  deleted = undefined;
}

export function updateFile(name: string, content: string) {
  files.update((f) => ({ ...f, [name]: content }));
}

export function renameFile(oldName: string, newName: string) {
  return transferPaths(new Map([[oldName,newName]]), false);
}

export async function transferPaths(plan: Map<string,string>, copy: boolean) {
  const before = get(files), dirs = get(folders);
  const all = [...Object.keys(before),...dirs];
  const targets = [...plan.values()];
  for (const [old,path] of plan) {
    if (old === LUAURC || old === GLOBALS_FILE || path === LUAURC || path === GLOBALS_FILE) return alert('Project configuration and definitions stay at the root.');
    if (!all.some(name => inside(name,old)) || inside(path,old) || !validPath(path) ||
        targets.filter(other => inside(path,other)).length !== 1) return alert('Invalid destination or name conflict: ' + path);
  }
  function map(name:string) {
    for (const [old,path] of plan) if (inside(name,old)) return path + name.slice(old.length);
    return name;
  }
  const after = Object.fromEntries(Object.entries(before).map(([name,source]) => [map(name),source]));
  const moved = dirs.map(map);
  if (copy) {
    files.set({...before,...after});
    folders.set([...new Set([...dirs,...moved])]);
    return;
  }
  if (Object.values(before).some(source => source.includes('require'))) {
    try {
      const { offerImportEdits } = await import('../editor/importEdits');
      await offerImportEdits(before,after,map,get(pathStyle));
    } catch {
      if (!confirm('Could not check imports. Continue without updating require paths?')) return;
    }
  }
  if (before !== get(files) || dirs !== get(folders)) return alert('Project changed. Retry the move.');
  folders.set(moved);
  tabs.update(open => open.map(map));
  entryPoint.update(map);
  files.set(after);
  activeFile.update(map);
}

export function setActiveFile(name: string) {
  if (!Object.hasOwn(get(files), name)) return;
  if (!get(tabs).includes(name)) tabs.update(open => [...open, name]);
  activeFile.set(name);
}

export function appendOutput(line: OutputLine) {
  output.update((o) => [...o, line]);
}

export function clearOutput() {
  output.set([]);
  lastAction.set(null);
  executionTime.set(null);
}

export function setRunning(running: boolean) {
  isRunning.set(running);
}

// Get all files content for execution
export function getAllFiles(): Record<string, string> {
  return get(files);
}

export function getActiveFileContent(): string {
  const f = get(files);
  const active = get(activeFile);
  return f[active] || '';
}
