import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } });
const browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL ?? 'msedge'});
try {
  const page = await browser.newPage({viewport: {width: 1100, height: 720}});
  page.setDefaultTimeout(4000);
  page.on('pageerror', console.error);
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port);
  const editor = page.locator('.cm-content');
  await editor.press('Control+a');
  await page.keyboard.insertText([
    'private function _read_next(self): RawToken',
    '    const function make_token<Kind, Value>(',
    '        kind: Kind, value: Value',
    '    )',
    '        local text = "end" -- end',
    '        --[=[ end function ]=]',
    ...Array(35).fill('        print(kind)'),
    '',
    '    end',
    ...Array(35).fill('    print(1)'),
    'end',
  ].join('\n'));
  await editor.press('Control+Home');
  await editor.press('ArrowDown');
  const active = page.locator('.cm-scopeKeyword');
  await active.first().waitFor();
  assert.deepEqual(await active.allTextContents(), ['function','end']);
  const guides = page.locator('.cm-indentGuides').first();
  assert.match(await guides.evaluate(e => getComputedStyle(e,'::before').backgroundImage), /gradient/);
  const scroll = y => page.locator('.cm-editor .cm-scroller').first().evaluate((e,y) => e.scrollTop = y,y);
  const pinned = page.locator('.cm-functionHeader');
  await editor.hover();
  await page.mouse.wheel(0, 220);
  await pinned.filter({hasText:'make_token'}).waitFor();
  await scroll(1220);
  await pinned.filter({hasText:'_read_next'}).waitFor();
  await pinned.click();
  await pinned.waitFor({state:'hidden'});
  async function settings() {
    await page.getByTitle('Settings',{exact:true}).click();
    await page.getByRole('button',{name:'Editor',exact:true}).click();
  }
  await settings();
  await page.getByLabel('Active Scope Highlight color').fill('#ff0033');
  for (const name of ['Active Scope Highlight','Indent Guides','Sticky Scroll']) {
    await page.getByRole('checkbox',{name,exact:true}).uncheck();
  }
  assert.equal(await active.count(),0);
  assert.equal(await guides.count(),0);
  assert.equal(await pinned.count(),0);
  await page.reload();
  await settings();
  assert.equal(await page.getByLabel('Active Scope Highlight color').inputValue(),'#ff0033');
  assert.equal(await page.getByLabel('Sticky Scroll').isChecked(),false);
  await page.getByText('Reset editor settings').click();
  await guides.waitFor();
  assert.equal(await pinned.count(),1);
  console.log('PASS: scope guides, nested headers, jump, preferences and reset');
} finally {
  await browser.close();
  await server.close();
}
