<script lang="ts">
  import { files } from '$lib/stores/playground';
  import { navigateTo } from '$lib/editor/navigation';
  import { Icon } from '$lib/icons';

  type Match = { file: string; line: number; column: number; text: string };
  const pageSize = 100;
  let dialog: HTMLDialogElement;
  let input: HTMLInputElement;
  let results: HTMLDivElement;
  let query = $state('');
  let limit = $state(pageSize);
  let open = $state(false);

  const matches = $derived.by(() => {
    const hits: Match[] = [];
    if (!open || !query) return hits;
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
    for (const [file, source] of Object.entries($files)) {
      let line = 0;
      for (const text of source.split(/\r\n?|\n/)) {
        line++;
        for (const hit of text.matchAll(pattern)) {
          hits.push({ file, line, column: hit.index! + 1, text });
          if (hits.length > limit) return hits;
        }
      }
    }
    return hits;
  });

  function jump({ file, line, column }: Match) {
    dialog.close();
    navigateTo(file, line, column);
  }

  function shortcut(event: KeyboardEvent) {
    if (event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey) ||
        !event.shiftKey || event.code !== 'KeyF') return;
    event.preventDefault();
    event.stopPropagation();
    if (!dialog.open) {
      open = true;
      dialog.showModal();
    }
    input.focus();
    input.select();
  }

  function move(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === 'Enter' && event.target === input && matches.length) {
      event.preventDefault();
      jump(matches[0]);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const buttons = Array.from(results.querySelectorAll('button'));
      const current = buttons.findIndex(button => button === event.target);
      const next = current + (event.key === 'ArrowDown' ? 1 : -1);
      if (next < 0) input.focus();
      else buttons[next]?.focus();
    }
  }
</script>

<svelte:window onkeydowncapture={shortcut} />

<dialog bind:this={dialog} aria-label="Search all files" onclose={() => open = false} onkeydown={move}>
  <header>
    <input bind:this={input} bind:value={query} aria-label="Search all files" type="text"
      placeholder="Search all files…" spellcheck="false"
      oninput={() => { limit = pageSize; results.scrollTop = 0; }} />
    <span role="status">{query ? matches.length > limit ? limit + '+' : matches.length : 'All files'}</span>
    <button aria-label="Close search" onclick={() => dialog.close()}><Icon name="x" size={16} /></button>
  </header>
  <div class="overflow-y-auto" bind:this={results}>
    {#each matches.slice(0, limit) as hit}
      {@const i = hit.column - 1}
      <button onclick={() => jump(hit)}>
        <span>{hit.file}:{hit.line}:{hit.column}</span>
        <code>{i > 28 ? '…' : ''}{hit.text.slice(Math.max(0, i - 28), i)}<mark>{hit.text.slice(i, i + query.length)}</mark>{hit.text.slice(i + query.length, i + query.length + 100)}</code>
      </button>
    {/each}
    {#if matches.length > limit}
      <button onclick={() => limit += pageSize}>Show more matches</button>
    {:else if query && !matches.length}
      <p>No matches in this project</p>
    {/if}
  </div>
</dialog>

<style>
  dialog {
    width: min(42rem, 94vw);
    margin: 12vh auto 0;
    background: var(--bg-editor);
    color: var(--text-primary);
    border: 1px solid var(--border-color);
    border-radius: 9px;
    box-shadow: 0 12px 48px #0003;
    font-size: 13px;
  }
  dialog::backdrop { background: #0004; }
  header, button { display: flex; align-items: center; gap: 12px; }
  header { padding: 10px 12px; background: var(--bg-secondary); }
  input { flex: 1; min-width: 0; font-size: 15px; outline: none; }
  header:focus-within { box-shadow: inset 0 -2px var(--accent); }
  span, p { color: var(--text-secondary); }
  div { max-height: 60dvh; }
  button { cursor: pointer; }
  div button, p { width: 100%; padding: 8px 12px; text-align: left; }
  button:hover, button:focus-visible { background: var(--bg-tertiary); }
  button:focus-visible { outline: 1px solid var(--accent); outline-offset: -1px; }
  code, div span { overflow: hidden; white-space: pre; text-overflow: ellipsis; }
  div span { flex: 0 0 32%; }
  mark { color: inherit; background: color-mix(in srgb, var(--accent) 35%, transparent); }
  @media (max-width: 560px) {
    div button { display: grid; grid-template-columns: minmax(0, 1fr); gap: 3px; }
  }
</style>
