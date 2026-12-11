import type { NativeRouteProps } from './registry';
import { Layout, Section } from './Layout';
import { uiStringsFor } from '../../lib/ui-strings';
export default function Privacy({ content, config }: NativeRouteProps) {
  return <Layout c={content} language={config.language}><nav className="page-index" aria-label={uiStringsFor(config.language).pageIndex}>{content.sections.map(section => <a key={section.id} href={`#${section.id}`}>{section.title}</a>)}</nav>{content.sections.map(section => <Section key={section.id} s={section} />)}</Layout>;
}
