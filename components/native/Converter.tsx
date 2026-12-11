'use client';

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { Worker, Word } from 'tesseract.js';
import { report } from '../../lib/measurement';
import { buildReviewGrid, detectTableColumns, type ReviewCell, type TableColumns } from '../../lib/ocr-grid';
import { extractRequestedFields, parseRequestedFields } from '../../lib/ocr-fields';
import { recognizePage, type Raster, type PageMode } from '../../lib/ocr-recognition';
import { isVisionRows, locateVisionRows } from '../../lib/vision-review';
import { uiStringsFor } from '../../lib/ui-strings';

const acceptedTypes = new Set(['image/png', 'image/jpeg', 'application/pdf']);

function coordinate(row: number, column: number) {
  let n = column + 1;
  let label = '';
  while (n > 0) {
    n -= 1;
    label = String.fromCharCode(65 + n % 26) + label;
    n = Math.floor(n / 26);
  }
  return `${label}${row + 1}`;
}

export default function Converter({ language = 'en' }: { language?: string }) {
  const t = uiStringsFor(language);
  const [file, setFile] = useState<File>();
  const [sourceUrl, setSourceUrl] = useState('');
  const [pageCount, setPageCount] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [fieldsInput, setFieldsInput] = useState('');
  const [grid, setGrid] = useState<ReviewCell[][]>([]);
  const [focusedCell, setFocusedCell] = useState<[number, number]>([0, 0]);
  const [editing, setEditing] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [format, setFormat] = useState<'csv' | 'xlsx'>('csv');
  const [visionAvailable, setVisionAvailable] = useState(false);
  const [mode, setMode] = useState<'local' | 'vision'>('local');
  const [visionResult, setVisionResult] = useState(false);
  const [visionLocated, setVisionLocated] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pdfWordsRef = useRef<Word[] | undefined>(undefined);
  const localEvidenceRef = useRef<{ source: string; words: Word[]; width: number; height: number; columns: TableColumns | null } | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const selectionToken = useRef(0);
  const runToken = useRef(0);
  const attemptRef = useRef('');
  const startsRef = useRef(0);

  useEffect(() => () => {
    selectionToken.current += 1;
    runToken.current += 1;
    void workerRef.current?.terminate().catch(() => {});
    abortRef.current?.abort();
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/vision/config', { signal: controller.signal, cache: 'no-store' })
      .then(response => response.ok ? response.json() : null)
      .then(config => { if (config?.available === true) setVisionAvailable(true); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable="true"]')) return;
      const image = Array.from(event.clipboardData?.items ?? [])
        .find(item => item.type === 'image/png' || item.type === 'image/jpeg')?.getAsFile();
      if (!image) return;
      event.preventDefault();
      void selectFile(image);
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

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
    localEvidenceRef.current = null;
    setVisionResult(false);
    setVisionLocated(false);
  }

  async function selectFile(next?: File) {
    const selection = ++selectionToken.current;
    stop();
    releaseSource();
    setFile(undefined);
    setGrid([]);
    setEditing(null);
    setFocusedCell([0, 0]);
    setPageCount(0);
    setPageNumber(1);
    setProgress(0);
    attemptRef.current = '';
    startsRef.current = 0;
    if (!next) return;
    if (!acceptedTypes.has(next.type)) { setStatus(t.errorFormat); return; }
    if (next.type !== 'application/pdf') {
      const url = URL.createObjectURL(next);
      objectUrlRef.current = url;
      setFile(next);
      setSourceUrl(url);
      return;
    }
    setStatus(t.loadingPdf);
    try {
      const { renderPdfPage } = await import('../../lib/pdf-preview');
      const result = await renderPdfPage(next, 1);
      if (selection !== selectionToken.current) return;
      setFile(next);
      setSourceUrl(result.imageUrl);
      setPageCount(result.pageCount);
      pdfWordsRef.current = result.words;
      setStatus('');
    } catch {
      if (selection === selectionToken.current) setStatus(t.errorPdf);
    }
  }

  async function selectPage(next: number) {
    if (!file || file.type !== 'application/pdf') return;
    const selection = ++selectionToken.current;
    stop();
    setGrid([]);
    releaseSource();
    setStatus(t.loadingPdf);
    try {
      const { renderPdfPage } = await import('../../lib/pdf-preview');
      const result = await renderPdfPage(file, next);
      if (selection !== selectionToken.current) return;
      setPageNumber(result.pageNumber);
      setPageCount(result.pageCount);
      setSourceUrl(result.imageUrl);
      pdfWordsRef.current = result.words;
      setStatus('');
    } catch {
      if (selection === selectionToken.current) setStatus(t.errorPdf);
    }
  }

  function onInput(event: ChangeEvent<HTMLInputElement>) {
    const next = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    void selectFile(next);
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
    return { canvas, raster: { pixels: context.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height } };
  }

  async function readLocal(raster: Raster, source: string, id: number) {
    const cache = localEvidenceRef.current;
    if (cache?.source === source) return cache;
    const columns = detectTableColumns(raster.pixels, raster.width, raster.height);
    const nativeWords = pdfWordsRef.current;
    if (nativeWords?.length) {
      const evidence = { source, words: nativeWords, width: raster.width, height: raster.height, columns };
      localEvidenceRef.current = evidence;
      return evidence;
    }
    setStatus(t.loadingOcr);
    let worker: Worker | undefined;
    let refining = false;
    try {
      const { createWorker, PSM } = await import('tesseract.js');
      if (id !== runToken.current) throw new Error(t.canceled);
      const base = `${location.origin}/runtime/ocr/`;
      worker = await createWorker('eng', 1, {
        workerPath: `${base}worker.min.js`, langPath: base, corePath: `${base}tesseract-core-lstm.wasm.js`,
        logger: message => {
          if (id === runToken.current && message.status === 'recognizing text') {
            setStatus(refining ? t.refiningOcr : t.readingText);
            setProgress(previous => Math.max(previous, (refining ? 66 : 15) + Math.round(message.progress * (refining ? 29 : 50))));
          }
        },
      });
      if (id !== runToken.current) throw new Error(t.canceled);
      workerRef.current = worker;
      const read = async (image: Raster, pageMode: PageMode) => {
        if (id !== runToken.current) throw new Error(t.canceled);
        await worker!.setParameters({ tessedit_pageseg_mode: { auto: PSM.AUTO, block: PSM.SINGLE_BLOCK, sparse: PSM.SPARSE_TEXT }[pageMode] });
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error(t.errorImage);
        const data = context.createImageData(image.width, image.height);
        data.data.set(image.pixels);
        context.putImageData(data, 0, 0);
        const { data: recognized } = await worker!.recognize(canvas, {}, { blocks: true });
        return { words: (recognized.blocks || []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines.flatMap(line => line.words))), confidence: recognized.confidence };
      };
      const recognized = await recognizePage(raster, columns, read, () => { refining = true; setStatus(t.refiningOcr); }, () => id === runToken.current);
      if (id !== runToken.current) throw new Error(t.canceled);
      const evidence = { source, words: recognized.words, width: raster.width, height: raster.height, columns };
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
    const attemptId = attemptRef.current ||= crypto.randomUUID();
    const started = performance.now();
    report('task_start', { attempt_id: attemptId, retry: startsRef.current++ > 0 });
    setGrid([]);
    setVisionResult(false);
    setVisionLocated(false);
    setBusy(true);
    setProgress(2);
    try {
      const { canvas, raster } = await sourceCanvas(imageRef.current);
      if (id !== runToken.current) return;
      const fields = parseRequestedFields(fieldsInput);
      let result: ReviewCell[][];
      if (mode === 'vision' && visionAvailable) {
        setStatus(t.readingVision);
        setProgress(20);
        const controller = new AbortController();
        abortRef.current = controller;
        let image = canvas.toDataURL('image/jpeg', 0.9);
        if (image.length > 5_500_000) image = canvas.toDataURL('image/jpeg', 0.75);
        if (image.length > 5_500_000) throw new Error(t.visionTooLarge);
        const response = await fetch('/api/vision/extract', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image, fields }), signal: controller.signal,
        });
        const body = await response.json().catch(() => null);
        if (id !== runToken.current) return;
        if (!response.ok || !isVisionRows(body?.rows)) throw new Error(response.status === 429 ? t.visionRateLimit : t.visionFailed);
        const cached = localEvidenceRef.current;
        const local = cached?.source === sourceUrl ? evidenceGrid(cached, fields) : [];
        result = locateVisionRows(body.rows, local);
        setVisionResult(true);
        setVisionLocated(Boolean(local.length));
        setStatus(t.reviewVision);
      } else {
        const evidence = await readLocal(raster, sourceUrl, id);
        if (id !== runToken.current) return;
        setStatus(t.buildingGrid);
        if (!evidence.words.length) throw new Error(t.errorNoText);
        result = evidenceGrid(evidence, fields);
        setStatus(fields.length ? t.reviewFields : t.reviewGrid);
      }
      if (!result.length) throw new Error(t.errorNoText);
      setGrid(result);
      setFocusedCell(fields.length && result.length > 1 ? [1, 0] : [0, 0]);
      setProgress(100);
      report('task_complete', { attempt_id: attemptId });
      report('tool_job', { tool: 'review-grid', status: 'success', duration_ms: Math.round(performance.now() - started) });
    } catch (error) {
      if (id === runToken.current) {
        report('task_error', { attempt_id: attemptId, reason: 'recognition_failed' });
        report('tool_job', { tool: 'review-grid', status: 'error', duration_ms: Math.round(performance.now() - started) });
        setStatus(mode === 'vision' ? (error instanceof Error && [t.visionRateLimit, t.visionTooLarge].includes(error.message) ? error.message : t.visionFailed) : (error instanceof Error ? error.message : t.errorOcr));
      }
    } finally {
      if (id === runToken.current) { abortRef.current = null; setBusy(false); }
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
      setGrid(previous => locateVisionRows(previous.map(row => row.map(cell => cell.text)), local));
      setVisionLocated(true);
      setStatus(t.visionLocated);
      setProgress(100);
    } catch {
      if (id === runToken.current) setStatus(t.visionLocateFailed);
    } finally {
      if (id === runToken.current) setBusy(false);
    }
  }

  async function download() {
    const xlsx = await import('xlsx');
    const values = grid.map(row => row.map(cell => cell.text));
    const sheet = xlsx.utils.aoa_to_sheet(values);
    const book = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(book, sheet, 'Reviewed table');
    xlsx.writeFile(book, `reviewed-table.${format}`, { bookType: format });
    report('export', { format, attempt_id: attemptRef.current });
  }

  const selected = grid[focusedCell[0]]?.[focusedCell[1]];
  const selectedCoordinate = coordinate(focusedCell[0], focusedCell[1]);
  return <section id="converter" data-tool-id="review-grid" data-capability="review-grid" data-operation="tool-spec" onDragOver={event => { if (Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault(); }} onDrop={event => { event.preventDefault(); void selectFile(event.dataTransfer.files[0]); }}>
    <h2>{t.converterTitle}</h2>
    <label>{t.chooseFile}<input data-tool-input="source" name="source" type="file" accept="image/png,image/jpeg,application/pdf" onChange={onInput}/></label>
    <p>{t.pasteDropHint}</p>
    {pageCount > 1 && <label>{t.pageLabel}<select value={pageNumber} onChange={event => void selectPage(Number(event.currentTarget.value))}>{Array.from({ length: pageCount }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}</select></label>}
    <label>{t.fieldsLabel}<input type="text" value={fieldsInput} disabled={busy} onChange={event => { setFieldsInput(event.currentTarget.value); setGrid([]); setStatus(''); attemptRef.current = ''; startsRef.current = 0; }} placeholder={t.fieldsPlaceholder}/></label>
    <p>{t.fieldsHint}</p>
    {visionAvailable && <><label>{t.recognitionMode}<select value={mode} disabled={busy} onChange={event => { setMode(event.currentTarget.value as 'local' | 'vision'); setGrid([]); setVisionResult(false); setVisionLocated(false); setStatus(''); }}><option value="local">{t.localMode}</option><option value="vision">{t.visionMode}</option></select></label>{mode === 'vision' && <p>{t.visionDisclosure}</p>}</>}
    <button data-jtbd-action="convert" data-tool-primary disabled={!file || !sourceUrl || busy} onClick={run}>{mode === 'vision' && visionAvailable ? t.convertVision : t.convert}</button>
    {busy && <><button onClick={() => stop(t.canceled)}>{t.cancel}</button><progress value={progress} max={100}/></>}
    <p role="status">{status}</p>
    <div className="work">
      {sourceUrl && <div className="source"><img ref={imageRef} src={sourceUrl} alt={t.sourceAlt}/>{selected && selected.w > 0 && selected.h > 0 && <i data-source-focus data-coordinate={selectedCoordinate} style={{ left: `${selected.x * 100}%`, top: `${selected.y * 100}%`, width: `${selected.w * 100}%`, height: `${selected.h * 100}%` }}/>}</div>}
      {grid.length > 0 && <div data-tool-output data-state="success">
        <select aria-label={t.exportFormat} value={format} onChange={event => setFormat(event.currentTarget.value as 'csv' | 'xlsx')}><option value="csv">CSV</option><option value="xlsx">XLSX</option></select>{' '}
        <button onClick={download}>{t.download} {format.toUpperCase()}</button>
        {visionResult && !visionLocated && <button disabled={busy} onClick={locateVision}>{t.locateVision}</button>}
        <div className="scroll"><table><caption>{t.reviewedGrid}</caption><tbody>{grid.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, columnIndex) => {
          const cellCoordinate = coordinate(rowIndex, columnIndex);
          return <td key={columnIndex} className="review-cell" data-cell={editing === cellCoordinate ? undefined : cellCoordinate} tabIndex={editing === cellCoordinate ? -1 : 0} aria-label={`${cellCoordinate}: ${cell.text}. ${t.cellEdit}`} onFocus={() => setFocusedCell([rowIndex, columnIndex])} onClick={() => setEditing(cellCoordinate)} onKeyDown={event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === 'F2')) { event.preventDefault(); setEditing(cellCoordinate); } }}>
            {editing === cellCoordinate ? <textarea autoFocus onBlur={() => setEditing(null)} className="grid-cell" rows={1} aria-label={cellCoordinate} data-cell={cellCoordinate} value={cell.text} onChange={event => { const text = event.currentTarget.value; setGrid(previous => previous.map((oldRow, ri) => ri === rowIndex ? oldRow.map((oldCell, ci) => ci === columnIndex ? { ...oldCell, text } : oldCell) : oldRow)); }}/> : cell.text}
          </td>;
        })}</tr>)}</tbody></table></div>
      </div>}
    </div>
  </section>;
}
