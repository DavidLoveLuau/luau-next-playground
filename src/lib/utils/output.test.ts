import assert from 'node:assert/strict';
import { test } from 'node:test';
import { problemLocation } from './output.ts';

const files = {
  'main.luau': 'local value = 2\nerror("oops")',
  'nested name.luau': 'local x = 1\nreturn x',
};

test('Problems resolves compiler, runtime and traceback positions to open files', () => {
  const locate = (text: string) => problemLocation({ type: 'error', text }, files);
  const main = { file: 'main.luau', line: 2, byteColumn: 0 };
  assert.deepEqual(locate('main.luau:2: Expected identifier'), main);
  assert.deepEqual(locate('\t=main.luau:2 in ?'), main);
  assert.deepEqual(locate("main.luau:1: error running module './nested name': nested name.luau:2: oops"),
    { file: 'nested name.luau', line: 2, byteColumn: 0 });
  assert.equal(locate('stack traceback:'), undefined);
  assert.equal(locate('\t=[C] in function require'), undefined);
  assert.equal(locate('deleted.luau:1: oops'), undefined);
});

test('Check uses the diagnostic position even when its text contains another location', () => {
  const location = { file: 'main.luau', line: 1, byteColumn: 6 };
  const warning = { type: 'warn' as const, text: 'nested name.luau:2: warning', location };
  assert.deepEqual(problemLocation(warning, files), location);
  assert.equal(problemLocation(warning, {}), undefined);
});
