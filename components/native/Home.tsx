import Converter from './Converter';
import { Layout, Section } from './Layout';
import type { NativeRouteProps } from './registry';
import { uiStringsFor } from '../../lib/ui-strings';

function HeroPreview({ language }: { language: string }) {
  const t = uiStringsFor(language);
  const rows = [
    [t.demoRowOne, '12', '12'],
    [t.demoRowTwo, '08', '08'],
    [t.demoRowThree, '24', '24'],
  ];
  return <div className="hero-preview" aria-hidden="true">
    <div className="preview-window"><div className="preview-toolbar"><span className="window-dots"><i /><i /><i /></span><span>{t.demoFile}</span><span className="preview-toolbar-icon">⌗</span></div>
      <div className="preview-stage"><div className="preview-source"><span className="preview-label">{t.demoImage}</span><div className="source-paper"><div className="paper-topline" /><div className="paper-heading">{t.demoHeaderItem}<span>{t.demoHeaderOrdered}</span><span>{t.demoHeaderReceived}</span></div>{rows.map((row, index) => <div className="paper-row" key={index}>{row.map((cell, cellIndex) => <span key={cellIndex}>{cell}</span>)}</div>)}</div></div>
        <div className="preview-connector">→</div>
        <div className="preview-result"><span className="preview-label">{t.demoResult}</span><table><thead><tr><th>{t.demoHeaderItem}</th><th>{t.demoHeaderOrdered}</th><th>{t.demoHeaderReceived}</th></tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table></div></div>
      <div className="preview-bottom"><span className="preview-success-dot" />{t.demoReady}<span className="preview-format">CSV <b>·</b> XLSX</span></div>
    </div>
  </div>;
}

export default function Home({ content, config }: NativeRouteProps) {
  const language = config.language || 'en';
  return <Layout c={content} language={language} home preview={<HeroPreview language={language} />}>
    <Converter language={language} />
    {content.sections.map(section => <Section key={section.id} s={section} />)}
    <div className="closing-action"><a className="button button-primary" href={content.ctas[0].href}>{content.ctas[0].label}<span aria-hidden="true">→</span></a></div>
  </Layout>;
}
