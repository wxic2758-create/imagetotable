# ImageToTable 网站改版验收

## 用户从哪里开始

首页可以直接粘贴截图、拖入多份文件、选择文档语言，或用公开样例体验。网站界面沿用英文。文件语言独立选择，识别模型按需加载。云端视觉服务保持关闭。

| 用户场景 | 本次实现 | 可核对的例子 |
| --- | --- | --- |
| 截图转 Excel | 可编辑单元格与原图双向定位，局部放大，前导零、空白、低置信度提示 | [库存表](https://imagetotableai.com/#sample-inventory) 的 A2 为 0042，D3 为空 |
| 收据提取 | 手动指定印刷标签，保留空缺项，支持中英文与阿拉伯语分隔符 | [收据](https://imagetotableai.com/#sample-receipt) 的四项字段中总额为 $63.00 |
| PDF | 可靠文字层直接读取，扫描页使用 OCR，逐页选择 | [销售报表](https://imagetotableai.com/#sample-sales) 有 5 行 4 列 |
| 非英文表格 | 保留原文，支持额外读取英文，按原图列位置对照 | [中文价格表](https://imagetotableai.com/#sample-cities) 中北京为 120，上海为 350 |
| 重复工作 | 按序处理多份文件，每份单独复核和导出，可复用设置。仅保存文档语言偏好与导出偏好 | 先选择库存图和销售 PDF，复制首份后继续处理 PDF |
| 分享 | 成果卡呈现实际识别出的非空单元格数量与样例二维码，链接仅指向公开样例 | 导出后复制链接或下载卡片，接收者可切换自己的文件 |

## 竞品差距与取舍

- [ImageToTable.ai](https://imagetotable.ai/) 强调跨文件提取字段、批量汇总和复杂版面。本版解决多文件接续、按印刷标签取值与复核。任意版面的语义归类、合并工作簿仍有差距。
- [ExtractTable](https://extracttable.com/) 提供批处理和 API。本版让新访客直接在本机试样，支持复制表格和下载 XLSX、CSV、JSON、Markdown。未开放外部 API。
- [Excel 图片转数据](https://support.microsoft.com/en-us/excel/insert-data-from-picture) 支持从文件或剪贴板导入并检查结果。本版重点放在可追溯的单元格、独立文档语言选择和跨工具导出。

## 识别实测

用同一套 33 张合成表格逐格比较。每张两列三行，包含当地语言表头、两个城市名、两个价格。按完全相等计分，包含空格与变音符号。初测 184/198，调整字词拼接和数字识别后 194/198。以下列出所有不匹配项。

| 语言 | 原文 | 输出 |
| --- | --- | --- |
| 罗马尼亚语 | Preț | Preţ |
| 罗马尼亚语 | Iași | lași |
| 泰语 | ภูเก็ต | ภูเกเริต |
| 越南语 | Thành phố | Thành phó |

每种语言只有一张清晰印刷表格。这组结果无法代表真实文档总体准确率。拍照倾斜、手写、合并单元格以及混合排版仍需要人工核对。意大利语模型已关闭未提供的可选用户词典，测试中 6 格均匹配。

## 搜索与增长

四个指南分别覆盖前导零、收据字段、PDF 和多语言 OCR，包含可运行样例及预期结果。站点地图、规范网址、结构化数据、社交卡片和面向生成式搜索的文本索引共用页面内容。搜索收录与推荐由外部平台决定。

上线后按真实文件和样例分开看 task_start、task_complete 和 export。分享用 share 事件与带 utm_source=shared_sample 的访问量跟踪。它们是汇总指标，无法单独证明留存率或邀请转化率。避免在统计中记录文件名和单元格内容。

## 复测

1. 执行 `npm ci` 和 `npm run test:ocr`。再用安装了 Chrome 及相应字体的机器运行 `npm run test:languages`，结果在 `.cache/ocr/results.json`。
2. 用 `NEXT_PUBLIC_BUILD_ENV=production NEXT_PUBLIC_SITE_URL=https://imagetotableai.com NEXT_PUBLIC_SHIPSITE_VERSION_ID=itt-review-20261211-r1 npm run build` 生成静态资源。
3. 用本地 D1 初始化预览环境，执行 `npx wrangler d1 migrations apply DB --local --env preview`。启动 `npx wrangler dev --env preview --local --host localhost --port 3231` 后，另开终端运行 `npm run test:browser`。浏览器测试仅在本地运行，检查样例、编辑与撤销、文件接续、四种导出、二维码、公开分享、页面宽度、事件载荷和 axe 自动检查。
