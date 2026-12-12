// Only imported at build time. Client components receive their own dictionary.
import { dictionaries } from './locales';
import languages from './languages.json';
import type { PageContent } from './content';

export type UiStrings = typeof dictionaries.en;
export type Locale = keyof typeof languages;

export function uiStringsFor(language: string): UiStrings {
  return dictionaries[language as keyof typeof dictionaries] ?? dictionaries.en;
}

export function converterContent(code: Locale): PageContent {
  const t = uiStringsFor(code);
  const h1 = t.headline.replaceAll('*', '');
  return {
    h1,
    title:
      code === 'en'
        ? 'Free Image to Table Converter – Excel & CSV | Imagetotable'
        : `${h1} – Excel & CSV | Imagetotable`,
    heroText: t.intro,
    description:
      'Convert images and PDFs to Excel or CSV in your browser. Read 33 document languages, check cells against the original and keep leading zeros. No sign-up.',
    ctas: [{ label: t.upload, href: '#converter', primary: true }],
    sections: [
      {
        id: 'how',
        title: t.how,
        body: '',
        steps: [
          { title: t.upload, body: t.step1 },
          { title: t.result, body: t.step2 },
          { title: t.download, body: t.step3 },
        ],
      },
    ],
    faq: [
      { question: t.q1, answer: t.a1 },
      { question: t.q2, answer: t.a2 },
      { question: t.q3, answer: t.a3 },
      { question: t.q4, answer: t.a4 },
      { question: t.q5, answer: t.a5 },
    ],
    schema: {
      '@type': 'SoftwareApplication',
      name: 'Imagetotable',
      inLanguage: code,
      url: 'https://site.example/' + (code === 'en' ? '' : code + '/'),
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Web browser',
      description: t.intro,
      featureList: [t.step1, t.step2, t.step3, t.a5],
      offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
    },
  };
}
