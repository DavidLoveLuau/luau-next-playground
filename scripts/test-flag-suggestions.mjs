import assert from 'node:assert/strict';

export async function testFlagSuggestions(page, url) {
  const key = 'luau-next-design-fflags';
  const saved = await page.evaluate(key => localStorage.getItem(key), key);
  try {
    await page.evaluate(key => localStorage.removeItem(key), key);
    await page.goto(url + '?suggestions');
    const editor = page.locator('.cm-content');
    const readFlags = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '{}'), key);
    async function apply(code, expected) {
      await editor.press('Control+a');
      await page.keyboard.insertText(code);
      const error = page.locator('.cm-lintRange-error').first();
      await error.hover();
      const tooltip = page.locator('.cm-tooltip-lint');
      const action = tooltip.getByText('Enable required flags', { exact: true });
      await action.waitFor();
      for (const name of expected) assert.ok((await tooltip.innerText()).includes(name));
      await action.click();
      await page.mouse.move(1, 1);
      await error.waitFor({ state: 'hidden' });
      const flags = await readFlags();
      for (const name of expected) assert.equal(flags[name], true);
    }
    await apply('class Player\nend', ['DebugLuauUserDefinedClasses', 'DebugLuauUserDefinedClassesRuntime']);
    await apply('type Callback<T...> = (T...) -> ()\nlocal x: Callback<(name: string, value: number)>', ['LuauNamedTypePacks']);
    assert.equal((await readFlags()).DebugLuauUserDefinedClasses, true);
    console.log('PASS: diagnostic actions enable required FFlags and refresh the editor');
  } finally {
    await page.evaluate(([key, saved]) => {
      if (saved === null) localStorage.removeItem(key);
      else localStorage.setItem(key, saved);
    }, [key, saved]);
  }
}
