'use client';

import { useRef, useState } from 'react';
import { Check, Copy, Download, Share2, X } from 'lucide-react';
import type { UiStrings } from '../../lib/ui-strings';
import { report } from '../../lib/measurement';
import { samples, type Sample } from '../../lib/table-tools';

export default function Share({
  t,
  home,
  count,
  sample = 'inventory',
  pdf = false,
}: {
  t: UiStrings;
  home: string;
  count?: number;
  sample?: Sample;
  pdf?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [link, setLink] = useState('');
  const [notice, setNotice] = useState('');
  const [native, setNative] = useState(false);

  function open() {
    // Start from a known public route. Never inherit query strings or document data.
    const url = new URL(pdf ? '/image-to-pdf/' : home, location.origin);
    url.searchParams.set('utm_source', pdf ? 'shared_tool' : 'shared_sample');
    if (!pdf) url.hash = 'sample-' + (samples.includes(sample) ? sample : 'inventory');
    setLink(url.href);
    setNative(!!navigator.share);
    setNotice('');
    dialog.current?.showModal();
  }

  async function send(mode: 'copy' | 'native' | 'card') {
    setNotice('');
    try {
      if (mode === 'native') {
        await navigator.share({
          title: 'Imagetotable',
          text:
            count === undefined
              ? pdf
                ? 'Combine images into a PDF in your browser.'
                : t.intro
              : 'I extracted ' + count + ' cells without retyping the table. Try this public sample.',
          url: link,
        });
      } else if (mode === 'copy') {
        await navigator.clipboard.writeText(link);
        setNotice(t.copied);
      } else if (count !== undefined) {
        const canvas = document.createElement('canvas');
        canvas.width = 1200;
        canvas.height = 630;
        const ctx = canvas.getContext('2d')!;
        const paint = ctx.createLinearGradient(0, 0, 1100, 630);
        paint.addColorStop(0, '#143ddd');
        paint.addColorStop(1, '#538fff');
        ctx.fillStyle = paint;
        ctx.fillRect(0, 0, 1200, 630);
        const img = new Image();
        img.src = '/brand/folder.svg';
        await img.decode();
        ctx.drawImage(img, 618, 45, 580, 340);
        const { default: qrCode } = await import('qrcode-generator');
        const qr = qrCode(0, 'M');
        qr.addData(link);
        qr.make();
        const cells = qr.getModuleCount();
        const unit = Math.floor(205 / (cells + 8));
        const origin = Math.floor(908 - (unit * cells) / 2);
        ctx.fillStyle = '#fff';
        ctx.fillRect(origin - unit * 4, 375 - unit * 4, unit * (cells + 8), unit * (cells + 8));
        ctx.fillStyle = '#10214a';
        for (let y = 0; y < cells; y++)
          for (let x = 0; x < cells; x++) {
            if (qr.isDark(y, x)) ctx.fillRect(origin + x * unit, 375 + y * unit, unit, unit);
          }
        ctx.fillStyle = 'white';
        ctx.textAlign = 'center';
        function line(value: string, y: number, size: number) {
          ctx.font = `bold ${size}px "Inter Variable", sans-serif`;
          ctx.fillText(value, 350, y, 600);
        }
        line('I skipped the retyping.', 145, 46);
        line(count.toLocaleString(document.documentElement.lang), 350, 180);
        line('cells extracted', 425, 42);
        line(new URL(link).hostname, 555, 36);
        const a = document.createElement('a');
        a.href = canvas.toDataURL();
        a.download = 'imagetotable.png';
        a.click();
      }
      report('share', { mode, tool: count === undefined ? 'converter' : 'result' });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setNotice(t.failed);
      dialog.current?.querySelector('input')?.select();
    }
  }

  return (
    <>
      <button className="button shareButton" onClick={open} aria-label={t.share}>
        <Share2 />
        <span>{t.share}</span>
      </button>
      <dialog
        ref={dialog}
        className="shareDialog"
        aria-label={t.share}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div>
          <button className="iconButton dismiss" aria-label={t.close} onClick={() => dialog.current?.close()}>
            <X />
          </button>
          <img src="/brand/folder.svg" width="150" height="88" alt="" />
          <h2>{pdf ? 'Share Image to PDF' : t.invite}</h2>
          {count !== undefined && (
            <div className="score">
              <strong>{count.toLocaleString(documentLocale(home))}</strong> {t.count}
            </div>
          )}
          <p>
            {pdf ? 'This link opens an empty converter. Your images and PDF stay on your device.' : t.private}
          </p>
          {!pdf && (
            <div className="sharePreview">
              <img alt="" src={sample === 'sales' ? '/brand/folder.svg' : '/samples/' + sample + '.png'} />
              <div>
                <strong>{t[sample]}</strong>
                <small>Anyone with the link can try this sample.</small>
              </div>
            </div>
          )}
          <input aria-label={t.link} readOnly value={link} onFocus={(e) => e.target.select()} dir="ltr" />
          <div className="actions">
            <button className="button primary" onClick={() => void send('copy')}>
              {notice === t.copied ? <Check /> : <Copy />}
              {notice === t.copied ? t.copied : t.link}
            </button>
            {native && (
              <button className="button" onClick={() => void send('native')}>
                <Share2 />
                {t.share}
              </button>
            )}
            {count !== undefined && (
              <button className="button" onClick={() => void send('card')}>
                <Download />
                {t.card}
              </button>
            )}
          </div>
          <div role="status">{notice === t.failed ? notice : ''}</div>
        </div>
      </dialog>
    </>
  );
}
function documentLocale(home: string) {
  return home.split('/')[1] || 'en';
}
