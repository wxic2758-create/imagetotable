export type Sheet = {
  id: number;
  file: File;
  width: number;
  height: number;
  preview: string;
  rotation: number;
};
export type Options = {
  size: 'fit' | 'a4' | 'letter';
  orientation: 'auto' | 'portrait' | 'landscape';
  margin: number;
  compact: boolean;
};

export function layout(sheet: Sheet, opts: Options) {
  const sideways = sheet.rotation % 180 !== 0;
  const w = sideways ? sheet.height : sheet.width,
    h = sideways ? sheet.width : sheet.height;
  const pad = (opts.margin * 72) / 25.4;
  let width: number, height: number;
  if (opts.size === 'fit') {
    const scale = Math.min(0.75, 13700 / Math.max(w, h));
    width = w * scale + 2 * pad;
    height = h * scale + 2 * pad;
  } else {
    [width, height] = opts.size === 'a4' ? [(210 * 72) / 25.4, (297 * 72) / 25.4] : [612, 792];
    if (opts.orientation === 'landscape' || (opts.orientation === 'auto' && w > h))
      [width, height] = [height, width];
  }
  const scale = Math.min((width - pad * 2) / w, (height - pad * 2) / h);
  return { width, height, imageWidth: w * scale, imageHeight: h * scale };
}

// Decode just one full-size image at a time. Drawing onto a white canvas
// flattens transparency and leaves camera metadata out of the new file.
async function render(file: File, rotation: number, edge: number, format: string, quality: number) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  const canvas = document.createElement('canvas');
  try {
    img.src = url;
    await img.decode();
    const width = img.naturalWidth,
      height = img.naturalHeight;
    if (!width || !height) throw new Error('Empty image');
    const scale = Math.min(1, edge / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale)),
      h = Math.max(1, Math.round(height * scale));
    canvas.width = rotation % 180 ? h : w;
    canvas.height = rotation % 180 ? w : h;
    const ctx = canvas.getContext('2d', { alpha: false })!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image encoding failed'))), format, quality),
    );
    return { blob, width, height };
  } finally {
    URL.revokeObjectURL(url);
    img.removeAttribute('src');
    canvas.width = canvas.height = 0;
  }
}

export async function readSheet(file: File, id: number): Promise<Sheet> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Unsupported image');
  const { blob, width, height } = await render(file, 0, 520, 'image/jpeg', 0.9);
  const preview = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  return { file, id, width, height, rotation: 0, preview };
}

export async function createPdf(
  sheets: Sheet[],
  options: Options,
  progress: (n: number) => void,
  signal: AbortSignal,
) {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.setCreator('Imagetotable');
  for (const [index, sheet] of sheets.entries()) {
    signal.throwIfAborted();
    progress(index + 1);
    const png = !options.compact && sheet.file.type === 'image/png';
    const { blob } = await render(
      sheet.file,
      sheet.rotation,
      options.compact ? 1600 : 3200,
      png ? 'image/png' : 'image/jpeg',
      options.compact ? 0.78 : 0.96,
    );
    signal.throwIfAborted();
    const bytes = await blob.arrayBuffer();
    const image = await (png ? pdf.embedPng(bytes) : pdf.embedJpg(bytes));
    const { width, height, imageWidth, imageHeight } = layout(sheet, options);
    const page = pdf.addPage([width, height]);
    page.drawImage(image, {
      x: (width - imageWidth) / 2,
      y: (height - imageHeight) / 2,
      width: imageWidth,
      height: imageHeight,
    });
    await image.embed();
  }
  signal.throwIfAborted();
  const data = await pdf.save();
  signal.throwIfAborted();
  return new Blob([new Uint8Array(data)], { type: 'application/pdf' });
}
