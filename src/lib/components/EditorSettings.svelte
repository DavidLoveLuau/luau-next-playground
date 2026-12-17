<script lang="ts">
  import { editorDefaults, editorOptions } from '$lib/stores/editorOptions';
  let { russian }: { russian: boolean } = $props();
  const rows = $derived([
    ['guides', russian ? 'Линии отступов' : 'Indent Guides', 'guideColor'],
    ['active', russian ? 'Активный блок' : 'Active Scope Highlight', 'activeColor'],
    ['sticky', russian ? 'Закреплять заголовок функции' : 'Sticky Scroll', null],
  ] as const);
</script>

<div class="text-sm text-(--text-primary)">
  {#each rows as [key, label, color]}
    <div class="flex items-center gap-2 py-2 border-b border-(--border-color)">
      <label class="flex items-center gap-2 flex-1 cursor-pointer">
        <input type="checkbox" bind:checked={$editorOptions[key]} />
        {label}
      </label>
      {#if color}
        <input type="color" aria-label={russian ? 'Цвет — ' + label : label + ' color'}
          bind:value={$editorOptions[color]} class="w-7 h-6 cursor-pointer" />
      {/if}
    </div>
  {/each}
  <p class="text-xs text-(--text-secondary) mt-3">
    {russian ? 'Нажми на закреплённый заголовок, чтобы перейти к функции.' : 'Click the pinned header to jump to the function.'}
  </p>
  <button class="text-xs mt-4 hover:underline" onclick={() => $editorOptions = { ...editorDefaults }}>
    {russian ? 'Сбросить настройки редактора' : 'Reset editor settings'}
  </button>
</div>
