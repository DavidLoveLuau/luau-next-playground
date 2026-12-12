<script lang="ts">
  import { LUAURC } from '$lib/luau/luaurc';
  import { GLOBALS_FILE } from '$lib/luau/definitions';
  import Button from '$lib/components/Button.svelte';
  import { Icon, type IconName } from '$lib/icons';
  import ConfigPopover from '$lib/components/ConfigPopover.svelte';
  import EmbedPopover from '$lib/components/EmbedPopover.svelte';
  import CodeActions from '$lib/components/CodeActions.svelte';
  import { files, activeFile, addFile, filePath, tabs, reopenTab, closeTab, validPath, setActiveFile, renameFile } from '$lib/stores/playground';
  import { showBytecode, toggleBytecode } from '$lib/stores/settings';
  import { toggleTheme, themeMode } from '$lib/utils/theme';
  import { sharePlayground } from '$lib/utils/share';
  import { isEmbed, embedExpandId, embedHostReady, embedControls } from '$lib/stores/embed';

  let { filesOpen = $bindable(false) }: { filesOpen?: boolean } = $props();

  import { copyText } from '../utils/clipboard';
  let quick = $state<HTMLDialogElement>()!;
  let query = $state('');
  let index = $state(0);
  let context = $state<{name:string;x:number;y:number}>();
  const matches = $derived(Object.keys($files).filter(path => {
    let pos = 0;
    for (const c of query.toLowerCase()) {
      pos = path.toLowerCase().indexOf(c,pos)+1;
      if (!pos) return false;
    }
    return true;
  }).sort((a,b) => a.length-b.length));

  function shortcut(e:KeyboardEvent) {
    if ($isEmbed) return;
    if (e.key==='Escape') context=undefined;
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.code==='KeyP' && !e.shiftKey) {
      e.preventDefault();
      query='';
      index=0;
      quick.showModal();
    }
    if (e.code==='KeyT' && e.shiftKey) { e.preventDefault(); reopenTab(); }
  }
  function pick(name:string) {
    if (name) setActiveFile(name);
    quick.close();
  }
  function tabCommand(action:string,name:string) {
    context=undefined;
    if (action==='Close') closeTab(name);
    if (action==='Close Others') $tabs.filter(t=>t!==name).forEach(closeTab);
    if (action==='Close to the Right') $tabs.slice($tabs.indexOf(name)+1).forEach(closeTab);
    if (action==='Close All') $tabs.forEach(closeTab);
    if (action==='Reopen Closed Tab') reopenTab();
    if (action==='Rename') startEditing(name);
    if (action==='Copy Path') copyText(name);
    if (action==='Reveal in Files') { setActiveFile(name); filesOpen=true; }
  }

  let config = $state<ConfigPopover>();
  export function openFlags() {
    config?.openFlags();
  }

  let tabStrip = $state<HTMLDivElement>();
  const duplicateNames = $derived.by(() => {
    const seen = new Set<string>();
    const duplicates = new Set<string>();
    for (const path of $tabs) {
      const name = path.slice(path.lastIndexOf('/') + 1);
      if (seen.has(name)) duplicates.add(name);
      seen.add(name);
    }
    return duplicates;
  });

  $effect(() => {
    if ($activeFile && $tabs.length) {
      tabStrip?.querySelector('.current')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  });

  let globalButton = $state<HTMLButtonElement>();
  let newFileName = $state('');
  let isCreatingFile = $state(false);
  let editingFileName = $state<string | null>(null);
  let editValue = $state('');
  let shareSuccess = $state<boolean | null>(null);
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;

  function focusInput(node: HTMLInputElement) {
    node.focus();
    node.setSelectionRange(node.value.lastIndexOf('/') + 1, node.value.length);
  }

  function handleAddFile() {
    if (!isCreatingFile) return;
    const trimmed = newFileName.trim();
    if (trimmed) {
      const name = filePath(trimmed);
      if (Object.hasOwn($files, name)) setActiveFile(name);
      else if (!validPath(name)) alert("Invalid file path");
      else addFile(name);
    }
    newFileName = '';
    isCreatingFile = false;
  }

  function startCreatingFile() {
    if (isCreatingFile) return;
    isCreatingFile = true;
    newFileName = '';
  }

  function startEditing(fileName: string) {
    if (fileName === LUAURC || fileName === GLOBALS_FILE) return;
    editingFileName = fileName;
    // Remove .luau extension for editing
    editValue = fileName.endsWith('.luau') ? fileName.slice(0, -5) : fileName;
  }

  function finishEditing(originalName: string) {
    if (editingFileName !== originalName) return;
    
    const trimmed = editValue.trim();
    if (trimmed) {
      const newName = filePath(trimmed);
      if (newName !== originalName) {
        if (validPath(newName, originalName)) renameFile(originalName, newName);
        else alert("Invalid path or file already exists");
      }
    }
    editingFileName = null;
    editValue = '';
  }

  function handleTabPointerDown(fileName: string, e: PointerEvent) {
    if (e.button !== 0) return;
    // Start long press timer for editing
    longPressTimer = setTimeout(() => {
      startEditing(fileName);
      longPressTimer = null;
    }, 500);
  }

  function handleTabPointerUp() {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  function handleTabDblClick(fileName: string, e: MouseEvent) {
    e.stopPropagation();
    startEditing(fileName);
  }

  async function handleShare() {
    const success = await sharePlayground();
    shareSuccess = success;
    setTimeout(() => {
      shareSuccess = null;
    }, 2000);
  }

  function getThemeIcon(mode: string): IconName {
    if (mode === 'system') return 'auto';
    if (mode === 'light') return 'sun';
    return 'moon';
  }
</script>

<svelte:window onkeydowncapture={shortcut} onpointerdown={e=>{ if (!(e.target as Element).closest('.tab-menu')) context=undefined; }} />
<dialog bind:this={quick} aria-label="Quick open" class="mx-auto mt-[12vh] w-96 rounded-lg p-2 bg-(--bg-editor) text-(--text-primary) border border-(--border-color)">
  <input placeholder="Find file…" class="w-full p-2 text-sm" bind:value={query} oninput={()=>index=0}
    onkeydown={e=>{
      if (e.key==='Enter') { e.preventDefault(); pick(matches[index]); }
      if (e.key==='ArrowDown' || e.key==='ArrowUp') {
        e.preventDefault();
        index=Math.max(0,Math.min(matches.length-1,index+(e.key==='ArrowDown'?1:-1)));
        quick.querySelectorAll('button')[index]?.scrollIntoView({block:'nearest'});
      }
    }}/>
  <div class="max-h-72 overflow-auto">
    {#each matches as path,i}
      <button class="block text-left w-full p-1 text-sm hover:bg-(--bg-tertiary)" class:highlight={index===i} onclick={()=>pick(path)}>{path}</button>
    {:else}<p>No files found</p>{/each}
  </div>
</dialog>
{#if context}
  {@const name = context.name}
  <div class="tab-menu fixed z-[80] rounded-md p-1 bg-(--bg-editor) border border-(--border-color) text-(--text-primary)" style:left={context.x+'px'} style:top={context.y+'px'}>
    {#each ['Close','Close Others','Close to the Right','Close All','Reopen Closed Tab','Rename','Copy Path','Reveal in Files'] as action}
      <button class="block text-left w-full py-1 px-2 text-sm hover:bg-(--bg-tertiary)" onclick={()=>tabCommand(action,name)}>{action}</button>
    {/each}
  </div>
{/if}
<header class="relative flex items-end gap-1 px-2 pt-1.5 bg-(--bg-secondary) min-h-11" class:playground={!$isEmbed}>
  <!-- Bottom border line -->
  <div class="absolute bottom-0 left-0 right-0 h-px bg-(--border-color)"></div>
  
  <!-- File tabs - scrollable on mobile -->
  <div bind:this={tabStrip} class="tabs flex items-end gap-0.5 flex-1 overflow-x-auto overflow-y-hidden scrollbar-hide">
    {#if !$isEmbed}
      <button id="files-toggle" title="Files" aria-label="Files" aria-expanded={filesOpen}
        onclick={() => filesOpen = !filesOpen}>
        <Icon name="folder" size={18} />
        <span class="rotate-90"><Icon name="chevronRight" size={12} /></span>
      </button>
    {/if}
    {#each $tabs as fileName (fileName)}
      {@const shortName = fileName.slice(fileName.lastIndexOf('/') + 1)}
      <div
        class:current={$activeFile === fileName}
        class="file group relative flex items-center gap-1 px-2 sm:px-3 py-1.5 text-sm leading-5 rounded-t-md transition-colors cursor-pointer shrink-0 select-none border-t border-x
          {$activeFile === fileName 
            ? 'bg-(--bg-editor) text-(--text-primary) border-(--border-color) z-10 -mb-px' 
            : 'text-(--text-secondary) hover:bg-(--bg-tertiary) border-transparent -mb-px'}"
        role="button"
        tabindex="0"
        title={fileName}
        onauxclick={e=>{if(e.button===1 && !$isEmbed) closeTab(fileName);}}
        oncontextmenu={e=>{
          if ($isEmbed || editingFileName) return;
          e.preventDefault();
          context={name:fileName,x:Math.max(0,Math.min(e.clientX,innerWidth-180)),y:Math.max(0,Math.min(e.clientY,innerHeight-250))};
        }}
        aria-label="Switch to {fileName}"
        onclick={() => editingFileName !== fileName && setActiveFile(fileName)}
        onkeydown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter') setActiveFile(fileName);
          if (e.key === 'F2' && !$isEmbed) {
            e.preventDefault();
            startEditing(fileName);
          }
        }}
        ondblclick={(e) => !$isEmbed && handleTabDblClick(fileName, e)}
        onpointerdown={(e) => !$isEmbed && handleTabPointerDown(fileName, e)}
        onpointerup={handleTabPointerUp}
        onpointerleave={handleTabPointerUp}
      >
        {#if editingFileName === fileName}
          <input
            type="text"
            class="w-20 sm:w-24 text-sm bg-transparent text-inherit focus:outline-none caret-(--accent)"
            bind:value={editValue}
            use:focusInput
            onblur={() => finishEditing(fileName)}
            onkeydown={(e) => {
              if (e.key === 'Escape') {
                editingFileName = null;
                editValue = '';
                e.currentTarget.parentElement?.focus();
              }
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.blur();
              }
            }}
            onclick={(e) => e.stopPropagation()}
          />
        {:else}
          {#if !$isEmbed}
            <Icon name="cube" size={17} class="text-(--accent)" />
          {/if}
          <span class="truncate max-w-20 sm:max-w-30">{shortName}</span>
          {#if duplicateNames.has(shortName)}
            <span class="truncate max-w-24 text-xs text-(--text-secondary)">{fileName.slice(0, -shortName.length) || './'}</span>
          {/if}
        {/if}
        {#if !$isEmbed && editingFileName !== fileName}
          <button
            class="opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-error-500 ml-1 p-1 -m-1 cursor-pointer"
            onclick={(e) => { e.stopPropagation(); closeTab(fileName); }}
            aria-label="Close tab"
          >
            <Icon name="x" size={16} />
          </button>
        {/if}
      </div>
    {/each}

    <!-- Add file tab (hidden in embed mode) -->
    {#if !$isEmbed}
      <div
        class="group relative flex items-center justify-center text-sm leading-5 transition-colors cursor-pointer shrink-0
          {isCreatingFile 
            ? 'px-2 sm:px-3 py-1 rounded-t-md border-t border-x bg-(--bg-editor) text-(--text-primary) border-(--border-color) z-10 -mb-px'
            : 'mx-1.5 size-6 rounded-md text-(--text-secondary) hover:bg-(--bg-tertiary)'}"
        role="button"
        tabindex="0"
        aria-label="Add new file" title="Add file or path (Shared/Score)"
        onclick={(e) => { e.stopPropagation(); startCreatingFile(); }}
        onkeydown={(e) => { if (e.key === 'Enter' && !isCreatingFile) startCreatingFile(); }}
      >
        {#if isCreatingFile}
          <input
            type="text"
            class="w-20 sm:w-24 text-sm bg-transparent text-inherit placeholder:opacity-50 focus:outline-none caret-(--accent)"
            placeholder="filename" title="Use a path to create folders, e.g. Shared/Score"
            bind:value={newFileName}
            use:focusInput
            onblur={(e) => { if (!globalButton || e.relatedTarget !== globalButton) handleAddFile(); }}
            onkeydown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.blur();
              }
            }}
            onclick={(e) => e.stopPropagation()}
          />
        {:else}
          <span class="h-5 flex items-center"><Icon name="plus" size={16} /></span>
        {/if}
      </div>
      {#if isCreatingFile && !newFileName && !Object.hasOwn($files, GLOBALS_FILE)}
        <button
          bind:this={globalButton}
          class="shrink-0 px-2 text-sm text-(--accent) hover:underline"
          title="Create globals.d.luau"
          onmousedown={(e) => e.preventDefault()}
          onblur={handleAddFile}
          onclick={() => { newFileName = GLOBALS_FILE; handleAddFile(); }}
        >Global types</button>
      {/if}
    {/if}
  </div>

  <!-- Actions - responsive sizing -->
  <div class="actions flex items-center gap-0.5 sm:gap-1 shrink-0 mb-1">
    {#if !$isEmbed}
      <div class="mr-auto hidden md:flex items-center gap-3">
        <img src="./favicon.svg" alt="" width="28" height="28" />
        <strong class="text-base tracking-tight">Luau-Next</strong>
        <span class="hidden lg:inline text-sm text-(--text-secondary)">Playground</span>
      </div>
      <ConfigPopover bind:this={config} />
      <Button size="sm" variant="ghost" onclick={toggleTheme} class="w-8 sm:w-9 px-0" title="Toggle theme">
        <Icon name={getThemeIcon($themeMode)} size={16} />
      </Button>
      <Button 
        size="sm" 
        variant={$showBytecode ? 'default' : 'secondary'} 
        onclick={toggleBytecode} 
        class="px-2 sm:px-3"
        title="Toggle bytecode view"
      >
        <span class="hidden sm:inline">Bytecode</span>
        <span class="sm:hidden"><Icon name="binary" size={16} /></span>
      </Button>
      <Button size="sm" variant="secondary" onclick={handleShare} class="px-2 sm:px-3 sm:min-w-14" title="Share playground">
        {#if shareSuccess === true}
          <Icon name="check" size={16} />
        {:else if shareSuccess === false}
          <span class="flex items-center gap-1">URL <Icon name="external" size={16} /></span>
        {:else}
          <span class="hidden sm:inline-flex items-center gap-1">Share</span>
          <span class="sm:hidden"><Icon name="share" size={16} /></span>
        {/if}
      </Button>
      <EmbedPopover />
    {/if}
    {#if !$isEmbed}
      <span class="mx-1 sm:mx-2 h-5 border-l border-(--border-color)"></span>
    {/if}
    <CodeActions
      showCopy={$isEmbed}
      showOpen={$isEmbed}
      controls={$embedControls}
      showExpand={$isEmbed && !!$embedExpandId && $embedHostReady}
      expandId={$embedExpandId}
    />
  </div>
</header>

<style>
  .highlight { background: var(--bg-tertiary); }
  #files-toggle {
    position: sticky;
    left: 0;
    z-index: 15;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    width: 52px;
    height: 100%;
    background: var(--bg-secondary);
    color: var(--text-secondary);
    border-right: 1px solid var(--border-color);
    cursor: pointer;
  }
  #files-toggle:hover, #files-toggle[aria-expanded=true] {
    background: var(--bg-editor);
    color: var(--accent);
  }
  #files-toggle[aria-expanded=true] { box-shadow: inset 0 2px var(--accent); }
  #files-toggle[aria-expanded=true] span { transform: rotate(180deg); }

  .playground {
    flex-direction: column-reverse;
    align-items: stretch;
    flex-shrink: 0;
    padding: 0;
    gap: 0;
  }

  .playground .actions {
    background: var(--bg-editor);
    border-bottom: 1px solid var(--border-color);
    margin: 0;
    padding: 0 10px;
    height: var(--toolbar-height);
  }

  .playground .tabs {
    scroll-padding-left: 52px;
    flex: none;
    height: var(--tabs-height);
    align-items: center;
    gap: 0;
  }

  .playground .file {
    height: 100%;
    margin: 0;
    gap: 6px;
    padding: 0 12px;
    border-radius: 0;
    border-width: 0 1px 0 0;
    border-color: var(--border-color);
  }

  .playground .file.current {
    box-shadow: inset 0 2px var(--accent);
    font-weight: 500;
  }

  @media (max-width: 767px) {
    .playground .actions {
      padding: 0 6px;
      justify-content: center;
    }
  }

  /* Hide scrollbar but allow scrolling */
  .scrollbar-hide {
    -ms-overflow-style: none;
    scrollbar-width: none;
  }
  .scrollbar-hide::-webkit-scrollbar {
    display: none;
  }
</style>
