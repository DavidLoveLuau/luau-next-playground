import { testLuaurc } from './test-luaurc.mjs';
import { testFileTree } from './test-file-tree.mjs';
import { testSymbols } from './test-symbols.mjs';
import { testFlagSuggestions } from './test-flag-suggestions.mjs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const base = '/luau-next-playground/';
const server = await preview({
  configFile: false,
  base,
  preview: { host: '127.0.0.1', port: 0 },
});

try {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    const externalRequests = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.route('**/*', (route) => {
      if (new URL(route.request().url()).hostname === '127.0.0.1') return route.continue();
      externalRequests.push(route.request().url());
      return route.abort();
    });

    const url = 'http://127.0.0.1:' + server.httpServer.address().port + base;
    await page.goto(url);

    const editor = page.locator('.cm-content');
    const run = page.getByRole('button', { name: 'Run code', exact: true });
    const check = page.getByRole('button', { name: 'Check code for errors', exact: true });
    const settings = page.getByTitle('Settings', { exact: true });
    const flag = page.getByRole('checkbox', { name: /LuauNamedTypePacks/ });
    const modified = page.getByRole('checkbox', { name: 'Modified only' });
    const experimental = page.getByRole('checkbox', { name: 'Experimental only' });
    const reset = page.getByRole('button', { name: 'Reset to defaults' });
    const bytecode = page.locator('.bytecode-view');
    const output = page.getByRole('region', { name: 'Results' });
    const storageKey = 'luau-next-design-fflags';

    const tip = page.locator('.cm-luau-hover');
    async function hoverWord(line, word) {
      await page.mouse.move(1, 1);
      await tip.waitFor({ state: 'hidden' });
      const point = await editor.locator('.cm-line').nth(line - 1).evaluate((element, word) => {
        let offset = element.textContent.indexOf(word);
        if (offset < 0) throw Error(element.textContent);
        const nodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        while (nodes.nextNode()) {
          const node = nodes.currentNode;
          if (offset < node.length) {
            const range = document.createRange();
            range.setStart(node, offset);
            range.setEnd(node, offset + 1);
            const rect = range.getBoundingClientRect();
            return { x: rect.x + rect.width * 0.3, y: rect.y + rect.height / 2 };
          }
          offset -= node.length;
        }
      }, word);
      await page.mouse.move(point.x, point.y);
      await tip.waitFor();
      return tip.locator('code').textContent();
    }

    async function edit(source) {
      await editor.focus();
      await editor.press('Control+a');
      await page.keyboard.insertText(source);
    }

    async function openFlags(search = 'LuauNamedTypePacks') {
      await settings.click();
      await page.getByRole('button', { name: 'FFlags', exact: true }).click();
      await page.getByRole('searchbox', { name: 'Search flags' }).fill(search);
    }

    async function verifyFlag(enabled) {
      await run.click();
      await output.getByText(enabled ? 'flag enabled' : /Expected .*parsing function type/).first().waitFor()
        .catch(async (error) => { throw new Error(await output.innerText(), { cause: error }); });
      await check.click();
      await output.getByText(enabled ? '✓ No type errors found' : /SyntaxError: .*parsing function type/).first().waitFor();
      await bytecode.getByText(enabled ? /GETIMPORT/ : 'Compilation Error:').first().waitFor();
    }

    await page.getByLabel('Open FFlags').click();
    await page.getByRole('searchbox', { name: 'Search flags' }).waitFor();
    await page.keyboard.press('Escape');
    await edit([
      'type Pack<T...> = (T...) -> ()',
      'local callback: Pack<(name: string, count: number)> = function(name, count)',
      '    print(name)',
      '    assert(count == 1)',
      'end',
      'callback("flag enabled", 1)',
    ].join('\n'));
    await page.getByTitle('Toggle bytecode view').click();
    await verifyFlag(false);

    const resizeBytecode = page.getByLabel('Resize Bytecode');
    const bytecodePanel = page.locator('.bytecode-panel');
    const inputPanel = page.locator('.input-panel');
    const desktop = page.viewportSize();
    for (const mobile of [false, true]) {
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : desktop);
      const axis = mobile ? 'height' : 'width';
      const size = async locator => (await locator.boundingBox())[axis];
      const initial = await size(bytecodePanel);
      const inputSize = await size(inputPanel);
      const grip = await resizeBytecode.boundingBox();
      const x = grip.x + grip.width / 2;
      const y = grip.y + grip.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + (mobile ? 0 : 50), y + (mobile ? 50 : 0), { steps: 4 });
      await page.mouse.up();
      assert.ok(Math.abs(await size(bytecodePanel) - initial + 50) < 1);
      await resizeBytecode.press(mobile ? 'ArrowUp' : 'ArrowLeft');
      const adjusted = await size(bytecodePanel);
      assert.ok(Math.abs(adjusted - initial + 26) < 1);
      assert.equal(await size(inputPanel), inputSize);
      await page.getByTitle('Close bytecode view').click();
      await page.getByTitle('Toggle bytecode view').click();
      assert.equal(await size(bytecodePanel), adjusted);
      assert.ok(await size(page.locator('.cm-editor')) > 0);
    }
    await page.setViewportSize(desktop);
    console.log('PASS: independent Bytecode drag, keyboard resize and reopening on both axes');

    await openFlags('does-not-exist');
    await page.getByText('No matching flags.').waitFor();
    await page.getByRole('searchbox', { name: 'Search flags' }).fill('LuauNamedTypePacks');
    await flag.waitFor();
    assert.equal(await flag.isChecked(), false);
    await experimental.check();
    await flag.waitFor();
    await modified.check();
    await flag.waitFor({ state: 'hidden' });
    await modified.uncheck();
    await flag.check();
    await modified.check();
    await flag.waitFor();
    assert.deepEqual(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), storageKey), {
      LuauNamedTypePacks: true,
    });
    await page.keyboard.press('Escape');
    await verifyFlag(true);

    // Check legacy storage at startup, before opening the flag panel.
    await page.reload();
    await verifyFlag(true);
    await openFlags();
    assert.equal(await flag.isChecked(), true);
    await reset.click();
    assert.equal(await flag.isChecked(), false);
    await page.keyboard.press('Escape');
    await verifyFlag(false);
    console.log('PASS: fork flag default, enable, saved override and reset agree in Run, Check and Bytecode');

    await page.getByTitle('Toggle bytecode view').click();
    await page.getByRole('button', { name: 'Add new file' }).click();
    await page.getByPlaceholder('filename').fill('helper');
    await page.getByPlaceholder('filename').press('Enter');
    await edit('export type Inner = { id: number }\nexport type Box<T> = { value: T, inner: Inner }\nreturn {}');
    await page.getByRole('button', { name: 'Switch to main.luau' }).click();
    await edit('--!strict\nlocal H = require("./helper")\nlocal x: H.Box<string> = nil :: any');
    assert.match(await hoverWord(3, 'Box'), /type H\.Box<string> = .*value: string/s);
    await tip.getByText('Expanded', { exact: true }).click();
    assert.match(await tip.locator('code').textContent(), /id: number/);
    await tip.getByText('Declaration', { exact: true }).click();
    assert.equal(await tip.locator('code').textContent(), 'export type Box<T> = { value: T, inner: Inner }');
    await page.mouse.move(1, 1);
    await page.getByRole('button', { name: 'Switch to helper.luau' }).click();
    await edit('return { message = "editor module loaded" }');
    await page.getByRole('button', { name: 'Switch to main.luau' }).click();
    await edit('local helper = require("./helper")\nprint(helper.message)');
    await page.getByText('Ln 2, Col 22', { exact: true }).waitFor();
    await run.click();
    await output.getByText('editor module loaded', { exact: true }).waitFor().catch(async e => { throw Error(await output.innerText(), { cause: e }); });
    await check.click();
    await output.getByText('✓ No type errors found', { exact: true }).waitFor();

    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async text => { window.copiedPanel = text; } },
    }));
    await edit('print("Running example...")\nprint(true)\nprint({{value = 123}, {kind = "plus"}})');
    await run.click();
    await output.getByText('Running example...', { exact: true }).waitFor();
    await output.getByRole('button', { name: 'Copy panel' }).click();
    assert.equal(await page.evaluate(() => window.copiedPanel), [
      'Running example...', 'true', '{', '  {', '    value = 123,', '  },',
      '  {', '    kind = "plus",', '  },', '}',
    ].join('\n'));

    const inputExample = [
      '--!strict',
      'local io = require("@std/io")',
      'local fs = require("@std/fs")',
      '',
      'local name = io.input("Name: ")',
      'local city = io.input("City: ")',
      'assert(name ~= "" and city ~= "", "Enter a name and a city in Input")',
      '',
      'fs.writeStringToFile("greeting.txt", `{name} lives in {city}.`)',
      'print(fs.readFileToString("greeting.txt"))',
    ].join('\n');
    await edit(inputExample);
    const input = page.getByRole('textbox', { name: 'Input', exact: true });
    await input.fill('Ada\nLondon');
    assert.equal(await input.inputValue(), 'Ada\nLondon');
    await run.click();
    await output.getByText('Ada lives in London.', { exact: true }).waitFor();
    const panelButton = name => output.getByRole('button', { name, exact: true });
    await panelButton('Performance').click();
    await output.getByText(/Execution time: [0-9]/).waitFor();
    await check.click();
    await output.getByText('✓ No type errors found', { exact: true }).waitFor();
    await panelButton('Problems').click();
    await output.getByText('No problems found').waitFor();
    await panelButton('Copy panel').click();
    await output.getByText('Copied').waitFor({state: 'attached'});
    assert.equal(await page.evaluate(() => window.copiedPanel), 'No problems found');
    await page.evaluate(() => { delete navigator.clipboard; delete window.copiedPanel; });
    await panelButton('Clear output').click();
    await output.getByText('Run or check code to see problems.').waitFor();
    await input.fill('Анна\nМосква');
    await page.getByRole('button', { name: 'Input', exact: true, expanded: true }).click();
    await input.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Input', exact: true, expanded: false }).click();
    assert.equal(await input.inputValue(), 'Анна\nМосква');
    await editor.press('Control+Enter');
    await output.getByText('Анна lives in Москва.', { exact: true }).waitFor();

    await input.fill('');
    await page.getByRole('button', { name: 'Input', exact: true, expanded: true }).click();
    await run.click();
    const line = page.getByRole('textbox', { name: 'Input line', exact: true });
    await line.waitFor();
    await output.getByText('Name:', { exact: true }).waitFor();
    await line.fill('Лев');
    await line.press('Enter');
    await output.getByText('City:', { exact: true }).waitFor();
    await line.fill('Казань');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await output.getByText('Лев lives in Казань.', { exact: true }).waitFor();
    assert.equal(await output.getByText('Name:', { exact: true }).count(), 1);
    assert.equal(await output.getByText('City:', { exact: true }).count(), 1);

    await edit([
      'local io = require("@lute/io")',
      'assert(io.read() == "\\n")',
      'assert(io.read() == "" and io.read() == "")',
      'print("received blank line and EOF")',
    ].join('\n'));
    await run.click();
    await line.press('Enter');
    await page.getByRole('button', { name: 'End input', exact: true }).click();
    await output.getByText('received blank line and EOF', { exact: true }).waitFor();

    await edit('require("@std/io").input()');
    await run.click();
    await line.waitFor();
    await page.getByRole('button', { name: 'Stop execution', exact: true }).click();
    await line.waitFor({ state: 'hidden' });
    await output.getByText('Execution stopped', { exact: true }).waitFor();
    console.log('PASS: interactive stdin pauses for each line, flushes prompts, handles EOF and can be stopped');

    await input.fill('Анна\nМосква');
    await edit([
      'local fs = require("@std/fs")',
      'local io = require("@lute/io")',
      'local json = require("@std/json")',
      'local strings = require("@std/stringext")',
      'local tables = require("@std/tableext")',
      'assert(not fs.exists("greeting.txt"))',
      'assert(fs.exists("main.luau"))',
      'local value = buffer.tostring(buffer.fromstring("a" .. string.char(0) .. "b"))',
      'fs.writeStringToFile("./local.txt", value)',
      'local append = fs.open("/local.txt", "a")',
      'fs.write(append, "!")',
      'fs.close(append)',
      'assert(fs.readFileToString("local.txt") == value .. "!")',
      'assert(not pcall(fs.open, "local.txt", "x"))',
      'assert(not pcall(fs.read, append))',
      'fs.remove("local.txt")',
      'assert(not fs.exists("local.txt"))',
      'assert(not pcall(fs.open, "../escape.txt", "r"))',
      'assert(strings.hasPrefix(io.read(), "Анна"))',
      'assert(io.read() == "Москва")',
      'assert(io.read() == "")',
      'assert(not pcall(io.read, "*a"))',
      'local valueFromJson = json.deserialize(json.serialize({ item = tables.reverse({1, 2})[1] }))',
      'assert(valueFromJson.item == 2)',
      'io.write("stdout")',
      'io.write(" works")',
      'io.ewrite("stderr works")',
    ].join('\n'));
    await run.click();
    await output.getByText('stdout works', { exact: true }).waitFor();
    await output.getByText('stderr works', { exact: true }).waitFor();
    await edit('local fs = require("@std/fs")\nfs.writeStringToFile(true, "data")');
    await check.click();
    await output.getByText(/TypeError: .*string.*boolean/).first().waitFor()
      .catch(async (error) => { throw new Error(await output.innerText(), { cause: error }); });
    await panelButton('Problems').click();
    await output.getByText(/TypeError: .*string.*boolean/).first().waitFor();
    await edit('require("@std/net")');
    await run.click();
    await output.getByText(/error requiring module "@std\/net"/).first().waitFor();
    console.log('PASS: local require, stdin, ephemeral files, Lute type checking, stdout/stderr and unsupported-module errors');

    // Changing flags cancels a busy execution and the next request can use the new workers.
    await edit('while true do end');
    await run.click();
    await page.getByRole('button', { name: 'Stop execution', exact: true }).waitFor();
    await openFlags();
    await flag.check();
    await output.getByText('Cancelled because FFlags changed').waitFor();
    await page.keyboard.press('Escape');
    await edit('print("run after cancellation")');
    await run.click();
    await output.getByText('run after cancellation', { exact: true }).waitFor();

    const classSource = 'local open class Example\n    private _value: number\nend\nlocal private = 1\nexample.open()\n--[[\nopen class InComment\n]]\nlocal value = [[\nopen class InString\n]]';
    const classFlag = 'DebugLuauUserDefinedClasses';
    const code = page.locator('.cm-line');
    const keyword = async (line, word) => code.nth(line).evaluate((element, word) => {
      const local = [...document.querySelectorAll('.cm-line span')].find((span) => span.textContent === 'local');
      return [...element.querySelectorAll('span')].some((span) =>
        span.textContent === word && getComputedStyle(span).color === getComputedStyle(local).color);
    }, word);
    await edit(classSource);
    assert.equal(await keyword(0, 'class'), false);
    await openFlags(classFlag);
    await page.getByRole('checkbox', { name: new RegExp('^' + classFlag + '(?: |$)') }).check();
    await page.keyboard.press('Escape');
    await code.nth(1).locator('span').getByText('private', { exact: true }).waitFor();
    assert.equal(await keyword(0, 'open'), true);
    assert.equal(await keyword(0, 'class'), true);
    assert.equal(await keyword(1, 'private'), true);
    assert.equal(await keyword(3, 'private'), false);
    assert.equal(await keyword(4, 'open'), false);
    assert.equal(await keyword(6, 'open'), false);
    assert.equal(await keyword(9, 'open'), false);
    await edit('op');
    await editor.press('Control+End');
    await editor.press('Control+Space');
    await page.getByRole('option', { name: 'open', exact: true }).click();
    assert.equal(await editor.innerText(), 'open');
    await editor.press('Space');
    await editor.press('Control+Space');
    await page.getByRole('option', { name: 'class', exact: true }).click();
    assert.equal(await editor.innerText(), 'open class');
    await edit('local open class Example\n    pri');
    await editor.press('Control+End');
    await editor.press('Control+Space');
    await page.getByRole('option', { name: /^private\b/ }).waitFor();
    await editor.press('Escape');
    await openFlags(classFlag);
    await page.getByRole('button', { name: 'Open example for ' + classFlag, exact: true }).click();
    await page.getByRole('button', { name: 'Switch to classes.luau' }).waitFor();
    await run.click();
    await output.getByText('42', { exact: true }).waitFor()
      .catch(async (error) => { throw new Error(await output.innerText(), { cause: error }); });
    await check.click();
    await output.getByText('✓ No type errors found', { exact: true }).waitFor()
      .catch(async (error) => { throw new Error(await output.innerText(), { cause: error }); });
    await openFlags(classFlag);
    await reset.click();
    await page.keyboard.press('Escape');
    assert.equal(await keyword(0, 'class'), false);
    console.log('PASS: class highlighting, member completion, live flag reset and runnable example');

    const syntaxExamples = [
      ['LuauExportValueSyntax', 'export-values', /^42$/, 'expo', /^export$/, 0, 'export'],
      ['LuauExperimentalIfLocalSyntax', 'if-local', /^42$/, 'if lo', /^local\b/, 1, 'local'],
      ['LuauExperimentalWhileLocalSyntax', 'while-local', /^42$/, 'while co', /^const\b/, 1, 'local'],
      ['LuauNamedTypePacks', 'named-type-packs', /^Luau$/, 'local show: Callback<(', /^name: string\b/],
      ['LuauExplicitGenericConstraints', 'generic-constraints', /^42$/, 'local function double<', /^T: number\b/],
      ['LuauFunctionGenericDefaults', 'generic-defaults', /^Luau$/, 'local function empty<', /^T = string\b/],
      ['LuauInferPartialExplicitCallGenerics', 'partial-generic-inference', /^Luau$/],
    ];
    for (const [name, file, expected, prefix, completion, line, highlighted] of syntaxExamples) {
      await openFlags(name);
      await page.getByRole('button', { name: 'Open example for ' + name, exact: true }).click();
      await page.getByRole('button', { name: 'Switch to ' + file + '.luau' }).waitFor();
      if (highlighted) assert.equal(await keyword(line, highlighted), true);
      await run.click();
      await output.getByText(expected).waitFor()
        .catch(async (error) => { throw new Error(name + '\n' + await output.innerText(), { cause: error }); });
      await check.click();
      await output.getByText('✓ No type errors found', { exact: true }).waitFor()
        .catch(async (error) => { throw new Error(name + '\n' + await output.innerText(), { cause: error }); });
      if (prefix) {
        await edit(prefix);
        await editor.press('Control+End');
        await editor.press('Control+Space');
        await page.getByRole('option', { name: completion }).first().waitFor();
        await editor.press('Escape');
      }
    }
    console.log('PASS: other language-flag examples run and type-check, with contextual syntax completions');

    await page.goto(url + '?globals');
    await page.getByRole('button', { name: 'Add new file' }).click();
    await page.getByRole('button', { name: 'Global types' }).click();
    const globals = page.getByRole('button', { name: 'Switch to globals.d.luau' });
    const main = page.getByRole('button', { name: 'Switch to main.luau' });
    await edit('export type Box<T> = { value: T }');
    await run.click();
    await output.getByText('Type checking globals.d.luau...').waitFor();
    await main.click();
    await edit('local x: Bo');
    await editor.press('Control+Space');
    await page.getByRole('option', { name: /^Box/ }).first().waitFor();
    await editor.press('Escape');
    await edit('--!strict\nlocal x: Box<number> = { value = 42 }\nprint(x.value)');
    await check.click();
    await output.getByText('✓ No type errors found', { exact: true }).waitFor();
    await page.evaluate(() => {
      navigator.clipboard.writeText = async (text) => { window.sharedUrl = text; };
    });
    await page.getByTitle('Share playground').click();
    await page.waitForFunction(() => window.sharedUrl);
    const sharedUrl = await page.evaluate(() => window.sharedUrl);
    await page.goto('about:blank');
    await page.goto(sharedUrl);
    await globals.waitFor();
    await check.click();
    await output.getByText('✓ No type errors found', { exact: true }).waitFor();
    await globals.click();
    for (const field of ['kind', 'category']) {
      await edit(`export type function readonly(t: type): type
    local result = types.newtable()
    for key, property in t:properties() do
        if property.read then
            result:setreadproperty(types.singleton("${field}"), property.read)
        end
    end
    return result
end`);
      await main.click();
      await edit(`--!strict
export type TokenKind = "plus" | "minus" | "divide" | "multiply" | "number" | "string" | "eof"
export type Token = readonly<{ kind: TokenKind }>
local token: Token = nil :: any
print(token.${field})`);
      await check.click();
      await output.getByText('✓ No type errors found', { exact: true }).waitFor();
      const tokenType = await hoverWord(3, 'Token');
      assert.ok(tokenType.includes('read ' + field + ':'), tokenType);
      assert.ok(await tip.locator('code span[style]').count());
      await tip.getByText('Declaration', { exact: true }).click();
      assert.equal(await tip.locator('code').textContent(), 'export type Token = readonly<{ kind: TokenKind }>');
      assert.match(await hoverWord(3, 'readonly'), new RegExp('read ' + field + ':'));
      await tip.getByText('Declaration', { exact: true }).click();
      assert.match(await tip.locator('code').textContent(), /^export type function readonly\(/);
      const property = await hoverWord(5, field);
      assert.deepEqual(property.split(/\s*\|\s*/).map(s => s.trim()).filter(Boolean).sort(),
        ['"divide"', '"eof"', '"minus"', '"multiply"', '"number"', '"plus"', '"string"']);
      await page.mouse.move(1, 1);
      await editor.focus();
      await editor.press('Control+End');
      await page.keyboard.insertText('\ntoken.');
      await editor.press('Control+Space');
      await page.getByRole('option', { name: new RegExp('^' + field) }).first().waitFor();
      await editor.press('Escape');
      await globals.click();
    }
    console.log('PASS: hover shows computed read properties, bare unions, imported generics, nested types and declarations');
    await edit('export type Box<T> = Missing');
    await main.click();
    await edit('--!strict\nlocal x: Box<number> = { value = 42 }\nprint(x.value)');
    await check.click();
    await output.getByText(/globals.d.luau.*Unknown type 'Missing'/).first().waitFor();
    await globals.getByLabel('Close tab').click();
    await check.click();
    await output.getByText(/globals.d.luau.*Unknown type 'Missing'/).first().waitFor();
    await page.locator('#files-toggle').click();
    page.once('dialog', dialog => dialog.accept());
    await page.getByLabel('Delete globals.d.luau').click();
    await page.keyboard.press('Escape');
    await check.click();
    await output.getByText(/Unknown type 'Box'/).first().waitFor();
    assert.equal(await output.getByText(/Unknown type 'Missing'/).count(), 0);
    console.log('PASS: global definitions, completion, Share, diagnostics and removal');

    const treePage = await browser.newPage();
    treePage.setDefaultTimeout(10000);
    await testFileTree(treePage, url);
    await treePage.close();
    const configPage = await browser.newPage();
    configPage.setDefaultTimeout(10000);
    configPage.on('pageerror', error => pageErrors.push(error.message));
    await testLuaurc(configPage, url);
    await configPage.close();
    await testSymbols(page, url);
    await testFlagSuggestions(page, url);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(externalRequests.filter((request) => request.includes('clientsettingscdn')), []);
    console.log('PASS: stale execution cancelled; static deployment under a nested URL works without remote flags');
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
