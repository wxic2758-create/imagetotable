import type { Word } from 'tesseract.js';
import type { ReviewCell } from './ocr-grid';

const aliases: Record<string, string[]> = {
  'invoice number': ['invoice number', 'invoice no', 'invoice #', 'invoice id'],
  'order number': ['order number', 'order no', 'order #', 'order id'],
  'receipt number': ['receipt number', 'receipt no', 'receipt #', 'receipt id'],
};

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9#]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function linesFromWords(words: Word[]) {
  const lines: Word[][] = [];
  for (const word of words.filter(word => word.text.trim()).sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0)) {
    const line = lines.find(existing => existing.some(previous => {
      const overlap = Math.min(previous.bbox.y1, word.bbox.y1) - Math.max(previous.bbox.y0, word.bbox.y0);
      return overlap > 0.45 * Math.min(previous.bbox.y1 - previous.bbox.y0, word.bbox.y1 - word.bbox.y0);
    }));
    if (line) line.push(word);
    else lines.push([word]);
  }
  return lines.map(line => line.sort((a, b) => a.bbox.x0 - b.bbox.x0));
}

function asCell(words: Word[], width: number, height: number, fallbackY = 0): ReviewCell {
  if (!words.length) return { text: '', x: 0, y: fallbackY, w: 0, h: 0 };
  const x0 = Math.min(...words.map(word => word.bbox.x0));
  const y0 = Math.min(...words.map(word => word.bbox.y0));
  const x1 = Math.max(...words.map(word => word.bbox.x1));
  const y1 = Math.max(...words.map(word => word.bbox.y1));
  return { text: words.map(word => word.text.trim()).join(' '), x: x0 / width, y: y0 / height, w: (x1 - x0) / width, h: (y1 - y0) / height };
}

export function parseRequestedFields(input: string): string[] {
  return [...new Set(input.split(/[,\n]/).map(value => value.trim()).filter(Boolean))].slice(0, 12);
}

/** Match printed label/value lines. Blank results remain editable for review. */
export function extractRequestedFields(words: Word[], fields: string[], width: number, height: number): ReviewCell[][] {
  const lines = linesFromWords(words);
  const headers = fields.map(field => ({ text: field, x: 0, y: 0, w: 0, h: 0 }));
  const values = fields.map(field => {
    const normalized = normalize(field);
    const names = aliases[normalized] ?? [normalized];
    for (const name of names) {
      const labelWords = name.split(' ').length;
      for (const line of lines) {
        const prefix = normalize(line.slice(0, labelWords).map(word => word.text).join(' '));
        if (prefix !== name) continue;
        const value = line.slice(labelWords);
        if (!value.length) continue;
        return asCell(value, width, height, line[0].bbox.y0 / height);
      }
    }
    return asCell([], width, height);
  });
  return [headers, values];
}
