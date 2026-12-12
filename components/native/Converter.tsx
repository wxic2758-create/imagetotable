'use client';

import { useEffect, useRef, useState } from 'react';
import type { Worker, Word } from 'tesseract.js';
import {
  ArrowRight,
  Languages,
  ChevronDown,
  CircleAlert,
  FileImage,
  FileSpreadsheet,
  Image as ImageIcon,
  Infinity as Unlimited,
  LockKeyhole,
  ReceiptText,
  RotateCw,
  Settings2,
  ShieldCheck,
  Upload,
  UserRoundCheck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { report } from '../../lib/measurement';
import { buildReviewGrid, detectTableColumns, type ReviewCell, type TableColumns } from '../../lib/ocr-grid';
import { extractRequestedFields, parseRequestedFields } from '../../lib/ocr-fields';
import { recognizePage, type Raster, type PageMode } from '../../lib/ocr-recognition';
import { isVisionRows, locateVisionRows } from '../../lib/vision-review';
import type { UiStrings, Locale } from '../../lib/ui-strings';
import { coordinate, flag, samples, type Sample } from '../../lib/table-tools';
import { modelConfig, modelFor } from '../../lib/ocr-language';
import languages from '../../lib/languages.json';
import { chooseModel, turn } from '../../lib/ocr-auto';
import { detectDocument, readPhoto } from '../../lib/local-ocr';
import { photoGrid } from '../../lib/photo-grid';
import Review from './Review';

const types = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
const models = new Map(Object.values(languages).map(([name, code]) => [code, name]));
models.set('por', 'Português').set('fra', 'Français').set('spa', 'Español');
const label = new Intl.DisplayNames(['en'], { type: 'language' });
const choices = Array.from(models, ([code, native]) => {
  const locale = Object.keys(languages).find((key) => languages[key as Locale][1] === code)!;
  const english = label.of(
    locale.startsWith('zh') ? (code === 'chi_sim' ? 'zh-Hans' : 'zh-Hant') : locale.split('-')[0],
  )!;
  return { code, english, name: english === native ? english : english + ' · ' + native };
}).sort((a, b) => a.english.localeCompare(b.english, 'en'));
const preset = 'Invoice Number, Date, Customer, Total';

export default function Converter({ language, t }: { language: Locale; t: UiStrings }) {
  const home = language === 'en' ? '/' : '/' + language + '/';
  const [file, setFile] = useState<File>();
  const [sourceUrl, setSourceUrl] = useState('');
  const [pageCount, setPageCount] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [fieldsInput, setFieldsInput] = useState('');
  const [grid, setGrid] = useState<ReviewCell[][]>([]);
  const [focusedCell, setFocusedCell] = useState<[number, number]>([0, 0]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [sample, setSample] = useState<Sample>();
  const [drag, setDrag] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [autoRun, setAutoRun] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [ocr, setOcr] = useState('auto');
  const [summary, setSummary] = useState('');
  const detection = useRef<{ script: string | null; degrees: number } | null>(null);
  const manualRotation = useRef(false);
  const [mixed, setMixed] = useState(false);
  const [queue, setQueue] = useState<File[]>([]);
  const [fileIndex, setFileIndex] = useState(0);
  const [shortcut, setShortcut] = useState('Ctrl');
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState('');
  const preferredOcr = useRef(ocr);
  const preferredMixed = useRef(false);
  const originalCount = useRef(0);
  const picker = useRef<HTMLInputElement>(null);
  const tool = useRef<HTMLElement>(null);
  const sourcePane = useRef<HTMLDivElement>(null);

  const [visionAvailable, setVisionAvailable] = useState(false);
  const [mode, setMode] = useState<'local' | 'vision'>('local');
  const [visionResult, setVisionResult] = useState(false);
  const [visionLocated, setVisionLocated] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pdfWordsRef = useRef<Word[] | undefined>(undefined);
  const localEvidenceRef = useRef<{
    source: string;
    words: Word[];
    width: number;
    height: number;
    columns: TableColumns | null;
  } | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const selectionToken = useRef(0);
  const runToken = useRef(0);
  const attemptRef = useRef('');
  const startsRef = useRef(0);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('itt-ocr-v2');
      if (saved && (saved === 'auto' || models.has(saved))) setOcr((preferredOcr.current = saved));
      setMixed((preferredMixed.current = localStorage.getItem('itt-mixed') === 'yes'));
    } catch {
      /* visitor disabled browser storage */
    }
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut('⌘');
    const example = samples.find((name) => location.hash === '#sample-' + name);
    if (!example) return;
    const id = requestAnimationFrame(() => {
      void loadSample(example);
      history.replaceState(history.state, '', location.pathname + location.search);
    });
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    function beforeLeave(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener('beforeunload', beforeLeave);
    return () => window.removeEventListener('beforeunload', beforeLeave);
  }, [dirty]);

  useEffect(() => {
    if (!autoRun || !sourceUrl || !file) return;
    setAutoRun(false);
    void run();
  }, [sourceUrl, file, autoRun]);

  useEffect(() => {
    const pane = sourcePane.current;
    const marker = pane?.querySelector<HTMLElement>('[data-source-focus]');
    if (!pane || !marker) return;
    pane.scrollTo({
      left: marker.offsetLeft + marker.offsetWidth / 2 - pane.clientWidth / 2,
      top: marker.offsetTop + marker.offsetHeight / 2 - pane.clientHeight / 2,
    });
  }, [focusedCell, zoom]);

  useEffect(
    () => () => {
      selectionToken.current += 1;
      runToken.current += 1;
      void workerRef.current?.terminate().catch(() => {});
      abortRef.current?.abort();
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    },
    [],
  );

  useEffect(() => {
    if (process.env.NODE_ENV === 'development') return;
    const controller = new AbortController();
    fetch('/api/vision/config', { signal: controller.signal, cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((config) => {
        if (config?.available === true) setVisionAvailable(true);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable="true"]'))
        return;
      const image = Array.from(event.clipboardData?.items ?? [])
        .find((item) => types.includes(item.type) && item.type.startsWith('image/'))
        ?.getAsFile();
      if (!image) return;
      event.preventDefault();
      void selectFile(image);
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  async function pasteImage() {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((type) => types.includes(type) && type.startsWith('image/'));
        if (!type) continue;
        const data = await item.getType(type);
        await selectFile(new File([data], 'clipboard.' + type.slice(6), { type }));
        return;
      }
      setProblem(t.errorFormat);
    } catch {
      setProblem(t.failed);
    }
  }

  function stop(message = '') {
    runToken.current += 1;
    const current = workerRef.current;
    workerRef.current = null;
    void current?.terminate().catch(() => {});
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setStatus(message);
  }

  function releaseSource() {
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = null;
    setSourceUrl('');
    pdfWordsRef.current = undefined;
    setSummary('');
    manualRotation.current = false;
    detection.current = null;
    localEvidenceRef.current = null;
    setVisionResult(false);
    setVisionLocated(false);
  }

  async function loadSample(name: Sample) {
    const id = ++selectionToken.current;
    setProblem('');
    setLoading(true);
    try {
      const filename = name + (name === 'sales' ? '.pdf' : '.png');
      const response = await fetch('/samples/' + filename);
      if (!response.ok) throw new Error();
      const data = await response.blob();
      if (id !== selectionToken.current) return;
      await selectFile(
        new File([data], filename, { type: name === 'sales' ? 'application/pdf' : 'image/png' }),
        name,
      );
    } catch {
      if (id === selectionToken.current) {
        setProblem(t.errorImage);
        setLoading(false);
      }
    }
  }

  function canReplace() {
    return !dirty || window.confirm(t.reset);
  }

  function chooseFiles(files: File[]) {
    if (!files.length) return;
    if (files.some((f) => !types.includes(f.type))) {
      setProblem(t.errorFormat);
      return;
    }
    void selectFile(files[0], undefined, 1, files);
  }

  async function selectFile(
    next?: File,
    example?: Sample,
    page = 1,
    batch: File[] = [],
    index = 0,
    convert = false,
  ) {
    if (next && !types.includes(next.type)) {
      setProblem(t.errorFormat);
      return;
    }
    if (!canReplace()) return;
    const selection = ++selectionToken.current;
    stop();
    setLoading(Boolean(next));
    setProblem('');
    if (next) {
      try {
        const result =
          next.type === 'application/pdf'
            ? await (await import('../../lib/pdf-preview')).renderPdfPage(next, page)
            : null;
        if (selection !== selectionToken.current) return;
        const url = result?.imageUrl ?? URL.createObjectURL(next);
        if (!result) {
          const image = new Image();
          image.src = url;
          try {
            await image.decode();
          } catch {
            URL.revokeObjectURL(url);
            throw new Error();
          }
          if (selection !== selectionToken.current) {
            URL.revokeObjectURL(url);
            return;
          }
        }
        releaseSource();
        if (!result) objectUrlRef.current = url;
        setSourceUrl(url);
        pdfWordsRef.current = result?.words;
        setPageCount(result?.pageCount ?? 0);
        setPageNumber(page);
      } catch {
        if (selection === selectionToken.current) {
          setLoading(false);
          if (batch.length > 1 && index + 1 < batch.length) {
            const rest = batch.filter((_, i) => i !== index);
            await selectFile(rest[index], undefined, 1, rest, index);
            if (selectionToken.current === selection + 1)
              setProblem('Could not open ' + next.name + '. Skipped to the next file.');
          } else setProblem(t.errorImage);
        }
        return;
      }
    } else releaseSource();
    if (next !== file) {
      setMode('local');
      setOcr(example ? (example === 'cities' ? 'chi_sim' : 'eng') : index ? ocr : preferredOcr.current);
      setMixed(example ? false : index ? mixed : preferredMixed.current);
      setQueue(batch);
      setFileIndex(index);
      setFieldsInput(example === 'receipt' ? preset : next && file && !example && !sample ? fieldsInput : '');
    }
    setSample(example);
    setFile(next);
    setLoading(false);
    setZoom(false);
    setGrid([]);
    setDirty(false);
    setFocusedCell([0, 0]);
    setProgress(0);
    attemptRef.current = '';
    startsRef.current = 0;
    setAutoRun(!!example || convert);
    requestAnimationFrame(() => {
      if (next && tool.current && tool.current.getBoundingClientRect().top < 0)
        tool.current.scrollIntoView({ block: 'start' });
      if (!next) tool.current?.querySelector<HTMLButtonElement>('.upload')?.focus();
    });
  }

  async function sourceCanvas(image: HTMLImageElement) {
    await image.decode();
    const scale = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error(t.errorImage);
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return {
      canvas,
      raster: {
        pixels: context.getImageData(0, 0, canvas.width, canvas.height).data,
        width: canvas.width,
        height: canvas.height,
      },
    };
  }

  function autoModel(script: string | null) {
    const locale = navigator.language.toLowerCase();
    const hint =
      Object.entries(languages).find(([key]) => key.toLowerCase() === locale) ??
      Object.entries(languages).find(([key]) => key.split('-')[0] === locale.split('-')[0]);
    return chooseModel(script, hint?.[1][1] ?? languages[language][1]);
  }

  async function rotatePage() {
    if (!imageRef.current || busy || !canReplace()) return;
    const id = ++runToken.current;
    try {
      const { canvas } = await sourceCanvas(imageRef.current);
      if (id !== runToken.current) return;
      const rotated = turn(canvas, 90);
      manualRotation.current = true;
      detection.current = null;
      localEvidenceRef.current = null;
      setSourceUrl(rotated.canvas.toDataURL());
      setSummary('');
      setZoom(false);
      openSettings(false);
    } catch {
      if (id === runToken.current) setProblem(t.errorImage);
    }
  }

  async function readLocal(
    raster: Raster,
    source: string,
    id: number,
    model = ocr === 'auto' ? autoModel(detection.current?.script ?? null) : ocr,
  ) {
    const cache = localEvidenceRef.current;
    if (cache?.source === source) return cache;
    const columns = detectTableColumns(raster.pixels, raster.width, raster.height);
    const nativeWords = pdfWordsRef.current;
    if (nativeWords?.length) {
      const evidence = { source, words: nativeWords, width: raster.width, height: raster.height, columns };
      localEvidenceRef.current = evidence;
      return evidence;
    }
    setStatus(t.loadingModel);
    let worker: Worker | undefined;
    let refining = false;
    try {
      const { createWorker, PSM } = await import('tesseract.js');
      if (id !== runToken.current) throw new Error(t.cancel);
      const base = `${location.origin}/runtime/ocr/`;
      // The worker's initialization promise can stay pending on a failed language download.
      worker = await new Promise<Worker>((resolve, reject) => {
        let expired = false;
        const timer = setTimeout(() => {
          expired = true;
          reject(new Error(t.errorOcr));
        }, 90000);
        const fail = (error: unknown) => {
          clearTimeout(timer);
          reject(error);
        };
        createWorker(
          modelFor(model, ocr === 'auto' ? ['chi_sim', 'chi_tra', 'jpn', 'kor'].includes(model) : mixed),
          1,
          {
            errorHandler: fail,
            workerPath: `${base}worker.min.js`,
            langPath: base,
            corePath: `${base}tesseract-core-lstm.wasm.js`,
            logger: (message) => {
              if (id === runToken.current && message.status === 'recognizing text') {
                setStatus(refining ? t.refining : t.reading);
                setProgress((previous) =>
                  Math.max(
                    previous,
                    (refining ? 66 : 15) + Math.round(message.progress * (refining ? 29 : 50)),
                  ),
                );
              }
            },
          },
          modelConfig(model),
        ).then((w) => {
          clearTimeout(timer);
          if (expired) void w.terminate();
          else resolve(w);
        }, fail);
      });
      if (id !== runToken.current) throw new Error(t.cancel);
      workerRef.current = worker;
      const read = async (image: Raster, pageMode: PageMode) => {
        if (id !== runToken.current) throw new Error(t.cancel);
        await worker!.setParameters({
          tessedit_pageseg_mode: { auto: PSM.AUTO, block: PSM.SINGLE_BLOCK, sparse: PSM.SPARSE_TEXT }[
            pageMode
          ],
        });
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error(t.errorImage);
        const data = context.createImageData(image.width, image.height);
        data.data.set(image.pixels);
        context.putImageData(data, 0, 0);
        const { data: recognized } = await worker!.recognize(canvas, {}, { blocks: true });
        return {
          words: (recognized.blocks || []).flatMap((block) =>
            block.paragraphs.flatMap((paragraph) => paragraph.lines.flatMap((line) => line.words)),
          ),
          confidence: recognized.confidence,
        };
      };
      const recognized = await recognizePage(
        raster,
        columns,
        read,
        () => {
          refining = true;
          setStatus(t.refining);
        },
        () => id === runToken.current,
      );
      if (id !== runToken.current) throw new Error(t.cancel);
      const evidence = {
        source,
        words: recognized.words,
        width: raster.width,
        height: raster.height,
        columns,
      };
      localEvidenceRef.current = evidence;
      return evidence;
    } finally {
      if (worker) await worker.terminate().catch(() => {});
      if (workerRef.current === worker) workerRef.current = null;
    }
  }

  function evidenceGrid(evidence: NonNullable<typeof localEvidenceRef.current>, fields: string[]) {
    return fields.length
      ? extractRequestedFields(evidence.words, fields, evidence.width, evidence.height)
      : buildReviewGrid(evidence.words, evidence.width, evidence.height, evidence.columns);
  }

  async function run() {
    if (!file || !imageRef.current || !sourceUrl || busy) return;
    const id = ++runToken.current;
    const attemptId = (attemptRef.current ||= crypto.randomUUID?.() ?? String(Date.now()));
    const started = performance.now();
    setProblem('');
    report('task_start', {
      mode: sample ? 'sample' : 'file',
      attempt_id: attemptId,
      retry: startsRef.current++ > 0,
    });
    setGrid([]);
    setSummary('');
    setVisionResult(false);
    setVisionLocated(false);
    setBusy(true);
    setProgress(2);
    try {
      let { canvas, raster } = await sourceCanvas(imageRef.current);
      if (id !== runToken.current) return;
      const fields = parseRequestedFields(fieldsInput);
      let result: ReviewCell[][];
      if (mode === 'vision' && visionAvailable) {
        setStatus(t.reading);
        setProgress(20);
        const controller = new AbortController();
        abortRef.current = controller;
        let image = canvas.toDataURL('image/jpeg', 0.9);
        if (image.length > 5_500_000) image = canvas.toDataURL('image/jpeg', 0.75);
        if (image.length > 5_500_000) throw new Error(t.cloudError);
        const response = await fetch('/api/vision/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image, fields }),
          signal: controller.signal,
        });
        const body = await response.json().catch(() => null);
        if (id !== runToken.current) return;
        if (!response.ok || !isVisionRows(body?.rows)) throw new Error(t.cloudError);
        const cached = localEvidenceRef.current;
        const local = cached?.source === sourceUrl ? evidenceGrid(cached, fields) : [];
        result = locateVisionRows(body.rows, local);
        setVisionResult(true);
        setVisionLocated(Boolean(local.length));
        setStatus('');
      } else {
        let source = sourceUrl;
        const controller = new AbortController();
        abortRef.current = controller;
        const native = !!pdfWordsRef.current?.length;
        if (!native && !sample && !detection.current) {
          setStatus(t.detecting);
          const detected = await detectDocument(canvas, controller.signal).catch(() => ({
            script: null,
            degrees: 0,
          }));
          if (id !== runToken.current) return;
          if (manualRotation.current) detected.degrees = 0;
          if (detected.degrees) {
            const rotated = turn(canvas, detected.degrees);
            raster = rotated.raster;
            source = rotated.canvas.toDataURL();
            setSourceUrl(source);
            localEvidenceRef.current = null;
          }
          detection.current = detected;
          setProgress(12);
        }
        const script = detection.current?.script ?? null;
        const model = ocr === 'auto' ? autoModel(script) : ocr;
        const notes: string[] = [];
        if (detection.current?.degrees)
          notes.push(
            t.rotated +
              ' ' +
              (detection.current.degrees === 270 ? '90° left' : detection.current.degrees + '°'),
          );
        const autoHan = ocr === 'auto' && ['Han', 'Japanese', 'Chinese'].includes(script ?? '');
        if (!native && !sample && ocr === 'auto')
          notes.push(
            t.auto +
              ' · ' +
              (autoHan ? t.han : (choices.find((c) => c.code === model)?.english ?? models.get(model))),
          );
        const supported = ['eng', 'chi_sim', 'chi_tra', 'jpn'].includes(model);
        const eligible = !native && !sample && !fields.length && supported;
        const aligned =
          eligible && !!detectTableColumns(raster.pixels, raster.width, raster.height)?.rowBoundaries;
        // Han alone does not distinguish Japanese from either form of Chinese.
        // On ruled images the multilingual cell model can read all three.
        const photo = eligible && (!aligned || autoHan) ? photoGrid(raster) : null;
        result = [];
        if (photo) {
          setStatus(t.readingCells);
          setProgress(16);
          try {
            result = await readPhoto(raster, photo.boxes, controller.signal, (p) =>
              setProgress(16 + Math.round(80 * p)),
            );
          } catch (error) {
            // Standard grids can still use the language model on browsers
            // without WebAssembly SIMD or if an asset failed to download.
            if (!aligned) throw error;
          }
          if (id !== runToken.current) return;
          if (result.some((row) => row.some((cell) => cell.weak))) notes.push(t.photoCheck);
        }
        if (!result.length) {
          const evidence = await readLocal(raster, source, id, model);
          if (id !== runToken.current) return;
          setStatus(t.refining);
          if (!evidence.words.length) throw new Error(t.errorOcr);
          result = evidenceGrid(evidence, fields);
        }
        if (!fields.length) {
          const cells = result.flat();
          const used = cells.filter((c) => c.text.trim());
          if (
            !used.length ||
            (!photo &&
              !native &&
              cells.length > 40 &&
              used.length < cells.length * 0.2 &&
              used.filter((c) => c.weak || c.text.length <= 1).length > used.length * 0.6)
          )
            throw new Error(t.errorOcr);
        }
        setSummary(notes.join(' · '));
        setStatus('');
      }
      if (!result.length) throw new Error(t.errorOcr);
      originalCount.current = result
        .slice(fields.length ? 1 : 0)
        .flat()
        .filter((cell) => cell.text.trim()).length;
      if (fields.length && !originalCount.current) setProblem(t.empty);
      setGrid(result);
      const row = result.findIndex((row) => row.some((cell) => flag(cell)));
      setFocusedCell(
        row >= 0
          ? [row, result[row].findIndex((cell) => flag(cell))]
          : [fields.length && result.length > 1 ? 1 : 0, 0],
      );
      setProgress(100);
      report('task_complete', { attempt_id: attemptId, mode: sample ? 'sample' : 'file' });
      if (!sample) {
        preferredOcr.current = ocr;
        preferredMixed.current = mixed;
        try {
          localStorage.setItem('itt-ocr-v2', ocr);
          localStorage.setItem('itt-mixed', mixed ? 'yes' : 'no');
        } catch {
          /* optional */
        }
      }
      report('tool_job', {
        tool: 'review-grid',
        status: 'success',
        duration_ms: Math.round(performance.now() - started),
      });
    } catch (error) {
      if (id === runToken.current) {
        report('task_error', { attempt_id: attemptId, reason: 'recognition_failed' });
        report('tool_job', {
          tool: 'review-grid',
          status: 'error',
          duration_ms: Math.round(performance.now() - started),
        });
        setProblem(mode === 'vision' ? t.cloudError : t.errorOcr);
      }
    } finally {
      if (id === runToken.current) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  }

  async function locateVision() {
    if (!visionResult || !imageRef.current || busy) return;
    const id = ++runToken.current;
    setBusy(true);
    setProgress(2);
    try {
      const { raster } = await sourceCanvas(imageRef.current);
      if (id !== runToken.current) return;
      const evidence = await readLocal(raster, sourceUrl, id);
      if (id !== runToken.current) return;
      const local = evidenceGrid(evidence, parseRequestedFields(fieldsInput));
      setGrid((previous) =>
        locateVisionRows(
          previous.map((row) => row.map((cell) => cell.text)),
          local,
        ),
      );
      setVisionLocated(true);
      setStatus('');
      setProgress(100);
    } catch {
      if (id === runToken.current) setProblem(t.errorOcr);
    } finally {
      if (id === runToken.current) setBusy(false);
    }
  }

  const selected = grid[focusedCell[0]]?.[focusedCell[1]];
  const selectedCoordinate = coordinate(...focusedCell);
  const [lead, accent, tail] = t.headline.split('*');
  const active = Boolean(file);
  const reviewing = grid.length > 0;
  const exampleIcons = {
    inventory: FileSpreadsheet,
    receipt: ReceiptText,
    sales: FileImage,
    cities: Languages,
  };
  const next = queue[fileIndex + 1];
  const advance = (convert = false) => void selectFile(next, undefined, 1, queue, fileIndex + 1, convert);
  const languageSelect = (
    <select
      aria-label={t.ocr}
      value={ocr}
      disabled={busy || loading}
      onChange={(e) => {
        setOcr(e.target.value);
        if (!sample) preferredOcr.current = e.target.value;
        localEvidenceRef.current = null;
      }}
    >
      <option value="auto">{t.auto}</option>
      {choices.map(({ code, name }) => (
        <option key={code} value={code}>
          {name}
        </option>
      ))}
    </select>
  );
  function openSettings(confirm = true) {
    if (confirm && !canReplace()) return;
    setSummary('');
    setGrid([]);
    setDirty(false);
    setProblem('');
    setStatus('');
  }
  function locateCell(event: React.MouseEvent<HTMLDivElement>) {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - left) / width,
      y = (event.clientY - top) / height;
    let nearest = 16;
    let match: [number, number] | undefined;
    grid.forEach((row, r) =>
      row.forEach((cell, c) => {
        if (cell.w <= 0 || cell.h <= 0) return;
        const dx = Math.max(cell.x - x, x - cell.x - cell.w, 0) * width;
        const dy = Math.max(cell.y - y, y - cell.y - cell.h, 0) * height;
        const distance = Math.hypot(dx, dy);
        if (distance < nearest) {
          nearest = distance;
          match = [r, c];
        }
      }),
    );
    if (match) {
      setFocusedCell(match);
      const el = tool.current?.querySelector<HTMLElement>(`[data-cell="${coordinate(...match)}"]`);
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
  return (
    <section
      id="converter"
      ref={tool}
      className={active ? 'active' : ''}
      data-tool-id="review-grid"
      data-capability="review-grid"
      data-operation="tool-spec"
      data-clarity-mask="true"
      onDragOver={(event) => {
        if (Array.from(event.dataTransfer.types).includes('Files')) {
          event.preventDefault();
          setDrag(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) setDrag(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDrag(false);
        chooseFiles(Array.from(event.dataTransfer.files));
      }}
    >
      <div className="intro">
        <h1>
          {lead}
          <span>
            {accent}
            <svg viewBox="0 0 170 14" preserveAspectRatio="none" aria-hidden="true">
              <path d="M2 11Q74 -4 167 6Q170 7 168 10Q91 5 5 14Z" fill="currentColor" />
            </svg>
          </span>
          {tail}
        </h1>
        <p>{t.intro}</p>
      </div>
      <input
        hidden
        ref={picker}
        aria-label={t.upload}
        data-tool-input="source"
        name="source"
        type="file"
        multiple
        accept={types.join(',')}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          chooseFiles(files);
        }}
      />
      <div className={'toolCard' + (drag ? ' drag' : '')}>
        {!active ? (
          <>
            <div className="drop" onClick={() => !loading && picker.current?.click()}>
              <img
                className="folder"
                src="/brand/folder.svg"
                alt=""
                width="218"
                height="128"
                fetchPriority="high"
              />
              <h2>{t.drop}</h2>
              <button
                type="button"
                className="paste"
                onClick={(e) => {
                  e.stopPropagation();
                  void pasteImage();
                }}
              >
                {t.paste}{' '}
                <span dir="ltr">
                  <kbd>{shortcut}</kbd>
                  <kbd>V</kbd>
                </span>
              </button>
              <div className="uploadRow">
                <label className="quickLang" onClick={(e) => e.stopPropagation()}>
                  <Languages />
                  {languageSelect}
                  <ChevronDown />
                </label>
                <button
                  className="button primary upload"
                  disabled={loading}
                  onClick={(e) => {
                    e.stopPropagation();
                    picker.current?.click();
                  }}
                >
                  <Upload />
                  {loading ? t.loading : t.upload}
                </button>
              </div>
              <p className="formats" dir="ltr">
                JPG <i /> PNG <i /> WebP <i /> PDF
              </p>
            </div>
            <div className="trust">
              <span>
                <ShieldCheck />
                {t.local}
              </span>
              <span>
                <Unlimited />
                {t.free}
              </span>
              <span>
                <UserRoundCheck />
                {t.guest}
              </span>
            </div>
          </>
        ) : (
          <>
            {sample && (
              <div className="sampleNote">
                <span>
                  {t.example} · {models.get(ocr)}
                </span>
                {sample === 'inventory'
                  ? 'Compare 0042 and the empty delivery cell with the original.'
                  : sample === 'cities'
                    ? 'Check 北京 and 上海 against the original.'
                    : sample === 'receipt'
                      ? 'Compare the four fields with the printed receipt.'
                      : 'Compare all four regions with the PDF.'}
              </div>
            )}
            <div className="fileBar">
              <strong>
                <FileImage />
                {queue.length > 1 && (
                  <small>
                    {fileIndex + 1} / {queue.length}
                  </small>
                )}
                <bdi>{sample ? t[sample] : file?.name}</bdi>
              </strong>
              {pageCount > 1 && (
                <label>
                  {t.page}
                  <select
                    disabled={busy || loading}
                    value={pageNumber}
                    onChange={(e) => void selectFile(file, sample, Number(e.target.value))}
                  >
                    {Array.from({ length: pageCount }, (_, i) => (
                      <option key={i} value={i + 1}>
                        {i + 1} / {pageCount}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {next && (
                <button className="button" disabled={loading || busy} onClick={() => advance()}>
                  {reviewing ? t.nextFile : t.skipFile}
                  <ArrowRight />
                </button>
              )}
              {reviewing && (
                <button className="button" disabled={busy} onClick={() => openSettings()}>
                  <Settings2 />
                  {t.settings}
                </button>
              )}
              <button className="button" disabled={loading} onClick={() => picker.current?.click()}>
                <Upload />
                {sample ? t.tryFile : t.newFile}
              </button>
              <button className="iconButton" aria-label={t.close} onClick={() => void selectFile()}>
                <X />
              </button>
            </div>
            {summary && reviewing && (
              <div role="status" className="sampleNote">
                {summary}
              </div>
            )}
            <div className="work">
              <div className="preview">
                <div className="paneTitle">
                  <h2>
                    <ImageIcon />
                    {t.source}
                  </h2>
                  <div>
                    {!pdfWordsRef.current?.length && (
                      <button
                        type="button"
                        className="iconButton"
                        disabled={busy || loading}
                        title={t.rotate}
                        aria-label={t.rotate}
                        onClick={() => void rotatePage()}
                      >
                        <RotateCw />
                      </button>
                    )}
                    <button
                      className="iconButton"
                      aria-label={t.zoom}
                      aria-pressed={zoom}
                      onClick={() => setZoom(!zoom)}
                    >
                      {zoom ? <ZoomOut /> : <ZoomIn />}
                    </button>
                  </div>
                </div>
                <div className="sourcePane" ref={sourcePane} dir="ltr">
                  <div
                    className={'source' + (zoom ? ' enlarged' : '') + (reviewing ? ' mapped' : '')}
                    onClick={locateCell}
                  >
                    <img ref={imageRef} src={sourceUrl} alt={t.source} />
                    {selected && selected.w > 0 && selected.h > 0 && (
                      <i
                        data-source-focus
                        data-coordinate={selectedCoordinate}
                        style={{
                          left: selected.x * 100 + '%',
                          top: selected.y * 100 + '%',
                          width: selected.w * 100 + '%',
                          height: selected.h * 100 + '%',
                        }}
                      />
                    )}
                  </div>
                </div>
              </div>
              {reviewing ? (
                <Review
                  t={t}
                  home={home}
                  image={imageRef.current}
                  onExport={() => setDirty(false)}
                  onNext={next ? () => advance(true) : () => picker.current?.click()}
                  queued={!!next}
                  grid={grid}
                  focus={focusedCell}
                  setFocus={setFocusedCell}
                  change={([r, c], text, weak = false) => {
                    setDirty(true);
                    setGrid((prev) =>
                      prev.map((row, i) =>
                        i !== r ? row : row.map((cell, j) => (j !== c ? cell : { ...cell, text, weak })),
                      ),
                    );
                  }}
                  attemptId={attemptRef.current}
                  sample={sample}
                  disabled={busy}
                  initialCount={originalCount.current}
                />
              ) : (
                <div className="settings">
                  {mode === 'local' && (
                    <>
                      <label>
                        {t.ocr}
                        {languageSelect}
                      </label>
                      {ocr === 'auto' && !pdfWordsRef.current?.length && <p>{t.autoHint}</p>}
                      {ocr !== 'auto' &&
                        ocr !== 'eng' &&
                        (['heb', 'hin'].includes(ocr) ? (
                          <p>{t.include}</p>
                        ) : (
                          <label className="cloud">
                            <input
                              type="checkbox"
                              disabled={busy}
                              checked={mixed}
                              onChange={(e) => {
                                setMixed(e.target.checked);
                                localEvidenceRef.current = null;
                              }}
                            />
                            {t.mixed}
                          </label>
                        ))}
                    </>
                  )}
                  <details open={fieldsInput ? true : undefined}>
                    <summary>
                      {t.fields}
                      <ChevronDown />
                    </summary>
                    <p>{t.fieldsHint}</p>
                    <input
                      aria-label={t.fields}
                      dir="auto"
                      type="text"
                      value={fieldsInput}
                      disabled={busy}
                      onChange={(e) => {
                        setFieldsInput(e.target.value);
                        attemptRef.current = '';
                        startsRef.current = 0;
                      }}
                      placeholder={t.labels}
                    />
                  </details>
                  {visionAvailable && (
                    <label className="cloud">
                      <input
                        type="checkbox"
                        checked={mode === 'vision'}
                        disabled={busy}
                        onChange={(e) => setMode(e.target.checked ? 'vision' : 'local')}
                      />
                      {t.vision}
                    </label>
                  )}
                  {mode === 'vision' ? (
                    <p>{t.disclosure}</p>
                  ) : (
                    <p>
                      <LockKeyhole />
                      {t.local}
                    </p>
                  )}
                  {!busy && (
                    <button
                      className="button primary"
                      data-jtbd-action="convert"
                      data-tool-primary
                      disabled={loading || !sourceUrl}
                      onClick={() => void run()}
                    >
                      {mode === 'vision' ? t.vision : t.convert}
                      <ArrowRight />
                    </button>
                  )}
                </div>
              )}
            </div>
            {visionResult && !visionLocated && (
              <button className="button" disabled={busy} onClick={locateVision}>
                {t.locate}
              </button>
            )}
            {busy && (
              <div className="progress">
                <span role="status">{status}</span>
                <progress value={progress} max={100} />
                <button className="button" onClick={() => stop()}>
                  {t.cancel}
                </button>
              </div>
            )}
            {loading && <p role="status">{t.loading}</p>}
          </>
        )}
        {problem && (
          <div role="alert" className="error">
            <CircleAlert />
            {problem}
          </div>
        )}
      </div>
      {!active && (
        <div className="samples">
          <span>{t.try}</span>
          <div>
            {samples.slice(0, 3).map((name) => {
              const Icon = exampleIcons[name];
              return (
                <button
                  key={name}
                  data-sample={name}
                  disabled={loading}
                  onClick={() => void loadSample(name)}
                >
                  <Icon />
                  {t[name]}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
