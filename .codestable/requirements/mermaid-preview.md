---
doc_type: requirement
slug: mermaid-preview
pitch: opencode 能直接渲染 Markdown 里的流程图，预览即所见
status: current
last_reviewed: 2026-05-23
implemented_by: []
tags: [mermaid, markdown, diagram, preview]
---

# Markdown 中嵌入图表渲染

## 用户故事

- 作为一个写技术文档的人，我希望在 Markdown 里嵌 `` ```mermaid `` 写完就能看到图表长什么样，而不是切出去找在线渲染器。
- 作为一个用 opencode 桌面版审 PR 的人，我希望预览页面直接显示流程图，而不是看一串代码脑补拓扑关系。
- 作为一个维护架构文档的人，我希望改完图表代码后切一下预览模式就能确认改对了，而不是 commit 完才发现语法有错。

## 为什么需要

Markdown + Mermaid 是技术文档写图表的事实标准，但体验链路是割裂的——你在编辑器里写，然后刷新浏览器、或者开一个在线工具才能看到图长什么样。每改一次都要跳出去验证，写文档的节奏就断了。

## 怎么解决

opencode 桌面版打开 .md 文件后默认进入预览模式，Markdown 里的 `` ```mermaid `` 代码块会被替换为 `<div class="mermaid">` 容器，mermaid.js 在浏览器端把图渲染成内联 SVG。切换到源码模式修改后再切回预览，图自动刷新。不用离开编辑器。

## 边界

- 只支持 `` ```mermaid `` 代码块格式，不支持内联或外部 Mermaid 文件。
- 依赖浏览器端动态渲染，网络断开时 mermaid.js 无法加载（已缓存后可用）。
- 不导出/下载渲染后的图，只在预览页展示。
- 不处理 Mermaid 语法错误——按 mermaid.js 自身行为处理（可能在图上标红）。
- 只在桌面版（packages/app）的 Markdown 预览模式下生效，CLI 和 Web 版不涉及。
