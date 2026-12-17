import { writable } from 'svelte/store';

export const editorDefaults = {
  guides: true, active: true, sticky: true,
  guideColor: '#8692aa', activeColor: '#729ffc',
};
export type EditorOptions = typeof editorDefaults;
const key = 'luau-next-editor';
const initial = { ...editorDefaults };
try {
  const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
  for (const name of ['guides', 'active', 'sticky'] as const) {
    if (typeof saved?.[name] === 'boolean') initial[name] = saved[name];
  }
  for (const name of ['guideColor', 'activeColor'] as const) {
    if (/^#[0-9a-f]{6}$/i.test(saved?.[name])) initial[name] = saved[name];
  }
} catch { /* Storage is optional. */ }

export const editorOptions = writable(initial);
editorOptions.subscribe(options => {
  try { localStorage.setItem(key, JSON.stringify(options)); } catch { /* Session only. */ }
});
