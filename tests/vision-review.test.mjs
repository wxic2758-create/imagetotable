import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isVisionRows, locateVisionRows } from '../lib/vision-review.ts';

test('Vision result keeps original strings and only links unambiguous local source locations', () => {
  const cell = (text, x) => ({ text, x, y: 0.2, w: 0.1, h: 0.05 });
  const local = [[cell('0042', 0.1), cell('Cable kit', 0.3), cell('12', 0.7)], [cell('0187', 0.1), cell('Bracket', 0.3), cell('12', 0.7)]];
  const rows = [['0042', 'Cable\nkit', '12'], ['0187', 'New value', '']];
  const result = locateVisionRows(rows, local);
  assert.deepEqual(result.map(row => row.map(cell => cell.text)), rows);
  assert.equal(result[0][0].x, 0.1);
  assert.equal(result[0][1].x, 0.3);
  assert.equal(result[0][2].w, 0, 'duplicate values cannot be located confidently');
  assert.equal(result[1][1].w, 0, 'unmatched AI text must have no fabricated box');
  assert.equal(result[1][2].w, 0);
  assert.ok(isVisionRows(rows));
  assert.ok(!isVisionRows([['0042'], [42]]));
  assert.ok(!isVisionRows([['0042'], []]));
});
