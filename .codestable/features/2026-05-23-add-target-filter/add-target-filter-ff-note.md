---
doc_type: feature-ff-note
feature: add-target-filter
date: 2026-05-23
requirement:
tags: [build, cli]
---

## 做了什么
给 `packages/opencode/script/build.ts` 添加 `--target` 参数，允许用户指定仅编译特定平台目标，避免每次都编译全部 15 个变体。

## 改了哪些
- `packages/opencode/script/build.ts:57-72` — 添加 `--target` 参数解析和 `targetName` 辅助函数，将逗号分隔的平台名转为 Set 过滤器
- `packages/opencode/script/build.ts:163-184` — `targets` 过滤逻辑前置：`targetFilterSet` 优先于 `singleFlag`/全量

## 怎么验证的
`bun --check script/build.ts` 解析通过，`bun build --no-bundle` 编译成功无报错。

## 顺手发现（可选，不阻塞）
无
