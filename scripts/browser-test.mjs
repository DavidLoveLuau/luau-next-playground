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
    const output = page.getByRole('button', { name: 'Collapse output panel' }).locator('../..');
    const storageKey = 'luau-next-design-fflags';

    async function edit(source) {
      await editor.fill(source);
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
    await edit('return { message = "editor module loaded" }');
    await page.getByRole('button', { name: 'Switch to main.luau' }).click();
    await edit('local helper = require("./helper")\nprint(helper.message)');
    await run.click();
    await output.getByText('editor module loaded', { exact: true }).waitFor();
    await check.click();
    await output.getByText('✓ No type errors found', { exact: true }).waitFor();

    await page.getByRole('button', { name: 'Try example' }).click();
    const input = page.getByRole('textbox', { name: 'Input', exact: true });
    assert.equal(await input.inputValue(), 'Ada\nLondon');
    await run.click();
    await output.getByText('Ada lives in London.', { exact: true }).waitFor();
    await check.click();
    await output.getByText('✓ No type errors found', { exact: true }).waitFor();
    await input.fill('Анна\nМосква');
    await editor.press('Control+Enter');
    await output.getByText('Анна lives in Москва.', { exact: true }).waitFor();

    await input.fill('');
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

    assert.deepEqual(pageErrors, []);
    assert.deepEqual(externalRequests.filter((request) => request.includes('clientsettingscdn')), []);
    console.log('PASS: stale execution cancelled; static deployment under a nested URL works without remote flags');
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
