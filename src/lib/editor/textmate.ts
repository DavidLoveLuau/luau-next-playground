/**
 * TextMate Grammar Integration for CodeMirror 6
 * 
 * Uses vscode-textmate with the official Luau.tmLanguage grammar
 * from https://github.com/JohnnyMorganz/Luau.tmLanguage
 * 
 * Regex patterns are pre-compiled by compile-grammar.ts vite plugin
 * This eliminates the need for oniguruma WASM at runtime.
 */

import { StreamLanguage, LanguageSupport, type StringStream } from '@codemirror/language';
import * as vsctm from 'vscode-textmate';
import { createJsOnigLib } from './js-regex-engine';
import luauGrammar from './Luau.tmLanguage.json';
import type { CompletionContext } from '@codemirror/autocomplete';
import { classFlag, experimentalCompletions, scanExperimentalLine, type ClassBlock, type SyntaxFlags, type SyntaxSpan } from './experimentalSyntax';

// Singleton state
let registry: vsctm.Registry | null = null;
let grammar: vsctm.IGrammar | null = null;
let initPromise: Promise<void> | null = null;

/**
 * Initialize the TextMate registry and load the Luau grammar.
 */
async function initTextMate(): Promise<void> {
  if (grammar) return;
  
  if (initPromise) {
    await initPromise;
    return;
  }
  
  initPromise = (async () => {
    // Grammar is bundled - convert to string for parsing
    const grammarJson = JSON.stringify(luauGrammar);
    
    // Create the registry with JS-based regex engine (no WASM needed)
    registry = new vsctm.Registry({
      onigLib: createJsOnigLib(),
      loadGrammar: async (scopeName) => {
        if (scopeName === 'source.luau') {
          return vsctm.parseRawGrammar(grammarJson, 'Luau.tmLanguage.json');
        }
        return null;
      },
    });
    
    // Load the grammar
    grammar = await registry.loadGrammar('source.luau');
    
    if (!grammar) {
      throw new Error('Failed to load Luau grammar');
    }
    
    console.log('[TextMate] Luau grammar loaded successfully (JS regex engine)');
  })();
  
  await initPromise;
}

/**
 * Map TextMate scopes to CodeMirror token types.
 */
function scopeToToken(scopes: string[]): string | null {
  // Check scopes from most specific to least specific
  for (let i = scopes.length - 1; i >= 0; i--) {
    const scope = scopes[i];
    
    // Comments
    if (scope.startsWith('comment')) return 'comment';
    
    // Strings
    if (scope.startsWith('string')) return 'string';
    
    // Numbers
    if (scope.startsWith('constant.numeric')) return 'number';
    
    // Booleans and nil
    if (scope.includes('constant.language.boolean')) return 'bool';
    if (scope.includes('constant.language.nil')) return 'null';
    if (scope.startsWith('constant.language')) return 'atom';
    if (scope.startsWith('constant')) return 'atom';
    
    // Keywords
    if (scope.startsWith('keyword.control')) return 'keyword';
    if (scope.startsWith('keyword.operator')) return 'operator';
    if (scope.startsWith('keyword')) return 'keyword';
    
    // Storage (local, function, etc.)
    if (scope.startsWith('storage')) return 'keyword';
    
    // Types
    if (scope.startsWith('entity.name.type')) return 'typeName';
    if (scope.startsWith('support.type')) return 'typeName';
    
    // Functions
    if (scope.startsWith('entity.name.function')) return 'variableName.function';
    if (scope.startsWith('support.function')) return 'variableName.function';
    if (scope.includes('function-call')) return 'variableName.function';
    
    // Variables. `self` is a contextual keyword, already tagged by the grammar.
    if (scope.startsWith('variable.language.self')) return 'keyword';
    if (scope.startsWith('variable.parameter')) return 'variableName.definition';
    if (scope.startsWith('variable')) return 'variableName';
    
    // Operators
    if (scope.startsWith('keyword.operator')) return 'operator';
    
    // Punctuation
    if (scope.startsWith('punctuation')) return 'punctuation';
    
    // Support (built-in functions/types)
    if (scope.startsWith('support')) return 'variableName.standard';
  }
  
  return null;
}

/**
 * TextMate tokenizer state for CodeMirror.
 */
interface TMState {
  ruleStack: vsctm.StateStack;
  lineTokens: vsctm.IToken[];
  block: ClassBlock | null;
  spans: SyntaxSpan[];
}

function sourceText(line: string, tokens: vsctm.IToken[]): string {
  return tokens.map((token, index) => {
    const text = line.slice(token.startIndex, tokens[index + 1]?.startIndex ?? line.length);
    const kind = scopeToToken(token.scopes);
    if (kind === 'comment') return ' '.repeat(text.length);
    if (kind === 'string') return '#'.repeat(text.length);
    return text;
  }).join('');
}

export function completeExperimentalSyntax(context: CompletionContext, flags: SyntaxFlags) {
  let codeContext: { code: boolean; member: boolean } | undefined;
  function readContext() {
    if (codeContext) return codeContext;
    let ruleStack = vsctm.INITIAL;
    let block: ClassBlock | null = null;
    const target = context.state.doc.lineAt(context.pos);
    for (let number = 1; grammar && number <= target.number; number++) {
      const line = context.state.doc.line(number);
      const result = grammar.tokenizeLine(line.text, ruleStack);
      if (number === target.number) {
        const offset = context.pos - line.from;
        const token = result.tokens.find((token) => token.startIndex < offset && token.endIndex >= offset)
          ?? result.tokens[0];
        const kind = token && scopeToToken(token.scopes);
        codeContext = { code: kind !== 'comment' && kind !== 'string', member: block?.kind === 'class' };
        return codeContext;
      }
      ruleStack = result.ruleStack;
      if (flags[classFlag]) block = scanExperimentalLine(sourceText(line.text, result.tokens), flags, block).block;
    }
    return { code: false, member: false };
  }
  return experimentalCompletions(context, flags, () => readContext().member, () => readContext().code);
}

/**
 * Create a CodeMirror StreamLanguage that uses TextMate tokenization.
 */
function createTextMateLanguage(flags: SyntaxFlags): StreamLanguage<TMState> {
  return StreamLanguage.define<TMState>({
    name: 'luau',
    
    startState: (): TMState => ({
      ruleStack: vsctm.INITIAL,
      lineTokens: [],
      block: null,
      spans: [],
    }),
    
    copyState: (state: TMState): TMState => ({ ...state }),
    
    token: (stream: StringStream, state: TMState): string | null => {
      if (!grammar) {
        // Grammar not loaded yet, consume the line
        stream.skipToEnd();
        return null;
      }
      
      // At the start of a line, tokenize the entire line
      if (stream.sol()) {
        const lineText = stream.string;
        const result = grammar.tokenizeLine(lineText, state.ruleStack);
        
        state.ruleStack = result.ruleStack;
        state.lineTokens = result.tokens;
        const syntax = scanExperimentalLine(sourceText(lineText, result.tokens), flags, state.block);
        state.block = syntax.block;
        state.spans = syntax.spans;
      }
      
      // Find the token at the current position
      const pos = stream.pos;
      const span = state.spans.find(({ to }) => pos < to);
      if (span && pos >= span.from) {
        stream.pos = span.to;
        return span.token;
      }
      for (const [index, token] of state.lineTokens.entries()) {
        const end = state.lineTokens[index + 1]?.startIndex ?? stream.string.length;
        if (pos >= token.startIndex && pos < end) {
          stream.pos = Math.min(end, span?.from ?? end);
          return scopeToToken(token.scopes);
        }
      }
      
      // No token found, consume one character
      stream.next();
      return null;
    },
    
    languageData: {
      commentTokens: { line: '--', block: { open: '--[[', close: ']]' } },
      closeBrackets: { brackets: ['(', '[', '{', '"', "'"] },
      indentOnInput: /^\s*(end|else|elseif|until|\}|\]|\))$/,
    },
  });
}

/**
 * Get or create the TextMate-based Luau language.
 * Returns a fallback if TextMate isn't loaded yet.
 */
export function luauTextMate(flags: SyntaxFlags): LanguageSupport {
  return new LanguageSupport(createTextMateLanguage(flags));
}

/**
 * Initialize TextMate. Call this early to preload the grammar.
 */
export async function initLuauTextMate(): Promise<void> {
  try {
    await initTextMate();
  } catch (error) {
    console.error('[TextMate] Failed to initialize:', error);
  }
}

/** Escape HTML for safe insertion */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Map token to inline style color using app CSS variables */
function isDarkTheme(): boolean {
  try {
    const root = document?.documentElement;
    const body = document?.body;
    return !!(root?.classList.contains('dark') || body?.classList.contains('dark'));
  } catch {
    return false;
  }
}

function tokenStyle(token: string | null): string | null {
  const dark = isDarkTheme();
  const palette = {
    keyword: dark ? 'var(--color-blue-500)' : 'var(--color-blue-1000)',
    string: dark ? 'var(--color-green-400)' : 'var(--color-green-900)',
    number: dark ? 'var(--color-purple-500)' : 'var(--color-purple-1000)',
    bool: dark ? 'var(--color-purple-500)' : 'var(--color-purple-1000)',
    typeName: dark ? 'var(--color-blue-400)' : 'var(--color-blue-900)',
    func: dark ? 'var(--color-carmine-400)' : 'var(--color-carmine-900)',
    variable: dark ? 'var(--color-extended-gray-300)' : 'var(--color-extended-gray-900)',
    operator: dark ? 'var(--color-carmine-400)' : 'var(--color-carmine-900)',
    punctuation: dark ? 'var(--color-extended-gray-400)' : 'var(--color-extended-gray-800)',
    comment: 'var(--color-extended-gray-600)'
  };

  switch (token) {
    case 'keyword': return `color: ${palette.keyword}`;
    case 'string': return `color: ${palette.string}`;
    case 'number': return `color: ${palette.number}`;
    case 'bool':
    case 'atom': return `color: ${palette.bool}`;
    case 'typeName': return `color: ${palette.typeName}`;
    case 'variableName.function': return `color: ${palette.func}`;
    case 'variableName': return `color: ${palette.variable}`;
    case 'operator': return `color: ${palette.operator}`;
    case 'punctuation': return `color: ${palette.punctuation}`;
    case 'comment': return `color: ${palette.comment}; font-style: italic`;
    default: return null;
  }
}

/**
 * Highlight a Luau snippet to HTML using the loaded TextMate grammar.
 * Returns HTML with inline-styled <span> segments.
 */
export async function highlightLuauHtml(snippet: string): Promise<string> {
  await initTextMate();
  if (!grammar) return `<span>${escapeHtml(snippet)}</span>`;

  const lines = snippet.split(/\n/);
  let ruleStack: vsctm.StateStack = vsctm.INITIAL;
  const parts: string[] = [];

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const res = grammar.tokenizeLine(line, ruleStack);
    ruleStack = res.ruleStack;

    for (let i = 0; i < res.tokens.length; i++) {
      const t = res.tokens[i];
      const start = t.startIndex;
      const end = i < res.tokens.length - 1 ? res.tokens[i + 1].startIndex : line.length;
      const text = escapeHtml(line.slice(start, end));
      const tok = scopeToToken(t.scopes);
      const style = tokenStyle(tok);
      if (style) parts.push(`<span style="${style}">${text}</span>`);
      else parts.push(text);
    }

    if (li < lines.length - 1) parts.push('\n');
  }

  return parts.join('');
}
