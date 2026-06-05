---
doc_type: feature-ff-note
feature: read-tool-encoding-auto
date: 2026-06-04
requirement: encoding-support
tags: [encoding, read-tool, auto-detect, bom, gbk, default-behavior, streaming]
---

## 做了什么

read 工具默认 auto-detect 文件编码，同时对"无 BOM 的纯 utf-8"文件保留 50KB 字节上限的流式快路径——把 auto-detect 的灵活性和 utf-8 大文件的性能都拿到了。

## 路径选择矩阵

| `encoding` | sample 命中"无 BOM + 合法 utf-8" | 路径 |
|---|---|---|
| `undefined`（不传） | 是 | **50KB 流式**（快路径，保留字节上限） |
| `undefined` | 否 | 全量 + iconv |
| `"auto"` | 是 | **50KB 流式** |
| `"auto"` | 否 | 全量 + iconv |
| `"utf-8"` / `"utf8"` 等 utf8 别名 | （跳过 sample） | **50KB 流式** |
| `"gbk"` / `"gb18030"` / `"utf-16le"` / `"utf-16be"` | （跳过 sample） | 全量 + iconv |

**关键优化**：utf-8 无 BOM 的文件（绝大多数现代文件）保持 50KB 流式，**大文件读不被全量读拖累**。

## 改了哪些
- `packages/opencode/src/util/bom.ts:84-87` — 新增并 export `looksLikeUtf8(buffer)` helper（无 BOM + 严格 UTF-8 验证），复用现有 `detectBom` + `isValidUtf8`
- `packages/opencode/src/tool/read.ts:111-191` — `lines()` 重构：决策点从 1 个 boolean 扩展为 3 路（explicitUtf8 / auto + sampleIsUtf8 / 其他），全部用 `isAuto && looksLikeUtf8(sample)` 表达
- `packages/opencode/src/tool/read.ts:113` — opts 新增 `sample?: Uint8Array`（caller 在 binary 检测时已经读过的 4KB 样本）
- `packages/opencode/src/tool/read.ts:336` — `run()` 把已有的 `sample` 透传给 `lines()`，避免重复读取
- `packages/opencode/src/tool/read.ts:166` — 全量路径空文件短路（保留）
- `packages/opencode/src/tool/read.ts:38` / `read.txt:15` / `parameters.test.ts.snap:279` — schema 描述、文档、快照同步
- `packages/opencode/test/tool/encoding.test.ts:62-86` — `Bom.looksLikeUtf8` 单测 5 个（空 / utf-8 / utf-8 BOM / utf-16 BOM / GBK）
- `packages/opencode/test/tool/read.test.ts:668-693` — 集成测试 2 个：utf-8 BOM 文件默认编码走全量且 strip BOM；100KB utf-8 文件默认编码被 50KB cap 截断（验证走流式）

## 怎么验证的
- `bun test test/tool/read.test.ts -t "encoding"` — 5 pass / 0 fail
- `bun test test/tool/read.test.ts -t "streams plain"` — 1 pass / 0 fail（验证 utf-8 大文件走流式）
- `bun test test/tool/encoding.test.ts` — 33 pass / 0 fail（含新增 5 个 looksLikeUtf8 单测）
- `bun test test/tool/read.test.ts test/tool/encoding.test.ts test/tool/parameters.test.ts` — 134 pass / 3 fail（3 个全为预存在 Windows 路径 + write snapshot）
- `bun typecheck` — 本次变更文件无新增错误

## 决策理由
- **sample 复用**：run() 在做 binary 检测时已经 readSample 4KB，复用避免重复读
- **decision 三路而非两路**：用 `isAuto` 概念统一 `undefined` 和 `"auto"`，显式编码独立判断，逻辑清晰
- **utf-8 BOM 走全量**：streaming 的 TextDecoder 不 strip BOM（`ignoreBOM: true` 会改 explicit-utf-8 行为，超出本 PR 范围），BOM 文件必须走全量让 `decodeWithEncoding` 处理
- **不优化 explicit non-utf-8**：gbk/gb18030/utf-16 编码 iconv 不支持流式，全量不可避免
- **不优化 BOM-已知编码**：utf-16 BOM 文件理论上可以从 byte 2 开始流式解码，但 utf-16 不常见且需要单独写 stream decoder，复杂度收益不划算

## 性能影响
- **大 utf-8 文件**（>50KB）：从"全量读"回到"流式 + 50KB cap"——这是行为恢复，不是退步
- **大 GBK 文件**：仍全量（iconv 限制）；与上一版一致
- **大 utf-16 文件**：仍全量；与上一版一致
- **小文件（<50KB）**：无变化（cap 本来就不触发）
- **额外成本**：1 次 `Bom.looksLikeUtf8` 检查（cheap：detectBom 是 3 次字节比较，isValidUtf8 走 TextDecoder 一次性解码 4KB）

## 行为破坏性 / 兼容性
- ✅ 显式 utf-8 行为完全不变
- ✅ 显式 gbk/gb18030/utf-16 行为完全不变
- ✅ utf-8 无 BOM 文件：从"全量读"回到"50KB 流式"——这**恢复了** read 工具最初的性能特征（修改前是 50KB 流式，默认改 auto-detect 后退化为全量，本次又把 utf-8 命中拉回流式）
- ✅ utf-8 BOM 文件：走全量路径，iconv `stripBOM: true` 自动去掉 BOM（与 edit/write 工具行为一致）
- ✅ GBK 文件：仍走全量 + iconv
- ✅ 显式 `"auto"`：与不传参等价

## 顺手发现（可选，不阻塞）
- `parameters.test.ts` 中 write 工具的 JSON Schema 快照仍缺 `encoding` 字段（预存在，与本 PR 无关）
- streaming path 的 `TextDecoder("utf-8")` 不带 `ignoreBOM: true`：如果显式传 `encoding: "utf-8"` 读 utf-8 BOM 文件，BOM 字符 `\ufeff` 会泄到输出第一行。**预存在行为**，不在本 PR 范围；如要修，加 `ignoreBOM: true` 一字即可，但需要先确认 LLM 端 schema 不依赖该 BOM 字符

## 相关背景
- 底层编码/BOM/fallback 基础设施来自 `features/2026-06-02-extend-encoding-bom-fallback/`（`Bom.readFileWithEncoding` + `detectEncoding` + `normalizeEncoding` + 新增 `looksLikeUtf8`）
- 需求边界遵循 `requirements/encoding-support.md`（仅 utf-8/utf-16/gbk/gb18030；不支持其他编码）
- 收尾 `features/2026-06-03-read-tool-encoding-param/`
- 与 `edit` / `write` 工具语义对齐：二者本来就 auto-detect / 保持源编码
