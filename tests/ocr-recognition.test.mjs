import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createWorker, PSM } from 'tesseract.js';
import { buildReviewGrid, detectTableColumns } from '../lib/ocr-grid.ts';
import { recognizePage } from '../lib/ocr-recognition.ts';

const langPath = fileURLToPath(new URL('../node_modules/@tesseract.js-data/eng/4.0.0_best_int/', import.meta.url));

// A compressed, reduced-resolution capture of a low-contrast paper table.
const fadedTable = `<svg xmlns="http://www.w3.org/2000/svg" width="740" height="320"><rect width="740" height="320" fill="#dedbd6"/><g stroke="#9d9994" stroke-width="1.6" fill="none"><path d="M15 21H724M15 67H724M15 120H724M15 173H724M15 226H724M15 279H724M15 21V279M121 21V279M400 21V279M520 21V279M724 21V279"/></g><g font-family="Arial" font-size="18" fill="#615e58"><text x="30" y="53">Code</text><text x="137" y="53">Product</text><text x="415" y="53">Qty</text><text x="537" y="53">Amount</text><text x="30" y="103">0042</text><text x="137" y="103">Cable kit</text><text x="415" y="103">1</text><text x="537" y="103">$24.00</text><text x="30" y="156">0187</text><text x="137" y="156">Wall bracket</text><text x="415" y="156">8</text><text x="537" y="156">$39.00</text><text x="30" y="209">0315</text><text x="137" y="209">Adapter</text><text x="415" y="209">2</text><text x="537" y="209">$15.00</text><text x="30" y="262">0420</text><text x="137" y="262">Screw pack</text><text x="537" y="262">$7.50</text></g></svg>`;
const expected = [['Code', 'Product', 'Qty', 'Amount'], ['0042', 'Cable kit', '1', '$24.00'], ['0187', 'Wall bracket', '8', '$39.00'], ['0315', 'Adapter', '2', '$15.00'], ['0420', 'Screw pack', '', '$7.50']];

test('Adaptive recognition restores low-resolution ruled table, including one-digit quantities and identifiers', async () => {
  const compressed = await sharp(Buffer.from(fadedTable)).resize({ width: 450 }).blur(0.45).jpeg({ quality: 65 }).toBuffer();
  const { data: pixels, info } = await sharp(compressed).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const raster = { pixels: new Uint8ClampedArray(pixels), width: info.width, height: info.height };
  const columns = detectTableColumns(raster.pixels, raster.width, raster.height);
  assert.ok(columns?.rowBoundaries?.length === 6);
  const worker = await createWorker('eng', 1, { langPath, cachePath: '/tmp/imagetotable-test-tesseract-cache' });
  try {
    const passes = [];
    const read = async (source, mode) => {
      await worker.setParameters({ tessedit_pageseg_mode: { auto: PSM.AUTO, block: PSM.SINGLE_BLOCK, sparse: PSM.SPARSE_TEXT }[mode] });
      const png = await sharp(Buffer.from(source.pixels), { raw: { width: source.width, height: source.height, channels: 4 } }).png().toBuffer();
      const { data } = await worker.recognize(png, {}, { blocks: true });
      const words = (data.blocks || []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines.flatMap(line => line.words)));
      passes.push({ mode, words });
      return { words, confidence: data.confidence };
    };
    const result = await recognizePage(raster, columns, read);
    const baseline = buildReviewGrid(passes[0].words, raster.width, raster.height, columns).map(row => row.map(cell => cell.text));
    const grid = buildReviewGrid(result.words, raster.width, raster.height, columns);
    assert.notDeepEqual(baseline, expected);
    assert.equal(result.refined, true);
    assert.deepEqual(grid.map(row => row.map(cell => cell.text)), expected);
    // Bounding boxes from the enlarged pass must map back to the original source.
    assert.ok(grid[1][2].x * raster.width > 242 && grid[1][2].x * raster.width < 316);
  } finally {
    await worker.terminate();
  }
});
