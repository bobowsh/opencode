---
doc_type: feature-design
feature: 2026-06-05-session-header-v2-show-all-panel-toggles
status: approved
summary: V2 桌面布局右上角 4 个面板开关（status / terminal / review / file tree）默认全部显示且可操作；补齐 V2 缺失的 terminal + file tree 开关，并把 4 个 show* 默认值改为 true。
tags: [ui, session-header, v2, defaults]
---
# V2 Session Header 面板开关默认显示

## 0. 需求摘要

**目标用户**：V2 桌面布局（`platform.platform === "desktop" && settings.general.newLayoutDesigns()`）下的用户。

**核心行为**：

- V2 右上角常驻 4 个面板开关：状态（status）、终端（terminal）、审查（review）、文件树（file tree）。
- 4 个开关默认全部可见、可点击切换对应的面板。
- review 开关保持现状（无条件显示、无新增设置控制）。

**不做什么**：

- 不动 V1 路径（`isDesktopV2() === false`）的渲染与默认。
- 不新增 review 开关的设置项（保持无条件显示）。
- 不改 `newLayoutDesigns` 的默认（保持环境变量驱动 `VITE_OPENCODE_CHANNEL !== "prod"`）。
- 不改 `settings-general.tsx` 的 UI（默认值变化对用户透明；显式关闭过的用户保留其选择）。
- 不改 i18n 字符串（V1/V2 共用 `command.terminal.toggle` / `command.fileTree.toggle` / `command.review.toggle` / `status.popover.trigger`）。

**复杂度档位**（对照 `code-dimensions.md`）：

- 健壮性 L2、Structure inline-functions、性能 reasonable、可读性 team、可演进性 active、可观测性 logged、可测试性 testable。**无偏离默认**。

## 1. 决策与约束

### 1.1 范围与位置

- 改动落点限定在 V2 右上角 actions 区域：`packages/app/src/components/session/session-header.tsx` 里的 `SessionHeaderV2Actions`（行 531-555）。
- 默认值改动落点：`packages/app/src/context/settings.tsx` 里的 `defaultSettings.general`（行 109-124）。
- 涉及 `packages/ui/src/v2/components/icon.tsx` 的图标新增（V2 图标目录当前没有 `terminal` / `file-tree`）。

### 1.2 名词复用

- 复用现有 4 个 `command.*.toggle` i18n key，不新增。
- 复用现有 `view().terminal.opened()/.toggle()`、`view().reviewPanel.opened()/.toggle()`、`layout.fileTree.opened()/.toggle()`、`useTerminal().active()` / `focusTerminalById()`（V1 同款，不新增 helper）。
- 复用 `IconButtonV2` + `Icon as IconV2` 组件（V2 actions 现有 V1 不混用）。
- 复用 `TooltipKeybind`（与 V1 一致带快捷键提示）。

### 1.3 现状摘要（指向代码）

| 元素 | V1 现状 | V2 现状 |
|---|---|---|
| `status()` 取值 | `isDesktopV2 ? showStatus() : true` | 同上 |
| `term()` 取值 | `isDesktopV2 ? showTerminal() : true` | 同上 |
| `tree()` 取值 | `isDesktopV2 ? showFileTree() : true` | 同上 |
| `search()` 取值 | `isDesktopV2 ? showSearch() : true` | 同上 |
| `SessionHeaderV2Actions` 渲染 | — | 仅 `StatusPopoverV2`（gated by `statusVisible`） + review IconButtonV2 |
| V1 actions 行 441-509 渲染 | status / term / review / tree 4 个开关 | — |
| V2 图标目录 | — | 缺 `terminal`、`file-tree` |
| 默认值（`defaultSettings.general`） | — | `showFileTree/showSearch/showStatus/showTerminal = false` |

V1 路径下 4 个开关的 `<Show when={...}>` 实际恒为真（fallback `true`），所以 V1 看起来"全在"。问题集中在 V2：只有 2 个开关、且 status 默认关。

### 1.4 V1 不动，但有一个"语义冗余"待观察

V1 的 `<Show when={status() / term() / tree()}>` 永远为真。改动后这些 `<Show>` 还是恒真。**不在本次范围**——保留冗余让 V1 行为不变；是否后续清理归 `cs-refactor`。

## 2. 设计

### 2.1 名词层（现状 → 变化）

#### 2.1.1 `SessionHeaderV2Actions` 组件

- **现状**：`packages/app/src/components/session/session-header.tsx:531-555`，只接受 `SessionHeaderV2ActionsState` 并渲染 status + review 两个图标按钮。状态字段：`statusVisible / statusLabel / reviewLabel / reviewKeybind / reviewOpened / onReviewToggle`。
- **变化**：
  - 状态对象扩展为 `termVisible / termLabel / termKeybind / termOpened / onTermToggle / treeVisible / treeLabel / treeKeybind / treeOpened / onTreeToggle`。
  - 渲染顺序（从左到右）：`status | terminal | review | file tree`，与 V1 行 441-509 顺序保持一致（status 在最左、file tree 在最右）。
  - 新增 terminal / file tree 两个 `IconButtonV2`（variant、size、aria 属性照 V1 review 模板）。

#### 2.1.2 `defaultSettings.general` 默认值

- **现状**：`packages/app/src/context/settings.tsx:114-118`，`showFileTree / showSearch / showStatus / showTerminal` 全部 `false`。
- **变化**：4 个值统一改为 `true`（行 114、116、117、118）。

#### 2.1.3 V2 图标目录

- **现状**：`packages/ui/src/v2/components/icon.tsx:3-60`，icons 表只有 14 个：edit / folder-add-left / grid-plus / help / sidebar-right / status / status-active / magnifying-glass / menu / plus / settings-gear / xmark-small / outline-chevron-down / outline-dots。
- **变化**：新增 `terminal` 与 `file-tree` 两个 entry（body 与 viewBox 取自 V1 对应图标 `packages/ui/src/icon*`，需要 implement 阶段用 `read` 读出 V1 的 source SVG 内容后粘贴到 V2 sprite 模板里）。
  - `terminal-active` 与 `file-tree-active` 也同步新增（按下态）。
  - 行为保持与 V1 一致：`name={opened() ? "*-active" : "*"}`。

#### 2.1.4 命令快捷键（保持）

- `terminal.toggle`、`fileTree.toggle`、`review.toggle` 的 keybind 注册已存在于 `packages/app/src/context/command.tsx`（line 16 周围）。V2 复用于 `TooltipKeybind.keybind`，不需新注册。

### 2.2 编排层（现状 → 变化）

#### 2.2.1 主流程

```mermaid
flowchart LR
  subgraph V2[R2 右上角 Portal]
    A[SessionHeaderV2Actions] --> B[StatusPopoverV2]
    A --> C[Term IconButtonV2]
    A --> D[Review IconButtonV2]
    A --> E[FileTree IconButtonV2]
  end

  subgraph Handlers
    C -- onClick --> F[view.terminal.toggle + focus]
    D -- onClick --> G[view.reviewPanel.toggle]
    E -- onClick --> H[layout.fileTree.toggle]
  end

  subgraph StateSource[v2ActionsState memo]
    S1[settings.general.showStatus/Terminal/FileTree] --> A
    S2[view.terminal.opened / view.reviewPanel.opened / layout.fileTree.opened] --> A
    S3[command.keybind terminal.toggle / fileTree.toggle / review.toggle] --> A
  end
```

#### 2.2.2 关键编排步骤（按 paradigm 维度）

1. **编排骨架**（`session-header.tsx`）：
   - 扩展 `v2ActionsState` memo，新增 terminal / file tree 字段（visibility、label、keybind、opened、onToggle handler）。
   - `toggleTerminal` / `onFileTreeToggle` handler 复用 V1 同款语义：terminal toggle 后若开则 focus；file tree toggle 直接调用 `layout.fileTree.toggle()`。
2. **计算节点**（`SessionHeaderV2Actions`）：
   - 在 `<div class="flex items-center gap-0">` 里按 status → terminal → review → file tree 顺序追加两个 `TooltipKeybind > IconButtonV2`。
   - 复用 V1 review 的 `aria-expanded / aria-controls / aria-label` 三件套。
3. **持久化**（`settings.tsx`）：
   - 修改 `defaultSettings.general` 的 4 个字段为 `true`。`withFallback` 保持不变（store 里有就以 store 为准）。
4. **图标资源**（`packages/ui/src/v2/components/icon.tsx`）：
   - 在 `icons` 表里加 4 个 entry（terminal / terminal-active / file-tree / file-tree-active），body 与 viewBox 从 V1 同名图标搬运。

### 2.3 挂载点（按"删了它 feature 是否消失"判据）

1. `session-header.tsx:SessionHeaderV2Actions` 的 terminal / file tree 两个按钮：删了 → V2 右上角少两个开关 → feature 失效。**保留**。
2. `session-header.tsx:v2ActionsState` 的 `termVisible` / `treeVisible` 字段及对应 handler：删了 → 开关不被驱动。**保留**。
3. `settings.tsx:defaultSettings.general.showFileTree/showStatus/showTerminal/showSearch` 默认值：删了 → 新用户拿不到默认开。**保留**。
4. `packages/ui/src/v2/components/icon.tsx` 的 `terminal` / `file-tree` 图标 entry：删了 → V2 渲染异常。**保留**。
5. （**不挂**）`settings-general.tsx` 里的 4 个 `Switch`：默认从 false 变 true 不影响其显示状态，因为 `withFallback` 以 store 为准，store 没存就是 `true`。**不挂**——保留为"用户改回 false"的退路。

### 2.4 推进策略（implement 阶段切 4 步，每步独立验证）

1. **图标资源**——`packages/ui/src/v2/components/icon.tsx` 加 4 个 entry，typecheck 通过 + 单元渲染可显示。
2. **V2 actions 扩展**——`session-header.tsx` 改 `v2ActionsState` + `SessionHeaderV2Actions`，本地 `bun dev` 启动看 V2 右上角出现 4 个开关、点击 toggle 对应面板。
3. **默认值**——`settings.tsx` 改 4 个默认；typecheck 通过。
4. **回归**——`bun typecheck`（packages/app）+ `bun test`（packages/app）全过；V1 路径手测未坏（参考 `app/AGENTS.md` 起 backend + app dev 双进程）。

### 2.5 结构健康度

- `session-header.tsx` 现 556 行，本次新增 ~30 行（两个按钮 + 8 个 state 字段），控制在 600 行内，**不需要**拆文件 / 重组目录。
- `packages/ui/src/v2/components/icon.tsx` 110 行，加 4 个图标 entry 后约 130 行，**不需要**拆。
- `settings.tsx` 改动只动 4 个字面量，**不需要**动结构。
- 结论：**本次不做微重构**。

## 3. 验收契约

### 3.1 正常场景

| 输入 / 触发 | 期望可观察结果 |
|---|---|
| V2 桌面环境首次打开 session | 右上角看到 4 个图标按钮（status / terminal / review / file tree），且全部 enabled；点击 status 弹状态面板、点击 terminal 弹终端面板、点击 review 弹审查面板、点击 file tree 弹文件树面板；关闭面板后按钮回到 idle 态。 |
| V2 桌面环境点击 terminal 开关 | 终端面板出现且输入焦点在终端内。 |
| V2 桌面环境用户在 settings 里把 showTerminal 显式改为 false | terminal 开关从右上角消失；status / review / file tree 仍显示。 |

### 3.2 边界 / 错误

| 输入 / 触发 | 期望可观察结果 |
|---|---|
| V1 / Web 环境 | 右上角维持 V1 现状，4 个开关全部默认显示（行为不变）。 |
| 用户在 settings 里把 4 个 show* 全部显式关掉 | 4 个开关从右上角消失（用户主动选择）；review 开关**仍**显示（无条件）。 |
| 新用户首次启动 | 4 个开关全部可见（默认 true 生效）。 |

### 3.3 明确不做（反向核对项）

- `review` 开关在 V2 仍无条件显示（**不**被 `showReview` 之类的新设置控制）。
- V1 路径不重新评估——保持现状。
- `settings-general.tsx` 的 4 个 Switch UI **不**改（默认值变化对 UI 显示无可见影响）。

### 3.4 遗留 / 后续

- **迁移策略已定：A 不动已存用户**——见 §4。
- V1 的 `<Show when={status() / term() / tree()}>` 在 V1 路径下恒真，结构上冗余但行为无害。归 `cs-refactor` 后续清理。

## 4. 迁移策略

已敲定采用 **A：不动已存用户**。`withFallback` 在 `false` 值上不触发 fallback（`false ?? true === false`），所以仅改 `defaultSettings` 不会让已存用户拿到新默认。语义上：

- **新用户**：store 未存 → 走新默认 `true`，4 个开关全部可见。
- **已存用户**：store 里有 `showFileTree/showSearch/showStatus/showTerminal` 任意一个 `false` → 保留其值；需自行去 settings 打开对应开关。

这是用户可见但低风险的行为差异：用户进入 settings 看到 4 个开关是关的、点一下就开。如果未来要平滑迁移，回过来走 B / C 都可以。
