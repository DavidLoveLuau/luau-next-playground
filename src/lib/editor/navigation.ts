import { tick } from 'svelte';
import { get } from 'svelte/store';
import { activeFile, files, setActiveFile } from '../stores/playground';

export function utf16Column(line: string, bytes: number): number {
  let index = 0;
  for (const char of line) {
    const point = char.codePointAt(0)!;
    bytes -= point < 128 ? 1 : point < 2048 ? 2 : point < 65536 ? 3 : 4;
    if (bytes < 0) break;
    index += char.length;
    if (!bytes) break;
  }
  return index;
}

export async function navigateTo(file: string, line: number, column: number) {
  if (!Object.hasOwn(get(files), file)) return;
  setActiveFile(file);
  const { getEditorView } = await import('./setup');
  await tick();
  const view = getEditorView();
  if (!view || get(activeFile) !== file) return;
  const row = view.state.doc.line(Math.min(view.state.doc.lines, Math.max(1, line)));
  const anchor = Math.min(row.to, row.from + Math.max(0, column - 1));
  view.dispatch({ selection: { anchor }, scrollIntoView: true });
  view.focus();
}
