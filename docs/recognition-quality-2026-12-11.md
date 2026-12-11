# Recognition quality: second functional benchmark

This change builds on the first functional benchmark and keeps the existing site design.

## Reference implementation

ImageToTable.ai publicly describes its [vision-language model pipeline](https://imagetotable.ai/vs/ocr-space): it interprets document layout and directly returns structured records rather than attempting to reconstruct a table from raw OCR text. Its [API documentation](https://imagetotable.ai/developers/) makes structured JSON the underlying extraction result. The specific model provider and model version are not public.

The reference also documents [separate source localization](https://imagetotable.ai/docs/guides/review-and-verification), with [limitations on model-produced bounding boxes](https://imagetotable.ai/developers/guides/bbox). We therefore keep the model's cell strings and use local text geometry to locate only unambiguous matching values. No fabricated positions or automatic corrections are applied.

Its [published receipt benchmark](https://imagetotable.ai/references/traditional-ocr-vs-document-parsing-vlm) compares multiple OCR and document models on SROIE/CORD receipts; it is evidence that model choice affects recognition, not a measurement of our table accuracy or proof of the reference site's commercial model.

## Local recognition improvements and observed results

| Synthetic fixture / behavior | Earlier implementation | This change |
| --- | --- | --- |
| Ruled table with wrapped descriptions and intentionally empty interior row | Wraps became separate table rows; empty row lost | Rows follow detected horizontal boundaries; wrapped text stays in one cell and the interior blank row stays |
| Sparse borderless invoice with right-aligned quantity and discount | Common nonempty count collapsed two columns | Repeated left/center/right positions infer all five columns and preserve missing fields |
| Headerless table with a different omitted column per row | No reliable full-row template | Repeated positions recover the union of columns |
| Table with border and header rule only | Text lines could be incorrectly combined | Row positions inferred within partial rule bands |
| 450-pixel compressed, low-contrast paper table (20 cell positions including one blank) | Original AUTO recognition: 4/20 exact cells when reconstructed with the new grid code | Adaptive rule removal, contrast stretch, upscale and second OCR pass: 20/20 exact cells; verified again in the browser |
| Selectable-text PDF, including `0042`, `008`, and missing value | Rasterized and passed through OCR | Direct PDF text layer extraction with its geometry; scan, mixed raster, hidden or suspect text automatically fall back to OCR |

All fixtures are synthetic and reproducible; these counts are not a general recognition accuracy claim. The local OCR model is English. Camera skew, unusual merged cells, handwriting and multi-table pages remain limitations.

The adaptive path always keeps the original recognition available. It runs a second pass when the image is small or OCR evidence is weak, and compares confidence, recognized characters and occupied cells; temporary removal of confirmed table rules affects only the recognition image, not the preview or source coordinates. When a second pass fails, the successful first pass is retained.

## Optional cloud vision extraction

The same converter can request a single rectangular array of string cells directly from a vision model, using the selected page and optional field names. An explicit cloud mode is required; local recognition remains the default. The server validates dimensions, image size, field count and result shape. Leading-zero values and blanks remain strings; malformed, truncated or nonrectangular model responses are rejected. Exact source location is a separate, local OCR step, not a model-supplied rectangle.

The adapter uses the documented [Cloudflare Workers AI Qwen 3.8 27B model](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/) with a structured output schema. This is our chosen implementation, not a claim that ImageToTable.ai uses Qwen. The API has no client-visible credentials. It reserves metered D1 quota atomically (currently 3 requests per visitor per UTC day, 50 total across the site per UTC day), and fails closed when disabled or quota storage is unavailable.

### Enabling the mode

The default deployment remains local-only. For controlled preview testing, add the `AI` binding to the relevant environment in Wrangler, add `VISION_ENABLED = "true"` to that environment's existing vars, and ensure the existing `event_limits` table is present. [Cloudflare's binding documentation](https://developers.cloudflare.com/workers-ai/configuration/bindings/) explains the setup; its [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) applies to remote inference, including testing in local development. Production activation needs a separate deployment decision and validated model outputs. No provider model calls are needed to build or run the default local mode.

## Verification

- `npm run test:ocr`: 19 tests pass, covering OCR structure, low-contrast recognition, PDF text and scan fallback, response validation, quota and source-location behavior.
- `npm run build`: static export succeeds.
- Local browser: degraded image restores all 20 cell positions; selectable and scanned PDF both yield their expected grids; cloud opt-in, response rendering and source localization work with a simulated endpoint.
- The cloud backend uses the documented request schema, and its unit tests mock the remote provider. Real model accuracy is not established by those tests.

### Owner-authorized live model test

The owner authorized two synthetic images, with no production deployment. We ran the existing extraction handler through a localhost-only Wrangler development harness with a real remote Workers AI binding. The harness used an isolated quota stub since the production D1 reservation had already been tested in SQLite. No customer files were used.

| Synthetic fixture | Optimized local OCR | Live cloud result | Elapsed |
| --- | --- | --- | --- |
| 450-pixel compressed low-contrast table | 20/20 exact cell positions | HTTP 502 `vision_failed`; no rows | 75.061 s |
| Ruled inventory with wrapped descriptions and an interior blank row | Expected 5 × 4 grid | HTTP 502 `vision_failed`; no rows | 75.044 s |

For the second request, a temporary diagnostic around `env.AI.run` captured `InferenceUpstreamError` with an internal-error message after approximately 75 seconds. A read-only Workers AI catalog query confirmed that `@cf/qwen/qwen3.8-27b` is listed and supports vision. The failure occurred through the remote development binding and does not establish whether the underlying model or the remote development transport caused the error. Neither request returned table data or token usage; cloud accuracy and actual billed usage remain unmeasured.

**Release decision:** keep vision AI disabled. The temporary server was stopped, no additional inference requests were issued, and the validated local recognition path remains available. A controlled test through another supported access path or a different provider is needed before enabling cloud recognition.

The primary language remains English while the 36 target UI languages in `lib/localization-plan.json` await stable source copy. The OCR language scope is a separate capability.
