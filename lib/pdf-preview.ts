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
    return { imageUrl: canvas.toDataURL('image/png'), pageCount: document.numPages, pageNumber: safePage };
  } finally {
    await task.destroy();
  }
}
