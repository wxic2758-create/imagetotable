# Functional benchmark: image and PDF extraction

Tested on 2026-12-11. `imagetotableai.com` is this repository's live domain; the independent reference used here is [imagetotable.ai](https://imagetotable.ai/). These are observed guest-flow results, not claims about the reference site's internal implementation.

| Same synthetic source | Reference site | Live site before this change | This branch |
| --- | --- | --- | --- |
| Four-column PNG with codes `0042`, `0187`, `0315` and one blank Received cell | Correct values, leading zeros, and blank cell; one extra empty row | Correct values and blank cell | Correct values and blank cell |
| Image-only, one-page PDF containing that table | Same correct values; one extra empty row | File type rejected | Correct values, no extra row |
| Printed receipt with Invoice No, Date, Customer, two line items, and Total | Requested columns `Invoice Number, Date, Customer, Total` returned `INV-0284`, `2026-12-10`, `Northwind Studio`, `$63.00` | No field selection; table extraction omitted the two item quantities | Requested fields return those four values; table mode retains quantities `2` and `1` |
| XLSX export of the PNG table | Text codes `0042` and `0187` retained; includes extra empty row | CSV/XLSX available | Text codes retained; no extra empty row |

The reference guest interface also offers paste, To Word, and Word/TXT upload, and says batch upload requires login. Those paths were visible but were not tested. The guest interface limited this evaluation to three extraction runs in a day. Handwriting and more complex documents remain unverified.

## Implementation choices

- Use Tesseract's automatic page segmentation for printed documents. The previous sparse-text setting missed the receipt's small quantity values.
- Align table cells against visible rules when present and against repeated text columns otherwise. Keep empty cells and source coordinates for review.
- Render one selected PDF page locally, then use the same OCR and review path as images. The render width is capped at 1500 pixels: the 2000-pixel render looked clear but caused Tesseract to miss most table text in the browser test.
- Match user-requested field names against printed labels, with a small set of `Number`/`No` aliases. Blank matches stay editable. This is label matching, not semantic inference.
- Accept dropped files and pasted clipboard images alongside the file picker.

## Verification and limits

The OCR fixtures test bordered and borderless tables, a blank cell, leading zeros, receipt quantities, and requested receipt fields. Local browser runs confirmed pasted PNG and dropped PDF previews, the image-only PDF result, selected page 2 of a two-page PDF, and downloaded an XLSX with the expected four rows. Build and OCR tests pass. The local static file server cannot accept the site's telemetry POST; that does not affect conversion or export.

This does not reproduce the reference site's AI inference, handwriting handling, batch processing, Word conversion, or multilingual OCR. The existing product is English-only. The repository records the agreed 36-language target in `lib/localization-plan.json`; this change is in the English primary-language stage, with translation and separate AI review pending source-copy stabilization.
