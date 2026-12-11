import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createWorker, PSM } from 'tesseract.js';
import { buildReviewGrid, detectTableColumns } from '../lib/ocr-grid.ts';

const langPath = fileURLToPath(new URL('../node_modules/@tesseract.js-data/eng/4.0.0_best_int/', import.meta.url));

async function recognize(worker, input) {
  const image = sharp(input);
  const { data: pixels, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const columns = detectTableColumns(new Uint8ClampedArray(pixels), info.width, info.height);
  const { data } = await worker.recognize(input, {}, { blocks: true });
  const words = (data.blocks || []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines.flatMap(line => line.words)));
  return { columns, grid: buildReviewGrid(words, info.width, info.height, columns).map(row => row.map(cell => cell.text)) };
}

const sampleTable = `
<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="390">
<rect width="1000" height="390" fill="white"/>
<g stroke="#9da9b8" stroke-width="2"><path d="M30 35H970M30 105H970M30 175H970M30 245H970M30 315H970M30 365H970"/><path d="M30 35V365M180 35V365M580 35V365M760 35V365M970 35V365"/></g>
<g font-family="Arial,sans-serif" font-size="28" fill="#1c2938">
<text x="50" y="80">Code</text><text x="200" y="80">Item</text><text x="600" y="80">Ordered</text><text x="780" y="80">Received</text>
<text x="50" y="150">0042</text><text x="200" y="150">Cable kit</text><text x="600" y="150">12</text><text x="780" y="150">12</text>
<text x="50" y="220">0187</text><text x="200" y="220">Mounting bracket</text><text x="600" y="220">08</text>
<text x="50" y="290">0315</text><text x="200" y="290">Adapter</text><text x="600" y="290">24</text><text x="780" y="290">21</text>
</g></svg>`;
const expected = [
  ['Code', 'Item', 'Ordered', 'Received'],
  ['0042', 'Cable kit', '12', '12'],
  ['0187', 'Mounting bracket', '08', ''],
  ['0315', 'Adapter', '24', '21'],
];

test('OCR preserves leading zeros and aligns blank cells in bordered and borderless tables', async () => {
  const worker = await createWorker('eng', 1, { langPath, cachePath: '/tmp/imagetotable-test-tesseract-cache' });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    const fixture = await recognize(worker, fileURLToPath(new URL('../public/images/sample-table.png', import.meta.url)));
    assert.deepEqual(fixture.grid, [['Code', 'Units'], ['0042', '18']]);

    const bordered = await sharp(Buffer.from(sampleTable)).png().toBuffer();
    const withGrid = await recognize(worker, bordered);
    assert.equal(withGrid.columns?.boundaries.length, 5);
    assert.deepEqual(withGrid.grid, expected);

    const borderless = await sharp(Buffer.from(sampleTable.replace(/<g stroke="#[\s\S]*?<\/g>/, ''))).png().toBuffer();
    const withoutGrid = await recognize(worker, borderless);
    assert.equal(withoutGrid.columns, null);
    assert.deepEqual(withoutGrid.grid, expected);
  } finally {
    await worker.terminate();
  }
});
