import { LUAURC, readConfig } from './luaurc';

export type PathStyle = 'alias' | 'relative';
type Sources = Record<string, string>;

export function projectAliases(files: Sources) {
  const aliases = readConfig(files[LUAURC], Object.keys(files)).aliases;
  return new Map([...aliases].map(([key, path]) => [key.toLowerCase(), path]));
}

export function modulePath(from: string, base: string, aliases: Map<string, string>, style: PathStyle) {
  if (style === 'alias') {
    const choices = [...aliases].filter(([, dir]) => base.startsWith(dir));
    choices.sort((a,b) => b[1].length - a[1].length);
    if (choices.length) return '@' + choices[0][0] + '/' + base.slice(choices[0][1].length);
  }
  const dirs = from.split('/').slice(0,-1);
  const target = base.split('/');
  while (dirs.length && target.length > 1 && dirs[0] === target[0]) {
    dirs.shift();
    target.shift();
  }
  return (dirs.length ? '../'.repeat(dirs.length) : './') + target.join('/');
}

export function resolveImport(from: string, spec: string, files: Sources, aliases: Map<string,string>) {
  const segments = spec.split('/');
  let parts = from.split('/').slice(0,-1);
  if (spec.startsWith('@')) {
    const key = segments.shift()!.slice(1).toLowerCase();
    const dir = aliases.get(key);
    if (dir === undefined) return;
    parts = dir.split('/').filter(Boolean);
  } else if (!spec.startsWith('./') && !spec.startsWith('../')) return;
  for (const part of segments) {
    if (part === '..') {
      if (!parts.pop()) return;
    } else if (part && part !== '.') parts.push(part);
  }
  const base = parts.join('/');
  return [base, base + '.luau', base + '.lua'].find(name => Object.hasOwn(files, name));
}
