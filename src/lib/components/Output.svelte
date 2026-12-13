<script lang="ts">
  import { output, files, isRunning, clearOutput, lastAction, executionTime } from '$lib/stores/playground';
  import { navigateTo, utf16Column } from '$lib/editor/navigation';
  import { isEmbed } from '$lib/stores/embed';
  const tabs = [
    { name: 'Output', icon: 'terminal' },
    { name: 'Problems', icon: 'warning' },
    { name: 'Performance', icon: 'chart' },
  ] as const;
  let active = $state<string>('Output');
  let content = $state<HTMLDivElement>();
  let copyMessage = $state('');
  const problems = $derived($output.filter(line => line.type !== 'log'));

  $effect(() => {
    if ($isRunning) {
      active = 'Output';
      copyMessage = '';
    }
  });

  async function copyPanel() {
    if (!content) return;
    try {
      await navigator.clipboard.writeText(active === 'Output' ? formatOutput($output) : content.innerText);
      copyMessage = 'Copied';
    } catch {
      copyMessage = 'Copy failed';
    }
  }
  import { Icon } from '$lib/icons';
  import { formatOutput, formatTime, isStackTraceLine, formatStackLine, problemLocation, type OutputLine } from '$lib/utils/output';
  import ObjectView from './ObjectView.svelte';

  function goToProblem({ file, line, byteColumn }: NonNullable<OutputLine['location']>) {
    const sourceLine = $files[file].split('\n')[line - 1] ?? '';
    navigateTo(file, line, utf16Column(sourceLine, byteColumn) + 1);
  }

  // In embed mode: collapsed by default, smaller when expanded
  // In normal mode: expanded by default
  let isExpanded = $state(!$isEmbed);
  let hasEverRun = $state(false);
  
  // Track when code has been run (to show output panel in embed mode)
  $effect(() => {
    if ($output.length > 0) {
      hasEverRun = true;
      isExpanded = true; // Auto-expand when output arrives
    }
  });
  
  // In embed mode, hide entirely until first run
  const shouldShow = $derived(!$isEmbed || hasEverRun);
  
  // Resizable height state
  const defaultHeight = $isEmbed ? 120 : 200;
  const minHeight = 80;
  const maxHeight = typeof window !== 'undefined' ? window.innerHeight * 0.7 : 500;
  let outputHeight = $state(defaultHeight);
  let isResizing = $state(false);
  
  function handleResizeStart(e: MouseEvent) {
    if (!isExpanded) return;
    e.preventDefault();
    isResizing = true;
    const startY = e.clientY;
    const startHeight = outputHeight;
    
    function onMouseMove(e: MouseEvent) {
      const delta = startY - e.clientY;
      const newHeight = Math.min(maxHeight, Math.max(minHeight, startHeight + delta));
      outputHeight = newHeight;
    }
    
    function onMouseUp() {
      isResizing = false;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    }
    
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }
</script>

{#if shouldShow}
<div 
  role="region" aria-label="Results"
  class="relative shrink-0 flex flex-col border-t border-(--border-color) bg-(--bg-editor)"
  class:transitioning={!isResizing}
  style="container-type: inline-size; height: {isExpanded ? `${outputHeight}px` : 'var(--results-bar-height)'}"
>
  {#if isExpanded}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div 
      class="resize-handle"
      class:resizing={isResizing}
      onmousedown={handleResizeStart}
    ></div>
  {/if}
  
  <div class="panel-bar">
    <button
      aria-label={isExpanded ? 'Collapse output panel' : 'Expand output panel'}
      aria-expanded={isExpanded}
      onclick={() => { isExpanded = !isExpanded; copyMessage = ''; }}
    >
      <Icon name="chevronRight" size={15} class={isExpanded ? 'rotate-90' : ''} />
    </button>
    {#each tabs as tab}
      <button class="panel-tab" class:selected={active === tab.name && isExpanded}
        aria-pressed={active === tab.name && isExpanded}
        title={active === tab.name && isExpanded ? 'Collapse output panel' : tab.name}
        onclick={() => {
          isExpanded = active !== tab.name || !isExpanded;
          active = tab.name;
          copyMessage = '';
        }}>
        <Icon name={tab.icon} size={18} />
        {tab.name}
      </button>
    {/each}
    <span class="ml-auto text-xs" role="status">{copyMessage}</span>
    <button aria-label="Copy panel" title="Copy panel" disabled={!isExpanded || !$output.length}
      onclick={copyPanel} onmouseleave={() => copyMessage = ''}><Icon name="copies" size={18} /></button>
    <button aria-label="Clear output" title="Clear output" disabled={!$output.length || $isRunning}
      onclick={() => { clearOutput(); copyMessage = ''; }}><Icon name="trash" size={18} /></button>
  </div>

  <!-- Content -->
  {#if isExpanded}
    <div bind:this={content} class="flex-1 overflow-auto p-3 lg:px-5 font-mono text-xs sm:text-sm min-h-0">
      {#if active === 'Performance'}
        {#if $executionTime !== null}
          {$lastAction === 'Check' ? 'Type checking' : 'Execution'} time: {formatTime($executionTime)}
        {:else}
          {$isRunning ? 'Measuring…' : 'Run or check code to see timings.'}
        {/if}
      {:else if active === 'Problems'}
        {#each problems as line}
          {@const target = problemLocation(line, $files)}
          <div class="break-words whitespace-pre-wrap" class:text-error-500={line.type === 'error'} class:text-warning-500={line.type === 'warn'}>
            {#if target}
              <button
                class="block w-full text-left whitespace-pre-wrap hover:underline"
                title={`Go to ${target.file}:${target.line}`}
                onclick={() => goToProblem(target)}
              >{line.text}</button>
            {:else}
              {line.text}
            {/if}
          </div>
        {:else}
          {$isRunning ? 'Processing…' : $executionTime !== null ? 'No problems found' : 'Run or check code to see problems.'}
        {/each}
      {:else if $output.length === 0}
        <span class="text-(--text-muted) italic">
          Run your code to see output here...
        </span>
      {:else}
        {#each $output as line, i}
          {@const isStack = line.type === 'error' && isStackTraceLine(line.text)}
          {#if line.values && line.values.length > 0}
            <!-- Structured output with interactive object view -->
            <div class="leading-relaxed flex flex-wrap gap-x-4 gap-y-1">
              {#each line.values as value, j}
                <ObjectView {value} isTopLevel={true} />
              {/each}
            </div>
          {:else}
            <div 
              class="leading-relaxed break-all whitespace-pre-wrap
                {isStack ? 'pl-4 opacity-80 text-error-500' : ''}
                {line.type === 'error' && !isStack ? 'text-error-500' : ''}
                {line.type === 'warn' ? 'text-warning-500' : ''}
                {line.type === 'log' ? 'text-(--text-primary)' : ''}"
            >
              {isStack ? formatStackLine(line.text) : line.text}
            </div>
          {/if}
        {/each}
      {/if}
    </div>
  {/if}
</div>
{/if}

<style>
  [role="region"] { --results-bar-height: 38px; }

  .panel-bar {
    display: flex;
    align-items: center;
    flex: 0 0 var(--results-bar-height);
    padding: 0 14px 0 6px;
    gap: 4px;
    background: var(--bg-secondary);
    color: var(--text-secondary);
    border-bottom: 1px solid var(--border-color);
  }
  .panel-bar button {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 100%;
    padding: 0 6px;
    font-size: 13px;
    font-weight: 500;
  }
  .panel-tab { margin-right: 13px; }
  .panel-bar button:hover:enabled, .selected :global(svg) { color: var(--accent); }
  .selected { color: var(--text-primary); box-shadow: inset 0 -2px var(--accent); }
  @container (max-width: 470px) {
    .panel-bar { padding: 0 4px; gap: 0; }
    .panel-tab { margin: 0; }
    .panel-tab :global(svg), .panel-bar span { display: none; }
    .panel-bar button { padding: 0 4px; font-size: 12px; }
    .panel-bar button[aria-label="Copy panel"] { margin-left: auto; }
  }
  .transitioning {
    transition: height 200ms ease;
  }
  
  .resize-handle {
    position: absolute;
    top: -3px;
    left: 0;
    right: 0;
    height: 6px;
    cursor: ns-resize;
    z-index: 10;
    background: transparent;
  }
  
  .resize-handle::after {
    content: '';
    position: absolute;
    top: 1px;
    left: 50%;
    transform: translateX(-50%);
    width: 40px;
    height: 3px;
    border-radius: 2px;
    background: var(--border-color);
    opacity: 0;
    transition: opacity 150ms ease;
  }
  
  .resize-handle:hover::after,
  .resize-handle.resizing::after {
    opacity: 1;
  }
  
  .resize-handle.resizing {
    background: linear-gradient(to bottom, var(--accent) 0%, transparent 100%);
    opacity: 0.3;
  }
</style>
