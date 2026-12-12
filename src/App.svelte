<script lang="ts">
  import { Icon } from '$lib/icons';
  import FileTree from '$lib/components/FileTree.svelte';
  import TabBar from '$lib/components/TabBar.svelte';
  import StatusBar from '$lib/components/StatusBar.svelte';
  import CodeActions from '$lib/components/CodeActions.svelte';
  import Editor from '$lib/components/Editor.svelte';
  import ProjectSearch from '$lib/components/ProjectSearch.svelte';
  import Output from '$lib/components/Output.svelte';
  import PanelResize from '$lib/components/PanelResize.svelte';
  import BytecodeView from '$lib/components/BytecodeView.svelte';
  import { settings, showBytecode } from '$lib/stores/settings';
  import { files, activeFile, saveError, folders, entryPoint, scriptInput } from '$lib/stores/playground';
  import { isEmbed, embedExpandId, embedHostReady, embedTheme } from '$lib/stores/embed';
  import { initTheme, setTheme } from '$lib/utils/theme';
  import { loadLuauWasm, sendInput, waitingForInput } from '$lib/luau/wasm';
  import { parseStateFromHash } from '$lib/utils/decode';
  import { initAnalytics } from '$lib/analytics';
  import { derived } from 'svelte/store';
  import { onMount } from 'svelte';

  let filesOpen = $state(false);
  let tabBar = $state<TabBar>();
  let runtime = $state('Loading');
  let mounted = $state(false);
  let inputOpen = $state(true);
  let inputWidth = $state<string>();
  let inputHeight = $state<string>();
  let bytecodeWidth = $state<string>();
  let bytecodeHeight = $state<string>();
  let pendingLine = $state('');
  let lineInput = $state<HTMLInputElement>();

  $effect(() => {
    if ($waitingForInput) {
      inputOpen = true;
      lineInput?.focus();
    }
    else pendingLine = '';
  });

  function submitInput(event: SubmitEvent) {
    event.preventDefault();
    sendInput(pendingLine);
  }

  // A single-file embed has nothing to put in a tab bar, so the actions float
  // over the editor instead.
  const overlayActions = $derived($isEmbed && Object.keys($files).length === 1);

  function clearUrlHash(): void {
    if (!window.location.hash) return;
    const url = new URL(window.location.href);
    url.hash = '';
    window.history.replaceState({ sharedDraft: true }, '', url.toString());
  }

  // Changing only the hash doesn't reload the page, so reload only when a 
  // new shared state is pasted in.
  onMount(() => {
    const onHashChange = () => {
      if (parseStateFromHash(window.location.hash) !== null) window.location.reload();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  });

  onMount(() => {
    if ($isEmbed) return;
    if (parseStateFromHash(window.location.hash) === null) return;

    const stateChanges = derived([files, activeFile, folders, entryPoint, settings, showBytecode], (values) => values);
    let isFirstEmission = true;
    let unsubscribe: () => void = () => {};

    unsubscribe = stateChanges.subscribe(() => {
      if (isFirstEmission) {
        isFirstEmission = false;
        return;
      }

      clearUrlHash();
      unsubscribe();
    });

    return unsubscribe;
  });

  // Initialize on mount
  $effect(() => {
    if (!mounted) {
      mounted = true;
      
      // In embed mode, apply the embed theme and add body class
      if ($isEmbed) {
        document.body.classList.add('embed-mode');
        const theme = $embedTheme;
        if (theme === 'light' || theme === 'dark') {
          setTheme(theme);
        } else {
          initTheme();
        }
      } else {
        initTheme();
      }

      if (!$isEmbed) {
        initAnalytics();
      }

      loadLuauWasm().then(() => { runtime = 'Ready'; }).catch(error => {
        runtime = 'Load failed';
        console.error(error);
      });
    }
  });
</script>

<div class="flex flex-col h-full bg-(--bg-primary) overflow-hidden">
  {#if !overlayActions}
    <TabBar bind:this={tabBar} bind:filesOpen />
  {/if}
  
  <main class="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
    {#if !$isEmbed}
      <FileTree bind:open={filesOpen} />
    {/if}
    <div class="workspace">
      <!-- Editor area (split when bytecode view is open) -->
      <!-- Vertical split on mobile, horizontal on desktop -->
      <div class="flex-1 min-h-0 overflow-hidden flex {$showBytecode ? 'flex-col md:flex-row' : ''}">
        <!-- Editor - takes remaining space -->
        <div class="relative min-w-0 min-h-0 overflow-hidden flex-1">
          {#if $activeFile}
            <Editor />
          {:else}
            <button class="w-full h-full text-sm text-(--text-secondary)" onclick={() => filesOpen=true}>Open a file · Ctrl+P</button>
          {/if}
          {#if $saveError}<div role="alert" class="absolute bottom-1 right-2 bg-(--bg-editor)">Autosave failed. Export ZIP to keep your work.</div>{/if}
          {#if overlayActions}
            <CodeActions overlay showCopy showOpen showExpand={!!$embedExpandId && $embedHostReady} expandId={$embedExpandId} />
          {/if}
        </div>

        {#if $showBytecode}
          <div class="bytecode-panel" style:--bytecode-width={bytecodeWidth} style:--bytecode-height={bytecodeHeight}>
            <PanelResize label="Resize Bytecode" bind:width={bytecodeWidth} bind:height={bytecodeHeight} />
            <BytecodeView />
          </div>
        {/if}
      </div>
    
      <!-- Output panel -->
      <Output />
    </div>

    {#if !$isEmbed}
      <aside
        class="input-panel"
        class:collapsed={!inputOpen}
        style:--input-width={inputWidth}
        style:--input-height={inputHeight}
      >
        <button
          class="input-header flex items-center gap-2 px-2 sm:px-3 text-sm font-medium"
          aria-expanded={inputOpen}
          disabled={$waitingForInput}
          onclick={() => inputOpen = !inputOpen}
        >
          <span class="flex text-(--text-secondary)" class:rotate-90={inputOpen}>
            <Icon name="chevronRight" size={15} />
          </span>
          Input
        </button>
        {#if inputOpen}
          <PanelResize label="Resize Input" bind:width={inputWidth} bind:height={inputHeight} />
          {#if $waitingForInput}
            <form onsubmit={submitInput} class="flex min-h-0 flex-col gap-2 overflow-auto p-2 text-sm">
              <div role="status" class="text-xs text-(--text-secondary)">Waiting for input</div>
              <input id="stdin-line" aria-label="Input line" type="text" bind:this={lineInput} bind:value={pendingLine}
                autocomplete="off" spellcheck="false"
                class="min-w-0 rounded border border-(--border-color) bg-(--bg-editor) px-2 py-1 font-mono" />
              <div class="flex flex-wrap gap-2">
                <button type="submit" class="rounded bg-(--accent) px-2 py-1 text-white">Send</button>
                <button type="button" class="rounded border border-(--border-color) px-2 py-1" onclick={() => sendInput(null)}>End input</button>
              </div>
            </form>
          {:else}
            <textarea
              id="script-input"
              aria-label="Input"
              bind:value={$scriptInput}
              class="p-3 lg:p-4 font-mono text-xs sm:text-sm placeholder:text-(--text-muted)"
              placeholder="Enter stdin here or type it during execution…"
              spellcheck="false"
            ></textarea>
          {/if}
        {/if}
      </aside>
    {/if}
  </main>
  {#if !$isEmbed}
    <ProjectSearch />
    <StatusBar {runtime} openFlags={() => tabBar?.openFlags()} />
  {/if}
</div>

<style>
  @media (min-width: 768px) {
    main:has(.bytecode-panel):has(.input-panel:not(.collapsed)) {
      --input-width: 18vw;
      --bytecode-width: 24vw;
    }
  }

  .workspace {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .bytecode-panel {
    position: relative;
    min-width: 0;
    min-height: 0;
    flex: 0 0 min(65%, var(--bytecode-width, min(50%, 64ch)));
  }

  .input-panel.collapsed {
    flex-basis: var(--tabs-height);
  }

  .collapsed .input-header {
    flex: 1;
    border-bottom: 0;
  }

  @media (min-width: 768px) {
    .collapsed .input-header {
      writing-mode: vertical-rl;
      padding-block: 0;
      padding-inline: 12px;
    }
  }

  .input-panel {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: 0 0 min(50%, var(--input-width, min(26%, 26rem)));
    min-width: 0;
    min-height: 0;
    background: var(--bg-editor);
    border-left: 1px solid var(--border-color);
  }

  .input-header {
    flex: 0 0 var(--tabs-height);
    color: var(--text-primary);
    background: var(--bg-secondary);
    border-bottom: 1px solid var(--border-color);
  }

  .input-panel textarea {
    flex: 1;
    min-height: 0;
    resize: none;
    color: var(--text-primary);
  }

  .input-panel textarea:focus-visible {
    outline: 1px solid var(--accent);
    outline-offset: -1px;
  }

  @media (max-width: 767px) {
    .input-panel {
      flex-basis: min(45%, var(--input-height, min(24%, 9rem)));
      border-left: 0;
      border-top: 1px solid var(--border-color);
    }

    .bytecode-panel {
      flex-basis: min(65%, var(--bytecode-height, 50%));
    }
  }

  /* Ensure the app fills the viewport on mobile */
  :global(html), :global(body), :global(#app) {
    height: 100%;
    overflow: hidden;
  }
  
  /* iOS safe area support */
  @supports (padding-top: env(safe-area-inset-top)) {
    :global(body) {
      padding-top: env(safe-area-inset-top);
      padding-bottom: env(safe-area-inset-bottom);
      padding-left: env(safe-area-inset-left);
      padding-right: env(safe-area-inset-right);
    }
  }
</style>
