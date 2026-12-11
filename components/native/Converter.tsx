'use client';

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { Worker, Word } from 'tesseract.js';
import { report } from '../../lib/measurement';
import { buildReviewGrid, detectTableColumns, type ReviewCell } from '../../lib/ocr-grid';
import { extractRequestedFields, parseRequestedFields } from '../../lib/ocr-fields';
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
  const imageRef = useRef<HTMLImageElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const selectionToken = useRef(0);
  const runToken = useRef(0);
  const attemptRef = useRef('');
  const startsRef = useRef(0);

  useEffect(() => () => {
    selectionToken.current += 1;
    runToken.current += 1;
    void workerRef.current?.terminate().catch(() => {});
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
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
    setBusy(false);
    setStatus(message);
  }

  function releaseSource() {
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = null;
    setSourceUrl('');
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
    setSourceUrl('');
    setStatus(t.loadingPdf);
    try {
      const { renderPdfPage } = await import('../../lib/pdf-preview');
      const result = await renderPdfPage(file, next);
      if (selection !== selectionToken.current) return;
      setPageNumber(result.pageNumber);
      setPageCount(result.pageCount);
      setSourceUrl(result.imageUrl);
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

  async function run() {
    if (!file || !imageRef.current || !sourceUrl || busy) return;
    const id = ++runToken.current;
    const attemptId = attemptRef.current ||= crypto.randomUUID();
    const started = performance.now();
    report('task_start', { attempt_id: attemptId, retry: startsRef.current++ > 0 });
    setGrid([]);
    setBusy(true);
    setProgress(2);
    setStatus(t.loadingOcr);
    let worker: Worker | undefined;
    try {
      const { createWorker, PSM } = await import('tesseract.js');
      const base = `${location.origin}/runtime/ocr/`;
      worker = await createWorker('eng', 1, {
        workerPath: `${base}worker.min.js`,
        langPath: base,
        corePath: `${base}tesseract-core-lstm.wasm.js`,
        logger: message => {
          if (id === runToken.current && message.status === 'recognizing text') {
            setStatus(t.readingText);
            setProgress(20 + Math.round(message.progress * 75));
          }
        },
      });
      if (id !== runToken.current) return;
      workerRef.current = worker;
      await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
      const image = imageRef.current;
      await image.decode();
      const scale = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error(t.errorImage);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const { data } = await worker.recognize(canvas, {}, { blocks: true });
      if (id !== runToken.current) return;
      setStatus(t.buildingGrid);
      const words: Word[] = (data.blocks || []).flatMap(block =>
        block.paragraphs.flatMap(paragraph => paragraph.lines.flatMap(line => line.words))
      ).filter(word => word.text.trim());
      if (!words.length) throw new Error(t.errorNoText);
      const fields = parseRequestedFields(fieldsInput);
      const columns = fields.length ? null : detectTableColumns(
        context.getImageData(0, 0, canvas.width, canvas.height).data,
        canvas.width, canvas.height
      );
      const result = fields.length
        ? extractRequestedFields(words, fields, canvas.width, canvas.height)
        : buildReviewGrid(words, canvas.width, canvas.height, columns);
      if (!result.length) throw new Error(t.errorNoText);
      setGrid(result);
      setFocusedCell(fields.length ? [1, 0] : [0, 0]);
      setStatus(fields.length ? t.reviewFields : t.reviewGrid);
      setProgress(100);
      report('task_complete', { attempt_id: attemptId });
      report('tool_job', { tool: 'review-grid', status: 'success', duration_ms: Math.round(performance.now() - started) });
    } catch (error) {
      if (id === runToken.current) {
        report('task_error', { attempt_id: attemptId, reason: 'recognition_failed' });
        report('tool_job', { tool: 'review-grid', status: 'error', duration_ms: Math.round(performance.now() - started) });
        setStatus(error instanceof Error ? error.message : t.errorOcr);
      }
    } finally {
      if (worker && (!workerRef.current || workerRef.current === worker)) await worker.terminate().catch(() => {});
      if (id === runToken.current) { workerRef.current = null; setBusy(false); }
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
    <button data-jtbd-action="convert" data-tool-primary disabled={!file || !sourceUrl || busy} onClick={run}>{t.convert}</button>
    {busy && <><button onClick={() => stop(t.canceled)}>{t.cancel}</button><progress value={progress} max={100}/></>}
    <p role="status">{status}</p>
    <div className="work">
      {sourceUrl && <div className="source"><img ref={imageRef} src={sourceUrl} alt={t.sourceAlt}/>{selected && selected.w > 0 && selected.h > 0 && <i data-source-focus data-coordinate={selectedCoordinate} style={{ left: `${selected.x * 100}%`, top: `${selected.y * 100}%`, width: `${selected.w * 100}%`, height: `${selected.h * 100}%` }}/>}</div>}
      {grid.length > 0 && <div data-tool-output data-state="success">
        <select aria-label={t.exportFormat} value={format} onChange={event => setFormat(event.currentTarget.value as 'csv' | 'xlsx')}><option value="csv">CSV</option><option value="xlsx">XLSX</option></select>{' '}
        <button onClick={download}>{t.download} {format.toUpperCase()}</button>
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
