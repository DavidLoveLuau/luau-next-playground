/**
 * Output Formatting Utilities
 * 
 * Shared helpers for formatting execution output and timing.
 */

/** Special float values that can't be represented as JSON numbers */
export type SpecialFloat = 'inf' | '-inf' | 'nan';

export type LuauValue = 
  | { type: 'nil' }
  | { type: 'boolean'; value: boolean }
  | { type: 'number'; value: number | SpecialFloat }
  | { type: 'string'; value: string }
  | { type: 'table'; value: Record<string, LuauValue> | LuauValue[]; isArray: boolean }
  | { type: 'function' }
  | { type: 'userdata' }
  | { type: 'thread' }
  | { type: 'circular' }
  | { type: 'vector'; value: (number | SpecialFloat)[] }
  | { type: 'buffer'; size: number };

export interface OutputLine {
  type: 'log' | 'error' | 'warn';
  text: string;
  isHeader?: boolean;
  values?: LuauValue[];
  location?: { file: string; line: number; byteColumn: number };
}

// Check provides structured positions. Run returns Luau errors and stack frames as text.
export function problemLocation(problem: OutputLine, files: Record<string, string>): OutputLine['location'] {
  if (problem.location) return Object.hasOwn(files, problem.location.file) ? problem.location : undefined;
  if (problem.type !== 'error') return;

  // A require error can include both the caller and the failing module. Prefer the latter.
  let target;
  for (const part of problem.text.split(/: error (?:running|loading) module '[^']+': /)) {
    const match = /^(?:\t=)?(.+?):([1-9]\d*)(?=:| in |$)/.exec(part);
    if (match && Object.hasOwn(files, match[1])) {
      target = { file: match[1], line: Number(match[2]), byteColumn: 0 };
    }
  }
  return target;
}

/**
 * Format execution time for display.
 */
export function formatTime(ms: number): string {
  if (ms < 1) {
    return `${(ms * 1000).toFixed(0)}μs`;
  } else if (ms < 1000) {
    return `${ms.toFixed(1)}ms`;
  } else {
    return `${(ms / 1000).toFixed(2)}s`;
  }
}

/**
 * Check if a line is part of a stack trace.
 */
export function isStackTraceLine(text: string): boolean {
  return text.startsWith('\t') || text.startsWith('stack traceback:');
}

/**
 * Format stack trace line for display.
 */
export function formatStackLine(text: string): string {
  if (text.startsWith('\t')) {
    return text.substring(1); // Remove leading tab
  }
  return text;
}

export function formatKey(key: string): string {
  if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)) {
    return key;
  }
  return `[${JSON.stringify(key)}]`;
}

function formatVectorComponent(v: number | string): string {
  if (typeof v === "string") return v; // inf, -inf, nan
  // Show clean integers, otherwise limit decimals
  if (Number.isInteger(v)) return String(v);
  return v.toFixed(4).replace(/\.?0+$/, "");
}

export function getPrimitiveText(value: LuauValue, isTopLevel: boolean): string {
  switch (value.type) {
    case "nil":
      return "nil";
    case "boolean":
      return String(value.value);
    case "number":
      // Handle special float values (inf, -inf, nan) which are serialized as strings
      if (typeof value.value === "string") {
        return value.value;
      }
      return String(value.value);
    case "string":
      return isTopLevel
        ? String(value.value)
        : `"${value.value}"`;
    case "function":
      return "<function>";
    case "userdata":
      return "<userdata>";
    case "thread":
      return "<thread>";
    case "circular":
      return "<circular>";
    case "vector":
      return `vector(${value.value.map(formatVectorComponent).join(", ")})`;
    case "buffer":
      return `<buffer: ${value.size} bytes>`;
    default:
      return "?";
  }
}

function formatValue(value: LuauValue, indent = ''): string {
  if (value.type !== 'table') return getPrimitiveText(value, indent === '');
  const entries = Object.entries<LuauValue>(value.value);
  if (!entries.length) return '{}';

  const next = indent + '  ';
  const rows = entries.map(([key, child]) => {
    const prefix = value.isArray ? '' : formatKey(key) + ' = ';
    return next + prefix + formatValue(child, next) + ',';
  });
  return ['{', ...rows, indent + '}'].join('\n');
}

export function formatOutput(lines: OutputLine[]): string {
  return lines.filter(line => !line.isHeader).map(line => {
    if (line.values?.length) return line.values.map(value => formatValue(value)).join('\t');
    return line.type === 'error' ? formatStackLine(line.text) : line.text;
  }).join('\n');
}
