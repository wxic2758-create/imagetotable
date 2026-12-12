// Run PP-OCRv5 on individual quadrilaterals in a dedicated local worker.
// Both the runtime and the model are served by the site.
const root = new URL('/runtime/ocr/', self.location.href).href;
importScripts(root + 'ort.wasm.min.js');
ort.env.wasm.wasmPaths = root;
ort.env.wasm.numThreads = 1;

function crop({ pixels, width: w, height: h }, cell) {
  const [a, b, c, d] = cell.corners;
  const width = cell.width,
    height = cell.height;
  const grey = new Uint8Array(width * height),
    ink = new Uint8Array(width * height);
  let pen = 0,
    dark = 0;
  const margin = Math.max(2, Math.round(Math.min(width, height) * 0.06));
  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const sx = Math.round((1 - u) * ((1 - v) * a.x + v * c.x) + u * ((1 - v) * b.x + v * d.x));
      const sy = Math.round((1 - u) * ((1 - v) * a.y + v * c.y) + u * ((1 - v) * b.y + v * d.y));
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      const i = 4 * (sx + sy * w),
        j = y * width + x;
      const r = pixels[i],
        g = pixels[i + 1],
        blue = pixels[i + 2];
      const contrast = Math.max(0, Math.min(255, (179 - (r + 2 * g + blue) / 4) * 2.1));
      if (blue - r > 12 && blue - g > 12 && r >= g - 3 && r < 169) {
        ink[j] = Math.min(255, Math.max(contrast, (blue - r) * 4));
        pen++;
      }
      if (x < margin || x >= width - margin || y < margin || y >= height - margin) continue;
      grey[j] = contrast;
      if (contrast > 70) dark++;
    }
  }
  const handwritten = pen > Math.max(12, 0.005 * width * height) && pen > dark * 0.32;
  const mono = handwritten ? ink : grey;
  let left = width,
    top = height,
    right = 0,
    bottom = 0,
    n = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (mono[y * width + x] < 80) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      n++;
    }
  if (n < Math.max(10, width * height * 0.002) || bottom - top < 5 || right - left < 2) return null;
  return { mono, width, height, left, top, right, bottom, handwritten };
}

function prepare(patch, padding = 4) {
  const { left, top, right, bottom, mono, width } = patch;
  const ch = bottom - top + 1,
    cw = right - left + 1;
  const scaled = Math.min(800, Math.max(8, Math.round(((48 - padding * 2) * cw) / ch)));
  const outWidth = Math.max(32, Math.ceil((scaled + padding * 2) / 8) * 8);
  const area = outWidth * 48;
  const values = new Float32Array(3 * area).fill(1);
  for (let y = padding; y < 48 - padding; y++)
    for (let x = 0; x < scaled; x++) {
      const py = top + Math.floor(((y - padding + 0.5) * ch) / (48 - padding * 2));
      const px = left + Math.floor(((x + 0.5) * cw) / scaled);
      const val = 1 - mono[py * width + px] / 127.5;
      const idx = y * outWidth + padding + x;
      values[idx] = values[idx + area] = values[idx + area * 2] = val;
    }
  return new ort.Tensor('float32', values, [1, 3, 48, outWidth]);
}

async function read(session, dict, patch, padding = 4) {
  const input = prepare(patch, padding);
  const outputs = await session.run({ [session.inputNames[0]]: input });
  const out = outputs[session.outputNames[0]];
  const [batch, steps, classes] = out.dims;
  if (batch !== 1 || classes !== dict.length) throw Error('OCR dictionary mismatch');
  let last = 0,
    score = 0,
    count = 0,
    text = '';
  const probs = out.data;
  for (let t = 0; t < steps; t++) {
    let best = 0;
    const base = t * classes;
    for (let j = 1; j < classes; j++) if (probs[base + j] > probs[base + best]) best = j;
    if (best && best !== last) {
      text += dict[best];
      score += probs[base + best];
      count++;
    }
    last = best;
  }
  input.dispose();
  out.dispose();
  return { text: text.trim(), confidence: count ? score / count : 0 };
}

// Small context changes can alter a handwritten prediction. Prefer agreement
// and keep uncertain marks out of the exported text.
async function predict(session, dict, patch, heading) {
  if (!patch) return { text: '', weak: false };
  const numeric = /^(数量|數量|单价|單價|金额|金額|qty|quantity|unit price|price|amount|total)$/i.test(
    heading,
  );
  const predictions = [await read(session, dict, patch)];
  if (patch.handwritten || predictions[0].confidence < 0.86) {
    for (const pad of [2, 6]) predictions.push(await read(session, dict, patch, pad));
  }
  const candidates = new Map();
  for (const prediction of predictions) {
    let { text, confidence } = prediction;
    if (!text || !/[\p{L}\p{N}]/u.test(text)) continue;
    if (patch.handwritten && numeric) {
      // A stray stroke can overlap the currency symbol. Preserve decimal
      // points and signs. Never reconstruct a missing digit from the total.
      if (/^(金额|金額)$/.test(heading)) text = text.replace(/^[¥￥$\p{Script=Han}](?=\d)/u, '');
      if (!/^[+\-¥￥$€£]?[\d,.]+%?$/.test(text)) continue;
    }
    const prior = candidates.get(text);
    candidates.set(text, {
      text,
      confidence: Math.max(prior?.confidence || 0, confidence),
      votes: (prior?.votes || 0) + 1,
    });
  }
  const rank = (c) => c.confidence + 0.12 * (c.votes - 1);
  const best = Array.from(candidates.values()).sort((a, b) => rank(b) - rank(a))[0];
  if (!best) return { text: '', weak: true };
  // Short cursive strokes can look like Latin letters in a non-Latin column.
  if (
    patch.handwritten &&
    /\p{Script=Han}/u.test(heading) &&
    /^[a-z]{1,3}$/i.test(best.text) &&
    best.confidence < 0.99
  )
    return { text: '', weak: true };
  const threshold = patch.handwritten ? (numeric ? (best.votes > 1 ? 0.45 : 0.73) : 0.9) : 0.53;
  return {
    text: best.confidence >= threshold ? best.text : '',
    weak: patch.handwritten || best.confidence < 0.87 || candidates.size > 1,
  };
}

async function recognize(session, dict, raster, boxes, progress) {
  const rows = [];
  let completed = 0;
  for (const row of boxes) {
    const cells = [];
    for (const cell of row) {
      const patch = crop(raster, cell);
      const prediction = await predict(session, dict, patch, rows[0]?.[cells.length].text || '');
      cells.push({ ...cell.location, ...prediction });
      progress(++completed);
    }
    rows.push(cells);
  }
  while (rows.length > 1 && rows.at(-1).every((cell) => !cell.text)) rows.pop();
  return rows;
}

self.onmessage = async ({ data: { raster, boxes } }) => {
  try {
    const res = await fetch(root + 'ppocrv5_dict.txt');
    if (!res.ok) throw Error('Dictionary unavailable');
    const dict = ['', ...(await res.text()).split(/\r?\n/).filter(Boolean)];
    const session = await ort.InferenceSession.create(root + 'PP-OCRv5_mobile_rec_infer.onnx', {
      executionProviders: ['wasm'],
    });
    try {
      const rows = await recognize(session, dict, raster, boxes, (completed) =>
        self.postMessage({ completed }),
      );
      self.postMessage({ rows });
    } finally {
      await session.release();
    }
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
