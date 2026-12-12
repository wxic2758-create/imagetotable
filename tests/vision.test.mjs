import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { visionConfig, visionExtract } from '../backend/vision.mjs';

const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1IAAAAASUVORK5CYII=';
const origin = 'https://imagetotableai.com';
const headers = { 'content-type': 'application/json', origin, 'CF-Connecting-IP': '192.0.2.1' };
const replyRows = rows => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ rows }) } }] });
const request = (body = { image }, extraHeaders = {}) => new Request(`${origin}/api/vision/extract`, {
  method: 'POST', headers: { ...headers, ...extraHeaders }, body: JSON.stringify(body),
});

// Execute production D1 SQL against actual SQLite (D1 uses SQLite). This tests
// the global/client reservations together without connecting to Cloudflare.
function testEnvironment(t, run = async () => replyRows([['Item', 'SKU'], ['Paper', '0042']])) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0002_events.sql', import.meta.url), 'utf8'));
  t.after(() => db.close());
  let calls = 0;
  const env = {
    VISION_ENABLED: 'true',
    AI: { run: async (...args) => { calls++; return run(...args); } },
    DB: {
      prepare: sql => ({ bind: (...args) => ({ run: async () => {
        const statement = db.prepare(sql);
        // Numbered ?N params are named arguments in Node's SQLite wrapper.
        const params = Object.fromEntries(args.map((value, i) => [`?${i + 1}`, value]));
        return { meta: { changes: Number(statement.run(params).changes) } };
      } }) }),
    },
  };
  return { env, calls: () => calls, counts: () => db.prepare('SELECT bucket, hits, expires FROM event_limits ORDER BY bucket').all() };
}

test('feature disabled until explicit opt-in, AI and DB bindings are present', async t => {
  const { env, calls } = testEnvironment(t);
  const cfg = () => new Request(`${origin}/api/vision/config`);
  for (const overridden of [{ VISION_ENABLED: undefined }, { VISION_ENABLED: 'false' }, { AI: undefined }, { DB: undefined }]) {
    const configuration = { ...env, ...overridden };
    assert.deepEqual(await visionConfig(cfg(), configuration).json(), { available: false, provider: 'cloudflare' });
    assert.equal((await visionExtract(request(), configuration)).status, 503);
  }
  assert.deepEqual(await visionConfig(cfg(), env).json(), { available: true, provider: 'cloudflare' });
  assert.equal(visionConfig(new Request(`${origin}/api/vision/config`, { method: 'POST' }), env).status, 405);
  assert.equal(calls(), 0);
});

test('sends image to documented multimodal model and preserves strings and blank cells', async t => {
  const expected = [['SKU', 'Quantity', 'Comment'], ['0042', '08', ''], ['0187', '0', 'x']];
  const { env, calls } = testEnvironment(t, async (model, payload) => {
    assert.equal(model, '@cf/qwen/qwen3.8-27b');
    assert.deepEqual(payload.messages[1].content[1], { type: 'image_url', image_url: { url: image } });
    assert.equal(payload.response_format.type, 'json_schema');
    assert.equal(payload.store, false);
    assert.equal(payload.stream, false);
    assert.equal(payload.max_completion_tokens, 6144);
    assert.match(payload.messages[0].content, /leading zeros/);
    assert.match(payload.messages[1].content[0].text, /SKU/);
    return replyRows(expected);
  });
  const response = await visionExtract(request({ image, fields: expected[0] }), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { rows: expected });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(calls(), 1);
});

test('rejects invalid and oversized inputs before consuming quota or calling AI', async t => {
  const { env, calls, counts } = testEnvironment(t);
  const badSize = Buffer.from(image.split(',')[1], 'base64');
  badSize.writeUInt32BE(5000, 16);
  for (const body of [null, [], { image: 'https://example.com/image.png' }, { image: 'data:image/png;base64,ZmFrZQ==' }, { image: `data:image/png;base64,${badSize.toString('base64')}` }, { image, fields: [''] }, { image, fields: ['Name', 'name'] }, { image, fields: Array(21).fill('x') }, { image, model: 'custom' }]) {
    assert.equal((await visionExtract(request(body), env)).status, 400);
  }
  assert.equal((await visionExtract(request({ image }, { 'content-length': '6000000' }), env)).status, 413);
  assert.equal((await visionExtract(request({ image }, { origin: 'https://wrong.example' }), env)).status, 403);
  assert.equal((await visionExtract(request({ image }, { 'content-type': 'text/plain' }), env)).status, 415);
  assert.equal((await visionExtract(request({ image }, { 'CF-Connecting-IP': '' }), env)).status, 503);
  assert.equal((await visionExtract(new Request(`${origin}/api/vision/extract`), env)).status, 405);
  assert.equal(calls(), 0);
  assert.equal(counts().length, 0);
});

test('accepts JPEG and enforces streaming body limit without a content length', async t => {
  const { env, calls } = testEnvironment(t);
  const jpeg = await sharp({ create: { width: 32, height: 16, channels: 3, background: 'white' } }).jpeg().toBuffer();
  assert.equal((await visionExtract(request({ image: `data:image/jpeg;base64,${jpeg.toString('base64')}` }), env)).status, 200);
  const block = new Uint8Array(1_000_000).fill(65);
  let emitted = 0;
  const body = new ReadableStream({
    pull(controller) { if (emitted++ < 10) controller.enqueue(block); else controller.close(); },
  });
  const huge = new Request(`${origin}/api/vision/extract`, { method: 'POST', headers, body, duplex: 'half' });
  assert.equal((await visionExtract(huge, env)).status, 413);
  assert.ok(emitted < 10);
  assert.equal(calls(), 1);
});

test('rejects malformed or truncated model outputs without coercion or fabricated data', async t => {
  let result;
  const { env } = testEnvironment(t, async () => result);
  const cases = [
    [replyRows([['Id'], [42]]), 502],
    [replyRows([['Id', 'Amount'], ['42']]), 502],
    [{ choices: [{ finish_reason: 'length', message: { content: '{"rows":[["partial"]]}' } }] }, 502],
    [replyRows([]), 422],
    [replyRows([['', '']]), 422],
    [replyRows([['Correct header']]), 422, ['Correct header']],
    [replyRows([['Wrong header'], ['0012']]), 502, ['Correct header']],
    [{ choices: [{ finish_reason: 'stop', message: { content: 'Here is a table: {"rows":[["X"]]}' } }] }, 502],
  ];
  for (let i = 0; i < cases.length; i++) {
    const [output, expectedStatus, fields] = cases[i];
    result = output;
    const response = await visionExtract(request({ image, fields }, { 'CF-Connecting-IP': `192.0.2.${i + 2}` }), env);
    assert.equal(response.status, expectedStatus);
  }
});

test('enforces simultaneous client and global daily quota in one atomic reservation', async t => {
  const { env, calls, counts } = testEnvironment(t);
  const clientResponses = await Promise.all(Array.from({ length: 10 }, () => visionExtract(request(), env)));
  assert.equal(clientResponses.filter(r => r.status === 200).length, 3);
  assert.equal(clientResponses.filter(r => r.status === 429).length, 7);
  assert.equal(calls(), 3);
  assert.deepEqual(counts().map(row => row.hits), [3, 3]);
  const responses = await Promise.all(Array.from({ length: 60 }, (_, i) => visionExtract(request({ image }, { 'CF-Connecting-IP': `192.0.2.${i + 2}` }), env)));
  assert.equal(responses.filter(r => r.status === 200).length, 47);
  assert.equal(responses.filter(r => r.status === 429).length, 13);
  assert.equal(calls(), 50);
  assert.equal(counts().find(row => row.bucket.startsWith('vision:global:')).hits, 50);
  assert.equal(counts().filter(row => row.bucket.startsWith('vision:client:')).reduce((sum, row) => sum + row.hits, 0), 50);
  assert.ok(!counts().some(row => row.bucket.includes('192.0.2.')));
});

test('fails closed on missing quota storage and redacts provider failures', async t => {
  const { env, calls } = testEnvironment(t, async () => { throw new Error('private provider payload'); });
  const unavailable = await visionExtract(request(), { ...env, DB: { prepare() { throw new Error('unavailable'); } } });
  assert.equal(unavailable.status, 503);
  assert.equal(calls(), 0);
  const failed = await visionExtract(request(), env);
  assert.equal(failed.status, 502);
  assert.deepEqual(await failed.json(), { error: 'vision_failed' });
  assert.equal(calls(), 1);
});
