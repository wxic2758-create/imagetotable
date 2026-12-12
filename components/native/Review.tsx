'use client';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowRight, Check, ChevronRight, CircleCheck, Copy, Download, Sheet, Undo2 } from 'lucide-react';
import type { ReviewCell } from '../../lib/ocr-grid';
import type { UiStrings } from '../../lib/ui-strings';
import { report } from '../../lib/measurement';
import {
  coordinate,
  flag,
  exportGrid,
  formats,
  formatLabel,
  serialize,
  type Format,
  type Sample,
} from '../../lib/table-tools';
import Share from './Share';

type Position = [number, number];

function SourceDetail({
  image,
  cell,
  id,
  title,
  inline = false,
}: {
  image: HTMLImageElement | null;
  cell: ReviewCell;
  id: string;
  title: string;
  inline?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const target = canvas.current;
    if (!target || !image?.naturalWidth || !cell.w || !cell.h) return;
    const w = image.naturalWidth,
      h = image.naturalHeight;
    const sw = cell.w * w,
      sh = cell.h * h;
    const scale = Math.min(5, 510 / sw, 72 / sh);
    target.width = Math.max(1, Math.round(sw * scale) + 24);
    target.height = Math.max(1, Math.round(sh * scale) + 16);
    const context = target.getContext('2d');
    if (!context) return;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, target.width, target.height);
    context.drawImage(
      image,
      cell.x * w - 6 / scale,
      cell.y * h - 4 / scale,
      sw + 12 / scale,
      sh + 8 / scale,
      6,
      4,
      sw * scale + 12,
      sh * scale + 8,
    );
  }, [cell, image]);
  if (!image || !cell.w || !cell.h) return null;
  if (inline) return <canvas className="unreadCrop" ref={canvas} aria-label={title} title={title} />;
  return (
    <div className="detail">
      <span>
        {title} · <bdi>{id}</bdi>
      </span>
      <canvas ref={canvas} aria-label={title + ' ' + id} />
    </div>
  );
}

export default function Review({
  t,
  home,
  image,
  onExport,
  onNext,
  queued,
  grid,
  focus,
  setFocus,
  change,
  attemptId,
  sample,
  disabled,
  initialCount,
}: {
  image: HTMLImageElement | null;
  onExport: () => void;
  onNext: () => void;
  queued: boolean;
  t: UiStrings;
  home: string;
  grid: ReviewCell[][];
  focus: Position;
  setFocus: (pos: Position) => void;
  change: (pos: Position, text: string, weak?: boolean) => void;
  attemptId: string;
  sample?: Sample;
  disabled: boolean;
  initialCount: number;
}) {
  const [draft, setDraft] = useState<{ id: string; text: string }>();
  const [undo, setUndo] = useState<{ pos: Position; text: string; weak?: boolean }[]>([]);
  const [verified, setVerified] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [format, setFormat] = useState<Format>(() => {
    try {
      const saved = localStorage.getItem('itt-format') as Format;
      if (formats.includes(saved)) return saved;
    } catch {
      /* optional preference */
    }
    return 'xlsx';
  });
  const scroll = useRef<HTMLDivElement>(null);
  const current = coordinate(...focus);
  const checks: Position[] = [];
  grid.forEach((row, r) =>
    row.forEach((cell, c) => {
      if (flag(cell) && !verified.includes(coordinate(r, c))) checks.push([r, c]);
    }),
  );
  const index = checks.findIndex(([r, c]) => r === focus[0] && c === focus[1]);
  const status = !verified.includes(current) && flag(grid[focus[0]][focus[1]]);
  const values = () => grid.map((row) => row.map((cell) => cell.text));

  function jump(pos: Position) {
    if (!grid[pos[0]]?.[pos[1]]) return;
    setFocus(pos);
    requestAnimationFrame(() => {
      const target = scroll.current?.querySelector<HTMLElement>(`[data-cell="${coordinate(...pos)}"]`);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }

  function finish(pos: Position, value: string) {
    const old = grid[pos[0]][pos[1]].text;
    if (old !== value) {
      setUndo((prev) => [...prev.slice(-99), { pos, text: old, weak: grid[pos[0]][pos[1]].weak }]);
      change(pos, value);
      setVerified((previous) => previous.filter((id) => id !== coordinate(...pos)));
      setNotice('');
    }
    setDraft(undefined);
  }

  function undoLast() {
    const last = undo.at(-1);
    if (!last || disabled) return;
    change(last.pos, last.text, last.weak);
    setVerified((prev) => prev.filter((id) => id !== coordinate(...last.pos)));
    setUndo(undo.slice(0, -1));
    setNotice('');
    jump(last.pos);
  }

  function key(event: KeyboardEvent, r: number, c: number) {
    if (event.target !== event.currentTarget) return;
    const moves: Record<string, Position> = {
      ArrowUp: [r - 1, c],
      ArrowDown: [r + 1, c],
      ArrowLeft: [r, c - 1],
      ArrowRight: [r, c + 1],
    };
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
      event.preventDefault();
      undoLast();
    } else if (event.key === 'Enter' || event.key === 'F2') {
      event.preventDefault();
      setDraft({ id: coordinate(r, c), text: grid[r][c].text });
    } else if (Object.hasOwn(moves, event.key)) {
      event.preventDefault();
      jump(moves[event.key]);
    }
  }

  async function output(kind: 'copy' | 'file') {
    setSaving(true);
    setNotice('');
    try {
      if (kind === 'copy') await navigator.clipboard.writeText(serialize(values(), 'tsv'));
      else {
        await exportGrid(values(), format);
        try {
          localStorage.setItem('itt-format', format);
        } catch {
          /* storage unavailable */
        }
      }
      onExport();
      setNotice(kind === 'copy' ? t.copied : t.done);
      report('export', {
        format: kind === 'copy' ? 'tsv' : format,
        attempt_id: attemptId,
        mode: sample ? 'sample' : 'file',
      });
    } catch {
      setNotice(t.failed);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div data-tool-output data-state="success" className="review">
      <div className="paneTitle">
        <h2>
          <Sheet />
          {t.result}
        </h2>
        <button
          className="iconButton"
          title={t.undo}
          aria-label={t.undo}
          disabled={!undo.length || disabled}
          onClick={undoLast}
        >
          <Undo2 />
        </button>
      </div>
      <div className="scroll" ref={scroll} dir="ltr">
        <table aria-label={t.result}>
          <thead>
            <tr>
              <th aria-label="#" />
              {grid[0].map((_, c) => (
                <th key={c} scope="col">
                  {coordinate(-1, c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.map((row, r) => (
              <tr key={r}>
                <th scope="row">{r + 1}</th>
                {row.map((cell, c) => {
                  const id = coordinate(r, c);
                  const editing = draft?.id === id;
                  const badge = !verified.includes(id) && flag(cell);
                  return (
                    <td
                      key={c}
                      className={'review-cell' + (id === current ? ' selected' : '')}
                      data-cell={editing ? undefined : id}
                      data-check={badge || undefined}
                      data-verified={verified.includes(id) || undefined}
                      tabIndex={editing || disabled || id !== current ? -1 : 0}
                      dir="auto"
                      aria-label={`${id} ${cell.text} ${badge ? (cell.weak && !cell.text ? t.unread : t[badge]) : ''} ${t.edit}`}
                      onFocus={() => setFocus([r, c])}
                      onKeyDown={(e) => key(e, r, c)}
                      onClick={() => {
                        if (!disabled && !editing) {
                          setFocus([r, c]);
                          setDraft({ id, text: cell.text });
                        }
                      }}
                    >
                      {editing ? (
                        <textarea
                          autoFocus
                          className="grid-cell"
                          rows={Math.min(5, draft.text.split('\n').length)}
                          dir="auto"
                          aria-label={id}
                          data-cell={id}
                          value={draft.text}
                          onChange={(e) => setDraft({ id, text: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.nativeEvent.isComposing || e.shiftKey) return;
                            if (e.key === 'Escape' || e.key === 'Enter') {
                              e.preventDefault();
                              if (e.key === 'Enter') finish([r, c], draft.text);
                              else setDraft(undefined);
                              jump([r, c]);
                            }
                          }}
                          onBlur={(e) => finish([r, c], e.target.value)}
                        />
                      ) : cell.weak && !cell.text && badge && image ? (
                        <SourceDetail image={image} cell={cell} id={id} inline title={t.unread} />
                      ) : (
                        cell.text
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <SourceDetail image={image} cell={grid[focus[0]][focus[1]]} id={current} title={t.detail} />
      <div className="checkRow">
        <span>
          <bdi>{current}</bdi> ·{' '}
          {status
            ? status === 'blank' && grid[focus[0]][focus[1]].weak
              ? t.unread
              : t[status]
            : verified.length && !checks.length
              ? t.matched
              : t.check}
        </span>
        <div className="actions">
          {status && (
            <button
              className="confirm"
              onClick={() => {
                setVerified((prev) => [...prev, current]);
                if (checks.length > 1) jump(checks[(index + 1) % checks.length]);
              }}
            >
              <Check />
              {t.confirm}
            </button>
          )}
          {!!checks.length && (
            <button className="next" onClick={() => jump(checks[(index + 1) % checks.length])}>
              {t.next} ({checks.length.toLocaleString(document.documentElement.lang)})<ChevronRight />
            </button>
          )}
        </div>
      </div>
      <div className="actions exports">
        <button className="button" disabled={saving || disabled} onClick={() => void output('copy')}>
          {notice === t.copied ? <Check /> : <Copy />}
          {t.copy}
        </button>
        <select aria-label={t.format} value={format} onChange={(e) => setFormat(e.target.value as Format)}>
          {formats.map((f) => (
            <option key={f} value={f}>
              {formatLabel[f]}
            </option>
          ))}
        </select>
        <button className="button primary" disabled={saving || disabled} onClick={() => void output('file')}>
          <Download />
          {t.download}
        </button>
      </div>
      <div role="status" className={notice === t.failed ? 'error' : ''}>
        {notice &&
          (notice === t.failed ? (
            notice
          ) : (
            <>
              <div className="win">
                <CircleCheck />
                <div>
                  <strong>{notice}</strong>
                  <p>
                    {t.count} · {initialCount.toLocaleString(document.documentElement.lang)}
                  </p>
                </div>
                <Share home={home} count={initialCount} t={t} sample={sample} />
              </div>
              <button className="continue" disabled={disabled} onClick={onNext}>
                {queued ? t.saved : sample ? t.tryFile : 'Convert another file'}
                <ArrowRight />
              </button>
            </>
          ))}
      </div>
    </div>
  );
}
