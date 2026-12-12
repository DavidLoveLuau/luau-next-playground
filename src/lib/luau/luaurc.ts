import { parseTree, printParseErrorCode, type Node, type ParseError } from 'jsonc-parser';
import type { LuauLint } from './types';

export const LUAURC = '.luaurc';
export const configTemplate = '{\n  "aliases": {\n    "root": "./"\n  }\n}\n';
export const modes = ['strict', 'nonstrict', 'nocheck'] as const;
export const fields = ['languageMode', 'aliases', 'lint'];
export type ConfigIssue = { from: number; to: number; message: string; severity: 'error' | 'warning' };

export function directories(files: string[]) {
  const paths = new Set(['./']);
  for (const file of files) {
    for (let i = file.indexOf('/'); i >= 0; i = file.indexOf('/', i + 1))
      paths.add('./' + file.slice(0, i));
  }
  return paths;
}

function directory(value: string) {
  if (!value || /^[\/@]|[:\\\0]/.test(value)) return;
  const parts: string[] = [];
  for (const part of value.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!parts.pop()) return;
    } else parts.push(part);
  }
  return parts.length ? parts.join('/') + '/' : '';
}

export function readConfig(source: string | undefined, files: string[], catalog?: LuauLint[]) {
  const issues: ConfigIssue[] = [];
  const aliases = new Map<string, string>();
  const lint = new Map<string, boolean>();
  const config = { issues, aliases, lint, mode: undefined as typeof modes[number] | undefined };
  if (source === undefined) return config;
  const errors: ParseError[] = [];
  const root = parseTree(source, errors, { disallowComments: true });
  for (const error of errors)
    issues.push({ from: error.offset, to: error.offset + error.length, severity: 'error', message: printParseErrorCode(error.error) });
  if (!root || errors.length) return config;

  function report(node: Node, message: string, severity: ConfigIssue['severity'] = 'error') {
    issues.push({ from: node.offset, to: node.offset + node.length, severity, message });
  }
  function properties(node: Node, visit: (key: Node, value: Node) => void, insensitive = false) {
    if (node.type !== 'object') return report(node, 'Expected a JSON object');
    const seen = new Set<string>();
    for (const prop of node.children ?? []) {
      const [key, value] = prop.children!;
      const name = insensitive ? key.value.toLowerCase() : key.value;
      if (seen.has(name)) report(key, 'Duplicate key: ' + key.value);
      else visit(key, value);
      seen.add(name);
    }
  }
  properties(root, (key, value) => {
    switch (key.value) {
      case 'languageMode':
        if (modes.includes(value.value)) config.mode = value.value;
        else report(value, 'Expected strict, nonstrict or nocheck');
        break;
      case 'aliases': {
        const dirs = directories(files);
        properties(value, (name, path) => {
          if (!/^[\w.-]+$/.test(name.value) || /^(\.|\.\.|std|lute)$/i.test(name.value))
            return report(name, 'Invalid or reserved alias. Use a name without @');
          const target = path.type === 'string' ? directory(path.value) : undefined;
          if (target === undefined) return report(path, 'Expected a relative directory inside the project');
          if (target && !dirs.has('./' + target.slice(0, -1))) report(path, 'Directory not found', 'warning');
          aliases.set(name.value, target);
        }, true);
        break;
      }
      case 'lint':
        properties(value, (name, enabled) => {
          if (catalog && name.value !== '*' && !catalog.some(rule => rule.name === name.value))
            return report(name, 'Unknown lint rule');
          if (enabled.type !== 'boolean') return report(enabled, 'Expected true or false');
          lint.set(name.value, enabled.value);
        });
        break;
      default: report(key, 'Unsupported Playground setting', 'warning');
    }
  });
  return config;
}

export function enabledRules(lint: Map<string, boolean>, catalog: LuauLint[], defaults: number[] | 'all') {
  return catalog.filter(({ name, code }) =>
    lint.get(name) ?? lint.get('*') ?? (defaults === 'all' || defaults.includes(code))
  ).map(rule => rule.code);
}
