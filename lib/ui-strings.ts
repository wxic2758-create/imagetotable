// The words the site's own code writes, in every language the site serves.
//
// Page copy lives in content/*.json. Everything else a visitor reads comes
// from here: a tool's labels, buttons, placeholders, progress and result
// states, error messages and their fixes, aria-labels, the header's and the
// footer's own words. A component never writes a sentence inline.
//
// How a page uses it: the page (a server component) knows its language
// (the resolved locale's code, or siteConfig.language) and passes
// `uiStringsFor(language)` to its "use client" tool as a prop; the tool
// renders `t.someKey`. This module imports nothing, so a client component
// that does import it ships only these strings, never lib/site-config.json.
// A new language is then a data change: add its entry below and its pages
// under /{code}/, and no component changes.
//
// The site's to write and extend: the starter ships it empty.

/** Every string the site's code uses, in the primary language. */
const primary = {
  converterTitle: 'Convert an image or PDF',
  chooseFile: 'Choose a PNG, JPEG, or PDF',
  pasteDropHint: 'You can also drop a file here or paste an image from the clipboard.',
  fieldsLabel: 'Columns to extract (optional, separated by commas)',
  fieldsHint: 'Leave blank to detect a table. For a form or receipt, enter its printed labels.',
  fieldsPlaceholder: 'Invoice Number, Date, Customer, Total',
  pageLabel: 'PDF page',
  convert: 'Convert file',
  cancel: 'Cancel',
  canceled: 'Conversion canceled.',
  loadingPdf: 'Opening PDF page',
  loadingOcr: 'Loading English recognition files',
  readingText: 'Reading printed text',
  refiningOcr: 'Refining small text and table lines',
  buildingGrid: 'Building the review grid',
  recognitionMode: 'Recognition mode',
  localMode: 'Local recognition (on your device)',
  visionMode: 'Vision AI (cloud processing)',
  visionDisclosure: 'If you choose Convert with AI, the selected image or PDF page and requested column names will be sent to Cloudflare Workers AI for extraction. The limit is 3 pages per day per visitor, subject to availability. Local recognition remains available without uploading files.',
  convertVision: 'Convert with AI',
  readingVision: 'Reading page structure with vision AI',
  reviewVision: 'Review the extracted values against the original. AI can make mistakes.',
  visionRateLimit: 'The daily AI limit has been reached. Switch to local recognition or try another day.',
  visionFailed: 'Vision AI could not extract this page. Switch to local recognition to continue.',
  visionTooLarge: 'This image is too large for AI recognition. Try a smaller crop or switch to local recognition.',
  locateVision: 'Locate values in the image',
  visionLocated: 'Locations are shown where local text matches uniquely. Review the remaining values against the image.',
  visionLocateFailed: 'Could not locate the extracted values. You can still review and export them.',
  reviewGrid: 'Review your cells before downloading.',
  reviewFields: 'Review extracted fields before downloading. Blank values need manual correction.',
  errorFormat: 'Choose a PNG, JPEG, or PDF file.',
  errorImage: 'Could not open this image. Choose a different file.',
  errorPdf: 'Could not open this PDF. Try a different file or page.',
  errorNoText: 'No printed text found. Try a sharper image or page.',
  errorOcr: 'Could not read this file.',
  exportFormat: 'Export format',
  download: 'Download',
  sourceAlt: 'Original source page',
  reviewedGrid: 'Reviewed grid',
  cellEdit: 'Press Enter to edit.',
} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

/** Each secondary language, keyed by its locale code ("es", "pt"). Written
 * for that market, not translated word for word: its examples, units and
 * genres are the ones its visitors know. A key left out shows the primary
 * text, which QA reports on that locale's pages. */
const translations: Record<string, Partial<UiStrings>> = {
};

/** The strings of one language, the primary text filling any key it lacks. */
export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

/** Fill "{name}" slots: formatMessage(t.toolErrorTooLarge, { limit: "50 MB" }). */
export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

/** A number as this language writes it (1,234.5 or 1.234,5). */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it (R$ 29,90, 9,99 €). */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
