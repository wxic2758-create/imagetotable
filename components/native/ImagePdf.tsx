import type { NativeRouteProps } from './registry';
import { Layout, Text } from './Layout';
import PdfTool from './PdfTool';
import { Images, PanelsTopLeft, Download, ArrowUpRight } from 'lucide-react';
import './image-pdf.css';

export default function ImagePdf({ content: c }: NativeRouteProps) {
  const icons = [Images, PanelsTopLeft, Download];
  return (
    <Layout c={c} isPdf>
      <PdfTool title={c.h1} intro={c.heroText ?? ''} />
      {c.sections.map((section) => (
        <section key={section.id} className="pdfInfo" id={section.id}>
          <h2>{section.title}</h2>
          <div className="steps">
            {(section.steps ?? section.items ?? []).map((step, i) => {
              const Icon = icons[i];
              return (
                <article key={step.title}>
                  {section.steps && Icon && <Icon />}
                  <h3>{step.title}</h3>
                  <p>
                    <Text s={step.body} />
                  </p>
                </article>
              );
            })}
          </div>
          {section.id === 'how' && (
            <nav className="guides" aria-label="Related tools">
              {c.ctas.map((link) => (
                <a href={link.href} key={link.href}>
                  {link.label}
                  <ArrowUpRight />
                </a>
              ))}
            </nav>
          )}
        </section>
      ))}
    </Layout>
  );
}
