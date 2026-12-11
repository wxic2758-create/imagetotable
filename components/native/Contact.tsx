import Message from './Message';
import type { NativeRouteProps } from './registry';
import { Layout, Section } from './Layout';
export default function Contact({ content, config }: NativeRouteProps) {
  return <Layout c={content} language={config.language}><Message language={config.language} />{content.sections.map(section => <Section key={section.id} s={section} />)}</Layout>;
}
