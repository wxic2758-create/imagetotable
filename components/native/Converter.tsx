'use client';

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import type { Worker, Word } from 'tesseract.js';
import { report } from '../../lib/measurement';
import { buildReviewGrid, detectTableColumns, type ReviewCell } from '../../lib/ocr-grid';
import { formatMessage, uiStringsFor } from '../../lib/ui-strings';

const acceptedTypes = new Set(['image/png', 'image/jpeg']);

function coordinate(row: number, column: number) {
  let value = column + 1;
  let letters = '';
  while (value > 0) {
    value -= 1;
    letters = String.fromCharCode(65 + value % 26) + letters;
    value = Math.floor(value / 26);
  }
  return `${letters}${row + 1}`;
}

export default function Converter({ language = 'en' }: { language?: string }) {
  const t = uiStringsFor(language);
  const [file, setFile] = useState<File>();
  const [sourceUrl, setSourceUrl] = useState('');
  const [grid, setGrid] = useState<ReviewCell[][]>([]);
  const [focusedCell, setFocusedCell] = useState<[number, number]>([0, 0]);
  const [editing, setEditing] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [format, setFormat] = useState<'csv' | 'xlsx'>('csv');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const tokenRef = useRef(0);
  const attemptRef = useRef('');
  const startsRef = useRef(0);

  useEffect(() => {
    if (!file) { setSourceUrl(''); return; }
    const url = URL.createObjectURL(file);
    setSourceUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => () => {
    tokenRef.current += 1;
    void workerRef.current?.terminate().catch(() => {});
  }, []);

  function stop(message = '') {
    tokenRef.current += 1;
    const current = workerRef.current;
    workerRef.current = null;
    void current?.terminate().catch(() => {});
    setBusy(false);
    setStatus(message);
  }

  function choose(next?: File) {
    stop();
    setGrid([]);
    setSourceUrl('');
    setEditing(null);
    setFocusedCell([0, 0]);
    setProgress(0);
    setDragging(false);
    attemptRef.current = '';
    startsRef.current = 0;
    if (inputRef.current) inputRef.current.value = '';
    if (!next) { setFile(undefined); return; }
    if (!acceptedTypes.has(next.type)) { setFile(undefined); setStatus(t.errorFormat); return; }
    setFile(next);
  }

  function onInput(event: ChangeEvent<HTMLInputElement>) {
    choose(event.currentTarget.files?.[0]);
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    choose(event.dataTransfer.files?.[0]);
  }

  async function useSample() {
    try {
      const response = await fetch('/images/sample-table.png');
      if (!response.ok) throw new Error('sample unavailable');
      choose(new File([await response.blob()], t.sampleFileName, { type: 'image/png' }));
    } catch { setStatus(t.errorImage); }
  }

  async function run() {
    if (!file || busy) return;
    const id = ++tokenRef.current;
    const attemptId = attemptRef.current ||= crypto.randomUUID();
    const started = performance.now();
    report('task_start', { attempt_id: attemptId, retry: startsRef.current++ > 0 });
    setGrid([]);
    setBusy(true);
    setProgress(2);
    setStatus(t.progressLoading);
    let worker: Worker | undefined;
    try {
      const bitmap = await createImageBitmap(file);
      if (id !== tokenRef.current) { bitmap.close(); return; }
      const longestSide = Math.max(bitmap.width, bitmap.height);
      const scale = Math.min(2400 / longestSide, Math.max(1, Math.min(3, 1000 / longestSide)));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('canvas unavailable');
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const columns = detectTableColumns(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);

      const { createWorker, PSM } = await import('tesseract.js');
      const base = `${location.origin}/runtime/ocr/`;
      worker = await createWorker('eng', 1, {
        workerPath: `${base}worker.min.js`,
        langPath: base,
        corePath: `${base}tesseract-core-lstm.wasm.js`,
        logger: message => {
          if (id === tokenRef.current && message.status === 'recognizing text') {
            setStatus(t.progressReading);
            setProgress(20 + Math.round(message.progress * 75));
          }
        },
      });
      if (id !== tokenRef.current) return;
      workerRef.current = worker;
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
      const { data } = await worker.recognize(canvas, {}, { blocks: true });
      if (id !== tokenRef.current) return;
      setStatus(t.progressGrid);
      const words: Word[] = (data.blocks || []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines.flatMap(line => line.words)));
      const result = buildReviewGrid(words, canvas.width, canvas.height, columns);
      if (!result.length) {
        setStatus(t.errorNoText);
        report('task_error', { attempt_id: attemptId, reason: 'no_printed_text' });
        report('tool_job', { tool: 'review-grid', status: 'error', duration_ms: Math.round(performance.now() - started) });
        return;
      }
      setGrid(result);
      setFocusedCell([0, 0]);
      setProgress(100);
      setStatus(t.resultReady);
      report('task_complete', { attempt_id: attemptId });
      report('tool_job', { tool: 'review-grid', status: 'success', duration_ms: Math.round(performance.now() - started) });
    } catch (error) {
      if (id === tokenRef.current) {
        setStatus(error instanceof DOMException && error.name === 'InvalidStateError' ? t.errorImage : t.errorRead);
        report('task_error', { attempt_id: attemptId, reason: 'recognition_failed' });
        report('tool_job', { tool: 'review-grid', status: 'error', duration_ms: Math.round(performance.now() - started) });
      }
    } finally {
      if (worker) await worker.terminate().catch(() => {});
      if (id === tokenRef.current) { workerRef.current = null; setBusy(false); }
    }
  }

  async function download() {
    const xlsx = await import('xlsx');
    const values = grid.map(row => row.map(cell => cell.text));
    const sheet = xlsx.utils.aoa_to_sheet(values);
    const book = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(book, sheet, t.exportSheetName);
    xlsx.writeFile(book, `${t.exportFileStem}.${format}`, { bookType: format });
    report('export', { format, attempt_id: attemptRef.current });
  }

  const selected = grid[focusedCell[0]]?.[focusedCell[1]];
  const selectedCoordinate = coordinate(focusedCell[0], focusedCell[1]);
  return <section className="converter-section" id="converter" data-tool-id="review-grid" data-capability="review-grid" data-operation="tool-spec">
    <div className="converter-heading"><div><p className="eyebrow">{t.converterEyebrow}</p><h2>{t.converterTitle}</h2><p>{t.converterIntro}</p></div><div className="converter-step-label"><span>01</span> / 03</div></div>
    <div className="converter-panel">
      {!file ? <div className={`upload-zone${dragging ? ' is-dragging' : ''}`} onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={event => { event.preventDefault(); setDragging(false); }} onDrop={onDrop}>
        <span className="upload-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none"><rect x="8" y="7" width="32" height="34" rx="6" stroke="currentColor" strokeWidth="2"/><path d="M16 30l6-6 5 5 4-4 5 5M18 17h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
        <h3>{t.uploadTitle}</h3><p>{t.uploadHint}</p>
        <label className="button button-primary upload-button"><input ref={inputRef} data-tool-input="source" name="source" type="file" accept="image/png,image/jpeg" onChange={onInput} />{t.uploadButton}<span aria-hidden="true">→</span></label>
        <button type="button" className="sample-link" onClick={useSample}>{t.uploadSample}</button>
      </div> : <div className="selected-file"><div className="file-meta"><span className="file-icon" aria-hidden="true">▧</span><div><strong>{file.name}</strong><span>{t.uploadReady} · {new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(file.size / 1024)} KB</span></div></div><div className="file-actions"><label className="text-action"><input ref={inputRef} data-tool-input="source" name="source" type="file" accept="image/png,image/jpeg" onChange={onInput} />{t.uploadReplace}</label><button type="button" className="text-action" onClick={() => choose()}>{t.uploadRemove}</button></div></div>}
      {file && <div className="conversion-actions"><button type="button" className="button button-primary" data-jtbd-action="convert" data-tool-primary onClick={run} disabled={busy}>{t.convertButton}<span aria-hidden="true">→</span></button>{busy && <button type="button" className="button button-secondary" onClick={() => stop(t.progressCanceled)}>{t.cancelButton}</button>}</div>}
      {busy && <div className="progress-block"><div><strong>{t.progressTitle}</strong><span>{progress}%</span></div><progress value={progress} max={100} /></div>}
      {status && <p className={`tool-status${grid.length ? ' is-success' : ''}`} role="status" aria-live="polite">{status}</p>}
    </div>
    {sourceUrl && <div className={`review-workspace${grid.length ? ' has-result' : ''}`}>
      <div className="source-panel"><div className="workspace-header"><h3>{t.sourceTitle}</h3><span>{file?.name}</span></div><div className="source-image"><img src={sourceUrl} alt={t.uploadPreview} />{selected && <i data-source-focus data-coordinate={selectedCoordinate} style={{ left: `${selected.x * 100}%`, top: `${selected.y * 100}%`, width: `${selected.w * 100}%`, height: `${selected.h * 100}%` }} />}</div></div>
      {grid.length > 0 && <div className="result-panel" data-tool-output data-state="success"><div className="workspace-header"><div><h3>{t.resultTitle}</h3><p>{t.resultHint}</p></div></div><div className="table-scroll review-scroll"><table className="review-table"><caption>{t.gridCaption}</caption><tbody>{grid.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, columnIndex) => {
        const cellCoordinate = coordinate(rowIndex, columnIndex);
        return <td key={columnIndex} className={`review-cell${selectedCoordinate === cellCoordinate ? ' is-selected' : ''}`} data-cell={editing === cellCoordinate ? undefined : cellCoordinate} tabIndex={editing === cellCoordinate ? -1 : 0} aria-label={formatMessage(t.cellEditHint, { coordinate: cellCoordinate, text: cell.text })} onFocus={() => setFocusedCell([rowIndex, columnIndex])} onClick={() => setEditing(cellCoordinate)} onKeyDown={event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === 'F2')) { event.preventDefault(); setEditing(cellCoordinate); } }}>{editing === cellCoordinate ? <textarea autoFocus className="grid-cell" rows={1} data-cell={cellCoordinate} aria-label={cellCoordinate} value={cell.text} onBlur={() => setEditing(null)} onChange={event => { const text = event.currentTarget.value; setGrid(previous => previous.map((previousRow, ri) => ri === rowIndex ? previousRow.map((previousCell, ci) => ci === columnIndex ? { ...previousCell, text } : previousCell) : previousRow)); }} /> : cell.text}</td>;
      })}</tr>)}</tbody></table></div><div className="export-bar"><label>{t.exportFormat}<select aria-label={t.exportFormat} value={format} onChange={event => setFormat(event.target.value as 'csv' | 'xlsx')}><option value="csv">CSV</option><option value="xlsx">XLSX</option></select></label><button type="button" className="button button-primary" onClick={download}>{formatMessage(t.downloadButton, { format: format.toUpperCase() })}<span aria-hidden="true">↓</span></button></div></div>}
    </div>}
  </section>;
}
