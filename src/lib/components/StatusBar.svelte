<script lang="ts">
  import { Icon } from '$lib/icons';
  import { cursorLine, cursorColumn, indentSpaces, isRunning, lastAction } from '$lib/stores/playground';
  import { waitingForInput } from '$lib/luau/wasm';

  let { runtime, openFlags }: { runtime: string; openFlags: () => void } = $props();
  const status = $derived($waitingForInput ? 'Waiting for input'
    : $isRunning ? ($lastAction === 'Check' ? 'Checking' : 'Running') : runtime);
</script>

<footer>
  <span role="status"><i class:ready={status === 'Ready'}></i>{status}</span>
  <span class="detail"><Icon name="branch" size={15} /> Luau-Next</span>
  <button onclick={openFlags} aria-label="Open FFlags"><Icon name="sliders" size={15} /> FFlags</button>
  <span class="position">Ln {$cursorLine}, Col {$cursorColumn}</span>
  <span class="detail">Spaces: {indentSpaces}</span>
  <span class="detail">UTF-8</span>
  <span class="detail"><Icon name="code" size={15} /> Luau</span>
</footer>

<style>
  footer, span, button { display: flex; align-items: center; gap: 8px; }
  footer {
    flex: 0 0 30px;
    gap: 20px;
    padding: 0 16px;
    font-size: 12px;
    color: var(--text-secondary);
    background: var(--bg-secondary);
    border-top: 1px solid var(--border-color);
  }
  i { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); }
  i.ready { background: #10ad7c; }
  .position { margin-left: auto; }
  button:hover { color: var(--accent); }
  @media (max-width: 720px) {
    .detail { display: none; }
    footer { padding: 0 8px; gap: 8px; }
  }
</style>
