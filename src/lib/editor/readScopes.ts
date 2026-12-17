import { countColumn, type Text } from '@codemirror/state';

export interface Scope {
  word: string;
  from: number;
  start: number;
  indent: number;
  end: number;
  closer?: number;
}

// One pass per document change. Ignore keywords inside comments and literals.
export function readScopes(doc: Text, tabSize: number, unit: number) {
  const scopes: Scope[] = [];
  const stack: Scope[] = [];
  const widths = [0];
  let longEnd = '';
  let quote = '';
  let previous = '';
  let loopHeader = false;
  for (let n = 1, lines = doc.iterLines(); n <= doc.lines; n++) {
    const line = lines.next().value;
    const first = line.search(/\S/);
    if (first < 0) {
      const parent = stack.at(-1);
      widths.push(parent ? parent.indent + unit : 0);
      continue;
    }
    widths.push(countColumn(line.slice(0, first), tabSize));
    const tokens = /--(?:\[(=*)\[)?|\[(=*)\[|["'\x60]|\w+|\S/g;
    let match;
    while (tokens.lastIndex < line.length) {
      if (longEnd) {
        const stop = line.indexOf(longEnd, tokens.lastIndex);
        if (stop < 0) break;
        tokens.lastIndex = stop + longEnd.length;
        longEnd = '';
        continue;
      }
      if (quote) {
        let i = tokens.lastIndex;
        while (i < line.length) {
          const c = line[i++];
          if (c === quote) { quote = ''; break; }
          if (c === '\\') i++;
        }
        tokens.lastIndex = i;
        if (i === line.length && quote !== '\x60') quote = '';
        continue;
      }
      match = tokens.exec(line);
      if (!match) break;
      const word = match[0];
      if (match[1] !== undefined || match[2] !== undefined) {
        longEnd = ']' + (match[1] ?? match[2]) + ']';
        if (match[2] !== undefined) previous = 'literal';
        continue;
      }
      if (word === '--') break;
      if (/^["'\x60]$/.test(word)) { quote = word; previous = 'literal'; continue; }
      const before = previous;
      previous = word;
      if (word === 'end' || word === 'until') {
        const scope = stack.at(-1);
        if (scope && (scope.word === 'repeat') === (word === 'until')) {
          stack.pop();
          scope.end = n;
          scope.closer = doc.line(n).from + match.index;
        }
        continue;
      }
      if (word === 'do' && loopHeader) { loopHeader = false; continue; }
      if (word === 'if' && (/^(=|return|and|or|,|\(|\{|\[)$/.test(before) ||
          (match.index !== first && !/^(then|else|do|;)$/.test(before)))) continue;
      if (word === 'class' && !/^\s*(?:(?:export|local|const|open)\s+)*class\s+\w/.test(line)) continue;
      if (!/^(function|class|if|while|for|do|repeat)$/.test(word)) continue;
      if (word === 'while' || word === 'for') loopHeader = true;
      const scope = { word, from: doc.line(n).from + match.index, start: n, indent: widths[n], end: doc.lines };
      stack.push(scope);
      scopes.push(scope);
    }
  }
  return { scopes: scopes.reverse(), widths };
}
