import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

rmSync('dist', { recursive: true, force: true });
const common = { entryPoints: ['src/index.ts'], bundle: true, target: 'es2022', legalComments: 'none' };
await build({ ...common, format: 'esm', outfile: 'dist/snowbrim.js' });
await build({
  ...common, stdin: { contents: "import { snowbrim } from './index.ts'; globalThis.snowbrim = snowbrim;", resolveDir: 'src', loader: 'ts' },
  entryPoints: undefined, format: 'iife', minify: true, outfile: 'dist/snowbrim.global.js',
});
execFileSync('node_modules/.bin/tsc', ['--emitDeclarationOnly'], { stdio: 'inherit' });

// GitHub Pages에 올리는 폴더
rmSync('site', { recursive: true, force: true });
mkdirSync('site');
cpSync('demo', 'site', { recursive: true });
cpSync('dist/snowbrim.global.js', 'site/snowbrim.global.js');

const file = readFileSync('dist/snowbrim.global.js');
console.log(`snowbrim.global.js ${(file.length / 1024).toFixed(1)} KB, gzip ${(gzipSync(file).length / 1024).toFixed(1)} KB`);
