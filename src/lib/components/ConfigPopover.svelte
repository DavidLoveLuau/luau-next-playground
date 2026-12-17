<script lang="ts">
  import { pathStyle } from "../stores/playground";
  import { 
    settings, 
    setMode, 
    setSolver, 
    enableLint,
    disableLint,
    setOptimizationLevel,
    setDebugLevel,
    setCompilerRemarks,
    setOutputFormat,
    keybindings,
    setKeybindings,
    type LuauMode, 
    type SolverMode,
    type OptimizationLevel,
    type DebugLevel,
    type OutputFormat,
    type KeybindingMode
  } from '$lib/stores/settings';
  import { files } from '$lib/stores/playground';
  import { LUAURC, readConfig } from '$lib/luau/luaurc';
  import { getAllLints } from "$lib/luau/wasm";
  import Button from '$lib/components/Button.svelte';
  import { Icon } from '$lib/icons';
  import EditorSettings from './EditorSettings.svelte';
  import FFlagsSettings from './FFlagsSettings.svelte';
  import { onMount } from 'svelte';

  const project = $derived(readConfig($files[LUAURC], Object.keys($files)));
  let tab = $state<'settings' | 'fflags' | 'editor'>('settings');
  let language = $state<'en' | 'ru'>('en');
  const russian = $derived(language === 'ru');

  onMount(() => {
    try { if (localStorage.getItem('luau-next-design-language') === 'ru') chooseLanguage('ru'); }
    catch { /* Use English if storage is unavailable. */ }
  });

  function chooseLanguage(value: 'en' | 'ru') {
    language = value;
    document.documentElement.lang = value;
    try { localStorage.setItem('luau-next-design-language', value); }
    catch { /* Keep the current selection in memory. */ }
  }

  const modeOptions: { value: LuauMode; label: string; description: string }[] = [
    { value: 'strict', label: 'Strict', description: 'Full type checking' },
    { value: 'nonstrict', label: 'Nonstrict', description: 'Relaxed type checking' },
    { value: 'nocheck', label: 'No Check', description: 'Disable type checking' },
  ];

  const solverOptions: { value: SolverMode; label: string }[] = [
    { value: 'new', label: 'New' },
    { value: 'old', label: 'Old' },
  ];

  const optimizationOptions: { value: OptimizationLevel; label: string; description: string }[] = [
    { value: 0, label: 'O0', description: 'No optimization' },
    { value: 1, label: 'O1', description: 'Baseline (debuggable)' },
    { value: 2, label: 'O2', description: 'Full (includes inlining)' },
  ];

  const debugOptions: { value: DebugLevel; label: string; description: string }[] = [
    { value: 0, label: 'None', description: 'No debug info' },
    { value: 1, label: 'Lines', description: 'Line info & names' },
    { value: 2, label: 'Full', description: 'Full debug info' },
  ];

  const outputFormat: { value: OutputFormat; label: string; description: string }[] = [
    { value: 0, label: 'VM', description: 'VM bytecode' },
    { value: 1, label: 'IR', description: 'IR bytecode' },
    { value: 2, label: 'x64', description: 'x64 native code' },
    { value: 3, label: 'arm64', description: 'arm64 native code' },
  ];

  const keybindingOptions: { value: KeybindingMode; label: string }[] = [
    { value: 'default', label: 'Default' },
    { value: 'vim', label: 'Vim' },
  ];

  async function handleModeChange(mode: LuauMode) {
    setMode(mode);
    const { refreshDiagnostics } = await import('$lib/editor/setup');
    setTimeout(() => refreshDiagnostics(), 50);
  }

  async function handleSolverChange(solver: SolverMode) {
    setSolver(solver);
    const { refreshDiagnostics } = await import('$lib/editor/setup');
    setTimeout(() => refreshDiagnostics(), 50);
  }

  async function handleSetLintEnabled(lintCode: number | 'all', setEnabled: boolean) {
    if (setEnabled) await enableLint(lintCode);
    else await disableLint(lintCode);

    const { refreshDiagnostics } = await import('$lib/editor/setup');
    setTimeout(() => refreshDiagnostics(), 50);
  }

  let popoverEl: HTMLElement;

  export function openFlags() {
    tab = 'fflags';
    popoverEl.showPopover();
  }
</script>

<Button 
  size="sm" 
  variant="ghost" 
  class="config-trigger w-8 sm:w-9 px-0" 
  title={russian ? 'Настройки' : 'Settings'}
  popovertarget="config-popover"
>
  <Icon name="gear" size={16} />
</Button>

<div
  bind:this={popoverEl}
  popover="auto"
  id="config-popover"
  class="config-popover m-0 w-80 max-h-[80vh] overflow-y-auto rounded-lg border border-(--border-color) bg-(--bg-secondary) p-4 shadow-xl"
>
  <div class="space-y-4">
    <nav class="flex gap-1 border-b border-(--border-color)" aria-label={russian ? 'Разделы настроек' : 'Settings sections'}>
      {#each (['settings', 'editor', 'fflags'] as const) as section}
        <button
          type="button"
          class="settings-tab px-2 py-1.5 text-xs text-(--text-secondary)"
          aria-pressed={tab === section}
          onclick={() => tab = section}
        >{section === 'fflags' ? 'FFlags' : section === 'editor' ? (russian ? 'Редактор' : 'Editor') : russian ? 'Настройки' : 'Settings'}</button>
      {/each}
    </nav>
    <div hidden={tab !== 'fflags'}>
      <FFlagsSettings {russian} onOpenExample={() => popoverEl.hidePopover()} />
    </div>
    {#if tab === 'editor'}<EditorSettings {russian} />{/if}
    {#if tab === 'settings'}
    <div>
      <h3 class="text-sm font-semibold text-(--text-primary) mb-1">{russian ? 'Настройки' : 'Settings'}</h3>
      <p class="text-xs text-(--text-muted)">{russian ? 'Редактор, проверка типов, линтер и компилятор' : 'Configure editor, type checking, lints, and compiler'}</p>
    </div>

    <fieldset class="space-y-2">
      <legend class="text-xs font-semibold text-(--text-secondary) uppercase tracking-wide">Language</legend>
      <div class="grid grid-cols-2 gap-1">
        {#each (['ru', 'en'] as const) as option}
          {@const label = option === 'ru' ? 'Русский' : 'English'}
          <label
            class="flex cursor-pointer items-center justify-between gap-2 rounded-md border px-2 py-1.5
              {language === option ? 'border-(--accent) bg-(--bg-tertiary)' : 'border-transparent hover:bg-(--bg-tertiary)'}"
            title={label}
          >
            <span class="country-flag {option}" aria-hidden="true"></span>
            <input
              type="checkbox"
              aria-label={label}
              checked={language === option}
              onchange={(event) => {
                chooseLanguage(option);
                event.currentTarget.checked = true;
              }}
              class="size-4 cursor-pointer rounded accent-(--accent)"
            />
          </label>
        {/each}
      </div>
    </fieldset>

    <!-- Type Checking Section -->
    <div class="space-y-3">
      <span class="text-xs font-semibold text-(--text-secondary) uppercase tracking-wide">{russian ? 'Проверка типов' : 'Type Checking'}</span>
      
      {#if project.mode}
        <p class="text-xs text-(--text-muted)">{russian ? 'Для файлов без директивы действует режим из .luaurc' : 'Files without a directive use the mode from .luaurc'} ({project.mode})</p>
      {/if}
      <!-- Mode Selection -->
      <div class="space-y-1.5">
        <span class="text-xs text-(--text-muted)">{russian ? 'Режим' : 'Mode'}</span>
        <div class="flex gap-1">
          {#each modeOptions as option}
            {@const isSelected = $settings.mode === option.value}
            <button
              type="button"
              class="flex-1 px-2 py-1.5 text-xs rounded-md transition-colors border
                {isSelected 
                  ? 'bg-(--bg-tertiary) border-(--accent) text-(--text-primary)' 
                  : 'hover:bg-(--bg-tertiary) border-transparent text-(--text-secondary)'}"
              title={option.description}
              onclick={() => handleModeChange(option.value)}
            >
              {option.label}
            </button>
          {/each}
        </div>
      </div>

      <!-- Solver Selection -->
      <div class="space-y-1.5">
        <span class="text-xs text-(--text-muted)">{russian ? 'Решатель' : 'Solver'}</span>
        <div class="flex gap-1">
          {#each solverOptions as option}
            {@const isSelected = $settings.solver === option.value}
            <button
              type="button"
              class="flex-1 px-2 py-1.5 text-xs rounded-md transition-colors border
                {isSelected 
                  ? 'bg-(--bg-tertiary) border-(--accent) text-(--text-primary)' 
                  : 'hover:bg-(--bg-tertiary) border-transparent text-(--text-secondary)'}"
              title="{option.label} type solver"
              onclick={() => handleSolverChange(option.value)}
            >
              {option.label}
            </button>
          {/each}
        </div>
      </div>
    </div>

    <div class="border-t border-(--border-color)"></div>

    <!-- Compiler Section -->
    <div class="space-y-3">
      <span class="text-xs font-semibold text-(--text-secondary) uppercase tracking-wide">{russian ? 'Компилятор' : 'Compiler'}</span>
      
      <!-- Optimization Level -->
      <div class="space-y-1.5">
        <span class="text-xs text-(--text-muted)">{russian ? 'Оптимизация' : 'Optimization'}</span>
        <div class="flex gap-1">
          {#each optimizationOptions as option}
            {@const isSelected = $settings.optimizationLevel === option.value}
            <button
              type="button"
              class="flex-1 px-2 py-1.5 text-xs rounded-md transition-colors border
                {isSelected 
                  ? 'bg-(--bg-tertiary) border-(--accent) text-(--text-primary)' 
                  : 'hover:bg-(--bg-tertiary) border-transparent text-(--text-secondary)'}"
              title={option.description}
              onclick={() => setOptimizationLevel(option.value)}
            >
              {option.label}
            </button>
          {/each}
        </div>
      </div>

      <!-- Debug Level -->
      <div class="space-y-1.5">
        <span class="text-xs text-(--text-muted)">{russian ? 'Отладочная информация' : 'Debug Info'}</span>
        <div class="flex gap-1">
          {#each debugOptions as option}
            {@const isSelected = $settings.debugLevel === option.value}
            <button
              type="button"
              class="flex-1 px-2 py-1.5 text-xs rounded-md transition-colors border
                {isSelected 
                  ? 'bg-(--bg-tertiary) border-(--accent) text-(--text-primary)' 
                  : 'hover:bg-(--bg-tertiary) border-transparent text-(--text-secondary)'}"
              title={option.description}
              onclick={() => setDebugLevel(option.value)}
            >
              {option.label}
            </button>
          {/each}
        </div>
      </div>

      <!-- Output Format -->
      <div class="space-y-1.5">
        <span class="text-xs text-(--text-muted)">{russian ? 'Формат вывода' : 'Output Format'}</span>
        <div class="flex gap-1">
          {#each outputFormat as option}
            {@const isSelected = $settings.outputFormat === option.value}
            <button
              type="button"
              class="flex-1 px-2 py-1.5 text-xs rounded-md transition-colors border
                {isSelected 
                  ? 'bg-(--bg-tertiary) border-(--accent) text-(--text-primary)' 
                  : 'hover:bg-(--bg-tertiary) border-transparent text-(--text-secondary)'}"
              title={option.description}
              onclick={() => setOutputFormat(option.value)}
            >
              {option.label}
            </button>
          {/each}
        </div>
      </div>

      <!-- Compiler Remarks -->
      <label class="flex items-center gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={$settings.compilerRemarks}
          onchange={(e) => setCompilerRemarks(e.currentTarget.checked)}
          class="w-4 h-4 rounded border-(--border-color) bg-(--bg-tertiary) accent-(--accent)"
        />
        <span class="text-xs text-(--text-secondary)">{russian ? 'Показывать заметки компилятора' : 'Show compiler remarks'}</span>
      </label>
    </div>

    <div class="border-t border-(--border-color)"></div>

    <!-- Lints Section -->
    <div class="space-y-3">
      <span class="text-xs font-semibold text-(--text-secondary) uppercase tracking-wide">{russian ? 'Линтер' : 'Lints'}</span>

      {#if project.lint.size}
        <p class="text-xs text-(--text-muted)">{russian ? 'Правила из .luaurc имеют приоритет над настройками ниже.' : 'Rules in .luaurc override the defaults below.'}</p>
      {/if}
      <!-- Enabled Lints -->
      <div class="space-y-1.5">
        <span class="text-xs text-(--text-muted)">{russian ? 'Включённые правила' : 'Enabled Lints'}</span>

        <div class="flex flex-col p-2 bg-(--bg-tertiary) max-h-[30vh] border-(--border-color) border rounded-md space-y-1">
          {#await getAllLints}
            <p class="text-xs text-(--text-secondary)">{russian ? 'Загрузка правил…' : 'Loading lint options...'}</p>
          {:then allLints} {#if allLints.length > 0}
            {@const currentLints = $settings.lints}

            <label class="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={currentLints === 'all' || currentLints.length === allLints.length}
                onchange={(e) => handleSetLintEnabled('all', e.currentTarget.checked)}
                class="w-4 h-4 rounded border-(--border-color) bg-(--bg-tertiary) accent-(--accent)"
              />
              <span class="text-xs text-(--text-secondary)">{russian ? 'Все правила включены' : 'All lints enabled'}</span>
            </label>

            <div class="border-t border-(--border-color)"></div>

            <div class="overflow-y-auto space-y-1">
              {#each allLints as option (option.code)}
                <label class="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={currentLints === 'all' || currentLints.includes(option.code)}
                    onchange={(e) => handleSetLintEnabled(option.code, e.currentTarget.checked)}
                    class="w-4 h-4 rounded border-(--border-color) bg-(--bg-tertiary) accent-(--accent)"
                  />
                  <span class="text-xs text-(--text-secondary)">
                    {option.name} (<a class="text-link" target="_blank" rel="noopener noreferrer" href={`https://luau.org/lint/#${option.name.toLowerCase()}-${option.code}`}>{option.code}</a>)
                  </span>
                </label>
              {/each}
            </div>
          {:else}
            <p class="text-xs text-(--text-secondary)">{russian ? 'Нет доступных правил.' : 'No available lint options were found.'}</p>
          {/if} {:catch error}
            <p class="text-xs text-red-500">{russian ? 'Не удалось загрузить правила Luau.' : 'Failed to fetch Luau lint options!'}</p>
            <p class="text-xs text-(--text-secondary)">{error}</p>
          {/await}
        </div>
      </div>
    </div>

    <div class="border-t border-(--border-color)"></div>

    <!-- Editor Section -->
    <div class="space-y-3">
      <span class="text-xs font-semibold text-(--text-secondary) uppercase tracking-wide">{russian ? 'Редактор' : 'Editor'}</span>

      <label class="block text-xs text-(--text-muted)">
        {russian ? 'Пути require' : 'Require paths'}
        <select aria-label="Require paths" class="block w-full mt-1 px-2 py-1.5 rounded-md border border-(--border-color) bg-(--bg-tertiary) text-(--text-primary)" bind:value={$pathStyle}>
          <option value="alias">{russian ? 'Ближайший алиас' : 'Most specific alias'}</option>
          <option value="relative">{russian ? 'От скрипта' : 'Relative to script'}</option>
        </select>
      </label>
      <!-- Keybindings -->
      <div class="space-y-1.5">
        <label for="keybindings-select" class="text-xs text-(--text-muted)">{russian ? 'Клавиши' : 'Keybindings'}</label>
        <select
          id="keybindings-select"
          value={$keybindings}
          onchange={(e) => setKeybindings(e.currentTarget.value as KeybindingMode)}
          class="w-full px-2 py-1.5 text-xs rounded-md border border-(--border-color) bg-(--bg-tertiary) text-(--text-primary) focus:outline-none focus:border-(--accent) cursor-pointer"
        >
          {#each keybindingOptions as option}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </div>
    </div>
    {/if}
  </div>
</div>

<style>
  .settings-tab[aria-pressed='true'] {
    box-shadow: inset 0 -2px var(--accent);
    color: var(--text-primary);
  }

  .country-flag {
    position: relative;
    width: 27px;
    height: 18px;
    border-radius: 2px;
    box-shadow: 0 0 0 1px var(--border-color);
  }

  .country-flag.ru {
    background: linear-gradient(#fff 33.33%, #1846a5 33.33% 66.66%, #d22630 66.66%);
  }

  .country-flag.en {
    width: 34px;
    background: repeating-linear-gradient(to bottom, #b22234 0 calc(100% / 13), #fff calc(100% / 13) calc(200% / 13));
  }

  .country-flag.en::before {
    content: '';
    position: absolute;
    inset: 0 auto auto 0;
    width: 40%;
    height: calc(700% / 13);
    border-top-left-radius: inherit;
    background:
      radial-gradient(circle, #fff 18%, transparent 28%) 0 0 / 2.3px 2px,
      radial-gradient(circle, #fff 18%, transparent 28%) 1.15px 1px / 2.3px 2px,
      #3c3b6e;
  }

  :global(.config-trigger) {
    anchor-name: --config-trigger;
  }

  .text-link {
    color: var(--color-accent-500);
    text-decoration: underline;
  }

  .config-popover {
    position-anchor: --config-trigger;
    position-area: bottom span-left;
    position-try-fallbacks: flip-block;
    margin-top: 8px;
  }

  .config-popover::backdrop {
    background: transparent;
  }
</style>
