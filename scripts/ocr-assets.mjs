import { mkdirSync, copyFileSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
const dir = 'public/runtime/ocr/';
const languages = JSON.parse(readFileSync('lib/languages.json', 'utf8'));
const models = new Set(Object.values(languages).map(([, model]) => model));
mkdirSync(dir, { recursive: true });
for (const file of [
  'tesseract.js/dist/worker.min.js',
  'tesseract.js-core/tesseract-core-lstm.wasm.js',
  ...[...models].map((code) => `@tesseract.js-data/${code}/4.0.0_best_int/${code}.traineddata.gz`),
])
  copyFileSync('node_modules/' + file, dir + basename(file));
console.log(`${models.size} local OCR models available on demand`);
