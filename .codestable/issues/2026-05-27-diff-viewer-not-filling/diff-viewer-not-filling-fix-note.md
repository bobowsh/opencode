---
doc_type: issue-fix
issue: diff-viewer-not-filling
date: 2026-05-27
severity: P3
status: fixed
summary: Diff Viewer 内容区未纵向撑满，底部留白
tags:
  - diff-viewer
  - layout
  - tui
---

# Diff Viewer 内容区未撑满修复记录

## 问题

合并 v1.15.10 后，Diff Viewer 审查页面内容没有撑满整个终端高度，底部出现空白。

## 根因

`diff-viewer.tsx` 中 diff 加载后渲染的 `<PanelGroup axis="x">` 缺少纵向撑满属性。其父级 `<box flexGrow={1} minHeight={0}>` 在 outer PanelGroup(axis="y") 中正确分配了高度，但 PanelGroup 自身 `height` 由内容决定，没有填充父级空间。

对比修复前，其他 Match 分支（loading / empty / error）都正确使用了 `box flexGrow={1}` 来撑满，只有 `!diff.loading` 分支漏了。

## 修复

**文件**: `packages/opencode/src/cli/cmd/tui/feature-plugins/system/diff-viewer.tsx:693`

```diff
- <PanelGroup axis="x">
+ <PanelGroup axis="x" flexGrow={1} minHeight={0}>
```

`flexGrow={1}` 让 PanelGroup 在纵向分配剩余空间，`minHeight={0}` 防止内容溢出时布局异常（与同级 Match 分支保持一致）。

## 验证

- `bun run typecheck` 通过
- 布局语义与 loading / empty / error 分支一致（均使用 `flexGrow={1}`）
