import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import sharp from 'sharp';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extractReliablePdfWords } from '../lib/pdf-preview.ts';
import { buildReviewGrid } from '../lib/ocr-grid.ts';

function stream(dictionary, body) {
  const data = Buffer.isBuffer(body) ? body : Buffer.from(body);
  return Buffer.concat([Buffer.from(`<< ${dictionary} /Length ${data.length} >>\nstream\n`), data, Buffer.from('\nendstream')]);
}

function pdf({ content, width = 320, height = 140, rotation = 0, image }) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Rotate ${rotation} /Resources << /Font << /F1 4 0 R >> ${image ? '/XObject << /Im1 6 0 R >>' : ''} >> /Contents 5 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    stream('', content),
  ];
  if (image) objects.push(stream('/Type /XObject /Subtype /Image /Width 320 /Height 140 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', image));
  const chunks = [Buffer.from('%PDF-1.4\n')];
  const offsets = [0];
  let size = chunks[0].length;
  for (const [i, object] of objects.entries()) {
    offsets.push(size);
    const parts = [Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(object), Buffer.from('\nendobj\n')];
    chunks.push(...parts);
    size += parts.reduce((n, part) => n + part.length, 0);
  }
  chunks.push(Buffer.from(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Root 1 0 R /Size ${offsets.length} >>\nstartxref\n${size}\n%%EOF\n`));
  return new Uint8Array(Buffer.concat(chunks));
}

const digitalTable = [
  ['Code', 20, 100], ['Item', 120, 100], ['Ordered', 235, 100],
  ['0042', 20, 70], ['Cable kit', 120, 70], ['008', 235, 70],
  ['0187', 20, 40], ['Mounting bracket', 120, 40],
];

function tableText(rotated = false) {
  return digitalTable.map(([text, x, y]) => rotated
    ? `BT /F1 12 Tf 0 1 -1 0 ${140 - y} ${x} Tm (${text}) Tj ET`
    : `BT /F1 12 Tf ${x} ${y} Td (${text}) Tj ET`).join('\n');
}

async function readWords(data) {
  const task = pdfjs.getDocument({
    data,
    standardFontDataUrl: new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url).pathname,
  });
  try {
    const document = await task.promise;
    const page = await document.getPage(1);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const context = canvas.getContext('2d');
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    const words = await extractReliablePdfWords(page, viewport, context);
    return { words, width: canvas.width, height: canvas.height };
  } finally {
    await task.destroy();
  }
}

test('native vector PDF text preserves leading zeros, phrase positions, and blank cells', async () => {
  const { words, width, height } = await readWords(pdf({ content: tableText() }));
  assert.deepEqual(words?.map(word => word.text), [
    'Code', 'Item', 'Ordered', '0042', 'Cable', 'kit', '008', '0187', 'Mounting', 'bracket',
  ]);
  assert.equal(width, 640);
  assert.equal(height, 280);
  const code = words.find(word => word.text === '0042').bbox;
  assert.ok(Math.abs(code.x0 - 40) < 1);
  assert.ok(code.y0 < 140 && code.y1 > 140);
  const cable = words.find(word => word.text === 'Cable').bbox;
  const kit = words.find(word => word.text === 'kit').bbox;
  assert.ok(Math.abs(cable.x0 - 240) < 1);
  assert.ok(kit.x0 > cable.x1);
  assert.ok(kit.x1 < 350);
  assert.ok(words.every(word => word.bbox.x0 >= 0 && word.bbox.y0 >= 0 && word.bbox.x1 <= width && word.bbox.y1 <= height));
  assert.deepEqual(buildReviewGrid(words, width, height).map(row => row.map(cell => cell.text)), [
    ['Code', 'Item', 'Ordered'],
    ['0042', 'Cable kit', '008'],
    ['0187', 'Mounting bracket', ''],
  ]);
});

test('viewport rotation is applied when PDF content is oriented horizontally in the rendered page', async () => {
  const plain = await readWords(pdf({ content: tableText() }));
  const rotated = await readWords(pdf({ content: tableText(true), width: 140, height: 320, rotation: 90 }));
  assert.ok(rotated.words?.length);
  assert.deepEqual(rotated.words.map(word => word.text), plain.words.map(word => word.text));
  for (let i = 0; i < plain.words.length; i++) {
    for (const k of ['x0', 'y0', 'x1', 'y1']) assert.ok(Math.abs(rotated.words[i].bbox[k] - plain.words[i].bbox[k]) < 1);
  }
  // Native boxes would be vertically oriented in this rendered image.
  assert.equal((await readWords(pdf({ content: tableText(), rotation: 90 }))).words, undefined);
});

test('scan and mixed text/raster pages fall back to OCR instead of treating a partial layer as complete', async () => {
  const image = await sharp(Buffer.from('<svg width="320" height="140" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="140" fill="white"/><text x="20" y="50" font-size="20">Code 0042</text></svg>')).jpeg().toBuffer();
  const imageContent = 'q 320 0 0 140 0 0 cm /Im1 Do Q';
  assert.equal((await readWords(pdf({ content: imageContent, image }))).words, undefined);
  assert.equal((await readWords(pdf({ content: `${imageContent}\n${tableText()}`, image }))).words, undefined);
});

test('invisible text layer falls back to OCR', async () => {
  const hidden = tableText().replaceAll('BT /F1', 'BT 3 Tr /F1');
  assert.equal((await readWords(pdf({ content: hidden }))).words, undefined);
});
