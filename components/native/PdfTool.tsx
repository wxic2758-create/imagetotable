'use client';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileText,
  ImagePlus,
  LockKeyhole,
  Plus,
  RotateCw,
  Trash2,
  UserRoundCheck,
  Stamp,
  Upload,
  X,
} from 'lucide-react';
import { createPdf, layout, readSheet, type Sheet, type Options } from '../../lib/image-pdf';
import { report } from '../../lib/measurement';

const defaults: Options = { size: 'fit', orientation: 'auto', margin: 0, compact: false };
function MiniPage({ sheet, options }: { sheet: Sheet; options: Options }) {
  const { width, height, imageWidth, imageHeight } = layout(sheet, options);
  const turned = sheet.rotation % 180 !== 0;
  return (
    <div className="pdfCanvas">
      <div
        className="pdfPaper"
        style={{
          width: 'min(100%, calc(var(--paper,148px) * ' + width / height + '))',
          aspectRatio: width / height,
        }}
      >
        <img
          draggable={false}
          src={sheet.preview}
          alt={sheet.file.name}
          style={{
            width: (100 * (turned ? imageHeight : imageWidth)) / width + '%',
            height: (100 * (turned ? imageWidth : imageHeight)) / height + '%',
            transform: 'translate(-50%,-50%) rotate(' + sheet.rotation + 'deg)',
          }}
        />
      </div>
    </div>
  );
}

export default function PdfTool({ title, intro }: { title: string; intro: string }) {
  const [pages, setPages] = useState<Sheet[]>([]);
  const [options, setOptions] = useState(defaults);
  const [drag, setDrag] = useState(false);
  const [moving, setMoving] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [ready, setReady] = useState('');
  const [shortcut, setShortcut] = useState('Ctrl');
  const picker = useRef<HTMLInputElement>(null);
  const serial = useRef(0);
  const operation = useRef<AbortController | null>(null);
  const busy = !!status;
  const active = !!pages.length;

  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut('⌘');
    function paste(e: ClipboardEvent) {
      if (document.querySelector('dialog[open]')) return;
      const images = Array.from(e.clipboardData?.files ?? []).filter((file) =>
        file.type.startsWith('image/'),
      );
      if (images.length) {
        e.preventDefault();
        void add(images);
      }
    }
    window.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('paste', paste);
      operation.current?.abort();
    };
  }, []);
  useEffect(
    () => () => {
      if (ready) URL.revokeObjectURL(ready);
    },
    [ready],
  );

  function invalidate() {
    setReady('');
    setError('');
  }
  function change(next: Sheet[]) {
    invalidate();
    setPages(next);
  }
  function configure(update: Partial<Options>) {
    invalidate();
    setOptions({ ...options, ...update });
  }
  async function add(files: File[]) {
    if (!files.length || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    const batch: Sheet[] = [];
    let skipped = 0;
    try {
      for (const [i, file] of files.entries()) {
        if (controller.signal.aborted) return;
        setStatus('Opening image ' + (i + 1) + ' of ' + files.length + '…');
        try {
          batch.push(await readSheet(file, ++serial.current));
        } catch {
          skipped++;
        }
      }
      if (controller.signal.aborted) return;
      if (batch.length) {
        setReady('');
        setPages((old) => [...old, ...batch]);
      }
      setError(
        skipped
          ? 'Could not open ' +
              skipped +
              ' ' +
              (skipped === 1 ? 'file' : 'files') +
              '. Choose valid JPG, PNG or WebP images.'
          : '',
      );
    } finally {
      operation.current = null;
      setStatus('');
    }
  }
  function move(index: number, to: number) {
    if (busy || index === to || index < 0 || to < 0 || to >= pages.length) return;
    const ordered = pages.slice();
    ordered.splice(to, 0, ...ordered.splice(index, 1));
    change(ordered);
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>('[data-page="' + (to + 1) + '"]')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
    );
  }
  function save(url: string) {
    const link = document.createElement('a');
    link.href = url;
    link.download = 'images.pdf';
    document.body.appendChild(link);
    link.click();
    link.remove();
    report('export', { tool: 'image-to-pdf', format: 'pdf' });
  }
  async function download() {
    if (operation.current || !pages.length) return;
    if (ready) {
      save(ready);
      return;
    }
    const controller = new AbortController();
    operation.current = controller;
    setError('');
    setStatus('Preparing PDF…');
    const started = performance.now();
    report('task_start', { tool: 'image-to-pdf' });
    try {
      const result = await createPdf(
        pages,
        options,
        (n) => setStatus('Creating page ' + n + ' of ' + pages.length + '…'),
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(result);
      setReady(url);
      report('task_complete', { tool: 'image-to-pdf' });
      report('tool_job', {
        tool: 'image-to-pdf',
        status: 'success',
        duration_ms: Math.round(performance.now() - started),
      });
      save(url);
    } catch {
      if (!controller.signal.aborted) {
        setError('Could not create the PDF. Try Smaller file or use fewer images.');
        report('task_error', { tool: 'image-to-pdf', reason: 'conversion_failed' });
      }
    } finally {
      operation.current = null;
      setStatus('');
    }
  }
  return (
    <section
      id="converter"
      className={'pdfTool' + (active ? ' active' : '')}
      data-tool-id="image-to-pdf"
      data-capability="image-to-pdf"
      data-operation="convert"
      onDragOver={(e) => {
        e.preventDefault();
        if (!busy && e.dataTransfer.types.includes('Files')) setDrag(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        if (e.dataTransfer.files.length) void add(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="intro">
        <h1>
          {title.slice(0, -3)}
          <span>
            PDF
            <svg viewBox="0 0 130 12" aria-hidden="true">
              <path fill="currentColor" d="M1 9Q61 -4 129 6L128 9Q68 4 2 12Z" />
            </svg>
          </span>
        </h1>
        {!active && <p>{intro}</p>}
      </div>
      <input
        type="file"
        hidden
        multiple
        ref={picker}
        disabled={busy}
        data-tool-input="images"
        accept="image/jpeg,image/png,image/webp"
        aria-label="Select images"
        onChange={(e) => {
          void add(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      <div className={'toolCard' + (drag ? ' drag' : '')}>
        {!active ? (
          <div className="drop" onClick={() => !busy && picker.current?.click()}>
            <div className="pdfMark" aria-hidden="true">
              <span>
                <ImagePlus />
              </span>
              <span>
                <FileText />
                <b>PDF</b>
              </span>
            </div>
            <h2>Drop images here</h2>
            <div className="paste">
              JPG, PNG or WebP{' '}
              <span className="pdfKeys">
                · Paste with
                <kbd>{shortcut}</kbd>
                <kbd>V</kbd>
              </span>
            </div>
            <button
              className="button primary upload"
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation();
                picker.current?.click();
              }}
            >
              <Upload />
              Choose images
            </button>
          </div>
        ) : (
          <>
            <div className="pdfBar">
              <h2>
                {pages.length} {pages.length === 1 ? 'page' : 'pages'}
              </h2>
              <button className="button" disabled={busy} onClick={() => picker.current?.click()}>
                <Plus />
                Add images
              </button>
              <button
                className="iconButton"
                disabled={busy}
                aria-label="Clear all"
                title="Clear all"
                onClick={() => {
                  change([]);
                  setOptions(defaults);
                }}
              >
                <X />
              </button>
            </div>
            <div className="pdfWork">
              <ol className="pdfPages" aria-label="Page order">
                {pages.map((page, i) => (
                  <li
                    key={page.id}
                    draggable={!busy}
                    data-page={i + 1}
                    className={moving === i ? 'moving' : ''}
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', String(i + 1));
                      setMoving(i);
                    }}
                    onDragEnd={() => setMoving(null)}
                    onDrop={(e) => {
                      if (moving !== null) {
                        e.preventDefault();
                        move(moving, i);
                        setMoving(null);
                      }
                    }}
                  >
                    <MiniPage sheet={page} options={options} />
                    <div className="pdfName">
                      <b>{i + 1}</b>
                      <bdi title={page.file.name}>{page.file.name}</bdi>
                    </div>
                    <div className="pdfControls">
                      <button
                        className="iconButton"
                        aria-label={'Move page ' + (i + 1) + ' earlier'}
                        title="Move earlier"
                        disabled={busy || i === 0}
                        onClick={() => move(i, i - 1)}
                      >
                        <ArrowLeft />
                      </button>
                      <button
                        className="iconButton"
                        aria-label={'Move page ' + (i + 1) + ' later'}
                        title="Move later"
                        disabled={busy || i === pages.length - 1}
                        onClick={() => move(i, i + 1)}
                      >
                        <ArrowRight />
                      </button>
                      <button
                        className="iconButton"
                        aria-label={'Rotate page ' + (i + 1)}
                        title="Rotate clockwise"
                        disabled={busy}
                        onClick={() =>
                          change(
                            pages.map((p) => (p === page ? { ...p, rotation: (p.rotation + 90) % 360 } : p)),
                          )
                        }
                      >
                        <RotateCw />
                      </button>
                      <button
                        className="iconButton"
                        aria-label={'Remove page ' + (i + 1)}
                        title="Remove"
                        disabled={busy}
                        onClick={() => change(pages.filter((p) => p !== page))}
                      >
                        <Trash2 />
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="pdfOptions">
                <label>
                  Page size
                  <select
                    disabled={busy}
                    value={options.size}
                    onChange={(e) => configure({ size: e.target.value as Options['size'] })}
                  >
                    <option value="fit">Fit to image</option>
                    <option value="a4">A4</option>
                    <option value="letter">US Letter</option>
                  </select>
                </label>
                {options.size !== 'fit' && (
                  <label>
                    Orientation
                    <select
                      disabled={busy}
                      value={options.orientation}
                      onChange={(e) => configure({ orientation: e.target.value as Options['orientation'] })}
                    >
                      <option value="auto">Auto</option>
                      <option value="portrait">Portrait</option>
                      <option value="landscape">Landscape</option>
                    </select>
                  </label>
                )}
                <label>
                  Margin
                  <select
                    disabled={busy}
                    value={options.margin}
                    onChange={(e) => configure({ margin: Number(e.target.value) })}
                  >
                    <option value={0}>None</option>
                    <option value={5}>Small · 5 mm</option>
                    <option value={12}>Large · 12 mm</option>
                  </select>
                </label>
                <label>
                  Quality
                  <select
                    disabled={busy}
                    value={options.compact ? 'small' : 'high'}
                    onChange={(e) => configure({ compact: e.target.value === 'small' })}
                  >
                    <option value="high">High quality</option>
                    <option value="small">Smaller file</option>
                  </select>
                </label>
                <button
                  data-tool-primary
                  className="button primary"
                  disabled={busy}
                  onClick={() => void download()}
                >
                  <Download />
                  {ready ? 'Download again' : 'Download PDF'}
                </button>
                {ready && (
                  <div data-tool-output="pdf" role="status" className="pdfDone">
                    <CheckCircle2 />
                    PDF ready{' '}
                    <a target="_blank" rel="noopener" href={ready}>
                      Open PDF
                    </a>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
        {busy && (
          <div className="progress">
            <span role="status">{status}</span>
            <button className="button" onClick={() => operation.current?.abort()}>
              Cancel
            </button>
          </div>
        )}
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <div className="trust">
          <span>
            <LockKeyhole />
            On your device
          </span>
          <span>
            <Stamp />
            No watermark
          </span>
          <span>
            <UserRoundCheck />
            No sign-up
          </span>
        </div>
      </div>
    </section>
  );
}
