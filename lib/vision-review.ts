import type { ReviewCell } from './ocr-grid';

const normalize = (value: string) => value.trim().replace(/\s+/g, ' ');

/** Model text is the result; local OCR is only evidence of where it appeared. Never invent a source position. */
export function locateVisionRows(rows: string[][], local: ReviewCell[][] = []): ReviewCell[][] {
  const positions = new Map<string, ReviewCell[]>();
  for (const cell of local.flat()) {
    const key = normalize(cell.text);
    if (key && cell.w > 0 && cell.h > 0) positions.set(key, [...(positions.get(key) ?? []), cell]);
  }
  const counts = new Map<string, number>();
  for (const text of rows.flat()) {
    const key = normalize(text);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return rows.map(row => row.map(text => {
    const key = normalize(text);
    const matches = positions.get(key);
    if (key && counts.get(key) === 1 && matches?.length === 1) return { ...matches[0], text };
    return { text, x: 0, y: 0, w: 0, h: 0 };
  }));
}

export function isVisionRows(value: unknown): value is string[][] {
  if (!Array.isArray(value) || !value.length || value.length > 250 || !Array.isArray(value[0])) return false;
  const width = value[0].length;
  return width > 0 && width <= 60 && value.every(row => Array.isArray(row) && row.length === width && row.every(cell => typeof cell === 'string'));
}
