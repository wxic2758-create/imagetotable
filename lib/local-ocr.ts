import type { Worker as OCRWorker } from 'tesseract.js';
import type { PhotoBox } from './photo-grid';
import type { Raster } from './ocr-recognition';
import type { ReviewCell } from './ocr-grid';
import { correction, turn } from './ocr-auto';

export async function detectDocument(canvas: HTMLCanvasElement, signal: AbortSignal) {
  const { createWorker } = await import('tesseract.js');
  signal.throwIfAborted();
  const base = location.origin + '/runtime/ocr/';
  return new Promise<{ script: string | null; degrees: number }>((resolve, reject) => {
    let finished = false;
    let worker: OCRWorker | undefined;
    const cancel = () => fail(new Error('Detection stopped'));
    const timer = setTimeout(cancel, 25000);
    function cleanup() {
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      void worker?.terminate().catch(() => {});
    }
    function fail(reason: unknown) {
      cleanup();
      reject(reason);
    }
    signal.addEventListener('abort', cancel, { once: true });
    createWorker('osd', 0, {
      legacyCore: true,
      legacyLang: true,
      workerPath: base + 'worker.min.js',
      langPath: base,
      corePath: base + 'tesseract-core.wasm.js',
      errorHandler: fail,
    })
      .then(async (w) => {
        if (finished) {
          await w.terminate();
          return;
        }
        worker = w;
        await w.setParameters({ min_characters_to_try: '12' });
        const { data } = await w.detect(canvas);
        let script = data.script;
        let degrees = correction(data.orientation_degrees, data.orientation_confidence);
        // On short pages OSD margins can be small. Recheck against a
        // binarized upright copy before committing a weak rotation.
        const proposed = correction(data.orientation_degrees, data.orientation_confidence, true);
        const uncertain = !script || script === 'Common' || (data.script_confidence ?? 0) < 0.5;
        if (uncertain || (proposed && !degrees)) {
          const upright = turn(canvas, proposed);
          const { pixels, width, height } = upright.raster;
          for (let i = 0; i < pixels.length; i += 4) {
            const value = pixels[i] + 2 * pixels[i + 1] + pixels[i + 2] < 440 ? 0 : 255;
            pixels[i] = pixels[i + 1] = pixels[i + 2] = value;
          }
          const ctx = upright.canvas.getContext('2d')!;
          ctx.putImageData(new ImageData(pixels, width, height), 0, 0);
          const { data: second } = await w.detect(upright.canvas);
          if (second.orientation_degrees === 0 && (second.orientation_confidence ?? 0) >= 0.18)
            degrees = proposed;
          if (uncertain) {
            script = second.script || script;
            if ((script === 'Common' || (second.script_confidence ?? 0) < 0.5) && width >= 300) {
              const strip = document.createElement('canvas');
              strip.width = Math.floor(width / 2);
              strip.height = height;
              strip.getContext('2d')!.drawImage(upright.canvas, 0, 0);
              const { data: left } = await w.detect(strip);
              if (left.script && left.script !== 'Common') script = left.script;
            }
          }
        }
        cleanup();
        resolve({ script, degrees });
      })
      .catch(fail);
  });
}

export function readPhoto(
  raster: Raster,
  boxes: PhotoBox[][],
  signal: AbortSignal,
  progress: (p: number) => void,
) {
  return new Promise<ReviewCell[][]>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker('/ocr-lines.js');
    const cancel = () => {
      cleanup();
      reject(new Error('Photo recognition stopped'));
    };
    const timer = setTimeout(cancel, 120000);
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      worker.terminate();
    };
    signal.addEventListener('abort', cancel, { once: true });
    worker.onerror = cancel;
    worker.onmessage = ({ data }) => {
      if (data.error) cancel();
      else if (data.rows) {
        cleanup();
        resolve(data.rows);
      } else progress(data.completed / (boxes.length * boxes[0].length));
    };
    worker.postMessage({ raster, boxes });
  });
}
