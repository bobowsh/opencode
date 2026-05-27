---
doc_type: issue-fix
issue: diff-viewer-not-filling
date: 2026-05-27
severity: P3
status: fixed
summary: 文件预览内容区未纵向撑满，源码编辑区域底部留白
tags:
  - layout
  - session
  - diff-viewer
  - file-preview
---

# 文件预览内容区未撑满修复记录

## 问题

合并 v1.15.10 后，文件列表中打开源码文件预览时，编辑区域没有撑满可用空间，底部留白。Markdown 文件预览正常。

## 根因

两处独立的布局缺失：

### 1. 文件预览（Session 页面）

`file-tab-content.tsx` 中非 markdown 文件的 `<textarea>` 有 `flex-1` class，但其父容器缺少 flex 布局声明，导致 `flex-1` 未生效。textare 仅靠 `min-h-[200px]` 决定高度，内容少时底部留白。

对比 markdown 文件的分支，外层正确包了 `<div class="flex h-full flex-col">`。

### 2. Diff Viewer（TUI）

`diff-viewer.tsx` 中 diff 加载后渲染的 `<PanelGroup axis="x">` 缺少纵向撑满属性。其父级 `<box flexGrow={1} minHeight={0}>` 在 outer PanelGroup(axis="y") 中正确分配了高度，但 PanelGroup 自身 `height` 由内容决定，没有填充父级空间。

其他 Match 分支（loading / empty / error）都正确使用了 `box flexGrow={1}` 来撑满，只有 `!diff.loading` 分支漏了。

## 修复

### 修复 1：Session 文件预览

**文件**: `packages/app/src/pages/session/file-tab-content.tsx:409`

```diff
  // For non-markdown files, show editable textarea
  return (
    <div class="relative overflow-hidden pb-40">
+      <div class="flex h-full flex-col">
          <textarea
            value={source}
            class="flex-1 min-h-[200px] ..."
          />
+      </div>
      <FileSaveBar />
    </div>
  );
```

`<div class="flex h-full flex-col">` 使父容器成为 flex 容器，`flex-1` 才能让 textarea 填满剩余空间。

### 修复 2：Diff Viewer TUI

**文件**: `packages/opencode/src/cli/cmd/tui/feature-plugins/system/diff-viewer.tsx:693`

```diff
- <PanelGroup axis="x">
+ <PanelGroup axis="x" flexGrow={1} minHeight={0}>
```

`flexGrow={1}` 让 PanelGroup 在纵向分配剩余空间，`minHeight={0}` 防止内容溢出时布局异常。

## 验证

- `bun run typecheck`（packages/opencode）通过
- 布局语义与 markdown 文件预览分支一致
