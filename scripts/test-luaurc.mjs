import assert from 'node:assert/strict';

export async function testLuaurc(page, url) {
  await page.addInitScript(() => localStorage.setItem('requireStyle','alias'));
  await page.goto(url);
  const editor = page.locator('.cm-content').first();
  const output = page.getByRole('region', { name: 'Results' });
  const button = name => page.getByRole('button', { name, exact: true });
  const main = button('Switch to main.luau');
  async function edit(source) {
    await editor.focus();
    await editor.press('Control+a');
    await page.keyboard.insertText(source);
  }
  async function check(expected) {
    await button('Check code for errors').click();
    await output.getByText(expected).first().waitFor()
      .catch(async error => { throw Error(await output.innerText(), { cause: error }); });
  }
  async function complete(prefix, expected) {
    await edit(prefix);
    await editor.press('Control+Space');
    await page.locator('.cm-tooltip-autocomplete').getByText(expected, { exact: true }).first().click();
    assert.ok((await editor.innerText()).includes(expected));
  }
  await editor.waitFor();
  await button('Add new file').click();
  await page.getByPlaceholder('filename').fill('src/lib/helper');
  await page.getByPlaceholder('filename').press('Enter');
  await edit('return { value = 42 }');
  await button('Add new file').click();
  assert.equal(await page.getByTitle('Create .luaurc').count(), 0);
  await page.getByPlaceholder('filename').fill('.luaurc');
  await page.getByPlaceholder('filename').press('Enter');
  await button('Switch to .luaurc').waitFor();
  assert.equal((await editor.innerText()).trim(), '{}');
  await complete('{"lang', 'languageMode');
  await complete('{"languageMode":"non', 'nonstrict');
  await complete('{"aliases":{"lib":"./src/l', './src/lib');
  await complete('{"lint":{"LocalUnu', 'LocalUnused');
  await edit('{"languageMode":"invalid"}');
  await check(/Expected strict/);
  await edit('{"languageMode":"nonstrict","aliases":{"root":"./","lib":"./src/lib"},"lint":{"*":false}}');
  await main.click();
  await complete('local m = require("@lib/h', '@lib/helper');
  await edit('--!strict\nlocal m = require("@lib/helper")\nassert(m == require("@root/src/lib/helper"))\nprint(m.value)');
  await button('Run code').click();
  await output.getByText('42', { exact: true }).waitFor();
  await check(/No type errors/);
  await edit('return require("@lib/helper")');
  await editor.press('ArrowLeft');
  await editor.press('ArrowLeft');
  await editor.press('F12');
  await editor.getByText(/value = 42/).first().waitFor();
  await main.click();
  await edit('local unused = 42');
  await check(/No type errors/);
  await button('Switch to .luaurc').click();
  await edit('{"languageMode":"nonstrict","lint":{"*":false,"LocalUnused":true}}');
  await main.click();
  await check(/unused/i);
  await edit('--!nolint LocalUnused\nlocal unused = 42');
  await check(/No type errors/);
  const missing = 'print(require("./missing"))';
  await edit(missing);
  await check(/No type errors/);
  await edit('--!strict\n' + missing);
  await check(/Unknown require/);
  await edit(missing);
  await check(/No type errors/);
  await page.locator('#files-toggle').click();
  await page.getByTitle('.luaurc', { exact: true }).first().hover();
  page.once('dialog', dialog => dialog.accept());
  await button('Delete .luaurc').click();
  await page.keyboard.press('Escape');
  await check(/Unknown require/);
  console.log('PASS: .luaurc completion, aliases, navigation, directive precedence and removal');
}
