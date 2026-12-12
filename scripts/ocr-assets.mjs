import { mkdirSync, copyFileSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
const dir = 'public/runtime/ocr/';
const languages = JSON.parse(readFileSync('lib/languages.json', 'utf8'));
const models = new Set(Object.values(languages).map(([, model]) => model));
mkdirSync(dir, { recursive: true });
for (const file of [
  'tesseract.js/dist/worker.min.js',
  'tesseract.js-core/tesseract-core.wasm.js',
  '@tesseract.js-data/osd/4.0.0/osd.traineddata.gz',
  'onnxruntime-web/dist/ort.wasm.min.js',
  'onnxruntime-web/dist/ort-wasm-simd-threaded.mjs',
  'onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
  'pdfmarkdown-ppocrv5-models/recognition/PP-OCRv5_mobile_rec_infer.onnx',
  'pdfmarkdown-ppocrv5-models/recognition/ppocrv5_dict.txt',
  'tesseract.js-core/tesseract-core-lstm.wasm.js',
  ...[...models].map((code) => `@tesseract.js-data/${code}/4.0.0_best_int/${code}.traineddata.gz`),
])
  copyFileSync('node_modules/' + file, dir + basename(file));
copyFileSync('node_modules/pdfmarkdown-ppocrv5-models/LICENSE', dir + 'PaddleOCR-LICENSE.txt');
console.log(`${models.size} local OCR models available on demand`);
