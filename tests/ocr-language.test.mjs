import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractRequestedFields, parseRequestedFields } from '../lib/ocr-fields.ts';
import { buildReviewGrid } from '../lib/ocr-grid.ts';
import { lineText, modelFor } from '../lib/ocr-language.ts';
import { coordinate, serialize } from '../lib/table-tools.ts';

const word = (text, x, y = 10, width = 17) => ({
  text,
  confidence: 95,
  bbox: { x0: x, y0: y, x1: x + width, y1: y + 20 },
});
test('East Asian tokens and Thai clusters stay together, Latin words retain spaces', () => {
  assert.equal(lineText([word('上', 1), word('海', 19)]), '上海');
  assert.equal(lineText([word('大', 1), word('阪', 19)]), '大阪');
  assert.equal(lineText([word('รา', 1), word('คา', 19)]), 'ราคา');
  assert.equal(lineText([word('New', 1), word('York', 19)]), 'New York');
});
test('Arabic words follow reading order inside a cell while columns stay in source order', () => {
  const cells = buildReviewGrid([word('0042', 10), word('المنتج', 106), word('اسم', 129)], 160, 50, {
    boundaries: [0, 80, 160],
    top: 0,
    bottom: 50,
    rowBoundaries: [0, 50],
  });
  assert.deepEqual(
    cells[0].map((c) => c.text),
    ['0042', 'اسم المنتج'],
  );
});
test('Label extraction supports CJK delimiters, same-token values, and right-hand labels', () => {
  const fields = parseRequestedFields('编号、客户，المبلغ،编号');
  const words = [
    word('编号：0042', 0),
    word('客户', 0, 40),
    word('北', 60, 40),
    word('京', 78, 40),
    word('المبلغ', 120, 70),
    word('125', 10, 70),
  ];
  assert.deepEqual(
    extractRequestedFields(words, fields, 160, 120)[1].map((c) => c.text),
    ['0042', '北京', '125'],
  );
});
test('Optional mixed English and numeric recognition use only the needed languages', () => {
  assert.equal(modelFor('eng', true), 'eng');
  assert.equal(modelFor('jpn', true), 'jpn+eng');
  assert.equal(modelFor('heb'), 'eng+heb');
  assert.equal(modelFor('hin'), 'eng+hin');
  assert.equal(modelFor('ita'), 'ita');
});
test('Spreadsheet export quotes multiline cells, preserves Unicode and defuses formulas', () => {
  const rows = [
    ['编号', 'Item', 'Amount'],
    ['0042', 'a,b', '-20'],
    ['', '=2+2', 'line\nbreak'],
  ];
  assert.equal(coordinate(10, 26), 'AA11');
  assert.equal(serialize(rows, 'csv'), '编号,Item,Amount\r\n0042,"a,b",-20\r\n,\'=2+2,"line\nbreak"');
  assert.deepEqual(JSON.parse(serialize(rows, 'json')), rows);
  assert.ok(serialize(rows, 'md').includes('line<br>break'));
});
