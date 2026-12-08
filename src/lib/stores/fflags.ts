import { derived, get, writable } from 'svelte/store';

export type FFlagCatalog = Record<string, { enabled: boolean; experimental: boolean }>;
const storageKey = 'luau-next-design-fflags';

function readOverrides(): Record<string, boolean> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      return Object.fromEntries(Object.entries(saved).filter(([name, value]) =>
        /^[A-Za-z][A-Za-z0-9_]*$/.test(name) && typeof value === 'boolean'));
    }
  } catch {
    // The WASM defaults also work when storage is disabled.
  }
  return {};
}

const overrides = writable(readOverrides());
export const fflagOverrides = { subscribe: overrides.subscribe };
export const fflagCatalog = writable<FFlagCatalog | null>(null);
export const effectiveFFlags = derived([fflagCatalog, overrides], ([$catalog, $overrides]) => ({
  ...Object.fromEntries(Object.entries($catalog ?? {}).map(([name, flag]) => [name, flag.enabled])),
  ...$overrides,
}));
export const serializedFFlags = derived(overrides, ($overrides) =>
  Object.entries($overrides).sort(([a], [b]) => a.localeCompare(b))
    .map(([name, enabled]) => name + '=' + (enabled ? 'True' : 'False')).join('\n')
);

function save(next: Record<string, boolean>) {
  overrides.set(next);
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // Keep the current overrides in memory.
  }
}

export function setFFlag(name: string, value: boolean, defaultValue: boolean) {
  const next = { ...get(overrides) };
  if (value === defaultValue) delete next[name];
  else next[name] = value;
  save(next);
}

export function resetFFlags() {
  save({});
}
