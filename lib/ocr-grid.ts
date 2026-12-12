import { joinCell, lineText } from './ocr-language.ts';
import type { Word } from 'tesseract.js';

export type ReviewCell = { text: string; weak?: boolean; x: number; y: number; w: number; h: number };
export type TableColumns = { boundaries: number[]; top: number; bottom: number; rowBoundaries?: number[] };
type Box = { x0: number; y0: number; x1: number; y1: number };
type PositionedCell = ReviewCell & { center: number };
type ColumnAnchor = { x: number; w: number; center: number };

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

function overlapsVertically(a: Box, b: Box) {
  const overlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return overlap > 0.45 * Math.min(a.y1 - a.y0, b.y1 - b.y0);
}

function isRulePixel(pixels: Uint8ClampedArray, offset: number) {
  return pixels[offset + 3] > 220 &&
    (pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114) < 210;
}

/** Only interpret long, thin horizontal rules aligned with the detected columns. */
function detectRowBoundaries(pixels: Uint8ClampedArray, width: number, height: number, boundaries: number[], top: number, bottom: number) {
  const left = boundaries[0];
  const right = boundaries.at(-1)!;
  const span = right - left;
  if (span < 24) return undefined;
  const groups: number[][] = [];
  for (let y = Math.max(0, top - 3); y <= Math.min(height - 1, bottom + 3); y++) {
    let ink = 0;
    for (let x = left; x < right; x++) if (isRulePixel(pixels, (y * width + x) * 4)) ink++;
    if (ink < span * 0.82) continue;
    const group = groups.at(-1);
    if (group && y - group.at(-1)! <= 2) group.push(y);
    else groups.push([y]);
  }
  const maxThickness = Math.max(8, (bottom - top) * 0.035);
  const rules = groups.filter(group => group.at(-1)! - group[0] + 1 <= maxThickness).map(group => median(group));
  if (rules.length < 3) return undefined;
  const edgeTolerance = Math.max(4, (bottom - top) * 0.025);
  if (Math.abs(rules[0] - top) > edgeTolerance || Math.abs(rules.at(-1)! - bottom) > edgeTolerance) return undefined;
  return rules;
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
      const dark = y < height && isRulePixel(pixels, offset);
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
  const boundaries = aligned.map(line => line.x).sort((a, b) => a - b);
  const rowBoundaries = detectRowBoundaries(pixels, width, height, boundaries, Math.floor(top), Math.ceil(bottom));
  return { boundaries, top, bottom, ...(rowBoundaries ? { rowBoundaries } : {}) };
}

function columnIndex(word: Word, boundaries: number[]) {
  const center = (word.bbox.x0 + word.bbox.x1) / 2;
  return boundaries.findIndex((boundary, index) => index < boundaries.length - 1 && center >= boundary && center < boundaries[index + 1]);
}

function borderedRow(lines: Word[][], width: number, height: number, boundaries: number[], top: number, bottom: number): ReviewCell[] {
  const byColumn: Word[][][] = boundaries.slice(0, -1).map(() => []);
  for (const line of lines) {
    const onLine: Word[][] = byColumn.map(() => []);
    for (const word of line) {
      const index = columnIndex(word, boundaries);
      const center = (word.bbox.y0 + word.bbox.y1) / 2;
      if (index >= 0 && center >= top && center < bottom) onLine[index].push(word);
    }
    onLine.forEach((words, index) => {
      if (words.length) byColumn[index].push(words.sort((a, b) => a.bbox.x0 - b.bbox.x0));
    });
  }
  return byColumn.map((cellLines, index) => {
    const words = cellLines.flat();
    if (!words.length) return {
      text: '', x: boundaries[index] / width, y: top / height, w: (boundaries[index + 1] - boundaries[index]) / width, h: (bottom - top) / height,
    };
    const x0 = Math.min(...words.map(word => word.bbox.x0));
    const y0 = Math.min(...words.map(word => word.bbox.y0));
    return {
      ...(words.some(word => word.confidence < 65) && { weak: true }),
      text: cellLines.map(lineText).join('\n'),
      x: x0 / width, y: y0 / height,
      w: (Math.max(...words.map(word => word.bbox.x1)) - x0) / width,
      h: (Math.max(...words.map(word => word.bbox.y1)) - y0) / height,
    };
  });
}

function rowsWithinRuleBand(lines: Word[][], width: number, height: number, boundaries: number[], top: number, bottom: number) {
  const inBand = lines.map(line => line.filter(word => {
    const center = (word.bbox.y0 + word.bbox.y1) / 2;
    return center >= top && center < bottom && columnIndex(word, boundaries) >= 0;
  })).filter(line => line.length);
  if (inBand.length < 2) return [borderedRow(inBand, width, height, boundaries, top, bottom)];

  // Some spreadsheets draw only an outside border and a header rule. Repeated multi-column
  // lines with a large vertical gap inside one band are evidence of unruled data rows.
  // Close or single-column continuation lines stay in their cell as wrapped text.
  const normalHeight = median(inBand.flat().map(word => word.bbox.y1 - word.bbox.y0));
  const groups: { lines: Word[][]; columns: Set<number>; top: number; bottom: number }[] = [];
  for (const line of inBand) {
    const lineTop = Math.min(...line.map(word => word.bbox.y0));
    const lineBottom = Math.max(...line.map(word => word.bbox.y1));
    const columns = new Set(line.map(word => columnIndex(word, boundaries)));
    const previous = groups.at(-1);
    const overlap = previous ? [...columns].filter(column => previous.columns.has(column)).length : 0;
    if (!previous || overlap >= 2 && lineTop - previous.bottom > normalHeight * 0.9) {
      groups.push({ lines: [line], columns, top: lineTop, bottom: lineBottom });
    } else {
      previous.lines.push(line);
      columns.forEach(column => previous.columns.add(column));
      previous.bottom = Math.max(previous.bottom, lineBottom);
    }
  }
  return groups.map((group, index) => {
    const rowTop = index ? (groups[index - 1].bottom + group.top) / 2 : top;
    const rowBottom = index + 1 < groups.length ? (group.bottom + groups[index + 1].top) / 2 : bottom;
    return borderedRow(group.lines, width, height, boundaries, rowTop, rowBottom);
  });
}

function gridFromBorders(lines: Word[][], width: number, height: number, columns: TableColumns): ReviewCell[][] {
  const { boundaries, top, bottom, rowBoundaries } = columns;
  if (rowBoundaries) {
    const rows = rowBoundaries.slice(0, -1).flatMap((start, row) => rowsWithinRuleBand(lines, width, height, boundaries, start, rowBoundaries[row + 1]));
    // Keep intentionally blank rows between data rows; trailing unused grid space is not data.
    const first = rows.findIndex(row => row.some(cell => cell.text));
    const last = rows.findLastIndex(row => row.some(cell => cell.text));
    return first < 0 ? [] : rows.slice(first, last + 1);
  }
  return lines.flatMap(line => {
    const inTable = line.filter(word => {
      const center = (word.bbox.y0 + word.bbox.y1) / 2;
      return center >= top && center < bottom && columnIndex(word, boundaries) >= 0;
    });
    if (!inTable.length) return [];
    const rowTop = Math.min(...inTable.map(word => word.bbox.y0));
    const rowBottom = Math.max(...inTable.map(word => word.bbox.y1));
    return [borderedRow([inTable], width, height, boundaries, rowTop, rowBottom)];
  });
}

/** A column can have left, center, or right aligned content with very different text widths. */
function alignmentDistance(a: ColumnAnchor, b: ColumnAnchor) {
  return Math.min(Math.abs(a.x - b.x), Math.abs(a.center - b.center), Math.abs(a.x + a.w - b.x - b.w));
}

function alignmentCost(a: ColumnAnchor, b: ColumnAnchor) {
  return alignmentDistance(a, b) + Math.abs(a.center - b.center) * 0.12;
}

function inferAnchors(rows: PositionedCell[][], imageWidth: number, imageHeight: number): ColumnAnchor[] {
  const counts = new Map<number, number>();
  for (const row of rows) if (row.length > 1) counts.set(row.length, (counts.get(row.length) || 0) + 1);
  const modalCount = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] || Math.max(...rows.map(row => row.length));
  const tolerance = Math.max(0.009, median(rows.flatMap(row => row.map(cell => cell.h * imageHeight))) * 0.85 / imageWidth);
  const support = new Map<PositionedCell, number>();
  const contentRows = rows.filter(row => row.length > 1);
  for (const row of contentRows) for (const cell of row) {
    support.set(cell, contentRows.filter(other => other !== row && other.some(candidate => alignmentDistance(cell, candidate) <= tolerance)).length);
  }
  const repeated = (cell: PositionedCell) => support.get(cell) ?? 0;
  // Prefer the richest layout whose column positions appear in other rows, even when most
  // rows have blank values. A single anomalously split row need not define the schema.
  const templates = rows.filter(row => row.length === modalCount || (row.length > modalCount && row.every(cell => repeated(cell) > 0)));
  const seed = [...templates].sort((a, b) => b.length - a.length || b.reduce((score, cell) => score + repeated(cell), 0) - a.reduce((score, cell) => score + repeated(cell), 0))[0];
  const anchors: ColumnAnchor[] = seed.map(cell => ({ x: cell.x, w: cell.w, center: cell.center }));

  // If every row has some holes, no individual row is necessarily complete. Add a missing
  // column only when at least two multi-cell rows support its position independently.
  for (const row of rows) {
    if (row.length < 2) continue;
    for (const cell of row) {
      if (anchors.some(anchor => alignmentDistance(cell, anchor) <= tolerance ||
        (cell.center >= anchor.x && cell.center <= anchor.x + anchor.w) ||
        (anchor.center >= cell.x && anchor.center <= cell.x + cell.w))) continue;
      if (!repeated(cell)) continue;
      anchors.push({ x: cell.x, w: cell.w, center: cell.center });
    }
  }
  return anchors.sort((a, b) => a.center - b.center);
}

/** Match nonempty cells to ordered anchors globally so dropping a leading/interior value
    does not shift all later values. */
function alignIndices(row: PositionedCell[], anchors: ColumnAnchor[]): number[] {
  if (row.length > anchors.length) {
    // An anomalous row may have more text fragments than evidenced columns; preserve all text.
    let previous = 0;
    return row.map(cell => {
      for (let candidate = previous + 1; candidate < anchors.length; candidate++) {
        if (alignmentCost(cell, anchors[candidate]) < alignmentCost(cell, anchors[previous])) previous = candidate;
      }
      return previous;
    });
  }
  const costs: number[][] = [];
  const parents: number[][] = [];
  for (let i = 0; i < row.length; i++) {
    costs.push(Array(anchors.length).fill(Infinity));
    parents.push(Array(anchors.length).fill(-1));
    let bestPrior = -1;
    for (let column = i; column <= anchors.length - (row.length - i); column++) {
      const cost = alignmentCost(row[i], anchors[column]);
      if (!i) costs[i][column] = cost;
      else {
        if (bestPrior < 0 || costs[i - 1][column - 1] < costs[i - 1][bestPrior]) bestPrior = column - 1;
        costs[i][column] = costs[i - 1][bestPrior] + cost;
        parents[i][column] = bestPrior;
      }
    }
  }
  const result = Array(row.length).fill(0);
  const last = costs.at(-1)!;
  let column = last.indexOf(Math.min(...last));
  for (let i = row.length - 1; i >= 0; i--) {
    result[i] = column;
    column = parents[i][column];
  }
  return result;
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
  lines.sort((a, b) => median(a.map(word => word.bbox.y0)) - median(b.map(word => word.bbox.y0)));
  if (columns) {
    const bordered = gridFromBorders(lines, imageWidth, imageHeight, columns);
    if (bordered.length > 1 || bordered.length === 1 && columns.rowBoundaries) return bordered;
  }

  const rows: PositionedCell[][] = lines.map(line => {
    const row: PositionedCell[] = [];
    for (const word of line.sort((a, b) => a.bbox.x0 - b.bbox.x0)) {
      const box = word.bbox;
      const last = row.at(-1);
      const gap = last ? box.x0 - (last.x + last.w) * imageWidth : Infinity;
      const charWidth = (box.x1 - box.x0) / Math.max(1, word.text.length);
      const mergeGap = Math.max((box.y1 - box.y0) * 0.68, charWidth * 1.4);
      if (last && gap >= 0 && gap < mergeGap) {
        if (word.confidence < 65) last.weak = true;
        last.text = joinCell(last.text, word.text.trim(), gap, box.y1-box.y0);
        last.w = box.x1 / imageWidth - last.x;
        const bottom = Math.max(last.y + last.h, box.y1 / imageHeight);
        last.y = Math.min(last.y, box.y0 / imageHeight);
        last.h = bottom - last.y;
        last.center = last.x + last.w / 2;
      } else {
        const x = box.x0 / imageWidth;
        const w = (box.x1 - box.x0) / imageWidth;
        row.push({ ...(word.confidence < 65 && { weak: true }), text: word.text.trim(), x, y: box.y0 / imageHeight, w, h: (box.y1 - box.y0) / imageHeight, center: x + w / 2 });
      }
    }
    return row;
  }).filter(row => row.length);

  const anchors = inferAnchors(rows, imageWidth, imageHeight);

  return rows.map(row => {
    const y = Math.min(...row.map(cell => cell.y));
    const height = Math.max(...row.map(cell => cell.y + cell.h)) - y;
    const aligned: ReviewCell[] = anchors.map(anchor => ({ text: '', x: anchor.x, y, w: anchor.w, h: height }));
    const indices = alignIndices(row, anchors);
    row.forEach((cell, index) => {
      const best = indices[index];
      const existing = aligned[best];
      if (existing.text) {
        const right = Math.max(existing.x + existing.w, cell.x + cell.w);
        const bottom = Math.max(existing.y + existing.h, cell.y + cell.h);
        if (cell.weak) existing.weak = true;
        existing.text = joinCell(existing.text, cell.text, (cell.x-existing.x-existing.w)*imageWidth, cell.h*imageHeight);
        existing.x = Math.min(existing.x, cell.x);
        existing.y = Math.min(existing.y, cell.y);
        existing.w = right - existing.x;
        existing.h = bottom - existing.y;
      } else aligned[best] = { ...(cell.weak && { weak: true }), text: cell.text, x: cell.x, y: cell.y, w: cell.w, h: cell.h };
    });
    return aligned;
  });
}
