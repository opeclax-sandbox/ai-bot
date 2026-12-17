import { copyFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
await mkdir('public/vendor', { recursive: true });
await copyFile(require.resolve('hls.js/dist/hls.min.js'), 'public/vendor/hls.min.js');
await copyFile(join(dirname(require.resolve('hls.js/package.json')), 'LICENSE'), 'public/vendor/hls.LICENSE.txt');
