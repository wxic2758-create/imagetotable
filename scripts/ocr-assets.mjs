import { mkdirSync, copyFileSync } from 'node:fs';

const directory = process.argv[2] || 'dist/runtime/ocr';
mkdirSync(directory, { recursive: true });
for (const file of [
  'tesseract.js/dist/worker.min.js',
  'tesseract.js-core/tesseract-core-lstm.wasm.js',
  '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
]) {
  copyFileSync(`node_modules/${file}`, `${directory}/${file.split('/').at(-1)}`);
}
