import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createWorker, PSM } from 'tesseract.js';
import { buildReviewGrid, detectTableColumns } from '../lib/ocr-grid.ts';

const langPath = fileURLToPath(new URL('../node_modules/@tesseract.js-data/eng/4.0.0_best_int/', import.meta.url));

async function readTable(svg) {
  const image = await sharp(Buffer.from(svg)).png().toBuffer();
  const { data: pixels, info } = await sharp(image).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const worker = await createWorker('eng', 1, { langPath, cachePath: '/tmp/imagetotable-test-tesseract-cache' });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
    const { data } = await worker.recognize(image, {}, { blocks: true });
    const words = (data.blocks || []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines.flatMap(line => line.words)));
    const columns = detectTableColumns(new Uint8ClampedArray(pixels), info.width, info.height);
    const cells = buildReviewGrid(words, info.width, info.height, columns);
    return { columns, cells, text: cells.map(row => row.map(cell => cell.text.trim().replace(/\s+/g, ' '))) };
  } finally {
    await worker.terminate();
  }
}

const ruledInventory = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="460">
  <rect width="1080" height="460" fill="white"/>
  <g fill="none" stroke="#8996a6" stroke-width="2">
    <path d="M30 30H1050M30 100H1050M30 205H1050M30 265H1050M30 370H1050M30 430H1050"/>
    <path d="M30 30V430M210 30V430M630 30V430M800 30V430M1050 30V430"/>
  </g>
  <g font-family="Arial,sans-serif" font-size="28" fill="#15283b">
    <text x="50" y="76">Code</text><text x="230" y="76">Description</text><text x="650" y="76">Qty</text><text x="820" y="76">Status</text>
    <text x="50" y="140">0042</text><text x="230" y="140">Steel mounting</text><text x="230" y="180">bracket set</text><text x="650" y="140">12</text><text x="820" y="140">Ready</text>
    <text x="50" y="305">0187</text><text x="230" y="305">Power cable</text><text x="230" y="345">with adapter</text><text x="820" y="305">Pending</text>
    <text x="50" y="407">0315</text><text x="230" y="407">Connector</text><text x="650" y="407">08</text><text x="820" y="407">Ready</text>
  </g>
</svg>`;

test('OCR keeps wrapped descriptions in their physical rows and preserves interior blank cells', async () => {
  const result = await readTable(ruledInventory);
  assert.equal(result.columns?.boundaries.length, 5);
  assert.deepEqual(result.text, [
    ['Code', 'Description', 'Qty', 'Status'],
    ['0042', 'Steel mounting bracket set', '12', 'Ready'],
    ['', '', '', ''],
    ['0187', 'Power cable with adapter', '', 'Pending'],
    ['0315', 'Connector', '08', 'Ready'],
  ]);
  // Source highlight should cover both lines of a wrapped cell, not just the first.
  const wrapped = result.cells[1][1];
  assert.ok(wrapped.y * 460 < 140 && (wrapped.y + wrapped.h) * 460 > 170, 'wrapped cell bounds include both text lines');
});

const sparseInvoice = `<svg xmlns="http://www.w3.org/2000/svg" width="1150" height="450">
  <rect width="1150" height="450" fill="white"/>
  <g stroke="#acb7c3" stroke-width="1"><path d="M30 92H1120M30 418H1120"/></g>
  <g font-family="Arial,sans-serif" font-size="28" fill="#15283b">
    <text x="50" y="65">Code</text><text x="230" y="65">Product</text><text x="675" y="65" text-anchor="end">Qty</text><text x="870" y="65" text-anchor="end">Discount</text><text x="1100" y="65" text-anchor="end">Amount</text>
    <text x="50" y="143">0042</text><text x="230" y="143">Mounting kit</text><text x="675" y="143" text-anchor="end">12</text><text x="1100" y="143" text-anchor="end">$240.00</text>
    <text x="50" y="223">0187</text><text x="230" y="223">Cable</text><text x="870" y="223" text-anchor="end">5%</text><text x="1100" y="223" text-anchor="end">$19.00</text>
    <text x="50" y="303">0315</text><text x="230" y="303">Power adapter</text><text x="675" y="303" text-anchor="end">08</text><text x="1100" y="303" text-anchor="end">$120.00</text>
    <text x="50" y="383">0472</text><text x="230" y="383">Socket</text><text x="675" y="383" text-anchor="end">14</text><text x="870" y="383" text-anchor="end">10%</text><text x="1100" y="383" text-anchor="end">$54.00</text>
  </g>
</svg>`;

test('OCR uses repeated column positions instead of the common nonempty-cell count', async () => {
  const result = await readTable(sparseInvoice);
  assert.equal(result.columns, null);
  assert.deepEqual(result.text, [
    ['Code', 'Product', 'Qty', 'Discount', 'Amount'],
    ['0042', 'Mounting kit', '12', '', '$240.00'],
    ['0187', 'Cable', '', '5%', '$19.00'],
    ['0315', 'Power adapter', '08', '', '$120.00'],
    ['0472', 'Socket', '14', '10%', '$54.00'],
  ]);
});

const headerless = `<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="360">
  <rect width="1100" height="360" fill="white"/>
  <g font-family="Arial,sans-serif" font-size="29" fill="#15283b">
    <text x="50" y="65">0042</text><text x="250" y="65">Mounting kit</text><text x="710" y="65" text-anchor="end">12</text>
    <text x="50" y="145">0187</text><text x="710" y="145" text-anchor="end">08</text><text x="1050" y="145" text-anchor="end">$19.00</text>
    <text x="50" y="225">0315</text><text x="250" y="225">Power adapter</text><text x="1050" y="225" text-anchor="end">$120.00</text>
    <text x="50" y="305">0472</text><text x="710" y="305" text-anchor="end">14</text><text x="1050" y="305" text-anchor="end">$54.00</text>
  </g>
</svg>`;

test('OCR finds recurring omitted columns even without a complete row or header', async () => {
  const result = await readTable(headerless);
  assert.equal(result.columns, null);
  assert.deepEqual(result.text, [
    ['0042', 'Mounting kit', '12', ''],
    ['0187', '', '08', '$19.00'],
    ['0315', 'Power adapter', '', '$120.00'],
    ['0472', '', '14', '$54.00'],
  ]);
});

const partlyRuled = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="340">
  <rect width="1000" height="340" fill="white"/>
  <g fill="none" stroke="#8996a6" stroke-width="2"><path d="M30 25H970M30 100H970M30 315H970M30 25V315M190 25V315M590 25V315M970 25V315"/></g>
  <g font-family="Arial,sans-serif" font-size="28" fill="#15283b">
    <text x="50" y="66">Code</text><text x="210" y="66">Description</text><text x="610" y="66">Quantity</text>
    <text x="50" y="145">0042</text><text x="210" y="145">Cable kit</text><text x="610" y="145">12</text>
    <text x="50" y="215">0187</text><text x="210" y="215">Mounting bracket</text><text x="610" y="215">08</text>
    <text x="50" y="285">0315</text><text x="210" y="285">Adapter</text><text x="610" y="285">24</text>
  </g>
</svg>`;

test('OCR does not combine all data lines when only the header and table edges are ruled', async () => {
  const result = await readTable(partlyRuled);
  assert.deepEqual(result.text, [
    ['Code', 'Description', 'Quantity'],
    ['0042', 'Cable kit', '12'],
    ['0187', 'Mounting bracket', '08'],
    ['0315', 'Adapter', '24'],
  ]);
});
