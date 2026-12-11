# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
- 2026-12-11 · Improve both the live site's visual experience and image-to-table recognition — owner's words: "两者都需要改" — why: the current home page and extraction results are both unsatisfactory.

## Never do
_(none yet)_

## Product decisions
- 2026-12-07 · Maker chose build: Render a visible, non-indexed /contact/ page linked from the footer. Include <form data-shipsite-contact>, labeled required <input type="email" name="email"> an — why: The contact gate is a missing rendered entry point; the contact Worker contract already exists in the plan and the repair reported backend checks passing. The OCR failure is a fixture-delivery defect, not a failed recognition of the approve (from run_7127dea4-3fe)
- 2026-12-06 · 以同一格在原图与结果中的双重定位作为首页的识别特征：空态只选图，有图后才出现原图，认出格子才显示可编辑表格。 — why: 库存码 0042 的前导零和空白收货量都可能被误读；红色配对括角标出来源比展示示例表或总准确率更有助于发现错列。 (from run_2853ab50-ff6-design)

## Open issues
_(none yet)_

## Lessons
- 2026-12-07 · 测截图转表时，验收样例和真实文件测试都要送入含清晰英文表格的 PNG/JPEG，并核对实际送入的是原样本；不要用 PDF 或红蓝方块代替。 — why: 原始 Code / Units、0042 / 18 样图能测出列位置与前导零，但它压缩后只有 448 字节，被验收程序替换成了不含文字的图；另一次测试分配的 PDF 不属于首版支持格式。 (from run_7127dea4-3fe)
