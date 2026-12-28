import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
const file = readFileSync('dist/snowbrim.global.js');
writeFileSync('site/snowbrim.global.js', file);
// 새로 배포했을 때 브라우저가 예전 스크립트를 쓰지 않도록 내용 해시를 붙인다.
const hash = createHash('sha256').update(file).digest('hex').slice(0, 8);
const page = readFileSync('site/index.html', 'utf8');
writeFileSync('site/index.html', page.replace('<script src="snowbrim.global.js">', `<script src="snowbrim.global.js?v=${hash}">`));

// 눈싸움 게임: site/game/
mkdirSync('site/game');
await build({ entryPoints: ['game/src/main.ts'], bundle: true, target: 'es2022', legalComments: 'none', format: 'iife', minify: true, outfile: 'site/game/game.js' });
const game = readFileSync('site/game/game.js');
const gameHash = createHash('sha256').update(game).digest('hex').slice(0, 8);
writeFileSync('site/game/index.html', readFileSync('game/index.html', 'utf8').replace('src="game.js"', `src="game.js?v=${gameHash}"`));
console.log(`game.js ${(game.length / 1024).toFixed(1)} KB, gzip ${(gzipSync(game).length / 1024).toFixed(1)} KB`);

console.log(`snowbrim.global.js ${(file.length / 1024).toFixed(1)} KB, gzip ${(gzipSync(file).length / 1024).toFixed(1)} KB`);
