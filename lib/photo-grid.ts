import type { Raster } from './ocr-recognition';
import type { ReviewCell } from './ocr-grid';

type Rule = { offset: number; slope: number; start: number; end: number; hits: number };
type Point = { x: number; y: number };
export type PhotoBox = {
  corners: [Point, Point, Point, Point];
  width: number;
  height: number;
  location: ReviewCell;
};
export type PhotoGrid = { rows: Rule[]; cols: Rule[]; boxes: PhotoBox[][] };

// Project thin dark ridges, rather than all dark pixels, so handwriting and
// uneven paper lighting don't vote for large solid boxes. Each ruling gets its
// own slope: the two edges of a photographed sheet need not be parallel.
function rulings(grey: Uint8Array, w: number, h: number, vertical: boolean) {
  const length = vertical ? h : w,
    range = vertical ? w : h;
  const step = vertical ? 1 : w,
    minLength = length * (vertical ? 0.235 : 0.38);
  const d = Math.max(3, Math.round(range * 0.003));
  const coords: number[] = [],
    values: number[] = [];
  for (let i = 0; i < length; i += 2)
    for (let j = d; j < range - d; j++) {
      const p = vertical ? i * w + j : j * w + i;
      if (grey[p] > 182 || grey[p] > grey[p - step] || grey[p] >= grey[p + step]) continue;
      if (Math.min(grey[p - d * step], grey[p + d * step]) - grey[p] < 34) continue;
      coords.push(i);
      values.push(j);
    }
  if (coords.length < minLength / 2 || coords.length > 180000) return [];
  const peaks: { offset: number; slope: number; score: number }[] = [];
  const votes = new Uint16Array(range);
  const resolution = Math.max(15, Math.ceil(length * 0.09));
  for (let s = -resolution; s <= resolution; s++) {
    const slope = (0.18 * s) / resolution;
    votes.fill(0);
    for (let i = 0; i < coords.length; i++) {
      const j = Math.round(values[i] - slope * (coords[i] - length / 2));
      if (j >= 0 && j < range) votes[j]++;
    }
    for (let j = 2; j < range - 2; j++) {
      const score = votes[j - 1] + votes[j] + votes[j + 1];
      if (score > minLength * 0.25 && votes[j + 1] >= votes[j - 2] && votes[j - 1] > votes[j + 2])
        peaks.push({ offset: j, slope, score });
    }
  }
  const picked: Rule[] = [];
  for (const { offset, slope } of peaks.sort((a, b) => b.score - a.score).slice(0, 450)) {
    if (picked.some((l) => Math.abs(l.offset - offset) < Math.max(8, range * 0.009))) continue;
    let n = 0,
      start = 0,
      end = 0,
      best = 0,
      first = 0,
      last = 0;
    for (let t = 0; t < length; t += 2) {
      const q = Math.round(offset + slope * (t - length / 2));
      let hit = false;
      const radius = vertical ? 2 : Math.max(2, Math.round(length * 0.004));
      for (let j = Math.max(d, q - radius); j <= Math.min(range - d - 1, q + radius); j++) {
        const p = vertical ? t * w + j : j * w + t;
        if (grey[p] < 183 && Math.min(grey[p - d * step], grey[p + d * step]) - grey[p] > 30) {
          hit = true;
          break;
        }
      }
      if (!hit) continue;
      if (!n || t - end > Math.max(19, length * 0.04)) {
        start = t;
        n = 0;
      }
      end = t;
      n++;
      if (n > best) {
        best = n;
        first = start;
        last = end;
      }
    }
    if (best * 2 > minLength * 0.74 && last - first > minLength && (best * 2) / (last - first) > 0.64) {
      picked.push({ offset, slope, start: first, end: last, hits: best * 2 });

      if (picked.length > 48) return [];
    }
  }
  return picked
    .sort((a, b) => a.offset - b.offset)
    .map((l) => ({ ...l, offset: l.offset - (l.slope * length) / 2 }));
}

function intersection(row: Rule, col: Rule): Point {
  const x = (col.offset + col.slope * row.offset) / (1 - col.slope * row.slope);
  return { x, y: row.offset + x * row.slope };
}

function box(top: Rule, bottom: Rule, left: Rule, right: Rule, w: number, h: number): PhotoBox {
  const corners: [Point, Point, Point, Point] = [
    intersection(top, left),
    intersection(top, right),
    intersection(bottom, left),
    intersection(bottom, right),
  ];
  const [a, b, c, d] = corners;
  const xs = corners.map((p) => Math.max(0, Math.min(p.x, w))),
    ys = corners.map((p) => Math.max(0, Math.min(p.y, h)));
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return {
    corners,
    width: Math.round((b.x - a.x + d.x - c.x) / 2),
    height: Math.round((d.y - a.y + c.y - b.y) / 2),
    location: { text: '', x: x / w, y: y / h, w: (Math.max(...xs) - x) / w, h: (Math.max(...ys) - y) / h },
  };
}

export function photoGrid({ pixels, width: w, height: h }: Raster): PhotoGrid | null {
  if (w < 180 || h < 90) return null;
  const grey = new Uint8Array(w * h);
  for (let i = 0; i < grey.length; i++)
    grey[i] = (pixels[i * 4] + 2 * pixels[i * 4 + 1] + pixels[i * 4 + 2]) / 4;
  const candidates = rulings(grey, w, h, false);
  const longest = Math.max(0, ...candidates.map((rule) => rule.hits));
  const horizontal = candidates.filter((line) => line.hits > longest * 0.62);
  if (horizontal.length < 3) return null;
  const vertical = rulings(grey, w, h, true);
  const crosses = (row: Rule, col: Rule) => {
    const { x, y } = intersection(row, col);
    return (
      x >= row.start - 0.035 * w &&
      x <= row.end + 0.035 * w &&
      y >= col.start - 0.04 * h &&
      y <= col.end + 0.04 * h
    );
  };
  const rows = horizontal.filter((r) => vertical.filter((c) => crosses(r, c)).length >= 2);
  if (rows.length < 3) return null;
  const cols = vertical.filter(
    (c) =>
      rows.filter((r) => crosses(r, c)).length >= Math.max(3, rows.length * 0.65) &&
      c.hits >= (rows.at(-1)!.offset - rows[0].offset) * 0.6,
  );

  if (cols.length < 2) return null;
  const mid = rows[Math.floor(rows.length / 2)];
  if (
    rows.filter((r) => r.start < w * 0.025).length > rows.length * 0.55 &&
    intersection(mid, cols[0]).x > w * 0.05
  )
    cols.unshift({ offset: 0, slope: 0, start: 0, end: h, hits: 0 });
  if (
    rows.filter((r) => r.end > w * 0.975).length > rows.length * 0.55 &&
    intersection(mid, cols.at(-1)!).x < w * 0.95
  )
    cols.push({ offset: w, slope: 0, start: 0, end: h, hits: 0 });
  if (cols.length < 3 || (rows.length - 1) * (cols.length - 1) > 200) return null;
  // Detect a divided currency field. Its digit rules begin below a shared
  // heading. Never combine similarly sized full-height spreadsheet columns.
  const groups = new Set<Rule>();
  for (let start = 1; start < cols.length - 5; start++) {
    const gap = (n: number) => intersection(mid, cols[n + 1]).x - intersection(mid, cols[n]).x;
    const pitch = gap(start);
    if (pitch > h * 0.075 || gap(start - 1) < pitch * 1.6) continue;
    let end = start + 1;
    while (end < cols.length - 1 && Math.abs(gap(end) - pitch) < pitch * 0.22) end++;
    const dividers = cols.slice(start + 1, end);
    if (
      dividers.length < 4 ||
      dividers.filter((c) => c.start > intersection(rows[0], c).y + 15).length < dividers.length * 0.55
    )
      continue;
    groups.add(cols[start]);
    cols.splice(start + 1, dividers.length);
  }
  // A total/signature strip below the items often spans multiple columns.
  // Check for missing internal dividers in the last row against the row above.
  function support(line: Rule, index: number) {
    const a = intersection(rows[index], line),
      b = intersection(rows[index + 1], line);
    let votes = 0;
    for (let i = 2; i < 19; i++) {
      const y = Math.round(a.y + ((b.y - a.y) * i) / 20),
        x = Math.round(line.offset + line.slope * y);
      const p = y * w + x;
      if (x < 5 || x > w - 6 || y < 0 || y >= h) continue;
      if (Math.min(grey[p - 5], grey[p + 5]) - Math.min(...grey.subarray(p - 2, p + 3)) > 32) votes++;
    }
    return votes;
  }
  if (
    rows.length > 4 &&
    cols.slice(1, -1).filter((c) => support(c, rows.length - 2) < 7 && support(c, rows.length - 3) > 10)
      .length >= Math.max(2, (cols.length - 2) * 0.45)
  )
    rows.pop();
  const boxes = rows
    .slice(1)
    .map((bottom, r) => cols.slice(1).map((right, c) => box(rows[r], bottom, cols[c], right, w, h)));
  for (const col of groups) {
    const header = boxes[0][cols.indexOf(col)];
    const [a, b, c, d] = header.corners;
    const half = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    header.corners = [a, b, half(a, c), half(b, d)];
    header.height = Math.round(header.height / 2);
  }
  if (boxes.some((row) => row.some((b) => b.width < 9 || b.height < 9))) return null;
  return { rows, cols, boxes };
}
