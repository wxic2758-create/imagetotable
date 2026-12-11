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
  skipContent: "Skip to content",
  brandHome: "Imagetotable home",
  mainNavigation: "Main navigation",
  pageIndex: "On this page",
  navHow: "How it works",
  navPricing: "Pricing",
  navConvert: "Open converter",
  footerTagline: "From image to editable table, with every cell yours to check.",
  footerProduct: "Product",
  footerSupport: "Support",
  footerPrivacy: "Privacy",
  footerTerms: "Terms",
  footerContact: "Contact",
  faqTitle: "Questions & answers",
  heroFree: "Free to use",
  heroPrivate: "Runs in your browser",
  heroNoAccount: "No account needed",
  demoImage: "SOURCE IMAGE",
  demoResult: "EDITABLE TABLE",
  demoFile: "inventory-report.png",
  demoHeaderItem: "Item",
  demoHeaderOrdered: "Ordered",
  demoHeaderReceived: "Received",
  demoRowOne: "Cable kit",
  demoRowTwo: "Mounting bracket",
  demoRowThree: "Adapter",
  demoReady: "Ready for CSV or Excel",
  converterEyebrow: "THE CONVERTER",
  converterTitle: "Try it with your table",
  converterIntro: "Choose one clear screenshot of a printed English table. Your image stays in this browser tab.",
  uploadTitle: "Drop a screenshot here, or browse files",
  uploadHint: "PNG or JPEG · one table per image",
  uploadButton: "Choose an image",
  uploadSample: "Or try a sample image",
  sampleFileName: "sample-table.png",
  uploadReady: "Image ready to convert",
  uploadReplace: "Replace image",
  uploadRemove: "Remove image",
  uploadPreview: "Source image preview",
  convertButton: "Convert screenshot",
  cancelButton: "Cancel",
  progressTitle: "Reading your table",
  progressLoading: "Loading English recognition files…",
  progressReading: "Reading printed text…",
  progressGrid: "Building your review grid…",
  progressCanceled: "Conversion canceled.",
  errorFormat: "Choose a PNG or JPEG image.",
  errorNoText: "No printed text was found. Try a sharper, closer crop of the table.",
  errorRead: "We could not read this image. Try a clearer PNG or JPEG.",
  errorImage: "This image could not be opened. Choose another file.",
  resultTitle: "Review your table",
  resultHint: "Select a cell to find it in the source image. Click it to make a correction before downloading.",
  resultReady: "Review the cells against your image before downloading.",
  sourceTitle: "Original image",
  gridTitle: "Editable cells",
  gridCaption: "Recognized table cells",
  exportFormat: "Export format",
  downloadButton: "Download {format}",
  exportSheetName: "Reviewed table",
  exportFileStem: "reviewed-table",
  cellEditHint: "{coordinate}: {text}. Press Enter to edit.",
  contactEmail: "Your email",
  contactMessage: "Message",
  contactSend: "Send message",
  contactMissing: "Write a message before sending.",
  contactSending: "Sending…",
  contactRateLimit: "Too many messages. Please try again later.",
  contactError: "Could not confirm delivery. Your message is still here.",
  contactSuccess: "Your message was sent.",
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
