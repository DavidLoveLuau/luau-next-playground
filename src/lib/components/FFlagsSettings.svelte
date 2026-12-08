<script lang="ts">
  import descriptions from '$lib/luau/fflags.json';
  import { fflagCatalog, fflagOverrides, resetFFlags, setFFlag } from '$lib/stores/fflags';
  import { addFile, files } from '$lib/stores/playground';
  import { flagExamples } from '$lib/luau/flagExamples';

  const metadata: Record<string, { source: string }> = descriptions;
  let { russian, onOpenExample }: { russian: boolean; onOpenExample: () => void } = $props();
  let search = $state('');
  let experimentalOnly = $state(false);
  let modifiedOnly = $state(false);

  function openExample(name: string) {
    const example = flagExamples[name];
    const catalog = $fflagCatalog;
    if (!catalog || !example?.flags.every((flag) => Object.hasOwn(catalog, flag))) return;
    for (const flag of example.flags) setFFlag(flag, true, catalog[flag].enabled);

    let filename = `${example.file}.luau`;
    for (let suffix = 2; Object.hasOwn($files, filename); suffix++) {
      filename = `${example.file}-${suffix}.luau`;
    }
    addFile(filename, example.code);
    onOpenExample();
  }

  const sections = [
    { id: 'types', en: 'Syntax & Types', ru: 'Синтаксис и типы' },
    { id: 'compiler', en: 'Compiler', ru: 'Компилятор' },
    { id: 'runtime', en: 'Runtime', ru: 'Среда выполнения' },
    { id: 'tooling', en: 'Tooling', ru: 'Инструменты' },
  ];

  function sectionFor(name: string, source: string) {
    if (/Autocomplete|Dump|TimeTrac|LogCFG|LogSolver|LogBindings|LogTypeFamilies/.test(name) ||
        /^(CLI|Config|Common)\//.test(source)) return 'tooling';
    if (/^(Compiler|CodeGen|Bytecode|Inliner)\//.test(source)) return 'compiler';
    if (/^(VM|Require)\//.test(source)) return 'runtime';
    return 'types';
  }

  const entries = $derived(Object.entries($fflagCatalog ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([name, flag]) => ({
    name,
    flag,
    section: sectionFor(name, metadata[name]?.source ?? ''),
    experimental: flag.experimental,
  })));
  const changedNames = $derived(new Set(entries
    .filter(({ name, flag }) => ($fflagOverrides[name] ?? flag.enabled) !== flag.enabled)
    .map(({ name }) => name)));
  const matches = $derived(entries.filter(({ name, experimental }) =>
    name.toLowerCase().includes(search.trim().toLowerCase()) &&
    (!experimentalOnly || experimental) &&
    (!modifiedOnly || changedNames.has(name))
  ));

  const explanations: Record<string, [string, string]> = {
    DebugLuauUserDefinedClasses: [
      'Enables experimental class declarations, such as class Point … end. Also enable DebugLuauUserDefinedClassesRuntime to run class code.',
      'Включает экспериментальные объявления классов (class Point … end). Для запуска кода с классами также включите DebugLuauUserDefinedClassesRuntime.',
    ],
    DebugLuauUserDefinedClassesRuntime: [
      'Enables class instances at runtime, including field access and method calls. Also enable DebugLuauUserDefinedClasses for class syntax.',
      'Включает работу экземпляров классов, включая чтение полей и вызов методов. Для синтаксиса классов также включите DebugLuauUserDefinedClasses.',
    ],
    LuauNamedTypePacks: [
      'Lets you label positions in an explicit type pack, as in Callback<(name: string, count: number)>.',
      'Позволяет подписывать позиции в явном пакете типов, например Callback<(name: string, count: number)>.',
    ],
    LuauExplicitGenericConstraints: [
      'Allows bounds on generic parameters in functions and type aliases. For example, <T: string> accepts only string subtypes for T.',
      'Добавляет ограничения параметров типов в функциях и псевдонимах типов. Например, <T: string> допускает для T только подтипы string.',
    ],
    LuauFunctionGenericDefaults: [
      'Lets a generic function declare a fallback such as <T = string> when T is neither supplied nor inferred.',
      'Позволяет задать тип по умолчанию для параметра функции. Например, <T = string> подставляет string, если T не передан явно и не выведен.',
    ],
    LuauInferPartialExplicitCallGenerics: [
      'Infers omitted constrained type arguments when a call supplies only some of its type arguments.',
      'Выводит пропущенные параметры типов с ограничениями, если при вызове часть аргументов типов указана явно.',
    ],
    LuauExportValueSyntax: [
      'Lets a script export a table of named values with declarations such as export local x = 5.',
      'Позволяет возвращать таблицу именованных значений через объявления вида export local x = 5.',
    ],
    LuauExperimentalIfLocalSyntax: [
      'Allows if local x = value then to bind x in the branch that runs when value is truthy.',
      'Разрешает if local x = value then. Переменная x доступна в ветке, которая выполняется для истинного значения.',
    ],
    LuauExperimentalWhileLocalSyntax: [
      'Allows while local x = nextValue() do to bind a fresh value each iteration and stop on nil or false.',
      'Разрешает while local x = nextValue() do. На каждой итерации x получает новое значение, а nil или false завершает цикл.',
    ],
  };

</script>

<div class="space-y-2 mb-4">
  <input
    type="search"
    bind:value={search}
    aria-label={russian ? 'Поиск флагов' : 'Search flags'}
    placeholder={russian ? 'Поиск флагов…' : 'Search flags…'}
    class="w-full px-2 py-1.5 rounded-md border border-(--border-color) bg-(--bg-tertiary) text-xs"
  />
  <div class="flex flex-wrap items-center justify-between gap-2">
    <label class="flex items-center gap-2 text-xs text-(--text-secondary) cursor-pointer">
      <input type="checkbox" bind:checked={experimentalOnly} class="size-4 rounded accent-(--accent)" />
      {russian ? 'Только экспериментальные' : 'Experimental only'}
    </label>
    <button
      type="button"
      class="ml-auto rounded-md border border-(--border-color) px-2 py-1 text-xs text-(--text-secondary) enabled:hover:bg-(--bg-tertiary) disabled:opacity-50"
      disabled={Object.keys($fflagOverrides).length === 0}
      onclick={resetFFlags}
    >{russian ? 'Сбросить флаги' : 'Reset to defaults'}</button>
  </div>
  <label class="flex items-center gap-2 text-xs text-(--text-secondary) cursor-pointer">
    <input type="checkbox" bind:checked={modifiedOnly} class="size-4 rounded accent-(--accent)" />
    {russian ? 'Только изменённые' : 'Modified only'}
  </label>
</div>
{#if !$fflagCatalog}
  <p class="text-xs text-(--text-muted)" role="status">{russian ? 'Загрузка флагов…' : 'Loading flags…'}</p>
{:else if matches.length === 0}
  <p class="text-xs text-(--text-muted)" role="status">{russian ? 'Флаги не найдены.' : 'No matching flags.'}</p>
{/if}
{#each sections as section (section.id)}
  {@const group = matches.filter((entry) => entry.section === section.id)}
  {#if group.length}
    <section class="mb-3 border-t border-(--border-color) pt-3" aria-labelledby={`fflags-${section.id}`}>
      <h4 id={`fflags-${section.id}`} class="mb-2 text-xs font-semibold uppercase tracking-wide text-(--text-secondary)">
        {russian ? section.ru : section.en}
      </h4>
      <ul class="space-y-1">
          {#each group as { name, flag, experimental } (name)}
            <li class="flag-row relative flex items-center justify-between gap-2">
              <label class="flex min-w-0 items-center gap-2 text-xs text-(--text-secondary) cursor-pointer">
                <input
                  type="checkbox"
                  checked={$fflagOverrides[name] ?? flag.enabled}
                  onchange={(event) => setFFlag(name, event.currentTarget.checked, flag.enabled)}
                  class="size-4 shrink-0 rounded border-(--border-color) bg-(--bg-tertiary) accent-(--accent)"
                />
                <span class="wrap-anywhere">
                  {name}
                  {#if experimental}
                    <span class="ml-1 inline-block rounded bg-(--bg-tertiary) px-1 text-[10px] text-(--text-muted)">
                      {russian ? 'Эксп.' : 'Experimental'}
                    </span>
                  {/if}
                </span>
              </label>
              {#if flagExamples[name]?.flags.every((flag) => Object.hasOwn($fflagCatalog ?? {}, flag))}
                <button
                  type="button"
                  class="ml-auto shrink-0 rounded border border-(--border-color) px-1 text-[10px] text-(--text-secondary) hover:bg-(--bg-tertiary)"
                  aria-label={russian ? `Открыть пример для ${name}` : `Open example for ${name}`}
                  onclick={() => openExample(name)}
                >{russian ? 'Пример' : 'Example'}</button>
              {/if}
              {#if explanations[name]}
                <button
                  type="button"
                  class="info size-5 shrink-0 grid place-items-center rounded-full border border-(--border-color) text-xs text-(--text-secondary)"
                  aria-label={russian ? `О флаге ${name}` : `About ${name}`}
                  aria-describedby={`about-${name}`}
                >i</button>
                <span class="tip" role="tooltip" id={`about-${name}`}>
                  {explanations[name][russian ? 1 : 0]}
                </span>
              {/if}
            </li>
          {/each}
      </ul>
    </section>
  {/if}
{/each}

<style>
  .tip {
    display: none;
    position: absolute;
    inset: auto 0 100% 1.5rem;
    z-index: 1;
    padding: 0.5rem;
    border: 1px solid var(--border-color);
    border-radius: 0.375rem;
    background: var(--bg-tertiary);
    color: var(--text-primary);
    font-size: 0.75rem;
  }

  .info:hover + .tip,
  .info:focus + .tip {
    display: block;
  }

  .flag-row:nth-child(-n+2) .tip {
    inset-block: 100% auto;
  }
</style>
