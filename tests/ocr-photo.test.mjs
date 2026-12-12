import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { correction, chooseModel } from '../lib/ocr-auto.ts';
import { photoGrid } from '../lib/photo-grid.ts';

test('Use the document script ahead of the browser language, with hints for shared scripts', () => {
  for (const [script, hint, model] of [
    ['Han', 'eng', 'chi_sim'],
    ['Han', 'chi_tra', 'chi_tra'],
    ['Han', 'jpn', 'jpn'],
    ['Latin', 'chi_sim', 'eng'],
    ['Latin', 'fra', 'fra'],
    ['Cyrillic', 'ukr', 'ukr'],
    ['Cyrillic', 'eng', 'rus'],
    ['Arabic', 'eng', 'ara'],
    ['Korean', 'deu', 'kor'],
    ['Common', 'heb', 'heb'],
    [null, 'eng', 'eng'],
  ])
    assert.equal(chooseModel(script, hint), model);
});

test('Respect correction direction and require confirmation on a short page', () => {
  assert.equal(correction(270, 3.1), 270);
  assert.equal(correction(180, 0.36), 0);
  assert.equal(correction(90, 0.42, true), 90);
  assert.equal(correction(180, 0.1, true), 0);
  assert.equal(correction(null, null), 0);
});

async function raster(input) {
  const { data, info } = await input.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { pixels: new Uint8ClampedArray(data), width: info.width, height: info.height };
}

test('Restore tilted grid and keep original image coordinates', async () => {
  for (const angle of [-3, 3]) {
    const input = await raster(sharp('public/samples/inventory.png').rotate(angle, { background: '#fff' }));
    const grid = photoGrid(input);
    assert.deepEqual(
      grid?.boxes.map((row) => row.length),
      [4, 4, 4, 4],
    );
    const cell = grid.boxes[1][0];
    assert.equal(Math.sign(cell.corners[1].y - cell.corners[0].y), Math.sign(angle));
    for (const {
      location: { x, y, w, h },
    } of grid.boxes.flat()) {
      assert.ok(w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= 1.001 && y + h <= 1.001);
    }
  }
  assert.equal(
    photoGrid({ width: 400, height: 250, pixels: new Uint8ClampedArray(400 * 250 * 4).fill(255) }),
    null,
  );
});

test('Only combine digit columns beneath a shared heading', async () => {
  for (const split of [true, false]) {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="500"><rect width="1000" height="500" fill="white"/><g stroke="black" stroke-width="2">' +
      [50, 150, 250, 350, 450].map((y) => '<path d="M40 ' + y + 'H960"/>').join('') +
      [40, 400, 560, 770, 960].map((x) => '<path d="M' + x + ' 50V450"/>').join('') +
      [590, 620, 650, 680, 710, 740]
        .map((x) => '<path d="M' + x + ' ' + (split ? 100 : 50) + 'V450"/>')
        .join('') +
      '</g></svg>';
    const grid = photoGrid(await raster(sharp(Buffer.from(svg))));
    assert.equal(grid?.boxes[0].length, split ? 4 : 10);
  }
});
