import type { ReviewCell } from './ocr-grid';

export const samples = ['inventory', 'receipt', 'sales', 'cities'] as const;
export type Sample = (typeof samples)[number];
export const formats = ['xlsx', 'csv', 'json', 'md'] as const;
export type Format = (typeof formats)[number];
export const formatLabel = { xlsx: 'XLSX', csv: 'CSV', json: 'JSON', md: 'Markdown' };

export function coordinate(row: number, column: number) {
  let n = column + 1;
  let label = '';
  while (n > 0) {
    n -= 1;
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26);
  }
  return label + (row < 0 ? '' : row + 1);
}

export function flag(cell: ReviewCell) {
  if (!cell.text.trim()) return 'blank';
  if (/^0\d/.test(cell.text.trim())) return 'zero';
  if (cell.weak) return 'weak';
  return null;
}

// Excel and Sheets may evaluate formula-like CSV/clipboard strings. XLSX stores
// every value as a string instead, including identifiers and leading zeros.
function safeText(value: string) {
  return /^\s*[=+@\-＝＋－＠]/u.test(value) && !/^[+-]?\d+([.,]\d+)?$/.test(value) ? "'" + value : value;
}

export function serialize(rows: string[][], format: 'csv' | 'json' | 'md' | 'tsv') {
  if (format === 'json') return JSON.stringify(rows, null, 2);
  if (format === 'md') {
    const lines = rows.map(
      (row) =>
        '| ' +
        row
          .map((value) =>
            value
              .replace(/\\/g, '\\\\')
              .replace(/\|/g, '\\|')
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/\r\n?|\n/g, '<br>'),
          )
          .join(' | ') +
        ' |',
    );
    if (rows.length) lines.splice(1, 0, '| ' + rows[0].map(() => '---').join(' | ') + ' |');
    return lines.join('\n');
  }
  const separator = format === 'csv' ? ',' : '\t';
  return rows
    .map((row) =>
      row
        .map((value) => {
          const text = safeText(value);
          return text.includes(separator) || /["\r\n]/.test(text)
            ? '"' + text.replaceAll('"', '""') + '"'
            : text;
        })
        .join(separator),
    )
    .join('\r\n');
}

export async function exportGrid(rows: string[][], format: Format) {
  if (format === 'xlsx') {
    const xlsx = await import('xlsx');
    const sheet = xlsx.utils.aoa_to_sheet(rows);
    sheet['!cols'] = rows[0].map((_, i) => ({
      wch: Math.min(
        60,
        rows.reduce((w, row) => Math.max(w, row[i].length + 3), 12),
      ),
    }));
    const book = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(book, sheet, 'Table');
    xlsx.writeFile(book, 'reviewed-table.xlsx', { bookType: format });
    return;
  }
  const mime = { csv: 'text/csv', json: 'application/json', md: 'text/markdown' };
  const url = URL.createObjectURL(
    new Blob([format === 'csv' ? '\uFEFF' : '', serialize(rows, format)], {
      type: mime[format] + ';charset=utf-8',
    }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'reviewed-table.' + format;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
