import assert from 'node:assert/strict';
import { test } from 'node:test';
import { configTemplate, enabledRules, readConfig } from './luaurc.ts';

test('root and nested aliases stay inside the project', () => {
  assert.equal(readConfig(configTemplate, []).aliases.get('root'), '');
  const config = readConfig('{"aliases":{"lib":"./src/a/../lib","Lib":"./","bad":"../","std":"./","lute":"./"}}', ['src/lib/x.luau']);
  assert.deepEqual([...config.aliases], [['lib', 'src/lib/']]);
  assert.equal(config.issues.length, 4);
});

test('missing or malformed config leaves defaults untouched', () => {
  const absent = readConfig(undefined, []);
  const broken = readConfig('{"languageMode":"strict",', []);
  assert.equal(absent.issues.length, 0);
  assert.ok(broken.issues.length);
  assert.equal(broken.mode, undefined);
  assert.equal(readConfig('{"languageMode":"nonstrict"}', []).mode, 'nonstrict');
});

test('named lint overrides wildcard, unspecified rules inherit UI settings', () => {
  const rules = [{ name: 'LocalUnused', code: 1 }, { name: 'GlobalUsedAsLocal', code: 2 }];
  const config = readConfig('{"lint":{"LocalUnused":true,"*":false}}', [], rules);
  assert.deepEqual(enabledRules(config.lint, rules, 'all'), [1]);
  config.lint.delete('*');
  assert.deepEqual(enabledRules(config.lint, rules, [2]), [1, 2]);
});
