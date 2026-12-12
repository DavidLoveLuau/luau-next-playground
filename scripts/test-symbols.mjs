import assert from 'node:assert/strict';

export async function testSymbols(page, url) {
  await page.goto(url + '?symbols');
  const editor = page.locator('.cm-content');
  const tab = name => page.getByLabel('Switch to ' + name + '.luau');
  async function edit(code) {
    await editor.press('Control+a');
    await page.keyboard.insertText(code);
    await editor.press('Escape');
  }
  async function rename(name) {
    await editor.press('F2');
    const field = page.locator('input[name=symbol]');
    await field.fill(name);
    await field.press('Enter');
  }
  await page.getByLabel('Add new file').click();
  await page.getByPlaceholder('filename').fill('lib');
  await page.getByPlaceholder('filename').press('Enter');
  await edit('local M = {}\nexport type Value = number\nfunction M.twice(n: Value) return 2*n end\nreturn M');
  await tab('main').click();
  await edit('local lib = require("./lib")\nlocal x: lib.Value = lib.twice(2)');
  await editor.press('End');
  for (let i = 0; i < 4; i++) await editor.press('ArrowLeft');
  await editor.press('F12');
  await page.getByText('Ln 3, Col 12', { exact: true }).waitFor();
  await rename('double');
  await editor.getByText('double', { exact: true }).first().waitFor();
  await tab('main').click();
  assert.match(await editor.innerText(), /lib\.double/);
  await editor.getByText('Value', { exact: true }).first().click({ modifiers: ['Control'] });
  await page.getByText('Ln 2, Col 13', { exact: true }).waitFor();
  await rename('Amount');
  await editor.getByText('Amount', { exact: true }).first().waitFor();
  await tab('main').click();
  assert.match(await editor.innerText(), /lib\.Amount/);
  await edit('local x = 1\ndo local x = 2 print(x) end\nprint("я", x) -- x');
  await editor.press('End');
  for (let i = 0; i < 6; i++) await editor.press('ArrowLeft');
  await rename('outer');
  await editor.getByText('outer', { exact: true }).first().waitFor();
  assert.equal(await editor.innerText(), 'local outer = 1\ndo local x = 2 print(x) end\nprint("я", outer) -- x');
  await edit('local a = 1\nlocal b = 2\nprint(a, b)');
  await editor.press('End');
  for (let i = 0; i < 4; i++) await editor.press('ArrowLeft');
  await rename('b');
  await page.getByText('Rename would change other bindings', { exact: false }).first().waitFor();
  await page.locator('.cm-dialog button').first().click();
  assert.match(await editor.innerText(), /print\(a, b\)/);
  await editor.press('Control+Shift+f');
  const search = page.getByRole('textbox', { name: 'Search all files' });
  await search.fill('M.double');
  await search.press('Enter');
  await page.getByText('Ln 3, Col 10', { exact: true }).waitFor();
  console.log('PASS: F12, Ctrl-click, module and type rename, shadowing and UTF-8');
}
