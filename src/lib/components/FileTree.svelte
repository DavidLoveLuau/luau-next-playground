<script lang="ts">
  import { tick } from 'svelte';
  import { MediaQuery, SvelteSet } from 'svelte/reactivity';
  import { Icon } from '$lib/icons';
  import { activeFile, addFile, addFolder, filePath, files, folders, removePaths, errorFiles, undoDelete, transferPaths, entryPoint, renameFile, setActiveFile, validPath } from '$lib/stores/playground';
  import { GLOBALS_FILE } from '$lib/luau/definitions';
  import { LUAURC } from '$lib/luau/luaurc';
  import PanelResize from './PanelResize.svelte';

  let { open = $bindable(false) }: { open?: boolean } = $props();
  import { download, exportZip, importProject } from '../utils/projectArchive';
  import { copyText } from '../utils/clipboard';
  let picker = $state<HTMLInputElement>()!;
  let pinned = $state(false);
  let width = $state<string>();
  let panel = $state<HTMLElement>();
  const desktop = new MediaQuery('(min-width: 768px)');
  const docked = $derived(pinned && desktop.current);
  const collapsed = new SvelteSet<string>();

  try {
    const prefs = JSON.parse(localStorage.getItem('files-panel') || '{}');
    pinned = !!prefs.pinned;
    width = prefs.width;
    if (prefs.pinned && desktop.current) open = true;
    for (const path of prefs.collapsed ?? []) collapsed.add(path);
  } catch {}
  $effect(() => {
    try { localStorage.setItem('files-panel',JSON.stringify({pinned,width,collapsed:[...collapsed]})); } catch {}
  });

  function reveal(path:string) {
    for (let i=path.indexOf('/'); i>=0; i=path.indexOf('/',i+1)) collapsed.delete(path.slice(0,i+1));
    tick().then(() => panel?.querySelector('.current')?.scrollIntoView({block:'nearest'}));
  }
  $effect(() => { if (open && $activeFile) reveal($activeFile); });

  type Entry = { path: string; name: string; children?: Map<string, Entry> };
  const errors = $derived([...$errorFiles].filter(file=>Object.hasOwn($files,file)));
  const names = $derived.by(() => Object.keys($files));
  const root = $derived.by(() => {
    const tree = new Map<string, Entry>();
    for (const path of [...names, ...$folders.map(folder => folder + '/')]) {
      const parts = path.split('/');
      let parent = tree;
      let prefix = '';
      for (const name of parts.slice(0, -1)) {
        prefix += name + '/';
        if (!parent.has(prefix)) parent.set(prefix, { name, path: prefix, children: new Map() });
        parent = parent.get(prefix)!.children!;
      }
      if (!path.endsWith('/')) parent.set(path, { name: parts.at(-1)!, path });
    }
    return tree;
  });

  let menu = $state<{ x: number; y: number; path: string; parent: string }>();
  let draft = $state<{ kind: 'file' | 'folder' | 'rename'; parent: string; original?: string }>();
  let value = $state('');
  let error = $state('');
  let input = $state<HTMLInputElement>();

  let dragged = $state('');
  let destination = $state<string>();

  function startDrag(event: DragEvent, path: string) {
    if (!event.dataTransfer || path === GLOBALS_FILE || path === LUAURC) {
      event.preventDefault();
      return;
    }
    dragged = path;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-luau-project-file', path);
  }

  function endDrag() {
    dragged = '';
    destination = undefined;
  }

  function dragTarget(event: DragEvent) {
    if (!dragged || !(event.target instanceof Element) || !panel?.contains(event.target)) return;
    if (event.target.closest('.context, .grip, .draft')) return;
    const path = event.target.closest<HTMLElement>('[data-path]')?.dataset.path ?? '';
    return path.slice(0, path.lastIndexOf('/') + 1);
  }

  function move(event: DragEvent) {
    if (!dragged || !event.dataTransfer) return;
    const parent = dragTarget(event);
    destination = undefined;
    if (parent === undefined) return;
    event.preventDefault();
    const target = parent + dragged.slice(dragged.lastIndexOf('/') + 1);
    if (target === dragged || target === GLOBALS_FILE || target === LUAURC ||
        !Object.hasOwn($files, dragged) || !validPath(target, dragged)) {
      event.dataTransfer.dropEffect = 'none';
      return;
    }
    event.dataTransfer.dropEffect = 'move';
    if (event.type === 'dragover') {
      destination = parent;
      return;
    }
    renameFile(dragged, target);
    collapsed.delete(parent);
    endDrag();
  }

  function context(event: MouseEvent) {
    if (!open || !(event.target instanceof Element) || !panel?.contains(event.target) ||
        event.target.closest('input')) return;
    event.preventDefault();
    draft = undefined;
    const path = event.target.closest<HTMLElement>('[data-path]')?.dataset.path ?? '';
    menu = {
      path: path.replace(/\/$/,''),
      x: Math.max(4, Math.min(event.clientX, innerWidth - 204)),
      y: Math.max(4, Math.min(event.clientY, innerHeight - 414)),
      parent: path.slice(0, path.lastIndexOf('/') + 1),
    };
    tick().then(() => panel?.querySelector<HTMLButtonElement>('.context button')?.focus());
  }

  async function begin(kind: 'file' | 'folder' | 'rename', original?: string) {
    const parent = original ? original.slice(0, original.lastIndexOf('/') + 1) : menu?.parent ?? '';
    menu = undefined;
    collapsed.delete(parent);
    value = original?.slice(parent.length) ?? '';
    error = '';
    draft = { kind, parent, original };
    await tick();
    input?.focus();
    input?.setSelectionRange(0, value.endsWith('.luau') ? value.length - 5 : value.length);
  }

  function submit() {
    if (!draft) return;
    const { parent, kind, original } = draft;
    const name = value.trim();
    if (!name || name === '.' || name === '..' || /[\\]/.test(name)) {
      error = 'Invalid path';
      return;
    }
    const path = parent + name;
    const target = kind === 'folder' || (original && !Object.hasOwn($files,original)) ? path : filePath(path);
    if ((kind === 'folder' && target === LUAURC) || !validPath(target, original)) {
      error = 'Invalid or duplicate name';
      return;
    }
    draft = undefined;
    if (original) renameFile(original, target);
    else if (kind === 'folder') addFolder(target);
    else addFile(target);
    tick().then(() => panel?.querySelector<HTMLButtonElement>('.current .row')?.focus());
  }

  function outside(event: PointerEvent) {
    if (!(event.target instanceof Element)) return;
    if (!panel?.contains(event.target)) selected = [];
    if (!event.target.closest('.context')) menu = undefined;
    if (!event.target.closest('.draft')) draft = undefined;
    if (open && !docked &&
        !panel?.contains(event.target) && !event.target.closest('#files-toggle')) open = false;
  }

  let selected = $state<string[]>([]);
  let anchor = '';
  let clipboard = $state<{paths:string[]; cut:boolean}>();
  const rows = () => Array.from(panel?.querySelectorAll<HTMLButtonElement>('nav .row') ?? []);
  const rowPath = (row:Element) => row.closest<HTMLElement>('[data-path]')?.dataset.path?.replace(/\/$/,'') ?? '';
  function choose(event:MouseEvent, path:string) {
    if (event.shiftKey && anchor) {
      const paths = rows().map(rowPath);
      const a = paths.indexOf(anchor), b = paths.indexOf(path);
      selected = a < 0 ? [path] : paths.slice(Math.min(a,b),Math.max(a,b)+1);
    } else {
      anchor = path;
      if (event.ctrlKey || event.metaKey) selected = selected.includes(path) ? selected.filter(p=>p!==path) : [...selected,path];
      else { selected = []; return false; }
    }
    return true;
  }
  function command(action:string, path:string, parent:string) {
    menu = undefined;
    tick().then(() => panel?.querySelector<HTMLButtonElement>('.current .row, nav .row')?.focus());
    const group = selected.includes(path) ? selected : [path];
    const paths = group.filter(p => !group.some(q => p.startsWith(q+'/')));
    if (action === 'delete') removePaths(paths);
    if (action === 'copy' || action === 'cut') clipboard = {paths,cut:action==='cut'};
    if (action === 'duplicate' || (action === 'paste' && clipboard)) {
      const items = action === 'duplicate' ? paths : clipboard!.paths;
      const cut = action === 'paste' && clipboard!.cut;
      const plan = new Map<string,string>();
      for (const src of items) {
        let dest = action === 'duplicate' ? src : parent + src.split('/').pop();
        if (!cut && dest === src) {
          const suffix = src.endsWith('.luau') ? '.luau' : '';
          let n = 1;
          do { dest = src.slice(0,src.length-suffix.length)+' copy'+(n===1?'':' '+n)+suffix; n++; }
          while (!validPath(dest) && n<1000);
        }
        plan.set(src,dest);
      }
      transferPaths(plan,!cut);
      if (cut) clipboard = undefined;
      collapsed.delete(parent);
    }
    selected = [];
  }
  function handleKey(event: KeyboardEvent) {
    if (event.ctrlKey && event.code==='KeyB') { event.preventDefault(); open = !open; return; }
    if (open && event.target instanceof Element && panel?.contains(event.target) && !draft && !menu) {
      const row = event.target.closest<HTMLButtonElement>('.row');
      const key = event.key.toLowerCase();
      if (event.ctrlKey && key === 'z') { event.preventDefault(); undoDelete(); return; }
      if (row) {
        const path = rowPath(row), list = rows(), i = list.indexOf(row);
        const dir = row.hasAttribute('aria-expanded');
        const action = event.ctrlKey ? ({c:'copy',x:'cut',v:'paste',d:'duplicate'} as Record<string,string>)[key] : key==='delete' ? 'delete' : '';
        if (action) command(action,path,dir ? path+'/' : path.slice(0,path.lastIndexOf('/')+1));
        else if (key === 'f2' && dir) begin('rename',path);
        else if (key==='arrowup' || key==='arrowdown') list[i+(key==='arrowup'?-1:1)]?.focus();
        else if (key==='arrowright' && dir) { if (!collapsed.delete(path+'/')) list[i+1]?.focus(); }
        else if (key==='arrowleft') {
          if (dir && !collapsed.has(path+'/')) collapsed.add(path+'/');
          else list.find(el=>rowPath(el)===path.slice(0,path.lastIndexOf('/')))?.focus();
        } else return;
        event.preventDefault();
        return;
      }
    }
    if (event.key === 'Escape' && (menu || draft)) {
      event.preventDefault();
      menu = undefined;
      draft = undefined;
      tick().then(() => panel?.querySelector<HTMLButtonElement>('.current .row')?.focus());
      return;
    }
    if (event.key === 'ArrowDown' && event.target instanceof Element && event.target.id === 'files-toggle') {
      event.preventDefault();
      open = true;
      tick().then(() => panel?.querySelector<HTMLButtonElement>('nav button')?.focus());
    }
    if (open && !docked && event.key === 'Escape') {
      open = false;
      document.getElementById('files-toggle')?.focus();
    }
  }

  function select(path: string) {
    setActiveFile(path);
    if (!docked) {
      open = false;
      tick().then(() => document.querySelector<HTMLElement>('.tabs .current')?.focus());
    }
  }
</script>

<svelte:window ondragover={move} ondrop={move} ondragend={endDrag} oncontextmenu={context} onpointerdown={outside} onkeydown={handleKey} />

{#snippet field(depth: number)}
  <div class="draft" style:padding-left={8 + depth * 14 + 'px'}>
    <input bind:this={input} bind:value aria-label={draft?.kind === 'rename' ? 'Rename file' : draft?.kind === 'folder' ? 'Folder name' : 'File name'}
      placeholder={draft?.kind === 'folder' ? 'Folder name' : 'File name'}
      oninput={() => error = ''}
      onkeydown={event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); event.stopPropagation(); submit(); } }} />
    {#if error}<small role="alert">{error}</small>{/if}
  </div>
{/snippet}

{#snippet branch(entries: Map<string, Entry>, depth: number, parent: string)}
  {#if draft?.parent === parent && !draft.original}
    {@render field(depth)}
  {/if}
  {#each [...entries.values()].sort((a,b) => Number(!!b.children) - Number(!!a.children) || a.name.localeCompare(b.name)) as entry (entry.path)}
    {@const path = entry.path}
    {#if draft?.original === path.replace(/\/$/,'')}
      {@render field(depth)}
    {:else if entry.children}
      <button class="row" class:target={destination === path} data-path={path} style:padding-left={10 + depth * 18 + 'px'} aria-expanded={!collapsed.has(path)}
        class:problem={errors.some(file=>file.startsWith(path))}
        class:selected={selected.includes(path.slice(0,-1))}
        onclick={e => { if (!choose(e,path.slice(0,-1))) collapsed.has(path) ? collapsed.delete(path) : collapsed.add(path); }}>
        <span class:rotate-90={!collapsed.has(path)}><Icon name="chevronRight" size={12} /></span>
        <Icon name="folder" size={17} />
        <span class="truncate">{entry.name}</span>
      </button>
      {#if !collapsed.has(path)}
        {@render branch(entry.children, depth + 1, path)}
      {/if}
    {:else}
      <div data-path={path} class="leaf" class:selected={selected.includes(path)} class:current={$activeFile === path}>
        <button class="row" class:problem={errors.includes(path)} draggable={path !== GLOBALS_FILE && path !== LUAURC}
          ondragstart={event => startDrag(event, path)} class:dragging={dragged === path}
          style:padding-left={29 + depth * 18 + 'px'} title={path}
          onkeydown={event => {
            if (event.key === 'F2' && path !== LUAURC && path !== GLOBALS_FILE) {
              event.preventDefault();
              begin('rename', path);
            }
          }}
          aria-current={$activeFile === path ? 'page' : undefined} onclick={e => { if (!choose(e,path)) select(path); }}>
          {#if $entryPoint === path}▶{/if}<Icon name="cube" size={17} class="text-(--accent)" />
          <span class="truncate">{entry.name}</span>
        </button>
        {#if names.length > 1}
          <button class="delete" title={'Delete ' + path} aria-label={'Delete ' + path}
            onclick={() => { removePaths([path]); }}>
            <Icon name="trash" size={15} />
          </button>
        {/if}
      </div>
    {/if}
  {/each}
{/snippet}

{#if open}
  <aside bind:this={panel} class:docked style:--files-width={width} aria-label="Project files">
    <div class="heading" class:target={destination === ''}>
      Files
      <button title="Project actions" aria-label="Project actions" onclick={e=>{
        const rect=e.currentTarget.getBoundingClientRect();
        menu={path:'',parent:'',x:rect.left,y:rect.bottom};
        tick().then(()=>panel?.querySelector<HTMLButtonElement>('.context button')?.focus());
      }}>···</button>
      {#if desktop.current}
        <button aria-pressed={pinned} title={pinned ? 'Unpin Files' : 'Pin Files'} onclick={() => pinned = !pinned}>
          <Icon name={pinned ? 'pinned' : 'pin'} size={17} />
        </button>
      {/if}
    </div>
    <input hidden type="file" multiple accept=".zip,.luau,.luaurc" bind:this={picker} onchange={() => importProject(picker)} />
    <nav>{@render branch(root, 0, '')}</nav>
    {#if menu}
      {@const {path,parent} = menu}
      <div class="context" style:left={menu.x + 'px'} style:top={menu.y + 'px'}>
        <button onclick={() => begin('file')}><Icon name="cube" size={16} />New File</button>
        <button onclick={() => begin('folder')}><Icon name="folder" size={16} />New Folder</button>
        {#if path}
          {#if path !== LUAURC && path !== GLOBALS_FILE}
            <button onclick={() => begin('rename',path)}>Rename</button>
            {#each ['Duplicate','Cut','Copy'] as label}
              <button onclick={() => command(label.toLowerCase(),path,parent)}>{label}</button>
            {/each}
            {#if Object.hasOwn($files,path)}
              <button onclick={() => { $entryPoint = $entryPoint===path ? '' : path; menu=undefined; }}>{$entryPoint===path?'Clear Entry Point':'Set as Entry Point'}</button>
            {/if}
          {/if}
          <button onclick={() => { copyText(path); menu=undefined; }}>Copy Path</button>
          {#if Object.hasOwn($files,path)}
            <button onclick={() => {download(path,$files[path]);menu=undefined;}}>Download</button>
          {/if}
          <button onclick={() => command('delete',path,parent)}>Delete</button>
        {:else}
          <button onclick={() => { for (const row of rows()) if(row.hasAttribute('aria-expanded')) collapsed.add(rowPath(row)+'/'); menu=undefined; }}>Collapse All</button>
          <button onclick={() => { picker.click(); menu=undefined; }}>Import…</button>
          <button onclick={() => { exportZip(); menu=undefined; }}>Export ZIP</button>
        {/if}
        {#if clipboard}<button onclick={() => command('paste',path,parent)}>Paste</button>{/if}
        <button onclick={() => {undoDelete();menu=undefined;}}>Undo Delete</button>
      </div>
    {/if}
    {#if docked}
      <PanelResize left label="Resize Files" bind:width />
    {/if}
  </aside>
{/if}

<style>
  aside {
    display: flex;
    flex-direction: column;
    min-width: 0;
    background: var(--bg-editor);
    color: var(--text-primary);
    font-size: 14px;
    border-right: 1px solid var(--border-color);
  }
  .docked { position: relative; flex: 0 0 min(var(--files-width, 210px), 25vw); }
  aside:not(.docked) {
    position: fixed;
    top: calc(var(--toolbar-height) + var(--tabs-height) + 4px);
    left: 6px;
    z-index: 40;
    width: min(226px, 100vw - 12px);
    max-height: calc(100dvh - var(--toolbar-height) - var(--tabs-height) - 12px);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    box-shadow: 0 6px 24px #0f172a24, 0 1px 4px #0f172a12;
    overflow: hidden;
  }
  .heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 6px 0 12px;
    flex: 0 0 var(--tabs-height);
    font-weight: 500;
    background: var(--bg-secondary);
    border-bottom: 1px solid var(--border-color);
  }
  .context {
    position: fixed;
    z-index: 60;
    width: 196px;
    max-height: calc(100dvh - 10px);
    overflow: auto;
    padding: 4px;
    border-radius: 7px;
    background: var(--bg-editor);
    border: 1px solid var(--border-color);
    box-shadow: 0 4px 16px #0f172a24;
  }
  .context button { width: 100%; height: 30px; padding: 0 9px; color: inherit; border-radius: 4px; }
  .draft { padding: 2px 6px; }
  .draft input { width: 100%; background: var(--bg-editor); border: 1px solid var(--accent); padding: 2px 5px; border-radius: 3px; }
  .draft small { color: var(--text-secondary); }
  nav { padding: 5px 0; overflow: auto; }
  button, .leaf { display: flex; align-items: center; }
  button { cursor: pointer; gap: 7px; color: var(--text-secondary); }
  .row { width: 100%; min-width: 0; height: 29px; padding-right: 6px; color: inherit; }
  .heading button, .delete { flex: 0 0 26px; height: 25px; justify-content: center; border-radius: 4px; }
  button:hover { background: var(--bg-tertiary); }
  .row.problem { color: var(--color-error-500, #e45757); }
  .selected { background: color-mix(in srgb,var(--accent) 23%,transparent); }
  .dragging { opacity: 0.5; }
  .heading.target, .row.target {
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, var(--bg-editor));
    box-shadow: inset 0 0 0 1px var(--accent);
  }
  .current, button[aria-pressed=true] { background: color-mix(in srgb, var(--accent) 10%, transparent); }
  .current { box-shadow: inset 2px 0 var(--accent); font-weight: 500; }
  button[aria-pressed=true] { color: var(--accent); }
  @media (hover: hover) {
    .leaf:not(:hover):not(:focus-within) .delete { opacity: 0; }
  }
</style>
