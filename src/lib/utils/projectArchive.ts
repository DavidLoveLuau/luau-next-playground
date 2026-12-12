import { get } from 'svelte/store';
import { files, folders, validPath, setActiveFile } from '../stores/playground';

export function download(name:string, data:BlobPart) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([data]));
  link.download = name.split('/').pop()!;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

export async function exportZip() {
  const {zipSync,strToU8} = await import('fflate');
  const entries = Object.entries(get(files)).map(([name,text]) => [name,strToU8(text)]);
  for (const dir of get(folders)) entries.push([dir+'/',new Uint8Array()]);
  download('playground.zip',new Uint8Array(zipSync(Object.fromEntries(entries))));
}

export async function importProject(input:HTMLInputElement) {
  const selected = Array.from(input.files ?? []);
  input.value = '';
  try {
    const {unzipSync} = await import('fflate');
    const incoming = new Map<string,string>(), dirs = new Set<string>();
    let total = 0;
    function check(size:number) {
      total += size;
      if (total > 4000000) throw Error('Project exceeds 4 MB');
    }
    for (const file of selected) {
      if (file.size > 8000000) throw Error('File exceeds 8 MB');
      const data = new Uint8Array(await file.arrayBuffer());
      const zip = file.name.endsWith('.zip');
      if (!zip) check(data.length);
      const entries = zip ? unzipSync(data,{filter: entry => {
        if (!/(\.luau|^\.luaurc|\/)$/.test(entry.name)) return false;
        check(entry.originalSize);
        return true;
      }}) : {[file.name]:data};
      for (const [path,bytes] of Object.entries(entries)) {
        const name = path.replace(/\/$/,'');
        if (!validPath(name,name) || incoming.has(name)) throw Error('Invalid or existing path: '+name);
        if (path.endsWith('/')) dirs.add(name);
        else if (name.endsWith('.luau') || name === '.luaurc') incoming.set(name,new TextDecoder('utf-8',{fatal:true}).decode(bytes));
      }
    }
    for (const name of [...dirs,...incoming.keys()]) {
      if (!validPath(name,dirs.has(name)?undefined:name) || (dirs.has(name) && incoming.has(name)) ||
          name.split('/').some((_,i,a) => i && incoming.has(a.slice(0,i).join('/')))) throw Error('Conflict: '+name);
    }
    if (!incoming.size && !dirs.size) throw Error('No Luau files found');
    const conflicts = [...incoming.keys()].filter(name=>Object.hasOwn(get(files),name));
    if (conflicts.length && !confirm('Replace existing files?\n'+conflicts.join('\n'))) return;
    folders.set([...get(folders),...dirs]);
    files.set({...get(files),...Object.fromEntries(incoming)});
    if (incoming.size) setActiveFile([...incoming.keys()][0]);
  } catch (error) { alert(String(error)); }
}
