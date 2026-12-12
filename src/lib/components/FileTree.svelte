<script lang="ts">
  import { tick } from 'svelte';
  import { MediaQuery, SvelteSet } from 'svelte/reactivity';
  import { Icon } from '$lib/icons';
  import { activeFile, files, removeFile, setActiveFile } from '$lib/stores/playground';
  import PanelResize from './PanelResize.svelte';

  let { open = $bindable(false) }: { open?: boolean } = $props();
  let pinned = $state(false);
  let width = $state<string>();
  let panel = $state<HTMLElement>();
  const desktop = new MediaQuery('(min-width: 768px)');
  const docked = $derived(pinned && desktop.current);
  const collapsed = new SvelteSet<string>();

  type Entry = { path: string; name: string; children?: Map<string, Entry> };
  const names = $derived.by(() => Object.keys($files));
  const root = $derived.by(() => {
    const tree = new Map<string, Entry>();
    for (const path of names) {
      const parts = path.split('/');
      let parent = tree;
      let prefix = '';
      for (const name of parts.slice(0, -1)) {
        prefix += name + '/';
        if (!parent.has(prefix)) parent.set(prefix, { name, path: prefix, children: new Map() });
        parent = parent.get(prefix)!.children!;
      }
      parent.set(path, { name: parts.at(-1)!, path });
    }
    return tree;
  });

  function outside(event: PointerEvent) {
    if (open && !docked && event.target instanceof Element &&
        !panel?.contains(event.target) && !event.target.closest('#files-toggle')) open = false;
  }

  function handleKey(event: KeyboardEvent) {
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
    if (!docked) open = false;
  }
</script>

<svelte:window onpointerdown={outside} onkeydown={handleKey} />

{#snippet branch(entries: Map<string, Entry>, depth: number)}
  {#each [...entries.values()].sort((a,b) => Number(!!b.children) - Number(!!a.children) || a.name.localeCompare(b.name)) as entry (entry.path)}
    {@const path = entry.path}
    {#if entry.children}
      <button class="row" style:padding-left={10 + depth * 18 + 'px'} aria-expanded={!collapsed.has(path)}
        onclick={() => collapsed.has(path) ? collapsed.delete(path) : collapsed.add(path)}>
        <span class:rotate-90={!collapsed.has(path)}><Icon name="chevronRight" size={12} /></span>
        <Icon name="folder" size={17} />
        <span class="truncate">{entry.name}</span>
      </button>
      {#if !collapsed.has(path)}
        {@render branch(entry.children, depth + 1)}
      {/if}
    {:else}
      <div class="leaf" class:current={$activeFile === path}>
        <button class="row" style:padding-left={29 + depth * 18 + 'px'} title={path}
          aria-current={$activeFile === path ? 'page' : undefined} onclick={() => select(path)}>
          <Icon name="cube" size={17} class="text-(--accent)" />
          <span class="truncate">{entry.name}</span>
        </button>
        {#if names.length > 1}
          <button class="delete" title={'Delete ' + path} aria-label={'Delete ' + path}
            onclick={() => { if (confirm('Delete ' + path + '?')) removeFile(path); }}>
            <Icon name="trash" size={15} />
          </button>
        {/if}
      </div>
    {/if}
  {/each}
{/snippet}

{#if open}
  <aside bind:this={panel} class:docked style:--files-width={width} aria-label="Project files">
    <div class="heading">
      Files
      {#if desktop.current}
        <button aria-pressed={pinned} title={pinned ? 'Unpin Files' : 'Pin Files'} onclick={() => pinned = !pinned}>
          <Icon name={pinned ? 'pinned' : 'pin'} size={17} />
        </button>
      {/if}
    </div>
    <nav>{@render branch(root, 0)}</nav>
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
  nav { padding: 5px 0; overflow: auto; }
  button, .leaf { display: flex; align-items: center; }
  button { cursor: pointer; gap: 7px; color: var(--text-secondary); }
  .row { width: 100%; min-width: 0; height: 29px; padding-right: 6px; color: inherit; }
  .heading button, .delete { flex: 0 0 26px; height: 25px; justify-content: center; border-radius: 4px; }
  button:hover { background: var(--bg-tertiary); }
  .current, button[aria-pressed=true] { background: color-mix(in srgb, var(--accent) 10%, transparent); }
  .current { box-shadow: inset 2px 0 var(--accent); font-weight: 500; }
  button[aria-pressed=true] { color: var(--accent); }
  @media (hover: hover) {
    .leaf:not(:hover):not(:focus-within) .delete { opacity: 0; }
  }
</style>
