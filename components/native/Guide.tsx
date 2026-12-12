import { siteConfig } from '../../lib/site-config';
import type { NativeRouteProps } from './registry';
import { Layout, Section } from './Layout';
import { ArrowRight } from 'lucide-react';

export default function Guide({ content, route }: NativeRouteProps) {
  return (
    <Layout c={content}>
      <div className="guideLinks">
        {content.ctas.map((item) => (
          <a href={item.href} key={item.href} className={item.primary ? 'cta' : undefined}>
            {item.label}
            {item.primary && <ArrowRight />}
          </a>
        ))}
      </div>
      {content.sections.map((section) => (
        <Section key={section.id} s={section} />
      ))}
      <nav className="related" aria-label="More guides">
        {siteConfig.routes
          .filter(
            (item) =>
              item.index &&
              ['article_guide', 'tool'].includes(item.routeArchetype ?? '') &&
              item.path !== route.path,
          )
          .map((item) => (
            <a key={item.path} href={item.path}>
              {item.navLabel}
            </a>
          ))}
      </nav>
    </Layout>
  );
}
