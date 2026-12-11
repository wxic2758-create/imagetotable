import type { PDFPageProxy, PageViewport } from 'pdfjs-dist';
import type { Word } from 'tesseract.js';

type TextMeasure = Pick<CanvasRenderingContext2D, 'font' | 'measureText' | 'save' | 'restore'>;

/**
 * Prefer the text embedded in digital PDFs when it is usable as a whole-page
 * source. Mixed raster/vector pages, hidden text layers and dubious geometry
 * deliberately fall back to OCR of the rendered page.
 */
export async function extractReliablePdfWords(page: PDFPageProxy, viewport: PageViewport, context: TextMeasure): Promise<Word[] | undefined> {
  try {
    const { OPS, Util } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const content = await page.getTextContent({ disableNormalization: true });
    const items = content.items.filter(item => 'str' in item && item.str.trim());
    // A sparse page can consist of a scanned drawing with only a digital footer.
    if (items.length < 3 || items.length > 10_000) return undefined;

    const operators = await page.getOperatorList();
    const rasterOps = new Set<number>([
      OPS.paintImageXObject, OPS.paintImageXObjectRepeat, OPS.paintInlineImageXObject,
      OPS.paintInlineImageXObjectGroup, OPS.paintImageMaskXObject,
      OPS.paintImageMaskXObjectGroup, OPS.paintImageMaskXObjectRepeat,
      OPS.paintSolidColorImageMask,
    ]);
    for (let i = 0; i < operators.fnArray.length; i++) {
      const op = operators.fnArray[i];
      const args = operators.argsArray[i];
      // A raster part may contain additional data absent from the text layer.
      if (rasterOps.has(op) || op === OPS.beginAnnotation) return undefined;
      if (op === OPS.setTextRenderingMode && Number(args?.[0]) >= 3) return undefined;
      if (op === OPS.setFillTransparent || op === OPS.setStrokeTransparent) return undefined;
      if (op === OPS.setGState && Array.isArray(args?.[0]) &&
        args[0].some((entry: unknown) => Array.isArray(entry) &&
          (entry[0] === 'ca' || entry[0] === 'CA') && Number(entry[1]) < 0.1)) return undefined;
    }

    const pixelScale = Math.hypot(viewport.transform[0], viewport.transform[1]);
    const width = Math.ceil(viewport.width);
    const height = Math.ceil(viewport.height);
    const words: Word[] = [];
    const seen = new Set<string>();
    context.save();
    try {
      for (const item of items) {
        if (!('str' in item)) continue;
        const text = item.str;
        const style = content.styles[item.fontName];
        if (!style || style.vertical || item.dir !== 'ltr' ||
          /[\u0000-\u001f\u007f-\u009f\uFFFD\uE000-\uF8FF]/u.test(text) || text.length > 1000) return undefined;
        const tx = Util.transform(viewport.transform, item.transform);
        if (!tx.every(Number.isFinite) || tx[0] <= 0 || tx[3] >= 0 ||
          Math.abs(tx[1]) > tx[0] * 0.03 || Math.abs(tx[2]) > -tx[3] * 0.03) {
          // The renderer applied page rotation already. If glyphs are still
          // rotated/skewed, the horizontal-word grid cannot place them reliably.
          return undefined;
        }
        const fontHeight = Math.hypot(tx[2], tx[3]);
        const advance = item.width * pixelScale;
        if (fontHeight < 1 || !Number.isFinite(advance) || advance <= 0) return undefined;
        const ascent = Number.isFinite(style.ascent) && style.ascent > 0 ? style.ascent : 0.8;
        const descent = Number.isFinite(style.descent) && style.descent < 0 ? -style.descent : 0.2;
        if (ascent + descent > 1.8) return undefined;
        const y0 = tx[5] - fontHeight * ascent;
        const y1 = tx[5] + fontHeight * descent;

        const tokens = [...text.matchAll(/\S+/gu)];
        if (!tokens.length) continue;
        // PDF.js only exposes item bounds, not individual word bounds for a
        // single text run. Divide an ordinary phrase using measured advances;
        // an unusually wide run or explicit spacing may span several cells.
        let measured = 0;
        if (tokens.length > 1 || text !== text.trim()) {
          if (/\s{2,}/u.test(text)) return undefined;
          context.font = `${fontHeight}px sans-serif`;
          context.font = `${fontHeight}px ${style.fontFamily || 'sans-serif'}`;
          measured = context.measureText(text).width;
          const ratio = advance / measured;
          if (!Number.isFinite(ratio) || ratio < 0.6 || ratio > 1.5) return undefined;
        }
        for (const token of tokens) {
          const start = token.index!;
          const end = start + token[0].length;
          const x0 = tx[4] + (measured ? advance * context.measureText(text.slice(0, start)).width / measured : 0);
          const x1 = tx[4] + (measured ? advance * context.measureText(text.slice(0, end)).width / measured : advance);
          // Cropping can exclude PDF text. Don't include partial out-of-page
          // values in a native-text result.
          if (x0 < -1 || y0 < -1 || x1 > width + 1 || y1 > height + 1 || x1 <= x0 || y1 <= y0) return undefined;
          const bbox = { x0: Math.max(0, x0), y0: Math.max(0, y0), x1: Math.min(width, x1), y1: Math.min(height, y1) };
          const key = `${token[0]}:${Object.values(bbox).map(v => Math.round(v * 10)).join(',')}`;
          if (seen.has(key)) continue;
          seen.add(key);
          words.push({ text: token[0], confidence: 100, bbox, symbols: [], choices: [], font_name: item.fontName });
        }
        if (words.length > 10_000) return undefined;
      }
    } finally {
      context.restore();
    }
    if (words.length < 4 || words.reduce((n, word) => n + word.text.length, 0) < 12) return undefined;
    return words;
  } catch {
    // The raster preview is still useful if PDF text extraction fails.
    return undefined;
  }
}

/** Render one PDF page locally so the same OCR path can review scanned pages. */
export async function renderPdfPage(file: File, pageNumber: number) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
  });
  const document = await task.promise;
  try {
    const safePage = Math.min(Math.max(1, pageNumber), document.numPages);
    const page = await document.getPage(safePage);
    const original = page.getViewport({ scale: 1 });
    // Oversized renders make Tesseract merge the thin table rules with text.
    const scale = Math.min(3, 1500 / Math.max(original.width, original.height));
    const viewport = page.getViewport({ scale });
    const canvas = window.document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const canvasContext = canvas.getContext('2d');
    if (!canvasContext) throw new Error('Could not open this PDF page.');
    await page.render({ canvas, canvasContext, viewport }).promise;
    const words = await extractReliablePdfWords(page, viewport, canvasContext);
    return { imageUrl: canvas.toDataURL('image/png'), pageCount: document.numPages, pageNumber: safePage, words };
  } finally {
    await task.destroy();
  }
}
