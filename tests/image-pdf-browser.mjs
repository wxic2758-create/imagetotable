import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const origin = new URL(process.env.TEST_URL || 'http://localhost:3231').origin;
const local = ['localhost', '127.0.0.1'].includes(new URL(origin).hostname);
const dir = '.cache/qa/pdf';
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 820 } });
  const errors = [],
    posts = [],
    blocked = [];
  page.setDefaultTimeout(45000);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(response.url());
  });
  await page.route('**/*', (route) => {
    const req = route.request();
    if (req.url().startsWith('http') && new URL(req.url()).origin !== origin) {
      blocked.push(req.url());
      return route.abort();
    }
    if (req.method() !== 'GET') {
      posts.push([req.url(), req.postData()]);
      return route.fulfill({ status: 200, json: { ok: true } });
    }
    return route.continue();
  });
  const path = origin + '/image-to-pdf/';
  const result = await page.goto(path, { waitUntil: 'domcontentloaded' });
  assert.equal(result.status(), 200);
  await page.waitForFunction(() => window.__shipsiteEvents?.length > 0);
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator('h1').textContent(), 'Image to PDF');
  assert.equal(
    await page.locator('link[rel=canonical]').getAttribute('href'),
    'https://imagetotableai.com/image-to-pdf/',
  );
  const graph = JSON.parse(await page.locator('script[type="application/ld+json"]').first().textContent())[
    '@graph'
  ];
  for (const type of ['WebApplication', 'FAQPage', 'BreadcrumbList'])
    assert.ok(graph.some((node) => node['@type'] === type));
  const shot = (name) => page.screenshot({ path: dir + '/' + name + '.png' });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const width = async (w) => {
    await page.setViewportSize({ width: w, height: 840 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), w);
  };
  await shot('start');
  await width(390);
  await shot('mobile');
  const select = page.locator('input[type=file]');
  await select.setInputFiles({ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('broken') });
  await page.locator('.pdfTool [role=alert]').waitFor();
  const jpg = await sharp('public/samples/receipt.png')
    .resize(700, 900, { fit: 'contain', background: 'white' })
    .jpeg()
    .toBuffer();
  const webp = await sharp('public/samples/cities.png').rotate(270).webp().toBuffer();
  await select.setInputFiles([
    { name: 'private-one.png', mimeType: 'image/png', buffer: readFileSync('public/samples/inventory.png') },
    { name: 'private-two.jpg', mimeType: 'image/jpeg', buffer: jpg },
    { name: 'private-three.webp', mimeType: 'image/webp', buffer: webp },
  ]);
  const pages = page.locator('[data-page]');
  await pages.nth(2).waitFor();
  assert.equal(await page.locator('.pdfTool [role=alert]').count(), 0);
  await button('Rotate page 3').click();
  await button('Move page 3 earlier').click();
  assert.deepEqual(await page.locator('.pdfName bdi').allTextContents(), [
    'private-one.png',
    'private-three.webp',
    'private-two.jpg',
  ]);
  await page.getByLabel('Page size').selectOption('a4');
  await page.getByLabel('Margin').selectOption('12');
  for (const w of [320, 360, 390, 768, 1061, 1280]) {
    await width(w);
    if (w === 390) await shot('pages-mobile');
  }
  await shot('pages');
  const download = async (name) => {
    const pending = page.waitForEvent('download');
    await page.locator('[data-tool-primary]').click();
    const file = await pending;
    assert.equal(file.suggestedFilename(), 'images.pdf');
    const target = dir + '/' + name + '.pdf';
    await file.saveAs(target);
    const bytes = readFileSync(target);
    assert.equal(bytes.includes(Buffer.from('private-')), false);
    const doc = await PDFDocument.load(bytes);
    return doc.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())]);
  };
  const dims = await download('batch');
  console.log('A4', dims);
  assert.deepEqual(dims, [
    [842, 595],
    [842, 595],
    [595, 842],
  ]);
  await button('Share').click();
  assert.equal(await page.locator('dialog[open] input').inputValue(), path + '?utm_source=shared_tool');
  await page.keyboard.press('Escape');
  if (local) {
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
    const issues = await page.evaluate(async () =>
      (
        await window.axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        })
      ).violations.map((v) => [v.id, v.nodes[0].target]),
    );
    assert.deepEqual(issues, []);
  }
  await pages.nth(2).dragTo(pages.first());
  assert.equal(await page.locator('.pdfName bdi').first().textContent(), 'private-two.jpg');
  await button('Remove page 1').click();
  await button('Remove page 2').click();
  assert.equal(await page.locator('[data-tool-output]').count(), 0);
  await page.getByLabel('Page size').selectOption('letter');
  await page.getByLabel('Orientation').selectOption('portrait');
  await page.getByLabel('Quality').selectOption('small');
  assert.deepEqual(await download('letter'), [[612, 792]]);
  await button('Clear all').click();
  await button('Choose images').waitFor();
  await select.setInputFiles('public/samples/inventory.png');
  await pages.first().waitFor();
  assert.deepEqual(await download('original'), [[750, 263]]);
  assert.deepEqual(errors, []);
  assert.ok(!blocked.some((u) => u.includes('clarity.ms')));
  assert.ok(
    posts.every(([u, d]) => u === origin + '/api/_site/events' && !/private-|inventory.png|base64/.test(d)),
  );
  console.log('PDF conversion, dimensions, reordering, privacy and layouts OK', origin);
} finally {
  await browser.close();
}
