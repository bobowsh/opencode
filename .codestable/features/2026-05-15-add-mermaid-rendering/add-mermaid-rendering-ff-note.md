---
doc_type: feature-ff-note
feature: 2026-05-15-add-mermaid-rendering
date: 2026-05-15
tags: ["mermaid", "markdown", "diagram"]
---

## 做了什么
Markdown 组件支持渲染 ` ```mermaid ` ` ` 代码块为图，使用 mermaid 库在浏览器端动态渲染。

## 改了哪些
- `packages/ui/src/components/markdown.tsx` — 新增 `transformMermaidHtml()` 将 mermaid 代码块转为 `<div class="mermaid">`；新增 `getMermaid()` 动态导入并初始化 mermaid；解析管线中在 marked 之后调用转换；DOM 更新后调用 `mermaid.run()` 渲染
- `packages/ui/src/components/markdown.css` — 新增 `.mermaid` 容器样式，支持横向滚动和居中
- `packages/ui/package.json` — 新增 `mermaid` 依赖（~4MB，动态导入不增大主 bundle）

## 怎么验证的
- typecheck 通过
- 断网环境下无法完整 tauri build 验证，但逻辑上：marked 输出 ` ```mermaid `  的 `<pre><code>` → `transformMermaidHtml` 替换为 `<div class="mermaid">` → morphedom 应用更新 → `renderMermaid` 调用 `mermaid.run()` 将 div 渲染为 SVG
