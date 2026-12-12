import { autocompletion, type Completion, type CompletionContext } from '@codemirror/autocomplete';
import { json } from '@codemirror/lang-json';
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { linter } from '@codemirror/lint';
import { getLocation, parse } from 'jsonc-parser';
import { directories, fields, modes, readConfig } from '../luau/luaurc';
import { getAllLints } from '../luau/wasm';
import { getAllFiles } from '../stores/playground';

async function complete(context: CompletionContext) {
  const text = context.state.doc.toString();
  const { pos } = context;
  const { path, isAtPropertyKey: key } = getLocation(text, pos);
  const section = path[0];
  const dirs = [...directories(Object.keys(getAllFiles()))];
  let choices: readonly string[];
  if (key && path.length === 1) choices = fields;
  else if (!key && section === 'languageMode' && path.length === 1) choices = modes;
  else if (section === 'aliases' && path.length === 2)
    choices = key ? [...new Set(['root', ...dirs.slice(1).map(d => d.split('/').at(-1)!)])] : dirs;
  else if (section === 'lint' && path.length === 2)
    choices = key ? ['*', ...(await getAllLints).map(rule => rule.name)] : ['true', 'false'];
  else return null;

  const prefix = context.matchBefore(/"[^":{},\n]*$|[\w./*-]*$/);
  const from = prefix?.from ?? pos;
  const quoted = from < pos && text[from] === '"';
  const suffix = quoted ? text.slice(pos).match(/^[^":{},\n]*"/)?.[0] : undefined;
  const to = pos + (suffix?.length ?? 0);
  const parsed = parse(text);
  const existing = path.length === 1 ? parsed : parsed?.[section];
  const options: Completion[] = choices.filter(label => !key || !existing || !Object.hasOwn(existing, label)).map(label => {
    let apply = !key && section === 'lint' ? label : JSON.stringify(label);
    if (key && !/^\s*:/.test(text.slice(to))) apply += ': ';
    return {
      label, type: key ? 'property' : section === 'aliases' ? 'namespace' : 'constant',
      apply(view, _option, start, end) {
        const begin = start - Number(quoted);
        view.dispatch({
          changes: { from: begin, to: end + (suffix?.length ?? 0), insert: apply },
          selection: { anchor: begin + apply.length }, userEvent: 'input.complete',
        });
      },
    };
  });
  return { from: from + Number(quoted), options };
}

export function configEditor() {
  return [
    json(), syntaxHighlighting(defaultHighlightStyle),
    autocompletion({ override: [complete], activateOnTypingDelay: 70 }),
    linter(async view => readConfig(view.state.doc.toString(), Object.keys(getAllFiles()), await getAllLints).issues),
  ];
}
