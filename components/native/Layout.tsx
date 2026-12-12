import type { PageContent, PageSection } from '../../lib/content';
import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { languageSwitcherLinks } from '../../lib/site-config';
import { uiStringsFor } from '../../lib/ui-strings';
import Header, { Brand } from './Header';
import './site.css';

export function Text({ s }: { s: string }) {
  return (
    <>
      {s.split(/(\[[^\]]+\]\((?:\/|https:\/\/)[^)]*\))/g).map((part, i) => {
        const match = part.match(/^\[([^\]]+)\]\(((?:\/|https:\/\/)[^)]*)\)$/);
        return match ? (
          <a key={i} href={match[2]}>
            {match[1]}
          </a>
        ) : (
          part
        );
      })}
    </>
  );
}

export function Section({ s }: { s: PageSection }) {
  return (
    <section id={s.id}>
      <h2>{s.title}</h2>
      <p>
        <Text s={s.body} />
      </p>
      <div className="cards">
        {(s.items || s.steps || []).map((item, n) => (
          <article key={n}>
            <h3>{item.title}</h3>
            <Text s={item.body} />
          </article>
        ))}
      </div>
      {s.image && <img className="example" src={s.image.src} alt={s.image.alt} />}
      {s.table && (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {s.table.columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.table.rows.map((r, n) => (
                <tr key={n}>
                  {r.cells.map((v, i) => (
                    <td key={i}>{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function Layout({
  c,
  children,
  language = 'en',
  isHome = false,
  isPdf = false,
}: {
  c: PageContent;
  children: ReactNode;
  language?: string;
  isHome?: boolean;
  isPdf?: boolean;
}) {
  const t = uiStringsFor(language);
  const home = language === 'en' ? '/' : '/' + language + '/';
  return (
    <div className="sheet">
      <a className="skip" href="#main">
        {t.skip}
      </a>
      <Header t={t} home={home} isHome={isHome} isPdf={isPdf} languages={languageSwitcherLinks(home)} />
      <main id="main" className={isHome || isPdf ? 'home' : 'document'}>
        {!isHome && !isPdf && (
          <>
            <h1>{c.h1}</h1>
            <p className="lede">{c.heroText}</p>
          </>
        )}
        {children}
        {!!c.faq?.length && (
          <section id="faq">
            <h2>{t.faq}</h2>
            {c.faq.map((f) => (
              <details key={f.question}>
                <summary>
                  {f.question}
                  <ChevronDown />
                </summary>
                <p>
                  <Text s={f.answer} />
                </p>
              </details>
            ))}
          </section>
        )}
      </main>
      <footer>
        <Brand home={home} />
        <nav>
          <a href="/image-to-pdf/">Image to PDF</a>
          <a href="/pricing/">{t.pricing}</a>
          <a href="/privacy/">{t.privacy}</a>
          <a href="/terms/">{t.terms}</a>
          <a href="/contact/">{t.contact}</a>
        </nav>
      </footer>
    </div>
  );
}
