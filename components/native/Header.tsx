'use client';

import { ChevronDown, Globe2, Menu, X, Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { LocaleSwitchLink } from '../../lib/site-config';
import type { UiStrings } from '../../lib/ui-strings';
import Share from './Share';

export function Brand({ home }: { home: string }) {
  return (
    <a className="brand" href={home} dir="ltr">
      <img src="/brand/logo.svg" width="36" height="36" alt="" />
      Imagetotable
    </a>
  );
}

export default function Header({
  t,
  home,
  languages,
  isHome,
  isPdf,
}: {
  t: UiStrings;
  home: string;
  languages: LocaleSwitchLink[];
  isHome: boolean;
  isPdf: boolean;
}) {
  const [panel, setPanel] = useState('');
  const root = useRef<HTMLElement>(null);
  const toggle = (name: string) => setPanel((old) => (old === name ? '' : name));
  useEffect(() => {
    if (!panel) return;
    function outside(e: Event) {
      if (!root.current?.contains(e.target as Node)) setPanel('');
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        root.current?.querySelector<HTMLButtonElement>('[aria-expanded=true]')?.focus();
        setPanel('');
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [panel]);
  const current = languages.find((l) => l.current);
  return (
    <header
      className="mast"
      ref={root}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('a,.shareButton')) setPanel('');
      }}
    >
      <div className="navBar">
        <Brand home={home} />
        <nav className={'links ' + (panel === 'menu' ? 'opened' : '')}>
          <a href={home + '#converter'} aria-current={isHome ? 'page' : undefined}>
            {t.converter}
          </a>
          <a href="/image-to-pdf/" aria-current={isPdf ? 'page' : undefined}>
            Image to PDF
          </a>
          <a href={isPdf ? '#how' : home + '#how'}>{t.how}</a>
          <a href="/table-ocr-languages/">{t.languages}</a>
          <a href={isPdf ? '#faq' : home + '#faq'}>{t.faq}</a>
          <a href="/pricing/">{t.pricing}</a>
        </nav>
        <div className="navActions">
          {languages.length > 1 && (
            <button
              aria-label={t.language}
              className="localeButton"
              aria-expanded={panel === 'lang'}
              onClick={() => toggle('lang')}
            >
              <Globe2 />
              <span>{current?.label || 'English'}</span>
              <ChevronDown />
            </button>
          )}
          {panel === 'lang' && (
            <div className="languagePanel">
              {languages.map((item) => (
                <a
                  key={item.code}
                  href={item.href}
                  lang={item.code}
                  dir="auto"
                  aria-current={item.current ? 'page' : undefined}
                >
                  {item.label}
                  {item.current && <Check />}
                </a>
              ))}
            </div>
          )}
          <Share t={t} home={home} pdf={isPdf} />
          <button
            className="iconButton toggleMenu"
            aria-expanded={panel === 'menu'}
            aria-label={t.menu}
            onClick={() => toggle('menu')}
          >
            {panel === 'menu' ? <X /> : <Menu />}
          </button>
        </div>
      </div>
    </header>
  );
}
