---
doc_type: feature-ff-note
feature: read-tool-encoding-param
date: 2026-06-03
requirement: encoding-support
tags: [encoding, read-tool, gbk, utf-8]
---

## 做了什么
为 read 工具添加 `encoding` 参数（默认 `utf-8`）。当显式传入非 utf-8 编码时走 `Bom.readFileWithEncoding` 全量读路径；不传或传 `utf-8` 维持原有 `TextDecoder` 流式路径以保留 50KB 字节上限。模型侧 description 说明 `gbk`/`utf-8` 等可选值与默认行为。

## 改了哪些
- `packages/opencode/src/tool/read.ts:7` — 引入 `* as Bom from "@/util/bom"`
- `packages/opencode/src/tool/read.ts:37-39` — `Parameters` 增加 `encoding?: string` 可选字段
- `packages/opencode/src/tool/read.ts:111-154` — `lines()` 接收 `encoding`，非 utf-8 走 `Bom.readFileWithEncoding` 整文件读后切行（offset/limit/MAX_BYTES 与流式路径同语义）
- `packages/opencode/src/tool/read.ts:324` — `run()` 把 `params.encoding` 透传给 `lines()`
- `packages/opencode/src/tool/read.txt:15` — 文档化 encoding 参数
- `packages/opencode/test/tool/read.test.ts:4,629-653` — 2 个新测试：GBK 编码 + 显式 `encoding: "gbk"` 正确解码；不传参时 GBK 字节走 utf-8 解码不出中文
- `packages/opencode/test/tool/__snapshots__/parameters.test.ts.snap:274-304` — 同步 read 工具 JSON Schema 快照（新增 `encoding` 字段）

## 怎么验证的
- `bun test test/tool/read.test.ts test/tool/encoding.test.ts test/tool/parameters.test.ts` — 126 pass / 3 fail（3 个失败全部为预存在：write 快照缺少 `encoding` 字段、Windows 平台 external_directory 权限路径规范化 2 个）
- `bun typecheck` — 本次变更文件无新增错误

## 顺手发现（可选，不阻塞）
- `parameters.test.ts` 中 write 工具的 JSON Schema 快照缺 `encoding` 字段（预存在，与本次无关；本 PR 不顺手改）
- 旧 read tool 的 `lines()` 一直硬编码 `TextDecoder("utf-8")`——意味着 read tool 实际上从未真正支持过非 utf-8 文件读取，本特性是第一次补齐

## 相关背景
- 参照同形状姊妹特性 `features/2026-05-29-write-tool-encoding-param/`
- 底层编码/BOM/fallback 基础设施来自 `features/2026-06-02-extend-encoding-bom-fallback/`（`Bom.readFileWithEncoding` + `WriteEncodingError` + `normalizeEncoding`）
- 需求边界遵循 `requirements/encoding-support.md`（仅 utf-8/utf-16/gbk/gb18030；不支持其他编码）
