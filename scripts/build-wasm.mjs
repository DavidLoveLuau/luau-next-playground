import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = realpathSync(resolve(process.env.LUAU_SOURCE_DIR ?? join(root, '..', '..', 'Luau-Next')));
const sdk = realpathSync(process.env.EMSDK ?? join(root, '..', '..', '..', 'Tools', 'emsdk-4.0.23'));
const emscripten = join(sdk, 'upstream', 'emscripten');
const config = join(sdk, '.emscripten');
const version = JSON.parse(readFileSync(join(emscripten, 'emscripten-version.txt'), 'utf8'));
if (version !== '4.0.23') throw new Error('Expected Emscripten 4.0.23, found ' + version);
readFileSync(config);

const build = join(root, 'wasm', 'build');
function run(args) {
  const result = spawnSync('cmake', args, {
    cwd: root,
    env: { ...process.env, EM_CONFIG: config },
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run([
  '-S', join(root, 'wasm'), '-B', build, '-G', 'Ninja',
  '-DCMAKE_BUILD_TYPE=Release', '-DLUAU_SOURCE_DIR=' + source,
  '-DCMAKE_TOOLCHAIN_FILE=' + join(emscripten, 'cmake', 'Modules', 'Platform', 'Emscripten.cmake'),
]);
run(['--build', build, '--target', 'luau_playground', '--parallel', process.env.LUAU_JOBS ?? '8']);

const output = join(root, 'public', 'wasm');
mkdirSync(output, { recursive: true });
copyFileSync(join(build, 'luau.wasm'), join(output, 'luau.wasm'));
for (const name of ['LICENSE.txt', 'lua_LICENSE.txt']) copyFileSync(join(source, name), join(output, name));

const glue = readFileSync(join(build, 'luau.js'), 'utf8')
  .replace(/new URL\(\s*["']luau\.wasm["'],\s*import\.meta\.url\s*\)/g,
    'new URL(/* @vite-ignore */ "luau.wasm", import.meta.url)');
writeFileSync(join(root, 'src', 'lib', 'luau', 'luau-module.js'), '// @ts-nocheck\n' + glue);
