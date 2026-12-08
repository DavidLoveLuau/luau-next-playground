import nativeIo from './native-io.luau?raw';
import nativeFs from './native-fs.luau?raw';
import fs from './fs.luau?raw';
import io from './upstream/io.luau?raw';
import json from './upstream/json.luau?raw';
import stringext from './upstream/stringext.luau?raw';
import tableext from './upstream/tableext.luau?raw';

export const luteLibraries = {
  '@lute/io': nativeIo,
  '@lute/fs': nativeFs,
  '@std/io': io,
  '@std/fs': fs,
  '@std/json': json,
  '@std/stringext': stringext,
  '@std/tableext': tableext,
};
