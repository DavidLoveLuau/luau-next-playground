import type { CompletionContext, CompletionResult } from '@codemirror/autocomplete';

export const classFlag = 'DebugLuauUserDefinedClasses';
export const exportFlag = 'LuauExportValueSyntax';
export const ifLocalFlag = 'LuauExperimentalIfLocalSyntax';
export const whileLocalFlag = 'LuauExperimentalWhileLocalSyntax';
export const constraintsFlag = 'LuauExplicitGenericConstraints';
export const defaultsFlag = 'LuauFunctionGenericDefaults';
export const namedPacksFlag = 'LuauNamedTypePacks';
export const partialInferenceFlag = 'LuauInferPartialExplicitCallGenerics';
export type SyntaxFlags = Readonly<Record<string, boolean>>;
export type ClassBlock = { kind: 'class' | 'body' | 'repeat'; parent: ClassBlock | null };
export type SyntaxSpan = { from: number; to: number; token: string };

const classHeader = /^\s*(?:(?:export\s+)?(?:local|const)\s+|export\s+)?(?:(open)\s+)?(class)\s+([A-Za-z_]\w*)(?:\s+(extends)\b)?/d;
const genericHeader = /\b(function|type)\s*(?:[A-Za-z_]\w*(?:[.:][A-Za-z_]\w*)*\s*)?<([^>\n]*)/d;

export function scanExperimentalLine(code: string, flags: SyntaxFlags, block: ClassBlock | null) {
  const spans: SyntaxSpan[] = [];
  function mark(range: [number, number] | undefined, token = 'keyword') {
    if (range) spans.push({ from: range[0], to: range[1], token });
  }

  const exportedValue = flags[exportFlag] && /^\s*export\s+(?:local|const|function)\b/.test(code);
  const exportedClass = flags[classFlag] && classHeader.test(code);
  if (exportedValue || exportedClass) {
    const exported = /^\s*(export)\b/d.exec(code);
    mark(exported?.indices?.[1]);
  }
  if (flags[ifLocalFlag] || flags[whileLocalFlag]) {
    for (const binding of code.matchAll(/\b(if|elseif|while)\s+(local|const)(?=\s+[A-Za-z_]\w*)/dg)) {
      if (flags[binding[1] === 'while' ? whileLocalFlag : ifLocalFlag]) mark(binding.indices?.[2]);
    }
  }

  if (flags[constraintsFlag] || flags[defaultsFlag]) {
    const generics = genericHeader.exec(code);
    const parameters = generics?.indices?.[2];
    if (generics && parameters) {
      for (const parameter of generics[2].matchAll(/(?:^|,)\s*([A-Za-z_]\w*)\s*([:=])/dg)) {
        const operator = parameter.indices?.[2];
        const enabled = parameter[2] === ':' ? flags[constraintsFlag] : flags[defaultsFlag] && generics[1] === 'function';
        if (operator && enabled) mark([parameters[0] + operator[0], parameters[0] + operator[1]], 'operator');
      }
    }
  }

  if (flags[classFlag]) {
    const header = classHeader.exec(code);
    if (header?.indices) {
      mark(header.indices[1]);
      mark(header.indices[2]);
      mark(header.indices[3], 'typeName');
      mark(header.indices[4]);
      block = { kind: 'class', parent: block };
      code = code.slice(header[0].length);
    } else if (block?.kind === 'class') {
      const member = /^\s*(public|private)\b(?=\s+\w|\s*$)/d.exec(code);
      mark(member?.indices?.[1]);
    }

    // shortcut: track blocks lexically in the line tokenizer, use parser ranges if an editor parser becomes available.
    for (const match of code.matchAll(/\b(function|do|repeat|until|end|if)\b/g)) {
      if (!block) break;
      const word = match[0];
      if (word === 'end' || (word === 'until' && block.kind === 'repeat')) {
        block = block.parent;
      } else if (word === 'repeat') {
        block = { kind: 'repeat', parent: block };
      } else if (word === 'function' || word === 'do' ||
        (word === 'if' && code.slice(0, match.index).trim() === '')) {
        block = { kind: 'body', parent: block };
      }
    }
  }
  spans.sort((a, b) => a.from - b.from);
  return { spans, block };
}

export function experimentalCompletions(
  context: CompletionContext,
  flags: SyntaxFlags,
  inClassBody: () => boolean,
  isCode: () => boolean,
): CompletionResult | null {
  const word = context.matchBefore(/[A-Za-z_][\w]*$/);
  if (!word && !context.explicit) return null;
  const from = word?.from ?? context.pos;
  const line = context.state.doc.lineAt(from);
  const before = line.text.slice(0, from - line.from);
  const prefix = word?.text ?? '';
  const matches = (label: string) => label.startsWith(prefix);
  const options: string[] = [];

  if (flags[classFlag] && /^\s*(?:(?:export\s+)?(?:local|const)\s+|export\s+)?$/.test(before)
    && ['public', 'private', 'class', 'open class'].some(matches)) {
    if (inClassBody()) options.push('public', 'private');
    else options.push('class', 'open class');
  }
  if (flags[classFlag] && /^\s*(?:(?:export\s+)?(?:local|const)\s+|export\s+)?open\s+$/.test(before)) {
    options.push('class');
  }
  if (flags[classFlag] && /^\s*(?:export\s+|local\s+|const\s+)*(?:open\s+)?class\s+[A-Za-z_]\w*\s+$/.test(before)) {
    options.push('extends');
  }
  if (/^\s*$/.test(before)) {
    if (flags[exportFlag]) options.push('export local', 'export const', 'export function');
    if (flags[ifLocalFlag]) options.push('if local', 'if const', 'elseif local', 'elseif const');
    if (flags[whileLocalFlag]) options.push('while local', 'while const');
  }
  if ((flags[ifLocalFlag] && /\b(?:if|elseif)\s+$/.test(before)) ||
    (flags[whileLocalFlag] && /\bwhile\s+$/.test(before))) {
    options.push('local', 'const');
  }
  if (flags[exportFlag] && /^\s*export\s+$/.test(before)) options.push('local', 'const', 'function');

  const generics = genericHeader.exec(before);
  if (generics && /[<,]\s*$/.test(before) && /^[^(){}<>]*$/.test(generics[2])) {
    if (flags[constraintsFlag]) options.push('T: number');
    if (flags[defaultsFlag] && generics[1] === 'function') options.push('T = string');
  }
  if (flags[namedPacksFlag] && /\b[A-Za-z_]\w*<\(\s*$/.test(before)) options.push('name: string');

  const filtered = options.filter(matches);
  if (!filtered.length || !isCode()) return null;
  return { from, options: filtered.map((label) => ({ label, type: 'keyword' })) };
}
