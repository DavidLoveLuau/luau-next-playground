<script lang="ts">
  import TabBar from '$lib/components/TabBar.svelte';
  import CodeActions from '$lib/components/CodeActions.svelte';
  import Editor from '$lib/components/Editor.svelte';
  import Output from '$lib/components/Output.svelte';
  import BytecodeView from '$lib/components/BytecodeView.svelte';
  import { settings, showBytecode } from '$lib/stores/settings';
  import { files, activeFile, addFile, setActiveFile, scriptInput } from '$lib/stores/playground';
  import { isEmbed, embedExpandId, embedHostReady, embedTheme } from '$lib/stores/embed';
  import { initTheme, setTheme } from '$lib/utils/theme';
  import { loadLuauWasm, sendInput, waitingForInput } from '$lib/luau/wasm';
  import { parseStateFromHash } from '$lib/utils/decode';
  import { initAnalytics } from '$lib/analytics';
  import { derived } from 'svelte/store';
  import { onMount } from 'svelte';

  let mounted = $state(false);
  let inputPanel = $state<HTMLElement>()!;
  let inputWidth = $state<number>();
  let inputHeight = $state<number>();
  let pendingLine = $state('');
  let lineInput = $state<HTMLInputElement>();
  let inputDrag: { pointerId: number; vertical: boolean; start: number; size: number } | undefined;

  const inputExample = [
    '--!strict',
    'local io = require("@std/io")',
    'local fs = require("@std/fs")',
    '',
    'local name = io.input("Name: ")',
    'local city = io.input("City: ")',
    'assert(name ~= "" and city ~= "", "Enter a name and a city in Input")',
    '',
    'fs.writeStringToFile("greeting.txt", `{name} lives in {city}.`)',
    'print(fs.readFileToString("greeting.txt"))',
  ].join('\n');

  $effect(() => {
    if ($waitingForInput) lineInput?.focus();
    else pendingLine = '';
  });

  function submitInput(event: SubmitEvent) {
    event.preventDefault();
    sendInput(pendingLine);
  }

  function loadInputExample() {
    let filename = 'input-example.luau';
    for (let index = 2; Object.hasOwn($files, filename) && $files[filename] !== inputExample; index++) {
      filename = `input-example-${index}.luau`;
    }
    if (Object.hasOwn($files, filename)) setActiveFile(filename);
    else addFile(filename, inputExample);
    if (!$scriptInput) $scriptInput = 'Ada\nLondon';
  }

  function resizeInput(size: number, vertical: boolean) {
    const workspace = inputPanel.parentElement!.getBoundingClientRect();
    if (vertical) {
      inputHeight = Math.round(Math.max(80, Math.min(size, workspace.height * 0.45)));
    } else {
      inputWidth = Math.round(Math.max(180, Math.min(size, workspace.width * 0.5)));
    }
  }

  function startInputResize(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0) return;
    const vertical = matchMedia('(max-width: 767px)').matches;
    const bounds = inputPanel.getBoundingClientRect();
    inputDrag = {
      pointerId: event.pointerId,
      vertical,
      start: vertical ? event.clientY : event.clientX,
      size: vertical ? bounds.height : bounds.width,
    };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  function moveInputResize(event: PointerEvent) {
    if (inputDrag?.pointerId !== event.pointerId) return;
    const { vertical, start, size } = inputDrag;
    resizeInput(size + start - (vertical ? event.clientY : event.clientX), vertical);
  }

  function resizeInputWithKeys(event: KeyboardEvent) {
    const vertical = matchMedia('(max-width: 767px)').matches;
    const [grow, shrink] = vertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    if (event.key !== grow && event.key !== shrink) return;
    event.preventDefault();
    const bounds = inputPanel.getBoundingClientRect();
    resizeInput((vertical ? bounds.height : bounds.width) + (event.key === grow ? 24 : -24), vertical);
  }

  // A single-file embed has nothing to put in a tab bar, so the actions float
  // over the editor instead.
  const overlayActions = $derived($isEmbed && Object.keys($files).length === 1);

  function clearUrlHash(): void {
    if (!window.location.hash) return;
    const url = new URL(window.location.href);
    url.hash = '';
    window.history.replaceState(null, '', url.toString());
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

    const stateChanges = derived([files, activeFile, settings, showBytecode], (values) => values);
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

      loadLuauWasm().catch(console.error);
    }
  });
</script>

<div class="flex flex-col h-full bg-(--bg-primary) overflow-hidden">
  {#if !overlayActions}
    <TabBar />
  {/if}
  
  <main class="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
    <div class="workspace">
      <!-- Editor area (split when bytecode view is open) -->
      <!-- Vertical split on mobile, horizontal on desktop -->
      <div class="flex-1 min-h-0 overflow-hidden flex {$showBytecode ? 'flex-col md:flex-row' : ''}">
        <!-- Editor - takes remaining space -->
        <div class="relative min-w-0 min-h-0 overflow-hidden {$showBytecode ? 'h-1/2 md:h-full md:flex-1' : 'h-full w-full'}">
          <Editor />
          {#if overlayActions}
            <CodeActions overlay showCopy showOpen showExpand={!!$embedExpandId && $embedHostReady} expandId={$embedExpandId} />
          {/if}
        </div>

        <!-- Bytecode panel (when visible) - max min(50%, 64ch) on desktop -->
        {#if $showBytecode}
          <div class="h-1/2 md:h-full md:w-[min(50%,64ch)] md:shrink-0 min-w-0 min-h-0 overflow-hidden">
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
        bind:this={inputPanel}
        style:--input-width={inputWidth === undefined ? undefined : `${inputWidth}px`}
        style:--input-height={inputHeight === undefined ? undefined : `${inputHeight}px`}
      >
        <button
          type="button"
          class="input-resize"
          aria-label="Resize Input"
          onpointerdown={startInputResize}
          onpointermove={moveInputResize}
          onlostpointercapture={() => { inputDrag = undefined; }}
          onkeydown={resizeInputWithKeys}
        ></button>
        <div class="input-header flex items-center justify-between gap-2 px-2 sm:px-3 py-1.5">
          <label for={$waitingForInput ? 'stdin-line' : 'script-input'} class="text-sm font-medium">Input</label>
          {#if !$waitingForInput}
            <button type="button" class="text-xs hover:text-(--text-primary)" onclick={loadInputExample}>Try example</button>
          {/if}
        </div>
        {#if $waitingForInput}
          <form onsubmit={submitInput} class="flex min-h-0 flex-col gap-2 overflow-auto p-2 text-sm">
            <div role="status" class="text-xs text-(--text-secondary)">Waiting for input</div>
            <input id="stdin-line" aria-label="Input line" type="text" bind:this={lineInput} bind:value={pendingLine}
              autocomplete="off" spellcheck="false"
              class="min-w-0 rounded border border-(--border-color) bg-(--bg-editor) px-2 py-1 font-mono" />
            <div class="flex flex-wrap gap-2">
              <button type="submit" class="rounded bg-(--accent) px-2 py-1 text-black">Send</button>
              <button type="button" class="rounded border border-(--border-color) px-2 py-1" onclick={() => sendInput(null)}>End input</button>
            </div>
          </form>
        {:else}
          <textarea
            id="script-input"
            bind:value={$scriptInput}
            class="p-1 py-0 sm:p-2 sm:py-1 lg:p-3 lg:py-2 font-mono text-xs sm:text-sm placeholder:text-(--text-muted) placeholder:italic"
            placeholder="Paste stdin here, or leave empty to enter it during Run…"
            spellcheck="false"
          ></textarea>
        {/if}
      </aside>
    {/if}
  </main>
</div>

<style>
  .workspace {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .input-panel {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: 0 0 min(50%, var(--input-width, min(28%, 26rem)));
    min-width: 0;
    min-height: 0;
    background: var(--bg-secondary);
    border-left: 1px solid var(--border-color);
  }

  .input-resize {
    position: absolute;
    z-index: 1;
    inset: 0 auto 0 -6px;
    width: 12px;
    cursor: col-resize;
    touch-action: none;
  }

  .input-resize::after {
    content: '';
    display: block;
    position: absolute;
    inset: 0 5px;
  }

  .input-resize:hover::after,
  .input-resize:active::after,
  .input-resize:focus-visible::after {
    background: var(--accent);
  }

  .input-header {
    color: var(--text-secondary);
    background: var(--bg-tertiary);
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

    .input-resize {
      inset: -6px 0 auto;
      width: auto;
      height: 12px;
      cursor: row-resize;
    }

    .input-resize::after {
      inset: 5px 0;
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
