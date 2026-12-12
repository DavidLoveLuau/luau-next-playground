import assert from 'node:assert/strict';

export async function testFileTree(page, url) {
  await page.goto(url);
  const editor = page.locator('.cm-content').first();
  const tree = page.getByLabel('Project files');
  const toggle = page.locator('#files-toggle');
  const output = page.getByRole('region', { name: 'Results' });
  const tab = path => page.getByRole('button', { name: 'Switch to ' + path, exact: true });
  const width = async () => (await page.locator('.cm-editor').first().boundingBox()).width;
  async function edit(source) {
    await editor.focus();
    await editor.press('Control+a');
    await page.keyboard.insertText(source);
  }
  async function create(path, source) {
    await page.getByLabel('Add new file').click();
    const input = page.getByPlaceholder('filename');
    await input.fill(path);
    await input.press('Enter');
    await edit(source);
  }
  await editor.waitFor();
  await edit('local data = require("./Services/Data")\nprint(data.value)');
  await create('Shared/Score', 'return { value = "nested result" }');
  await create('Services/Data', '--!strict\nlocal score = require("../Shared/Score")\nreturn score');
  await page.getByTitle('Check code for errors').click();
  await output.getByText('✓ No type errors found', { exact: true }).waitFor();
  await tab('main.luau').click();
  await tab('Shared/Score.luau').getByLabel('Close tab').click();
  await page.getByRole('button', { name: 'Run code', exact: true }).click();
  await output.getByText('nested result', { exact: true }).waitFor()
    .catch(async error => { throw new Error(await output.innerText(), { cause: error }); });
  await page.reload();
  await editor.waitFor();
  assert.equal(await tab('Shared/Score.luau').count(), 0);
  await page.getByTitle('Toggle bytecode view').click();
  const before = await width();
  await toggle.click();
  assert.equal(await width(), before);
  await tree.getByTitle('Pin Files').click();
  const pinned = await width();
  assert(pinned < before);
  await tree.getByTitle('Shared/Score.luau', { exact: true }).click();
  await tab('Shared/Score.luau').waitFor();
  await page.getByLabel('Resize Files').press('ArrowRight');
  assert.equal(await width(), pinned - 24);
  await tree.getByTitle('Unpin Files').click();
  await tree.getByTitle('main.luau', { exact: true }).click();
  await tree.waitFor({ state: 'hidden' });
  assert.equal(await width(), before);
  await page.setViewportSize({ width: 390, height: 844 });
  await toggle.click();
  await tree.waitFor();
  assert.equal(await tree.getByTitle('Pin Files').count(), 0);
  await page.keyboard.press('Escape');
  await tree.waitFor({ state: 'hidden' });
  await create('Services/Score', 'return 1');
  await tab('Services/Score.luau').getByText('Services/').waitFor();
  await tab('Shared/Score.luau').getByText('Shared/').waitFor();
  await toggle.press('ArrowDown');
  await tree.getByTitle('Services/Score.luau', { exact: true }).click();
  await tree.waitFor({ state: 'hidden' });
  assert((await tab('Services/Score.luau').boundingBox()).x < 390);
  console.log('PASS: nested modules, closed tabs, restored files, dropdown, resize and mobile');
}
