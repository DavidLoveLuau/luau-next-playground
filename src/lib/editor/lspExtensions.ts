/**
 * LSP-like Extensions for CodeMirror
 * 
 * Provides diagnostics, autocomplete, and hover functionality
 * by integrating with the Luau WASM module.
 */

import { EditorView, hoverTooltip, ViewPlugin } from '@codemirror/view';
import type { Tooltip } from '@codemirror/view';
import { linter } from '@codemirror/lint';
import type { Diagnostic } from '@codemirror/lint';
import { autocompletion, startCompletion, type CompletionContext } from '@codemirror/autocomplete';
import type { CompletionResult, Completion } from '@codemirror/autocomplete';
import type { Extension } from '@codemirror/state';
import { getDiagnostics, getAutocomplete, getHover, getAvailableModules, type LuauCompletion } from '$lib/luau/wasm';
import { completeExperimentalSyntax, highlightLuauHtml } from './textmate';
import { suggestFFlags } from './flagSuggestions';
import { effectiveFFlags } from '$lib/stores/fflags';
import { modulePath, projectAliases } from '../luau/modulePaths';
import { pathStyle, errorFiles } from '../stores/playground';
import { activeFile, getAllFiles } from '$lib/stores/playground';
import { get } from 'svelte/store';

// ============================================================================
// Diagnostics (Linter)
// ============================================================================

/**
 * Create a linter extension that fetches diagnostics from the WASM module.
 */
function createLuauLinter() {
  return linter(async (view): Promise<Diagnostic[]> => {
    const code = view.state.doc.toString();
    
    try {
      const file = get(activeFile);
      const { diagnostics: luauDiagnostics } = await getDiagnostics(code);
      if (file === get(activeFile) && getAllFiles()[file] === code) {
        errorFiles.update(previous => {
          const next = new Set(previous);
          if (luauDiagnostics.some(d => d.severity === 'error')) next.add(file);
          else next.delete(file);
          return next;
        });
      }

      const lineCount = view.state.doc.lines;
      const diagnostics: Diagnostic[] = [];

      for (const d of luauDiagnostics) {
        const startLineNumber = Math.min(Math.max(d.startLine + 1, 1), lineCount);
        const endLineNumber = Math.min(Math.max(d.endLine + 1, 1), lineCount);
        const startLine = view.state.doc.line(startLineNumber);
        const endLine = view.state.doc.line(endLineNumber);

        const from = startLine.from + Math.min(Math.max(d.startCol, 0), startLine.length);
        const to = endLine.from + Math.min(Math.max(d.endCol, 0), endLine.length);

        diagnostics.push({
          from: Math.max(0, from),
          to: Math.max(from, to),
          source: `${d.type} (${d.kind === "lint" ? "Lint" : "Error"} ${d.code})`,
          severity: d.severity === 'error' ? 'error' : d.severity === 'warning' ? 'warning' : 'info',
          message: d.message,
        });
      }

      suggestFFlags(view.state, diagnostics);
      return diagnostics;
    } catch (error) {
      console.error('[Luau Linter] Error:', error);
      return [];
    }
  }, {
    needsRefresh: update => update.transactions.some(transaction => transaction.reconfigured),
    delay: 300, // Debounce diagnostics by 300ms
  });
}

// ============================================================================
// Autocomplete
// ============================================================================

/**
 * Map Luau completion kinds to CodeMirror completion types.
 */
function mapCompletionKind(kind: LuauCompletion['kind']): string {
  switch (kind) {
    case 'function': return 'function';
    case 'variable': return 'variable';
    case 'property': return 'property';
    case 'keyword': return 'keyword';
    case 'constant': return 'constant';
    case 'type': return 'type';
    case 'module': return 'namespace';
    default: return 'text';
  }
}

function toRequirePathCompletions(modules: string[], currentFile: string): string[] {
  type VariantInfo = { exact: boolean; luau: boolean; lua: boolean };
  const variants = new Map<string, VariantInfo>();
  const currentBase = currentFile.replace(/\.(luau|lua)$/, '');

  const ensure = (base: string): VariantInfo => {
    const existing = variants.get(base);
    if (existing) return existing;
    const created: VariantInfo = { exact: false, luau: false, lua: false };
    variants.set(base, created);
    return created;
  };

  const completions: string[] = [];
  for (const mod of modules) {
    if (/^@(std|lute)\//.test(mod)) {
      completions.push(mod);
      continue;
    }
    if (!mod || mod === 'main' || mod === 'main.luau') continue;
    if (mod === currentFile) continue;
    if (mod.replace(/\.(luau|lua)$/, '') === currentBase) continue;

    if (mod.endsWith('.luau')) {
      ensure(mod.slice(0, -5)).luau = true;
    } else if (mod.endsWith('.lua')) {
      ensure(mod.slice(0, -4)).lua = true;
    } else {
      ensure(mod).exact = true;
    }
  }

  const files = getAllFiles();
  const aliases = projectAliases(files);
  for (const [base, info] of variants) {
    const relative = modulePath(currentFile, base, aliases, get(pathStyle));
    const count = Number(info.exact) + Number(info.luau) + Number(info.lua);

    // Prefer extensionless ./path only when it resolves unambiguously.
    if (count === 1) {
      completions.push(relative);
      continue;
    }

    if (info.exact) completions.push(relative);
    if (info.luau) completions.push(`${relative}.luau`);
    if (info.lua) completions.push(`${relative}.lua`);
  }

  return completions.sort((a, b) => a.localeCompare(b));
}

function getRequireStringBounds(lineText: string, colInLine: number): { from: number; to: number } | null {
  const requireMatch = lineText.match(/require\s*\(\s*(["'])([^"']*)/);
  if (!requireMatch) return null;

  const quoteChar = requireMatch[1];
  const quoteStart = lineText.indexOf(quoteChar, lineText.indexOf('require'));
  const afterQuote = quoteStart + 1;
  if (colInLine < afterQuote) return null;

  const restOfLine = lineText.substring(afterQuote);
  const closingQuoteIdx = restOfLine.indexOf(quoteChar);
  const closePos = closingQuoteIdx >= 0 ? afterQuote + closingQuoteIdx : lineText.length;
  if (colInLine > closePos) return null;

  return { from: afterQuote, to: closePos };
}

/**
 * Check if we're inside a require string and provide module completions.
 */
async function requireCompletionSource(context: CompletionContext): Promise<CompletionResult | null> {
  // Check if we're inside require("...") or require('...')
  const line = context.state.doc.lineAt(context.pos);
  const lineText = line.text;
  const colInLine = context.pos - line.from;
  const bounds = getRequireStringBounds(lineText, colInLine);
  if (!bounds) {
    return null;
  }
  
  // We're inside a require string! Get available modules
  try {
    const modules = await getAvailableModules();
    const requirePaths = toRequirePathCompletions(modules, get(activeFile));

    if (requirePaths.length === 0) {
      return null;
    }

    const options = requirePaths.map((path) => ({
      label: path,
      type: 'namespace',
      detail: 'module',
    }));
    
    return {
      from: line.from + bounds.from,
      to: line.from + bounds.to,
      options,
      validFor: /^[^"']*$/,
    };
  } catch (error) {
    console.error('[Luau Require Autocomplete] Error:', error);
    return null;
  }
}

/**
 * Create an autocomplete source that fetches completions from the WASM module.
 */
async function luauCompletionSource(context: CompletionContext): Promise<CompletionResult | null> {
  // First check if we're inside a require statement
  const requireResult = await requireCompletionSource(context);
  if (requireResult) {
    return requireResult;
  }
  
  // Check for property access (table. or table:)
  const beforeDot = context.matchBefore(/[\w.:]+[.:]/);
  const word = context.matchBefore(/[\w]*/);
  
  // Determine if we should trigger autocomplete
  const afterDotOrColon = beforeDot !== null;
  const hasWord = word && word.from !== word.to;
  
  // Only trigger if:
  // - Explicit activation (Ctrl+Space)
  // - After . or : (property access)
  // - Has a word being typed
  if (!context.explicit && !afterDotOrColon && !hasWord) {
    return null;
  }
  
  const code = context.state.doc.toString();
  const pos = context.pos;
  
  // Convert position to line/column
  const line = context.state.doc.lineAt(pos);
  const lineNum = line.number - 1; // 0-indexed
  const col = pos - line.from;
  
  try {
    const items = await getAutocomplete(code, lineNum, col);
    
    if (items.length === 0) {
      return null;
    }
    
    const completions: Completion[] = items.map((item) => ({
      label: item.label,
      type: mapCompletionKind(item.kind),
      detail: item.detail,
      deprecated: item.deprecated,
    }));
    
    // Calculate the correct 'from' position
    // If we're after a . or :, start from the current word (after the accessor)
    // Otherwise, start from the beginning of the word being typed
    const from = word ? word.from : pos;
    
    return {
      from,
      options: completions,
      validFor: /^[\w]*$/,
    };
  } catch (error) {
    console.error('[Luau Autocomplete] Error:', error);
    return null;
  }
}

/**
 * Create an autocomplete extension.
 */
function createLuauAutocomplete(): Extension[] {
  // Plugin to trigger completions after ./: and while typing inside require("...").
  const triggerOnAccessor = ViewPlugin.fromClass(class {
    constructor(readonly view: EditorView) {}
  }, {
    eventHandlers: {
      keyup: (event, view) => {
        if (event.key === '.' || event.key === ':') {
          // Small delay to let the character be inserted first
          setTimeout(() => startCompletion(view), 10);
          return;
        }

        // Trigger completion as soon as require string editing starts/continues.
        if (event.key === '"' || event.key === "'" || event.key === 'Backspace' || event.key.length === 1) {
          const head = view.state.selection.main.head;
          const line = view.state.doc.lineAt(head);
          const colInLine = head - line.from;
          if (getRequireStringBounds(line.text, colInLine)) {
            setTimeout(() => startCompletion(view), 10);
          }
        }
      }
    }
  });

  return [
    autocompletion({
      override: [luauCompletionSource, (context) => completeExperimentalSyntax(context, get(effectiveFFlags))],
      activateOnTyping: true,
      activateOnTypingDelay: 100,
      icons: true,
      closeOnBlur: true,
    }),
    triggerOnAccessor,
  ];
}

// ============================================================================
// Hover Tooltips
// ============================================================================

/**
 * Create a hover tooltip extension that shows type information.
 */
function createLuauHover() {
  return hoverTooltip(async (view, pos, side): Promise<Tooltip | null> => {
    const doc = view.state.doc;
    const at = side < 0 ? pos - 1 : pos;
    if (at < 0 || !/\w/.test(doc.sliceString(at, at + 1))) return null;
    const word = view.state.wordAt(at);
    if (!word) return null;
    const line = doc.lineAt(at);
    const col = new TextEncoder().encode(doc.sliceString(line.from, at)).length;
    const result = await getHover(doc.toString(), line.number - 1, col);
    if (!result?.content || view.state.doc !== doc) return null;

    const modes = [
      ['Type', result.content],
      ['Expanded', result.expanded],
      ['Declaration', result.declaration],
    ] as const;
    const snippets = await Promise.all(modes.map(async ([label, text]) =>
      text && { label, html: await highlightLuauHtml(text) }
    ));
    return {
      pos: word.from,
      end: word.to,
      above: false,
      create() {
        const dom = document.createElement('div');
        dom.className = 'cm-luau-hover';
        const code = document.createElement('code');
        const controls = document.createElement('div');
        for (const snippet of snippets) {
          if (!snippet) continue;
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = snippet.label;
          button.setAttribute('aria-pressed', String(snippet.label === 'Type'));
          if (snippet.label === 'Type') code.innerHTML = snippet.html;
          button.onmousedown = event => event.preventDefault();
          button.onclick = () => {
            for (const child of controls.children)
              child.setAttribute('aria-pressed', String(child === button));
            code.innerHTML = snippet.html;
            view.requestMeasure();
          };
          controls.appendChild(button);
        }
        if (controls.childElementCount > 1) dom.appendChild(controls);
        dom.appendChild(code);
        return { dom };
      },
    };
  }, {
    hideOn: transaction => transaction.docChanged,
    // CodeMirror uses hoverTime || 300. A positive fraction schedules a zero-ms timer.
    hoverTime: Number.EPSILON,
  });
}

// ============================================================================
// Combined Extension
// ============================================================================

/**
 * Create all LSP-like extensions for Luau.
 */
export function luauLspExtensions(): Extension[] {
  return [
    createLuauLinter(),
    ...createLuauAutocomplete(),
    createLuauHover(),
  ];
}

// Export individual extensions for flexibility
export { createLuauLinter, createLuauAutocomplete, createLuauHover };
