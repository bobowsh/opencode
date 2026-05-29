---
doc_type: feature-ff-note
feature: write-tool-encoding-param
date: 2026-05-29
requirement: ""
tags: [encoding, write-tool, gbk, utf-8]
---

## 做了什么
为 write 工具添加 `encoding` 参数，允许用户在调用时显式指定文件编码（如 `gbk`、`utf-8`）。不指定时保持原有逻辑（按文件扩展名自动判断或从配置读取）。

## 改了哪些
- `packages/opencode/src/tool/write.ts` — Parameters 增加 `encoding?: string` 可选字段，execute 时优先使用 params.encoding 覆盖检测到的编码
- `packages/opencode/test/tool/write-encoding.test.ts` — 增加 2 个测试用例验证显式 encoding 参数的覆盖行为

## 怎么验证的
单元测试：40 个测试全部通过（write-encoding 24 个 + encoding 16 个），typecheck 通过。

## 顺手发现（可选，不阻塞）
- write tool 的描述文档 (write.txt) 需要同步更新让模型知道可以使用 encoding 参数