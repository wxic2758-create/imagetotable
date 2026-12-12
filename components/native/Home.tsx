import { FileUp, ScanLine, Sheet, ArrowUpRight } from 'lucide-react';
import Proof from './Proof';
import Converter from './Converter';
import type { NativeRouteProps } from './registry';
import { Layout } from './Layout';
import { uiStringsFor, type Locale } from '../../lib/ui-strings';

export default function Home({ content: c, config }: NativeRouteProps) {
  const language = config.language as Locale;
  const t = uiStringsFor(language);
  const icons = [FileUp, ScanLine, Sheet];
  return (
    <Layout c={c} isHome language={language}>
      <Converter language={language} t={t} />
      <Proof />
      <section id="how">
        <h2>{t.how}</h2>
        <div className="steps">
          {c.sections[0].steps?.map((item, index) => {
            const Icon = icons[index];
            return (
              <article key={item.title}>
                <Icon />
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </article>
            );
          })}
        </div>
        {language === 'en' && (
          <nav className="guides">
            <a href="/image-to-excel/">
              Image to Excel <ArrowUpRight />
            </a>
            <a href="/receipt-to-excel/">
              Receipt to Excel <ArrowUpRight />
            </a>
            <a href="/image-to-pdf/">
              Image to PDF <ArrowUpRight />
            </a>
            <a href="/pdf-to-table/">
              PDF to table <ArrowUpRight />
            </a>
            <a href="/table-ocr-languages/">
              Multilingual OCR <ArrowUpRight />
            </a>
          </nav>
        )}
      </section>
    </Layout>
  );
}
