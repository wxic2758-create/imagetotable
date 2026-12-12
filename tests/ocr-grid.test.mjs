import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createWorker, PSM } from 'tesseract.js';
import { buildReviewGrid, detectTableColumns } from '../lib/ocr-grid.ts';
import { extractRequestedFields } from '../lib/ocr-fields.ts';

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
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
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

test('OCR retains receipt quantities and extracts requested printed labels', async () => {
  const receipt = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="650"><rect width="900" height="650" fill="white"/><g font-family="Arial" fill="#111"><text x="60" y="70" font-size="36" font-weight="bold">HARBOR SUPPLIES</text><text x="60" y="110" font-size="19">Receipt</text><text x="60" y="165" font-size="24">Invoice No: INV-0284</text><text x="60" y="207" font-size="24">Date: 2026-12-10</text><text x="60" y="249" font-size="24">Customer: Northwind Studio</text><line x1="60" x2="840" y1="285" y2="285" stroke="#999"/><text x="60" y="330" font-size="24" font-weight="bold">Description</text><text x="560" y="330" font-size="24" font-weight="bold">Qty</text><text x="700" y="330" font-size="24" font-weight="bold">Amount</text><text x="60" y="380" font-size="24">Printer paper</text><text x="560" y="380" font-size="24">2</text><text x="700" y="380" font-size="24">$24.00</text><text x="60" y="425" font-size="24">Ink cartridge</text><text x="560" y="425" font-size="24">1</text><text x="700" y="425" font-size="24">$39.00</text><line x1="60" x2="840" y1="460" y2="460" stroke="#999"/><text x="560" y="515" font-size="26" font-weight="bold">Total</text><text x="700" y="515" font-size="26" font-weight="bold">$63.00</text></g></svg>`;
  const image = await sharp(Buffer.from(receipt)).png().toBuffer();
  const worker = await createWorker('eng', 1, { langPath, cachePath: '/tmp/imagetotable-test-tesseract-cache' });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
    const { data } = await worker.recognize(image, {}, { blocks: true });
    const words = (data.blocks || []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines.flatMap(line => line.words)));
    const grid = buildReviewGrid(words, 900, 650).map(row => row.map(cell => cell.text));
    assert.deepEqual(grid.slice(-4), [
      ['Description', 'Qty', 'Amount'],
      ['Printer paper', '2', '$24.00'],
      ['Ink cartridge', '1', '$39.00'],
      ['', 'Total', '$63.00'],
    ]);
    const fields = ['Invoice Number', 'Date', 'Customer', 'Total'];
    assert.deepEqual(extractRequestedFields(words, fields, 900, 650).map(row => row.map(cell => cell.text)), [
      fields,
      ['INV-0284', '2026-12-10', 'Northwind Studio', '$63.00'],
    ]);
  } finally {
    await worker.terminate();
  }
});
