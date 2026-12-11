import type { Word } from 'tesseract.js';
import type { TableColumns } from './ocr-grid';

export type Raster = { pixels: Uint8ClampedArray; width: number; height: number };
export type PageMode = 'auto' | 'block' | 'sparse';
export type PageRead = { words: Word[]; confidence: number };
type ReadPage = (raster: Raster, mode: PageMode) => Promise<PageRead>;

function luminance(pixels: Uint8ClampedArray, offset: number) {
  const a = pixels[offset + 3] / 255;
  return Math.round((pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114) * a + 255 * (1 - a));
}

function percentile(hist: Uint32Array, count: number, fraction: number) {
  let seen = 0;
  for (let i = 0; i < hist.length; i++) {
    seen += hist[i];
    if (seen >= count * fraction) return i;
  }
  return 255;
}

/** Remove detected, continuous table rules before recognizing text. Keep geometry in the original view. */
export function enhanceRaster(source: Raster, columns: TableColumns | null): Raster {
  const { pixels, width, height } = source;
  const grey = new Uint8Array(width * height);
  const histogram = new Uint32Array(256);
  const ruled = columns?.rowBoundaries && columns.rowBoundaries.length >= 3 ? columns : null;
  const xMask = new Uint8Array(width);
  const yMask = new Uint8Array(height);
  const radius = Math.max(2, Math.min(3, Math.round(Math.max(width, height) / 350)));
  if (ruled) {
    for (const x of ruled.boundaries) {
      for (let j = Math.max(0, Math.round(x) - radius); j <= Math.min(width - 1, Math.round(x) + radius); j++) xMask[j] = 1;
    }
    for (const y of ruled.rowBoundaries!) {
      for (let j = Math.max(0, Math.round(y) - radius); j <= Math.min(height - 1, Math.round(y) + radius); j++) yMask[j] = 1;
    }
  }
  const left = ruled?.boundaries[0] ?? 0;
  const right = ruled?.boundaries.at(-1) ?? width;
  let total = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const v = luminance(pixels, i * 4);
      const onRule = ruled && ((xMask[x] && y >= ruled.top - radius && y <= ruled.bottom + radius) || (yMask[y] && x >= left - radius && x <= right + radius));
      grey[i] = onRule ? 255 : v;
      if (!onRule) { histogram[v]++; total++; }
    }
  }
  const paper = percentile(histogram, total, 0.92);
  const ink = Math.min(percentile(histogram, total, 0.008), paper - 36);
  const span = Math.max(36, paper - ink);
  for (let i = 0; i < grey.length; i++) grey[i] = Math.max(0, Math.min(255, Math.round((grey[i] - ink) * 255 / span)));
  // Small screenshots benefit from more pixels per character. Do not enlarge full pages indefinitely.
  const scale = Math.min(2.3, Math.max(1, 1000 / Math.max(width, height)));
  const outWidth = Math.max(1, Math.round(width * scale));
  const outHeight = Math.max(1, Math.round(height * scale));
  const result = new Uint8ClampedArray(outWidth * outHeight * 4);
  for (let y = 0; y < outHeight; y++) {
    const sy = Math.max(0, Math.min(height - 1, (y + 0.5) * height / outHeight - 0.5));
    const y0 = Math.floor(sy), y1 = Math.min(height - 1, y0 + 1), fy = sy - y0;
    for (let x = 0; x < outWidth; x++) {
      const sx = Math.max(0, Math.min(width - 1, (x + 0.5) * width / outWidth - 0.5));
      const x0 = Math.floor(sx), x1 = Math.min(width - 1, x0 + 1), fx = sx - x0;
      const value = grey[y0 * width + x0] * (1 - fx) * (1 - fy) + grey[y0 * width + x1] * fx * (1 - fy) + grey[y1 * width + x0] * (1 - fx) * fy + grey[y1 * width + x1] * fx * fy;
      const offset = (y * outWidth + x) * 4;
      result[offset] = result[offset + 1] = result[offset + 2] = value;
      result[offset + 3] = 255;
    }
  }
  return { pixels: result, width: outWidth, height: outHeight };
}

function clean(read: PageRead): PageRead {
  return { ...read, words: read.words.filter(word => word.text.trim() && word.bbox.x1 > word.bbox.x0 && word.bbox.y1 > word.bbox.y0) };
}

function wordQuality(word: Word) {
  const length = word.text.trim().length;
  const confidence = Math.max(0, Math.min(100, word.confidence || 0)) / 100;
  return length * (confidence * confidence);
}

function score(read: PageRead, columns: TableColumns | null) {
  const quality = read.words.reduce((sum, word) => sum + wordQuality(word), 0);
  if (!columns?.rowBoundaries) return quality;
  const occupied = new Set<string>();
  for (const word of read.words) {
    if (word.confidence < 40) continue;
    const x = (word.bbox.x0 + word.bbox.x1) / 2, y = (word.bbox.y0 + word.bbox.y1) / 2;
    const c = columns.boundaries.findIndex((left, i) => left <= x && x < columns.boundaries[i + 1]);
    const r = columns.rowBoundaries.findIndex((top, i, rows) => top <= y && y < rows[i + 1]);
    if (r >= 0 && c >= 0) occupied.add(`${r}:${c}`);
  }
  return quality + occupied.size * 3;
}

function mapRead(read: PageRead, from: Raster, to: Raster): PageRead {
  const map = (box: Word['bbox']) => ({ x0: box.x0 * to.width / from.width, y0: box.y0 * to.height / from.height, x1: box.x1 * to.width / from.width, y1: box.y1 * to.height / from.height });
  return { ...read, words: read.words.map(word => ({ ...word, bbox: map(word.bbox), symbols: (word.symbols || []).map(symbol => ({ ...symbol, bbox: map(symbol.bbox) })) })) };
}

/** First preserve the original image, then compare a targeted, normalized pass when evidence suggests it may help. */
export async function recognizePage(source: Raster, columns: TableColumns | null, readPage: ReadPage, onRefine?: () => void, isCurrent = () => true) {
  const original = clean(await readPage(source, 'auto'));
  let best = original;
  const small = Math.max(source.width, source.height) < 950;
  const lowQuality = original.confidence < 86 || original.words.some(word => word.confidence < 45);
  const completeRules = Boolean(columns?.rowBoundaries && columns.rowBoundaries.length >= 3);
  if (isCurrent() && (small || lowQuality || !original.words.length || completeRules && original.words.length < 20)) {
    onRefine?.();
    try {
      const enhanced = enhanceRaster(source, columns);
      const candidate = mapRead(clean(await readPage(enhanced, completeRules ? 'block' : 'auto')), enhanced, source);
      if (score(candidate, columns) > score(best, columns) * 1.04) best = candidate;
      if (!best.words.length && isCurrent()) {
        const sparse = mapRead(clean(await readPage(enhanced, 'sparse')), enhanced, source);
        if (score(sparse, columns) > score(best, columns)) best = sparse;
      }
    } catch (error) {
      // A failed optional pass must not discard successful original recognition.
      if (!best.words.length || !isCurrent()) throw error;
    }
  }
  return { words: best.words, columns, refined: best !== original };
}
