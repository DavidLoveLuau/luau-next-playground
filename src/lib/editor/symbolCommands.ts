import { LUAURC, readConfig } from '../luau/luaurc';
import { EditorView, keymap, showDialog } from '@codemirror/view';
import { Prec } from '@codemirror/state';
import { get } from 'svelte/store';
import { activeFile, files } from '../stores/playground';
import { collectSymbols } from '../luau/wasm';
import { GLOBALS_FILE } from '../luau/definitions';
import { navigateTo, utf16Column } from './navigation';
import { editCachedFile } from './setup';

type Documents = Record<string, string>;
type Hit = { file: string; line: number; column: number; name: string; key: string; declaration: boolean; path?: string };

async function indexProject(documents: Documents) {
  const records = await collectSymbols(documents);
  const config = readConfig(documents[LUAURC], Object.keys(documents));
  const aliases = new Map([...config.aliases].map(([key, path]) => [key.toLowerCase(), path]));
  const hits: Hit[] = [];
  for (const [file, entries] of Object.entries(records)) {
    const lines = documents[file].split('\n');
    for (const [line, byte, name, key, declaration] of entries) {
      if (!name || lines[line] === undefined) continue;
      const column = utf16Column(lines[line], byte);
      let source = file, binding = key;
      let path: string | undefined;
      if (key.startsWith('ambient:')) {
        source = GLOBALS_FILE;
        binding = 'export:' + name;
      } else if (key.startsWith('import:')) {
        const module = key === 'import:' + name;
        const spec = module ? name : key.slice(7, -name.length - 1);
        const segments = spec.split('/');
        const parts = file.split('/').slice(0, -1);
        if (spec.startsWith('@')) {
          const directory = aliases.get(segments.shift()!.slice(1).toLowerCase());
          if (directory === undefined) continue;
          parts.length = 0;
          parts.push(...directory.split('/').filter(Boolean));
        } else if (!spec.startsWith('./') && !spec.startsWith('../')) continue;
        for (const part of segments) {
          if (part === '..') {
            if (!parts.length) { parts.push('..'); break; }
            parts.pop();
          } else if (part && part !== '.') parts.push(part);
        }
        const base = parts.join('/');
        source = [base, base + '.luau', base + '.lua'].find(name => Object.hasOwn(documents, name)) ?? '';
        if (!Object.hasOwn(records, source)) continue;
        if (module) path = source;
        else if (key.endsWith('#' + name)) binding = 'export:' + name;
        else {
          const owner = records[source].find(r => r[3].startsWith('return:'));
          if (!owner) continue;
          binding = owner[3].slice(7) + '.' + name;
        }
      }
      if (!path && lines[line].slice(column, column + name.length) !== name) continue;
      hits.push({ file, line, column, name, key: JSON.stringify([source, binding]), declaration: !!declaration, path });
    }
  }
  return hits;
}

async function dialog(view: EditorView, label: string, value?: string) {
  const { close, result } = showDialog(view, {
    label, class: 'cm-symbol-dialog', top: true, focus: true,
    input: value ? { name: 'symbol', value, required: '', pattern: '[a-zA-Z_][a-zA-Z_0-9]*', autocomplete: 'off' } : undefined,
    submitLabel: value ? 'Rename' : 'OK',
  });
  view.dom.querySelector<HTMLInputElement>('input[name=symbol]')?.select();
  const form = await result;
  view.dispatch({ effects: close });
  return form ? new FormData(form).get('symbol')?.toString() : undefined;
}

async function symbolAt(view: EditorView, pos: number, rename: boolean) {
  const file = get(activeFile);
  const docs = get(files);
  const current = () => file === get(activeFile) && docs === get(files);
  const row = view.state.doc.lineAt(pos);
  const column = pos - row.from;
  const hits = await indexProject(docs);
  if (!current()) return;
  const hit = hits.find(h => h.file === file && h.line === row.number - 1 &&
    h.column <= column && column <= h.column + h.name.length + (h.path ? 1 : 0));
  if (hit?.path && !rename) return navigateTo(hit.path, 1, 1);
  const refs = hits.filter(h => h.key === hit?.key);
  const definition = refs.find(h => h.declaration);
  if (!definition || !hit) {
    await dialog(view, 'No project definition found');
    return;
  }
  if (!rename) return navigateTo(definition.file, definition.line + 1, definition.column + 1);
  const name = await dialog(view, 'Rename symbol (' + refs.length + ')', hit.name);
  if (!current() || !name || name === hit.name) return;
  if (/^(and|break|do|else|elseif|end|false|for|function|if|in|local|nil|not|or|repeat|return|then|true|until|while)$/.test(name)) {
    await dialog(view, 'Reserved keyword');
    return;
  }

  const next = { ...docs };
  const edits = new Map<string, { from: number; to: number; insert: string }[]>();
  for (const target of new Set(refs.map(r => r.file))) {
    const lines = docs[target].split('\n');
    let offset = 0;
    const starts = lines.map(line => { const start = offset; offset += line.length + 1; return start; });
    const changes = refs.filter(r => r.file === target).map(r => {
      const from = starts[r.line] + r.column;
      return { from, to: from + r.name.length, insert: name };
    }).sort((a, b) => a.from - b.from);
    edits.set(target, changes);
    const chunks: string[] = [];
    let last = 0;
    for (const change of changes) {
      chunks.push(docs[target].slice(last, change.from), name);
      last = change.to;
    }
    next[target] = chunks.join('') + docs[target].slice(last);
  }
  // Reparse before applying: every original binding must keep its own group of references.
  const after = await indexProject(next);
  if (!current()) return;
  const forward = new Map<string, string>(), reverse = new Map<string, string>();
  if (after.length !== hits.length || hits.some((before, i) => {
    const updated = after[i];
    if (updated.name !== (before.key === hit.key ? name : before.name) ||
        (forward.has(before.key) && forward.get(before.key) !== updated.key) ||
        (reverse.has(updated.key) && reverse.get(updated.key) !== before.key)) return true;
    forward.set(before.key, updated.key);
    reverse.set(updated.key, before.key);
    return false;
  })) {
    await dialog(view, 'Rename would change other bindings');
    return;
  }
  for (const [target, changes] of edits) {
    if (target !== file) editCachedFile(target, docs[target], changes);
  }
  files.set(next);
  view.dispatch({ changes: edits.get(file), userEvent: 'input.rename', scrollIntoView: true });
  view.focus();
}

function run(view: EditorView, rename: boolean, pos = view.state.selection.main.head) {
  void symbolAt(view, pos, rename).catch(error => console.error('Symbol lookup failed', error));
  return true;
}

export const symbolCommands = Prec.highest([
  keymap.of([
    { key: 'F12', run: view => run(view, false) },
    { key: 'F2', run: view => run(view, true) },
  ]),
  EditorView.domEventHandlers({
    mousedown(event, view) {
      if (event.button !== 0 || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return false;
      const pos = view.posAtCoords(event);
      return pos !== null && run(view, false, pos);
    },
  }),
]);
