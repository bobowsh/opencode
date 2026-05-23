---
doc_type: issue-fix
issue: md-preview
status: committed
severity: P2
summary: 打开 .md 文件预览功能消失，显示源码而非渲染后的预览
tags: [markdown, preview, file-tab, mermaid, regex]
root_cause:
  - 新增 file-tab-content.tsx 后未更新 session-side-panel.tsx 的导入路径
  - extractMermaidBlocks 正则未考虑围栏代码块缩进（markdown 允许最多3空格）
fix_type: multi-file
fixed_files:
  - packages/app/src/pages/session/session-side-panel.tsx
  - packages/ui/src/components/markdown.tsx
---

# Markdown 预览消失 + Mermaid 不渲染修复记录

## 问题 1：预览界面完全消失

### 根因

`packages/app/src/pages/session/session-side-panel.tsx:26` 中 `FileTabContent` 的导入指向了 `file-tabs.tsx`，但该文件中只有一个**旧的 `FileTabContent`**，不含 markdown 预览逻辑。

**正确的文件**是 `file-tab-content.tsx`（commit `14f0490b7` 新增），内含完整的 markdown 预览组件（`renderMarkdownPreview`、`renderMarkdownToolbar`、`viewMode` 切换等），但从未被实际引用。

### 修复

`session-side-panel.tsx:26` 一行导入路径修正。

## 问题 2：Mermaid 图表不渲染（显示为原始代码）

### 根因

`packages/ui/src/components/markdown.tsx:80` 中 `extractMermaidBlocks` 的正则 `/```mermaid\s*\n([\s\S]*?)```/g` **不支持缩进的围栏代码块**。

Markdown 规范（含 marked/gfm）允许围栏代码块前方最多 3 个空格缩进，例如：
```
  ```mermaid
  graph TD
    A-->B
  ```
```

但原正则要求反引号必须在行首，缩进的 ` ```mermaid ` 不匹配，被 marked 当作普通代码块渲染。

### 修复

正则改为 `/^[ \t]{0,3}```mermaid\s*\n([\s\S]*?)^[ \t]{0,3}```/gm`，添加 `^[ \t]{0,3}` 前缀和 `m` 多行标志。

通过 5 种场景测试验证（无缩进 / 2空格 / 3空格 / Windows换行符 / 无空行）。

## 验证

- `bun typecheck` — 通过
- `packages/app build` — 通过
- mermaid 管道单元测试 — 5/5 PASS

## 影响范围

两处改动均孤立：

- 导入路径变更：组件接口一致（`props: { tab: string }`），业务逻辑不变
- 正则变更：只扩展了匹配范围，不改变已匹配内容的处理逻辑

## 预防措施

1. 新增文件接管已有组件的导出时，须 grep 全仓搜索旧导入路径，确保全部更新
2. 解析 markdown 围栏语法时，正则必须考虑 `[ \t]{0,3}` 缩进前缀（与 marked 行为一致）
