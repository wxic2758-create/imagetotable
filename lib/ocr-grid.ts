import type { Word } from 'tesseract.js';

export type ReviewCell = { text: string; x: number; y: number; w: number; h: number };
export type TableColumns = { boundaries: number[]; top: number; bottom: number };
type Box = { x0: number; y0: number; x1: number; y1: number };
type PositionedCell = ReviewCell & { center: number };

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

function overlapsVertically(a: Box, b: Box) {
  const overlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return overlap > 0.45 * Math.min(a.y1 - a.y0, b.y1 - b.y0);
}

/** A visible table grid gives more reliable columns than word spacing, including blanks. */
export function detectTableColumns(pixels: Uint8ClampedArray, width: number, height: number): TableColumns | null {
  const minimumRun = Math.max(24, height * 0.32);
  const candidates: { x: number; top: number; bottom: number; length: number }[] = [];
  for (let x = 0; x < width; x++) {
    let start = -1;
    let bestStart = 0;
    let bestLength = 0;
    for (let y = 0; y <= height; y++) {
      const offset = (y * width + x) * 4;
      const dark = y < height && pixels[offset + 3] > 220 &&
        (pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114) < 210;
      if (dark && start < 0) start = y;
      if ((!dark || y === height) && start >= 0) {
        const length = y - start;
        if (length > bestLength) { bestLength = length; bestStart = start; }
        start = -1;
      }
    }
    if (bestLength >= minimumRun) candidates.push({ x, top: bestStart, bottom: bestStart + bestLength, length: bestLength });
  }
  const groups: typeof candidates[] = [];
  for (const candidate of candidates) {
    const last = groups.at(-1);
    if (last && candidate.x - last.at(-1)!.x <= 2) last.push(candidate);
    else groups.push([candidate]);
  }
  const lines = groups.map(group => group.reduce((best, candidate) => candidate.length > best.length ? candidate : best));
  if (lines.length < 3 || lines.length > 32) return null;
  const typicalLength = median(lines.map(line => line.length));
  const matching = lines.filter(line => line.length >= typicalLength * 0.75);
  if (matching.length < 3) return null;
  const top = median(matching.map(line => line.top));
  const bottom = median(matching.map(line => line.bottom));
  const aligned = matching.filter(line => Math.min(line.bottom, bottom) - Math.max(line.top, top) > typicalLength * 0.7);
  if (aligned.length < 3) return null;
  return { boundaries: aligned.map(line => line.x).sort((a, b) => a - b), top, bottom };
}

function gridFromBorders(lines: Word[][], width: number, height: number, columns: TableColumns): ReviewCell[][] {
  const { boundaries, top, bottom } = columns;
  const rows: ReviewCell[][] = [];
  for (const line of lines) {
    const inTable = line.filter(word => {
      const center = (word.bbox.y0 + word.bbox.y1) / 2;
      return center > top && center < bottom;
    });
    if (!inTable.length) continue;
    const rowTop = Math.min(...inTable.map(word => word.bbox.y0)) / height;
    const rowBottom = Math.max(...inTable.map(word => word.bbox.y1)) / height;
    const cells = boundaries.slice(0, -1).map((boundary, index): ReviewCell => ({
      text: '', x: boundary / width, y: rowTop, w: (boundaries[index + 1] - boundary) / width, h: rowBottom - rowTop,
    }));
    for (const word of inTable.sort((a, b) => a.bbox.x0 - b.bbox.x0)) {
      const center = (word.bbox.x0 + word.bbox.x1) / 2;
      const index = boundaries.findIndex((boundary, i) => i < boundaries.length - 1 && center >= boundary && center < boundaries[i + 1]);
      if (index < 0) continue;
      const cell = cells[index];
      if (cell.text) {
        const right = Math.max(cell.x + cell.w, word.bbox.x1 / width);
        cell.x = Math.min(cell.x, word.bbox.x0 / width);
        cell.w = right - cell.x;
        cell.text += ` ${word.text.trim()}`;
      } else {
        cell.text = word.text.trim();
        cell.x = word.bbox.x0 / width;
        cell.y = word.bbox.y0 / height;
        cell.w = (word.bbox.x1 - word.bbox.x0) / width;
        cell.h = (word.bbox.y1 - word.bbox.y0) / height;
      }
    }
    rows.push(cells);
  }
  return rows;
}

/** Keep the source position for each recognized cell so review can point back to it. */
export function buildReviewGrid(words: Word[], imageWidth: number, imageHeight: number, columns?: TableColumns | null): ReviewCell[][] {
  const ordered = words.filter(word => word.text.trim()).sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);
  const lines: Word[][] = [];
  for (const word of ordered) {
    const line = lines.find(existing => existing.some(previous => overlapsVertically(previous.bbox, word.bbox)));
    if (line) line.push(word);
    else lines.push([word]);
  }
  if (!lines.length) return [];
  if (columns) {
    const bordered = gridFromBorders(lines, imageWidth, imageHeight, columns);
    if (bordered.length > 1) return bordered;
  }

  const rows: PositionedCell[][] = lines.sort((a, b) => median(a.map(word => word.bbox.y0)) - median(b.map(word => word.bbox.y0))).map(line => {
    const row: PositionedCell[] = [];
    for (const word of line.sort((a, b) => a.bbox.x0 - b.bbox.x0)) {
      const box = word.bbox;
      const last = row.at(-1);
      const gap = last ? box.x0 - (last.x + last.w) * imageWidth : Infinity;
      const charWidth = (box.x1 - box.x0) / Math.max(1, word.text.length);
      const mergeGap = Math.max((box.y1 - box.y0) * 0.68, charWidth * 1.4);
      if (last && gap >= 0 && gap < mergeGap) {
        last.text += ` ${word.text.trim()}`;
        last.w = box.x1 / imageWidth - last.x;
        last.h = Math.max(last.h, box.y1 / imageHeight - last.y);
        last.center = last.x + last.w / 2;
      } else {
        const x = box.x0 / imageWidth;
        const w = (box.x1 - box.x0) / imageWidth;
        row.push({ text: word.text.trim(), x, y: box.y0 / imageHeight, w, h: (box.y1 - box.y0) / imageHeight, center: x + w / 2 });
      }
    }
    return row;
  }).filter(row => row.length);

  const counts = new Map<number, number>();
  for (const row of rows) if (row.length > 1) counts.set(row.length, (counts.get(row.length) || 0) + 1);
  const columnCount = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] || Math.max(...rows.map(row => row.length));
  const templateRows = rows.filter(row => row.length === columnCount);
  const anchors = Array.from({ length: columnCount }, (_, index) => median(templateRows.map(row => row[index].center)));
  const widths = Array.from({ length: columnCount }, (_, index) => median(templateRows.map(row => row[index].w)));

  return rows.map(row => {
    const y = Math.min(...row.map(cell => cell.y));
    const height = Math.max(...row.map(cell => cell.h));
    const aligned: ReviewCell[] = anchors.map((center, index) => ({ text: '', x: Math.max(0, center - widths[index] / 2), y, w: widths[index], h: height }));
    let previous = -1;
    row.forEach((cell, index) => {
      const min = Math.max(0, previous + (row.length <= columnCount ? 1 : 0));
      const max = row.length <= columnCount ? columnCount - (row.length - index) : columnCount - 1;
      let best = Math.min(min, max);
      for (let candidate = best; candidate <= max; candidate++) {
        if (Math.abs(anchors[candidate] - cell.center) < Math.abs(anchors[best] - cell.center)) best = candidate;
      }
      const existing = aligned[best];
      if (existing.text) {
        const right = Math.max(existing.x + existing.w, cell.x + cell.w);
        existing.text += ` ${cell.text}`;
        existing.x = Math.min(existing.x, cell.x);
        existing.w = right - existing.x;
      } else aligned[best] = { text: cell.text, x: cell.x, y: cell.y, w: cell.w, h: cell.h };
      previous = best;
    });
    return aligned;
  });
}
