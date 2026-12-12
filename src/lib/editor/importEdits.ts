import { modulePath, projectAliases, resolveImport, type PathStyle } from '../luau/modulePaths';
import { collectSymbols } from '../luau/wasm';
import { utf16Column } from './navigation';

type Sources = Record<string,string>;
export async function offerImportEdits(before: Sources, after: Sources, map: (path:string)=>string, style: PathStyle) {
  const aliases = projectAliases(before);
  const next = projectAliases(after);
  const records = await collectSymbols(before);
  const updates = new Map<string,string>();
  let count = 0;
  for (const [file, entries] of Object.entries(records)) {
    const lines = before[file].split('\n');
    const dest = map(file);
    for (const [line, byte, name, key] of entries.slice().sort((a,b) => b[1]-a[1])) {
      if (key !== 'import:' + name || lines[line] === undefined) continue;
      const target = resolveImport(file, name, before, aliases);
      if (!target || (target === map(target) && dest === file)) continue;
      const path = modulePath(dest, map(target).replace(/\.luau$/, ''), next, style);
      if (path === name || resolveImport(dest,path,after,next) !== map(target)) continue;
      const text = lines[line], start = utf16Column(text, byte);
      const quote = text[start];
      if ((quote !== '"' && quote !== "'") || !text.startsWith(quote + name + quote, start)) continue;
      lines[line] = text.slice(0,start+1) + path.replaceAll(quote,'\\'+quote) + text.slice(start+1+name.length);
      count++;
      updates.set(dest, lines.join('\n'));
    }
  }
  if (count && confirm('Update ' + count + ' require path(s)?\n' + [...updates.keys()].join('\n')))
    for (const [file,source] of updates) after[file] = source;
}
