---
doc_type: feature-design 
feature: 2026-05-13-preview-edit-and-save 
status: approved 
summary: 桌面版 Tauri 预览页面支持所见即所得编辑与保存功能 
tags: [desktop, tauri, preview, edit, save, wysiwyg] 
requirement: ""  
---

# 预览页面编辑与保存 — 方案设计

> Stage 1 | 2026-05-13 | 下一步：实现

## 第 0 节 — 范围与约定

### 0.1 需求摘要

**要解决的真问题**：桌面版（Tauri）用户在右侧文件树/文件列表中打开文件查看内容后，如需修改必须切换到外部编辑器，流程割裂。本功能让用户在预览页直接编辑文件内容并保存。

**核心行为**：
1. 文件打开到标签页后，内容区域默认即可编辑（所见即所得）
2. 用户编辑内容时，自动保存草稿到内存缓存
3. 右下角浮动提示显示草稿状态，提供"提交"和"回退"操作
4. 点击"提交"写入磁盘，点击"回退"丢弃草稿恢复磁盘内容
5. 非文本文件保持只读预览

**成功标准**：
- 在 `packages/app` 中打开文本文件后，内容区域可输入/修改
- 编辑时可见浮动提示条，标记"草稿已保存"
- 点击"提交"后文件内容实际写入磁盘
- 点击"回退"后内容恢复为磁盘版本
- 不引入额外 3P 依赖

**明确不做**：
- 不支持非文本文件（图片/PDF/二进制）的编辑
- 不支持多标签同时编辑保存的冲突检测（第一次实现走单标签流）
- 不引入外部代码编辑器（如 Monaco/CodeMirror）——直接用 contenteditable 或 textarea
- 不做实时语法高亮下的光标准确定位优化（第一次实现优先确保功能可用）
- Markdown 预览模式下不能编辑（仅渲染展示）

### 0.4 Markdown 双模式说明

对所有打开的文本文件，统一判定是否为 Markdown（`.md` / `.mdx` / `.markdown`）：

| 文件类型 | 默认模式 | 模式切换 | 编辑方式 |
|---------|---------|---------|---------|
| Markdown | 预览模式 | 源码 <=> 预览 | 源码模式下编辑原始 Markdown 文本 |
| 其他文本 | 编辑模式 | 无切换 | 直接编辑文件内容 |

### 0.2 术语约定

| 术语 | 含义 |
|------|------|
| draft | 用户编辑过程中未提交到磁盘的内容，存储在内存中 |
| submit | 将 draft 内容写入磁盘的操作 |
| revert | 丢弃 draft，恢复到磁盘内容的操作 |
| floating bar | 编辑时右下角浮动的状态/操作提示条 |

### 0.3 复杂度档位

走默认档位——单一子系统内的界面功能增强，不涉及跨模块数据流重构。

---

## 第 1 节 — 决策与约束

### 1.1 功能放在哪儿

本功能位于 **packages/app** — 它是桌面版和 Web 版共享的前端代码。修改集中在：
- `packages/app/src/pages/session/file-tabs.tsx` — 文件标签内容渲染，核心修改点
- `packages/app/src/context/file.tsx` — 添加 draft 状态管理和 write 方法
- `packages/app/src/context/file/types.ts` — 扩展 FileState 支持 draft

**为什么不放 packages/ui**：draft 状态和保存逻辑涉及 SDK 调用和业务编排，放在 app 层更合理。UI 层只暴露浮动条组件。

**为什么不放 packages/desktop**：文件预览功能实现在 app 层，desktop 只是 Tauri 壳。

### 1.2 不做什么

- 不做多标签同时编辑的冲突检测
- 不做 git 级别的版本管理（draft 只是纯内存缓存）
- 不修改 packages/desktop 的代码
- 不引入外部编辑器库
- 不做自动保存草稿的持久化（关闭页面后草稿丢失）

### 1.3 关键约束

- 文件写入必须通过 SDK 层，不能直接调用 fs API（保持架构分层）
- draft 状态与 FileProvider 的生命周期绑定，切换项目/目录时自动清空
- 浮动条只出现在有 draft 的文件标签上

---

## 第 2 节 — 现状与变化

### 2.1 名词层

#### 现状

`FileState` (`packages/app/src/context/file/types.ts`)

```typescript
export type FileState = {
  path: string
  name: string
  loaded?: boolean
  loading?: boolean
  error?: string
  content?: FileContent
}
```

文件内容通过 `sdk.client.file.read()` 读取，`content.content` 为文件文本字符串。

文件渲染入口：`FileTabContent` (`packages/app/src/pages/session/file-tabs.tsx`) 中通过 `<Dynamic component={fileComponent}>` 渲染只读文件视图。

#### 变化

**扩展 FileState** — 添加 draft 字段：

```typescript
export type FileState = {
  path: string
  name: string
  loaded?: boolean
  loading?: boolean
  error?: string
  content?: FileContent
  // 新增
  draft?: string          // 编辑草稿内容（非 null 时表示有未提交的修改）
  saving?: boolean        // 正在写入磁盘
  savedAt?: number        // 最后提交时间戳
}
```

**新增类型** — 文件保存操作的结果 + Markdown 模式定义：

```typescript
export type FileWriteResult = { ok: true } | { ok: false; error: string }

export type MarkdownViewMode = "source" | "preview"
```

**新增 SDK 端点** — `sdk.client.file.write()`：

```typescript
// packages/opencode/src/v2/file.ts — 新增 API 端点
// Request: { path: string, content: string }
// Response: { success: boolean }
```

> 现状：`packages/app/src/context/file.tsx` 仅读取文件（`load()` → `sdk.client.file.read()`）。写入需要新增后端路由和 SDK 生成。

### 2.2 编排层

#### 现状 (Mermaid)

```mermaid
flowchart LR
    A[用户点击文件树文件] --> B[FileTabContent 渲染]
    B --> C[fileComponent 只读渲染]
    C --> D[sdk.client.file.read]
    D --> C
```

#### 变化

##### 非 Markdown 文本文件

```mermaid
flowchart LR
    A[用户打开文件] --> B[加载内容 + 初始化 draft 为空]
    B --> C[可编辑内容区域]
    C --> D{用户输入}

    D --> E[自动保存草稿到内存]
    E --> F[浮动条显示: 草稿已保存]
    F --> C

    D --> G[用户点击'提交']
    G --> H[sdk.client.file.write]
    H --> I{写入结果}
    I -- 成功 --> J[清除 draft 状态]
    J --> K[浮动条消失]
    I -- 失败 --> L[浮动条显示错误]

    D --> M[用户点击'回退']
    M --> N[清除 draft]
    N --> O[重新加载文件内容]
    O --> K
```

##### Markdown 文件（双模式）

```mermaid
flowchart LR
    A[用户打开 .md 文件] --> B[判断为 Markdown]
    B --> C{当前模式}

    C -- 预览（默认） --> D[渲染 Markdown 为 HTML]
    D --> E[展示渲染结果]
    E --> F{用户操作}
    F -- 点击"源码"按钮 --> G[切换为源码模式]
    G --> H

    C -- 源码 --> H[可编辑源码区域]
    H --> I{用户输入}
    I --> J[自动保存草稿到内存]
    J --> K[浮动条显示: 草稿已保存]
    K --> H

    I --> L[点击"预览"按钮切换到预览模式]
    L --> M[用草稿内容（或已提交内容）渲染 Markdown]
    M --> E

    F -- 提交 --> N[sdk.client.file.write]
    F -- 回退 --> O[清除 draft + 重新加载]
```

关键编排变化：

1. **`FileTabContent`**：新增编辑模式控制。内容区域改为可编辑（`textarea` / `contenteditable`），绑定 `onInput` 写入 draft
2. **`FileProvider`**：新增 `setDraft(file, content)` / `submitDraft(file)` / `revertDraft(file)` 三个方法
3. **浮动条组件**：新建 `FileSaveBar` 组件，嵌入 `FileTabContent`，监听 draft 状态
4. **右键菜单**：在内容区域增加右键菜单项"提交"和"回退"
5. **后端新增**：在 `packages/opencode` 新增文件写入 API 端点，注册到路由

### 2.3 挂载点清单

删掉这一项 feature 就消失的挂载点（3-5 条）：

| # | 挂载点 | 位置 | 说明 |
|---|--------|------|------|
| 1 | 内容区域可编辑 | `file-tab-content.tsx` `renderFile()` | 编辑入口，没有编辑就不存在 |
| 2 | draft 状态管理 | `file.tsx:FileProvider` | 没有了 draft 就无法追踪编辑状态 |
| 3 | 浮动保存条 | 新组件 `file-save-bar.tsx` | 没有了就无法提交/回退 |
| 4 | 文件写入 API | `packages/opencode` 后端 | 没有了就无法保存到磁盘 |
| 5 | Markdown 模式切换 | `file-tab-content.tsx` + `markdown-mode-toggle.tsx` | 没有了 Markdown 文件就只有源码编辑，无法预览 |

### 2.4 推进策略

按 paradigm 维度切片：

**第 1 步：后端 — 文件写入 API**（2-3 小时）
- 在 `packages/opencode/src/v2/` 新增 `file.ts`，暴露 `writeFile` 端点
- 注册到路由系统
- 重新生成 SDK
- 退出信号：`packages/opencode` 测试通过，`sdk.client.file.write()` 可用

**第 2 步：核心 — draft 状态管理**（2-3 小时）
- 扩展 `packages/app/src/context/file/types.ts` — FileState 加 draft 字段，新增 `MarkdownViewMode` 类型
- 扩展 `packages/app/src/context/file.tsx` — 新增 `setDraft` / `submitDraft` / `revertDraft` 方法
- 退出信号：FileProvider 提供 draft 相关方法且类型正确

**第 3 步：UI — 可编辑内容 + Markdown 双模式 + 浮动条**（4-5 小时）
- 修改 `file-tab-content.tsx` 内容渲染逻辑：
  - 判断是否为 Markdown（按扩展名）
  - Markdown → 默认预览模式（Markdown 渲染），可切源码模式
  - 其他文本文件 → 直接可编辑
- 新建 `markdown-mode-toggle.tsx` 工具栏按钮（源码/预览切换）
- 新建 `file-save-bar.tsx` 浮动条组件
- Markdown 源码模式下复用浮动条
- 嵌入右键菜单支持
- 退出信号：手动测试 Markdown 预览/源码切换正确、浮动条出现、提交/回退可用

**第 4 步：测试**（1 小时）
- 单元测试：draft 状态管理逻辑
- 手动测试：完整流程（打开文件→编辑→提交/回退）

### 2.5 结构健康度与微重构

**评估对象一（文件级）：`packages/app/src/pages/session/file-tabs.tsx`**

现状：单文件 457 行，包含 `FileCommentMenu`, `createScrollSync`, `FileTabContent` 三个职责，`FileTabContent` 本身已接近 300 行（含文件渲染/评论/搜索）。新增编辑逻辑后大概率超过 500 行。

**评估结论：做微重构（拆文件）**

- 将 `FileTabContent` 组件拆出到独立文件：`packages/app/src/pages/session/file-tab-content.tsx`
- `createScrollSync` 也拆出到 `packages/app/src/pages/session/file-scroll-sync.ts`
- `file-tabs.tsx` 只保留 `FileCommentMenu` 和导出 `FileTabContent`（从新文件 re-export）
- 验证：TypeScript 编译通过，`import` 路径更新

**评估对象二（目录级）：`packages/app/src/pages/session/`**

现状：该目录已有 19 个文件，包含各种职责（composer/terminal/review/tabs 等），新增 `file-tab-content.tsx` 和 `file-save-bar.tsx` 是合理的。

**评估结论：不做目录级微重构**——该目录本身就是按 session 功能聚合的。

**微重构方案（前提步骤）：**
1. 创建 `packages/app/src/pages/session/file-tab-content.tsx` — 从 `file-tabs.tsx` 搬移 `FileTabContent` 组件（含 `buildPreview`, `addCommentToContext`, `updateCommentInContext`, `removeCommentFromContext`, `FileTabContent`）
2. 创建 `packages/app/src/pages/session/file-scroll-sync.ts` — 搬移 `createScrollSync` 函数
3. `file-tabs.tsx` 从新文件 re-export `FileTabContent`
4. 更新 `session-side-panel.tsx` 的 import 路径

**超出范围的观察**：无。本次仅按"只搬不改行为"原则拆文件，符合 micro-refactor 边界。

---

## 第 3 节 — 验收契约

### 3.1 正常场景

| # | 场景 | 输入/触发 | 期望结果 |
|---|------|-----------|----------|
| 1 | 打开文本文件 | 点击文件树中的 .ts 文件 | 文件内容显示在标签页，内容区域可输入 |
| 2 | 打开 Markdown 文件 | 点击文件树中的 .md 文件 | 默认以预览模式显示（渲染后的 HTML），内容区域不可编辑，顶部显示"源码"按钮 |
| 3 | Markdown 切换到源码模式 | 点击"源码"按钮 | 显示原始 Markdown 文本，内容区域可编辑 |
| 4 | Markdown 编辑后切回预览 | 在源码模式下编辑，点击"预览"按钮 | 预览区使用已编辑的草稿内容渲染，展示最新效果 |
| 5 | Markdown 预览时切换回源码 | 在预览模式下点击"源码" | 切换到源码模式，内容为当前已加载的文件内容 |
| 6 | 编辑普通文本内容 | 在 .ts 文件内容区域输入文字 | 输入即时显示，无延迟，页面不卡顿 |
| 7 | 自动保存草稿 | 编辑内容后等待 1 秒 | 右下角浮动条显示"草稿已保存 ✓" |
| 8 | 提交保存 | 点击浮动条"提交"按钮 | 内容写入磁盘，浮动条消失，文件变为已保存状态 |
| 9 | 回退修改 | 点击浮动条"回退"按钮 | 内容恢复为磁盘版本，浮动条消失，draft 清空 |
| 10 | 编辑后进行第二次提交 | 提交保存后再次编辑并提交 | 第二次提交成功，内容覆盖磁盘 |

### 3.2 边界场景

| # | 场景 | 输入/触发 | 期望结果 |
|---|------|-----------|----------|
| 11 | 打开 .mdx 文件 | 点击文件树中的 .mdx 文件 | 默认预览模式，切换源码后 Markdown 部分正常渲染 |
| 12 | 打开大文件 | 点击 5000+ 行的大文本文件 | 内容可编辑 / 预览，性能无明显下降 |
| 13 | 连续快速编辑 | 快速连续输入字符 | 草稿正常保存（防抖 300ms），不丢字 |
| 14 | 右键菜单（非 Markdown） | 在可编辑区域右键 | 右键菜单中出现"提交"和"回退"选项（有 draft 时） |
| 15 | 右键菜单（Markdown 预览） | 在预览区域右键 | 显示标准浏览器右键菜单，无编辑相关选项 |
| 16 | Markdown 源码模式下右键 | Markdown 源码可编辑区域右键 | 显示"提交"和"回退"选项（有 draft 时） |
| 17 | 预览到源码快速切换 | 连续快速点击"预览"/"源码"按钮 | 切换流畅，无白屏，状态保持 |
| 18 | 源码编辑后直接切换到预览 | 编辑完不保存草稿直接点预览 | 预览使用当前编辑器中的内容渲染 |

### 3.3 错误场景

| # | 场景 | 输入/触发 | 期望结果 |
|---|------|-----------|----------|
| 19 | 提交失败（磁盘权限） | 只读文件，点击提交 | 浮动条显示错误信息"无法写入文件"，内容保留 |
| 20 | 提交失败（文件被删除） | 磁盘文件已不存在，点击提交 | 错误提示"文件不存在"，内容保留在编辑区 |
| 21 | 文件被外部修改 | 编辑中有外部程序修改了文件 | 无需检测冲突（明确不做），下次提交直接覆盖 |
| 22 | 打开非文本文件 | 点击图片/PDF 文件 | 保持只读预览，内容区域不可编辑 |
| 23 | Markdown 渲染失败 | 打开一个格式混乱的 .md 文件 | 预览模式显示原始内容或错误占位，源码模式仍可用 |

### 3.4 明确不做验收（反向核对）

| # | 场景 | 说明 |
|---|------|------|
| 24 | 标签页关闭时提示未保存 | 简版不实现，draft 丢失用户自行负责 |
| 25 | Git 自动 commit | 本功能只涉文件系统写入，不做 git 操作 |
| 26 | 多标签同时编辑时的冲突检测 | 不实现，存在竞态风险但当前用例可接受 |
| 27 | Markdown 预览模式下编辑 | 预览仅用于查看渲染效果，不可编辑 |

---

## 第 4 节 — 上下文输入来源

### 4.1 输入文档

- **Brainstorm note**: `.codestable/features/2026-05-13-preview-edit-and-save/preview-edit-and-save-brainstorm.md`
- **CodeStable Architecture**: `.codestable/architecture/ARCHITECTURE.md`（骨架，待补充）

### 4.2 相关代码位置

| 文件 | 说明 |
|------|------|
| `packages/app/src/pages/session/file-tabs.tsx` | FileTabContent 组件 → 核心修改点 |
| `packages/app/src/context/file.tsx` | FileProvider → 添加 draft 管理 |
| `packages/app/src/context/file/types.ts` | FileState 类型定义 |
| `packages/app/src/components/session/session-sortable-tab.tsx` | 标签页排序 |
| `packages/ui/src/` | 可能需要 UI 组件支持 |
| `packages/opencode/src/v2/` | 后端 API 端点新增 |

### 4.3 挂载点与变动文件汇总

| 文件 | 改动量 | 说明 |
|------|--------|------|
| `packages/app/src/context/file/types.ts` | +12 行 | 扩展 FileState，新增 FileWriteResult + MarkdownViewMode |
| `packages/app/src/context/file.tsx` | +35 行 | 新增 setDraft/submitDraft/revertDraft |
| `packages/app/src/pages/session/file-tab-content.tsx` | ~200 行 | 从 file-tabs.tsx 拆出 FileTabContent，新增可编辑逻辑 + Markdown 双模式 |
| `packages/app/src/pages/session/file-scroll-sync.ts` | ~70 行 | 从 file-tabs.tsx 拆出 createScrollSync |
| `packages/app/src/pages/session/file-save-bar.tsx` | ~80 行 | 新建浮动条组件 |
| `packages/app/src/pages/session/markdown-mode-toggle.tsx` | ~40 行 | 新建 Markdown 模式切换按钮组件 |
| `packages/app/src/pages/session/file-tabs.tsx` | -300 行 | 拆出后只保留 FileCommentMenu |
| `packages/opencode/src/v2/file.ts` | ~40 行 | 新增文件写入 API |
| SDK 自动生成 | | 重新生成 client SDK |

### 4.4 卸载说明

特征删除需拔除的点：
1. 删除 `file-save-bar.tsx`、`markdown-mode-toggle.tsx` 及引用
2. 删除 `file.tsx:FileProvider` 中 `setDraft/submitDraft/revertDraft` 方法
3. 删除 `file-tab-content.tsx` 中的可编辑渲染和 Markdown 双模式逻辑（回退到只读 Dynamic component）
4. 恢复 `FileState` 原类型
5. 删除后端文件写入 API 端点