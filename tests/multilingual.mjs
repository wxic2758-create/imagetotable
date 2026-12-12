// Reproducible clean, synthetic tables. Actual glyphs depend on system fonts.
import { modelFor, modelConfig } from '../lib/ocr-language.ts';
import { chromium } from 'playwright';
import { createWorker, PSM } from 'tesseract.js';
import sharp from 'sharp';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { buildReviewGrid, detectTableColumns } from '../lib/ocr-grid.ts';
import { recognizePage } from '../lib/ocr-recognition.ts';

const samples = {
  eng: 'City Price London Paris',
  ara: 'المدينة السعر دبي عمان',
  cat: 'Ciutat Preu Barcelona Girona',
  ces: 'Město Cena Praha Brno',
  dan: 'By Pris Aarhus Odense',
  deu: 'Stadt Preis München Köln',
  ell: 'Πόλη Τιμή Αθήνα Πάτρα',
  spa: 'Ciudad Precio Málaga Cádiz',
  fin: 'Kaupunki Hinta Helsinki Turku',
  fra: 'Ville Prix Orléans Lyon',
  heb: 'עיר מחיר חיפה ירושלים',
  hin: 'शहर मूल्य दिल्ली मुंबई',
  hrv: 'Grad Cijena Zagreb Split',
  hun: 'Város Ár Budapest Szeged',
  ind: 'Kota Harga Jakarta Medan',
  ita: 'Città Prezzo Torino Milano',
  jpn: '都市 価格 東京 大阪',
  kor: '도시 가격 서울 부산',
  msa: 'Bandar Harga Kuching Melaka',
  nld: 'Stad Prijs Utrecht Delft',
  nor: 'By Pris Oslo Bergen',
  pol: 'Miasto Cena Łódź Kraków',
  por: 'Cidade Preço Lisboa Porto',
  ron: 'Oraș Preț Iași Brașov',
  rus: 'Город Цена Москва Казань',
  slk: 'Mesto Cena Košice Nitra',
  swe: 'Stad Pris Malmö Umeå',
  tha: 'เมือง ราคา กรุงเทพ ภูเก็ต',
  tur: 'Şehir Fiyat İzmir Bursa',
  ukr: 'Місто Ціна Київ Львів',
  vie: 'Thành_phố Giá Huế Đà_Nẵng',
  chi_sim: '城市 价格 北京 上海',
  chi_tra: '城市 價格 臺北 高雄',
};
const models = new Set(
  Object.values(JSON.parse(readFileSync('lib/languages.json'))).map(([, model]) => model),
);
assert.deepEqual(new Set(Object.keys(samples)), models);
const results = [];
mkdirSync('.cache/ocr', { recursive: true });
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' });
try {
  const page = await browser.newPage();
  for (const model of models) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(model)) continue;
    const [city, price, a, b] = samples[model].split(' ').map((s) => s.replaceAll('_', ' '));
    const expected = [
      [city, price],
      [a, '120'],
      [b, '350'],
    ];
    const encoded = await page.evaluate(
      ({ model, expected }) => {
        const canvas = document.createElement('canvas');
        canvas.width = 840;
        canvas.height = 340;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, 840, 340);
        ctx.strokeStyle = '#6e788e';
        ctx.lineWidth = 2;
        ctx.fillStyle = '#132134';
        ctx.font = '36px Arial, sans-serif';
        ctx.textAlign = 'center';
        canvas.lang = { chi_sim: 'zh-CN', chi_tra: 'zh-TW', jpn: 'ja', kor: 'ko' }[model] || '';
        expected.forEach((row, r) =>
          row.forEach((word, c) => {
            ctx.strokeRect(20 + c * 400, 20 + r * 100, 400, 100);
            ctx.fillText(word, 220 + c * 400, 82 + r * 100);
          }),
        );
        return canvas.toDataURL().split(',')[1];
      },
      { model, expected },
    );
    const png = Buffer.from(encoded, 'base64');
    writeFileSync('.cache/ocr/' + model + '.png', png);
    const pixels = new Uint8ClampedArray(await sharp(png).ensureAlpha().raw().toBuffer());
    const raster = { pixels, width: 840, height: 340 };
    const columns = detectTableColumns(pixels, 840, 340);
    const worker = await createWorker(
      modelFor(model),
      1,
      { langPath: process.cwd() + '/public/runtime/ocr', cacheMethod: 'none' },
      modelConfig(model),
    );
    try {
      const read = async ({ width, height, pixels }, mode) => {
        await worker.setParameters({
          tessedit_pageseg_mode: { auto: PSM.AUTO, block: PSM.SINGLE_BLOCK, sparse: PSM.SPARSE_TEXT }[mode],
        });
        const image = await sharp(Buffer.from(pixels), { raw: { width, height, channels: 4 } })
          .png()
          .toBuffer();
        const { data } = await worker.recognize(image, {}, { blocks: true });
        return {
          words: (data.blocks || []).flatMap((b) =>
            b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)),
          ),
          confidence: data.confidence,
        };
      };
      const { words } = await recognizePage(raster, columns, read);
      const actual = buildReviewGrid(words, 840, 340, columns).map((row) => row.map((cell) => cell.text));
      const score = expected.flat().filter((text, i) => actual[Math.floor(i / 2)]?.[i % 2] === text).length;
      console.log(model, score, JSON.stringify(actual));
      results.push({ model, expected, actual, score });
    } finally {
      await worker.terminate();
    }
  }
} finally {
  await browser.close();
}
writeFileSync('.cache/ocr/results.json', JSON.stringify(results, null, 2));
console.log(
  'Exact cells',
  results.reduce((sum, r) => sum + r.score, 0),
  '/',
  results.length * 6,
);
assert.ok(results.every((r) => r.actual.flat().some(Boolean)));
if (results.length === models.size) {
  assert.ok(
    results.every((r) => r.actual.length === 3 && r.actual.every((row) => row.length === 2)),
    'Unexpected table dimensions',
  );
  assert.ok(
    results.reduce((sum, r) => sum + r.score, 0) >= 190,
    'Check recognition regressions and available system fonts',
  );
}
