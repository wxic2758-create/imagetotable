import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import jsQR from 'jsqr';
import xlsx from 'xlsx';
const require = createRequire(import.meta.url);
const root = process.env.TEST_URL || 'http://localhost:3231/';
const origin = new URL(root).origin;
assert.ok(['localhost', '127.0.0.1'].includes(new URL(root).hostname), 'Use a local Worker for these tests.');
mkdirSync('.cache/qa', { recursive: true });
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' });
const page = await browser.newPage({
  viewport: { width: 1366, height: 768 },
  permissions: ['clipboard-read', 'clipboard-write'],
});
const errors = [],
  posts = [],
  external = [],
  failures = [];
page.setDefaultTimeout(12000);
page.on('pageerror', (err) => errors.push(err.message));
page.on('response', (res) => {
  if (res.status() >= 400) failures.push([res.status(), res.url()]);
});
await page.route('**/*', async (route) => {
  const req = route.request();
  if (req.url().startsWith('http') && new URL(req.url()).origin !== origin) {
    external.push(req.url());
    return route.abort();
  }
  if (req.method() === 'POST') posts.push([req.url(), req.postData()]);
  await route.continue();
});
const loc = (sel) => page.locator(sel).first();
const click = (sel) => loc(sel).click();
const shot = async (name, fullPage = false) =>
  page.screenshot({ path: '.cache/qa/' + name + '.png', fullPage });
const a11y = async (name) => {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  const report = await page.evaluate(async () =>
    (
      await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })
    ).violations.map((v) => [v.id, v.nodes.map((n) => n.target).slice(0, 6)]),
  );
  if (report.length) console.log(name, 'axe', JSON.stringify(report));
  return report;
};
const audit = [];
const width = async (w) => {
  await page.setViewportSize({ width: w, height: w > 800 ? 768 : 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), w);
};
const output = async () => {
  await loc('[data-tool-output]').waitFor();
  await page.waitForTimeout(160);
};
const cell = (id) => loc('[data-cell="' + id + '"]');
const download = async (sel) => {
  const pending = page.waitForEvent('download');
  await click(sel);
  return await (await pending).path();
};
const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
try {
  await page.addInitScript(() => {
    if (location.protocol.startsWith('http')) localStorage.setItem('itt-ocr', 'fra');
  });
  await page.goto(root);
  await page.waitForFunction(() => window.__shipsiteEvents?.length > 0);
  assert.equal(await page.locator('.quickLang option').count(), 34);
  assert.equal(await loc('.quickLang select').inputValue(), 'auto');
  await shot('home', true);
  audit.push(...(await a11y('home')));
  for (const w of [320, 375, 390, 768, 1024, 1366]) {
    await width(w);
    if (w === 390) await shot('mobile', true);
  }
  await click('.proofPicks button:nth-child(2)');
  assert.equal(await loc('.proof strong').innerText(), 'D3');
  await click('[data-sample=inventory]');
  await output();
  assert.equal(await cell('A2').textContent(), '0042');
  assert.equal(await cell('D3').textContent(), '');
  await shot('review');
  audit.push(...(await a11y('review')));
  await width(390);
  await shot('mobile-review', true);
  await width(1366);
  await click('.confirm');
  assert.equal(await loc('[data-source-focus]').getAttribute('data-coordinate'), 'A3');
  await cell('A2').click();
  await loc('textarea').fill('0080');
  await loc('textarea').press('Enter');
  await click('.exports .button');
  assert.match(await clipboard(), /0080/);
  await click('.review .iconButton');
  assert.equal(await cell('A2').textContent(), '0042');
  for (const f of ['xlsx', 'csv', 'md', 'json']) {
    await loc('.exports select').selectOption(f);
    const file = await download('.exports .primary');
    if (f === 'xlsx') {
      const sheet = xlsx.readFile(file).Sheets.Table;
      assert.equal(sheet.A2.v, '0042');
      assert.equal(sheet.A2.t, 's');
    } else assert.ok(readFileSync(file, 'utf8').includes('0042'));
  }
  await click('.win .shareButton');
  await page.waitForTimeout(350);
  await shot('share');
  audit.push(...(await a11y('share')));
  await click('dialog[open] .primary');
  const url = await clipboard();
  assert.equal(url, root + '?utm_source=shared_sample#sample-inventory');
  const card = await download('dialog[open] .actions button:last-child');
  const { data, info } = await sharp(card).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data, url);
  await page.keyboard.press('Escape');
  await page.goto('about:blank');
  await page.goto(url);
  await output();
  assert.equal(await cell('C3').textContent(), '08');
  await loc('input[type=file]').setInputFiles(['public/samples/inventory.png', 'public/samples/sales.pdf']);
  await click('[data-tool-primary]');
  await output();
  assert.equal(await cell('A2').textContent(), '0042');
  await click('.exports button');
  await click('.continue');
  await page.waitForFunction(() => document.querySelector('[data-cell="D5"]')?.textContent === '1750');
  assert.equal(await cell('A1').textContent(), 'Region');
  await click('.fileBar .iconButton');
  // These are uploaded files, with no built-in sample language hint.
  const sideways = await sharp('public/samples/cities.png').rotate(90).png().toBuffer();
  const tilted = await sharp('public/samples/inventory.png')
    .rotate(3, { background: '#fff' })
    .png()
    .toBuffer();
  await loc('input[type=file]').setInputFiles([
    { name: 'one.png', mimeType: 'image/png', buffer: sideways },
    { name: 'two.png', mimeType: 'image/png', buffer: tilted },
  ]);
  assert.equal(await loc('.settings select').inputValue(), 'auto');
  await click('[data-tool-primary]');
  await output();
  assert.equal(await cell('A3').textContent(), '上海');
  assert.equal(await loc('.source img').evaluate((img) => img.naturalWidth > img.naturalHeight), true);
  await click('.exports button');
  await click('.continue');
  await page.waitForFunction(() => document.querySelector('[data-cell="A2"]')?.textContent === '0042');
  assert.equal(await cell('C3').textContent(), '08');
  assert.equal(await cell('D3').textContent(), '');
  assert.equal(await page.locator('[data-cell]').count(), 16);
  await click('.fileBar .iconButton');
  await loc('.quickLang select').selectOption('chi_sim');
  await loc('input[type=file]').setInputFiles('public/samples/cities.png');
  assert.equal(await loc('.settings select').inputValue(), 'chi_sim');
  await click('[data-tool-primary]');
  await output();
  assert.equal(await cell('A3').textContent(), '上海');
  await shot('chinese');
  await click('.exports button');
  await click('.win .shareButton');
  assert.equal(await loc('dialog[open] input').inputValue(), url);
  await page.keyboard.press('Escape');
  await page.reload();
  await page.waitForFunction(() => document.querySelector('.quickLang select')?.value === 'chi_sim');
  await click('[data-sample=receipt]');
  await output();
  assert.equal(await cell('D2').textContent(), '$63.00');
  for (const route of [
    'image-to-pdf',
    'image-to-excel',
    'receipt-to-excel',
    'pdf-to-table',
    'table-ocr-languages',
    'contact',
    'pricing',
    'terms',
    'privacy',
  ]) {
    await page.goto(root + route + '/');
    await width(360);
    await width(1280);
    assert.equal(await page.locator('h1').count(), 1);
    assert.equal(
      await loc('link[rel=canonical]').getAttribute('href'),
      'https://imagetotableai.com/' + route + '/',
    );
    await page.evaluate(() =>
      document
        .querySelectorAll('script[type="application/ld+json"]')
        .forEach((s) => JSON.parse(s.textContent)),
    );
    audit.push(...(await a11y(route)));
  }
  await click('a[href="/table-ocr-languages/"]');
  await click('.guideLinks a');
  await output();
  assert.equal(await cell('A2').textContent(), '北京');
  assert.ok(posts.length > 0);
  assert.ok(
    posts.every(
      ([u, data]) =>
        u === root + 'api/_site/events' && !/cities.png|inventory.png|0042|0080|上海|Northwind/.test(data),
    ),
  );
  assert.deepEqual(external, []);
  console.log(
    'Browser flow completed',
    posts.length,
    'event requests. Errors',
    errors,
    'HTTP',
    failures,
    'axe',
    audit.length,
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(failures, []);
  assert.deepEqual(audit, []);
} finally {
  await browser.close();
}
