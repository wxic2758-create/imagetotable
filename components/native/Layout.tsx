import type { PageContent, PageSection } from '../../lib/content';
import type { ReactNode } from 'react';
import { uiStringsFor } from '../../lib/ui-strings';
import './site.css';

export function Text({ s }: { s: string }) {
  return <>{s.split(/(\[[^\]]+\]\((?:\/|https:\/\/)[^)]*\))/g).map((part, index) => {
    const link = part.match(/^\[([^\]]+)\]\(((?:\/|https:\/\/)[^)]*)\)$/);
    return link ? <a key={index} href={link[2]}>{link[1]}</a> : part;
  })}</>;
}

export function Section({ s }: { s: PageSection }) {
  const entries = s.steps || s.items || [];
  return <section className={`content-section content-section-${s.id}`} id={s.id}>
    <div className="section-heading"><h2>{s.title}</h2><p><Text s={s.body} /></p></div>
    {entries.length > 0 && <div className="info-cards">{entries.map((item, index) =>
      <article className="info-card" key={`${s.id}-${index}`}>
        {s.steps && <span className="step-number">0{index + 1}</span>}
        <h3>{item.title}</h3><p><Text s={item.body} /></p>
      </article>)}</div>}
    {s.table && <div className="table-scroll"><table className="comparison-table"><thead><tr>{s.table.columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead><tbody>{s.table.rows.map((row, index) => <tr key={index}>{row.cells.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table></div>}
  </section>;
}

export function Layout({ c, children, language = 'en', home = false, preview }: {
  c: PageContent;
  children: ReactNode;
  language?: string;
  home?: boolean;
  preview?: ReactNode;
}) {
  const t = uiStringsFor(language);
  return <div className={`site-shell${home ? ' is-home' : ''}`}>
    <a className="skip-link" href="#main">{t.skipContent}</a>
    <header className="site-header"><div className="header-inner">
      <a className="brand" href="/" aria-label={t.brandHome}><span className="brand-mark" aria-hidden="true"><span /><span /><span /><span /></span><span>imagetotable<span className="brand-dot">.</span></span></a>
      <nav className="site-nav" aria-label={t.mainNavigation}><a href="/#how-it-works">{t.navHow}</a><a href="/pricing/">{t.navPricing}</a></nav>
      <a className="button button-small button-primary header-cta" href="/#converter">{t.navConvert}<span aria-hidden="true">↗</span></a>
    </div></header>
    <main id="main">
      <div className="hero-wrap"><section className="hero" aria-labelledby="page-title"><div className="hero-copy">
        {c.eyebrow && <p className="eyebrow"><span className="eyebrow-dot" />{c.eyebrow}</p>}
        <h1 id="page-title">{c.h1}</h1>
        <p className="hero-lede">{c.heroText}</p>
        {home && <div className="hero-actions">{c.ctas.map((cta, index) => <a key={index} className={`button ${cta.primary ? 'button-primary' : 'button-secondary'}`} href={cta.href}>{cta.label}{cta.primary && <span aria-hidden="true">→</span>}</a>)}</div>}
        {home && <div className="hero-benefits"><span>{t.heroFree}</span><span>{t.heroPrivate}</span><span>{t.heroNoAccount}</span></div>}
      </div>{preview}</section></div>
      <div className="page-content">{children}</div>
      {c.faq?.length ? <section className="content-section faq-section" id="questions"><div className="section-heading"><h2>{t.faqTitle}</h2></div><div className="faq-list">{c.faq.map((entry, index) => <details key={index}><summary>{entry.question}</summary><p><Text s={entry.answer} /></p></details>)}</div></section> : null}
    </main>
    <footer className="site-footer"><div className="footer-inner"><div className="footer-brand"><a className="brand" href="/"><span className="brand-mark" aria-hidden="true"><span /><span /><span /><span /></span><span>imagetotable<span className="brand-dot">.</span></span></a><p>{t.footerTagline}</p></div><div className="footer-links"><div><strong>{t.footerProduct}</strong><a href="/#converter">{t.navConvert}</a><a href="/pricing/">{t.navPricing}</a></div><div><strong>{t.footerSupport}</strong><a href="/contact/">{t.footerContact}</a><a href="/privacy/">{t.footerPrivacy}</a><a href="/terms/">{t.footerTerms}</a></div></div></div></footer>
  </div>;
}
