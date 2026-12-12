import { syntaxTree } from '@codemirror/language';
import type { Diagnostic } from '@codemirror/lint';
import type { EditorState } from '@codemirror/state';
import { get } from 'svelte/store';
import { effectiveFFlags, fflagCatalog, setFFlag } from '$lib/stores/fflags';
import { flagExamples } from '$lib/luau/flagExamples';
import {
  classFlag, constraintsFlag, defaultsFlag, exportFlag, ifLocalFlag, namedPacksFlag, whileLocalFlag,
} from './experimentalSyntax';

// Match the parser's failing token, not a keyword anywhere in the document.
function syntaxFeature(line: string, column: number, message: string): string | undefined {
  const before = line.slice(0, column);
  const after = line.slice(column);
  if (message.startsWith('Incomplete statement')) {
    if (/^(?:(?:export\s+)?(?:local|const)\s+|export\s+)?(?:open\s+)?class\s+[A-Za-z_]\w*\b/.test(line.trimStart()) &&
        /^\s*(?:(?:export|local|const|open|class)\s+)*$/.test(before)) return classFlag;
    if (/^export\s+(?:local|const|function)\b/.test(after)) return exportFlag;
  }
  if (/^(local|const)\b/.test(after) || /\bconst\s+$/.test(before)) {
    if (/\b(?:if|elseif)\s+(?:const\s+)?$/.test(before)) return ifLocalFlag;
    if (/\bwhile\s+(?:const\s+)?$/.test(before)) return whileLocalFlag;
  }
  if (message.startsWith("Expected '>'") && /\b(?:function|type)\s*[\w.:]*\s*<[^<>]*\w\s*$/.test(before)) {
    if (after.startsWith(':')) return constraintsFlag;
    if (after.startsWith('=') && /\bfunction\b/.test(before)) return defaultsFlag;
  }
  if (message.includes("Expected '->' when parsing function type") && /[<,]\s*\(\s*\w+\s*:.*\)\s*$/.test(before))
    return namedPacksFlag;
}

export function suggestFFlags(state: EditorState, diagnostics: Diagnostic[]) {
  const catalog = get(fflagCatalog);
  if (!catalog) return;
  const enabled = get(effectiveFFlags);
  const suggested = new Set<number>();

  const offer = (diagnostic: Diagnostic, feature: string) => {
    const required = flagExamples[feature].flags;
    if (!required.every(name => Object.hasOwn(catalog, name))) return;
    const missing = required.filter(name => !enabled[name]);
    if (!missing.length) return;
    diagnostic.message += '\nRequires ' + missing.join(' and ') + '.';
    diagnostic.actions = [{
      name: 'Enable required flags',
      apply() {
        for (const name of missing) setFFlag(name, true, catalog[name].enabled);
      },
    }];
  };

  for (const diagnostic of diagnostics) {
    if (!diagnostic.source?.startsWith('SyntaxError')) continue;
    const line = state.doc.lineAt(diagnostic.from);
    if (suggested.has(line.number)) continue;
    const feature = syntaxFeature(line.text, diagnostic.from - line.from, diagnostic.message);
    if (!feature) continue;
    suggested.add(line.number);
    offer(diagnostic, feature);
  }

  // The parser accepts classes even if their independent VM flag is off.
  if (enabled[classFlag] && flagExamples[classFlag].flags.some(name => !enabled[name])) {
    syntaxTree(state).iterate({
      enter({ name, from, to }) {
        if (name !== 'keyword' || state.sliceDoc(from, to) !== 'class') return;
        const diagnostic: Diagnostic = { from, to, severity: 'warning', source: 'FFlags', message: 'Class runtime is disabled.' };
        offer(diagnostic, classFlag);
        if (diagnostic.actions) diagnostics.push(diagnostic);
      },
    });
  }
}
