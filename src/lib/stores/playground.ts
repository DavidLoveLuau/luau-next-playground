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

function loadFromStorage(): PersistedPlaygroundState | null {
  if (typeof window === 'undefined') return null;
  if (detectEmbedMode()) return null;

  try {
    const stored = localStorage.getItem(PLAYGROUND_STORAGE_KEY);
    if (!stored) return null;

    const parsed = JSON.parse(stored) as Partial<PersistedPlaygroundState>;
    if (!parsed.files || typeof parsed.files !== 'object') return null;
    if (!parsed.activeFile || typeof parsed.activeFile !== 'string') return null;

    const fileNames = Object.keys(parsed.files);
    if (fileNames.length === 0) return null;
    if (!(parsed.activeFile in parsed.files)) return null;
    return { folders: parsed.folders, tabs: parsed.tabs, files: parsed.files as Record<string, string>, activeFile: parsed.activeFile };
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
    return { files: state.files, activeFile: state.active };
  }

  if (detectEmbedMode()) {
    return defaultState;
  }

  return loadFromStorage() ?? defaultState;
}

const initialState = getInitialState();

// Stores - initialized with URL state if available
export const files = writable<Record<string, string>>(initialState.files);
// Explicit directories survive even after their last file is removed.
export const folders = writable<string[]>(Array.isArray(initialState.folders)
  ? initialState.folders.filter(path => typeof path === 'string' && path.length > 0) : []);
const restored = Array.isArray(initialState.tabs)
  ? initialState.tabs.filter(name => Object.hasOwn(initialState.files, name))
  : Object.keys(initialState.files);
export const tabs = writable([...new Set([...restored, initialState.activeFile])]);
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
    if (!(a in f)) return;

    const state: PersistedPlaygroundState = {
      folders: get(folders),
      tabs: get(tabs),
      files: f,
      activeFile: a,
    };

    localStorage.setItem(PLAYGROUND_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

// Persist editor state (files + active file) between reloads
if (typeof window !== 'undefined' && !detectEmbedMode()) {
  const scheduleSave = debounce(saveToStorage, 250);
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
  if (!validPath(path)) return;
  folders.update(paths => [...paths, path]);
}

export function validPath(name: string, previous?: string) {
  const parts = name.split('/');
  if (parts.some(part => !part.trim() || part === '.' || part === '..' || part.includes('\\'))) return false;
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

export function closeTab(name: string) {
  const open = get(tabs);
  if (open.length <= 1 || !open.includes(name)) return;
  const next = open.filter(path => path !== name);
  tabs.set(next);
  if (get(activeFile) === name) activeFile.set(next[Math.min(open.indexOf(name), next.length - 1)]);
}

export function removeFile(name: string) {
  const remaining = Object.keys(get(files)).filter(path => path !== name);
  if (!remaining.length) return;
  if (get(tabs).length === 1 && get(activeFile) === name) setActiveFile(remaining[0]);
  closeTab(name);
  files.update(({ [name]: _, ...rest }) => rest);
}

export function updateFile(name: string, content: string) {
  files.update((f) => ({ ...f, [name]: content }));
}

export function renameFile(oldName: string, newName: string) {
  if (oldName === newName || !validPath(newName, oldName)) return;
  tabs.update(open => open.map(path => path === oldName ? newName : path));
  
  files.update((f) => {
    const content = f[oldName];
    const { [oldName]: _, ...rest } = f;
    return { ...rest, [newName]: content };
  });
  
  // Update active file if we renamed it
  const currentActive = get(activeFile);
  if (currentActive === oldName) {
    activeFile.set(newName);
  }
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
