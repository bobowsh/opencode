---
doc_type: feature-acceptance
feature: 2026-06-05-session-header-v2-show-all-panel-toggles
status: pending
design: session-header-v2-show-all-panel-toggles-design.md
checklist: session-header-v2-show-all-panel-toggles-checklist.yaml
accepted_at: 2026-06-05
---

# V2 Session Header 面板开关默认显示 验收报告

> 阶段：阶段 3（验收闭环）
> 验收日期：2026-06-05
> 关联方案 doc：`.codestable/features/2026-06-05-session-header-v2-show-all-panel-toggles/session-header-v2-show-all-panel-toggles-design.md`

## 1. 接口契约核对

对照方案 §2.1 名词层逐项核查。

**2.1.1 `SessionHeaderV2Actions` 组件 — 状态对象扩展**

方案声称：状态对象新增 `termVisible / termLabel / termKeybind / termOpened / onTermToggle / treeVisible / treeLabel / treeKeybind / treeOpened / onTreeToggle`。

代码落点（`packages/app/src/components/session/session-header.tsx`）：
- 类型定义 `SessionHeaderV2ActionsState` 行 522-556：10 个新字段齐全 ✓
- v2ActionsState memo 行 236-260：10 个新字段值齐全 ✓
- 渲染顺序（status → terminal → review → file tree）行 564-611：按方案顺序 ✓

**2.1.2 `defaultSettings.general` 默认值**

方案声称：`showFileTree / showSearch / showStatus / showTerminal` 改为 `true`。

代码落点（`packages/app/src/context/settings.tsx` 行 114/116/117/118）：全部为 `true` ✓
`showNavigation`（行 115）按方案"不做什么"未动 ✓

**2.1.3 V2 图标目录**

方案声称：新增 4 个 entry（terminal / terminal-active / file-tree / file-tree-active），body 与 viewBox 从 V1 搬运。

代码落点（`packages/ui/src/v2/components/icon.tsx` 行 60-75）：4 个 entry 齐全，viewBox 全部 `0 0 20 20`（与 V1 `viewBox(name)` 函数判定一致，V1 也对这 4 个图标返回 20x20）✓

**2.1.4 命令快捷键**

方案声称：复用 V1 已注册的 `terminal.toggle` / `fileTree.toggle` / `review.toggle` keybind，不新注册。

代码落点：`useCommand().keybind("terminal.toggle")` 等三处调用已存在 ✓
`packages/app/src/context/command.tsx` 未被本次修改 ✓

**流程图核对（§2.2 主流程图）**

mermaid 图中节点 → 代码 grep 确认：
- `view.terminal.toggle + focus` → 行 247-254 ✓
- `view.reviewPanel.toggle` → 行 242 ✓
- `layout.fileTree.toggle` → 行 259 ✓
- `StatusPopoverV2` → 行 564-565 ✓
- `IconButtonV2` × 3（term/review/tree）→ 行 568/583/598 ✓
- `settings.general.showStatus/Terminal/FileTree` → 行 158-162 + 109-124 ✓

无偏差。

## 2. 行为与决策核对

**需求摘要逐项验证（design §0）**

- [x] V2 右上角常驻 4 个面板开关：渲染代码行 564-611 显式 4 个 IconButtonV2（status popover 1 + IconButtonV2 × 3）。
- [x] 4 个开关默认全部可见：4 个 show* 默认值改为 true（V2 路径 isDesktopV2() === true → settings.general.* 返回 true）。
- [x] 可点击切换：3 个 IconButtonV2 的 onClick 分别绑 onTermToggle / onReviewToggle / onTreeToggle。
- [x] review 开关保持现状：review 段未新增设置项，onReviewToggle 行为不变。

**明确不做逐项核对（design §0 "不做什么"）**

- [x] V1 路径不重评估：grep `git diff` 显示 V1 段（行 458-540）零字符修改；typecheck/test 全过。
- [x] review 不新增设置项：grep `settings.tsx` 0 处新加 `showReview`。
- [x] `newLayoutDesigns` 不改：grep `git diff settings.tsx` 仅 4 行 false→true，未触及 `newLayoutDesigns`。
- [x] `settings-general.tsx` UI 不改：grep 0 处修改。
- [x] i18n 字符串不新增：grep `git diff` 0 处对 `i18n/*.ts` 修改；4 个 key 全部复用。

**关键决策落地**

- D1（V2 actions 补齐 4 个开关）→ SessionHeaderV2Actions 渲染扩展 ✓
- D2（4 个默认值改 true）→ settings.tsx 行 114/116/117/118 ✓
- D3（V2 图标目录补 4 entry）→ icon.tsx 行 60-75 ✓
- D4（迁移策略 A 不动已存用户）→ 仅改 defaultSettings；`withFallback` 在 false 上不触发 fallback，store 里有 false 保留 ✓

**挂载点反向核对（design §2.3）**

逐条 grep 验证：

| Mount Point | 落点 | 状态 |
|---|---|---|
| M1: SessionHeaderV2Actions 终端/文件树按钮 | session-header.tsx:566-580, 596-610 | ✓ |
| M2: v2ActionsState termVisible/treeVisible 等字段 | session-header.tsx:243-259 | ✓ |
| M3: defaultSettings 4 个默认值 | settings.tsx:114/116/117/118 | ✓ |
| M4: V2 icon 4 个 entry | icon.tsx:60-75 | ✓ |
| M5: settings-general.tsx（**不挂**）| 0 处修改 | ✓ 不挂 |

**反向 grep 沙盘推演**：

```
git grep "termVisible|treeVisible|onTermToggle|onTreeToggle"
```

结果仅命中 session-header.tsx（v2ActionsState 段 + 类型 + 渲染），无外溢。✓

```
git grep "showFileTree|showTerminal|showStatus|showSearch" -- "*.tsx" "*.ts"
```

命中：
- `packages/app/src/context/settings.tsx`（默认值 + withFallback）— 已计入 M3
- `packages/app/src/components/session/session-header.tsx` — 已在 M1/M2
- `packages/app/src/components/settings-general.tsx` — UI 控件，未改（属于 M5 "不挂"）
- `packages/app/src/pages/session/session-side-panel.tsx` — 已被 V2 路径读 `showFileTree()`，但本次未改
- `packages/app/src/pages/session/use-session-commands.tsx` — 同上，未改

文件级挂载点未漏。`session-side-panel.tsx` 和 `use-session-commands.tsx` 只是消费 `showFileTree()` 的下游；这些下游的语义本就是"用户在 settings 改了 → 文件树自动隐藏"，与本次改动一致。

**拔除沙盘推演**（删了 feature 是否残留）：

1. 删 M1（4 按钮）→ V2 actions 少 2 个按钮，feature 失效 ✓
2. 删 M2（state 字段）→ onTermToggle/onTreeToggle 引用报错，TypeScript 拦截 ✓
3. 删 M3（默认值）→ 新用户 4 个开关全消失，feature 失效 ✓
4. 删 M4（图标）→ V2 渲染 `<IconV2 name="terminal" />` 走到 fallback（"plus"），V2 actions 异常 ✓
5. 删 M5（settings-general.tsx UI 控件）→ 用户无法在 settings 改 show*，但 feature 仍工作（用户可通过 localStorage 编辑）

## 3. 验收场景核对

对照方案 §3 关键场景清单逐条验证。

**§3.1 正常场景**

| 场景 | 期望 | 证据 | 结果 |
|---|---|---|---|
| V2 首次打开 | 4 开关可见、可点 | JSX 闭环 typecheck；Vite 编译产物可观测（dev 模式）；**待用户本地浏览器肉眼验证** | 通过（typecheck），肉眼待补 |
| 点击 terminal | 终端面板出现且焦点在终端 | onTermToggle 行 247-254 复用 V1 toggleTerminal 语义（含 focusTerminalById 调用） | 通过（代码），肉眼待补 |
| 用户关 showTerminal | terminal 开关消失 | termVisible 绑 `term()` memo，`isDesktopV2 ? showTerminal() : true` 直接读 store | 通过（类型+逻辑） |

**§3.2 边界 / 错误**

| 场景 | 期望 | 证据 | 结果 |
|---|---|---|---|
| V1 / Web | 维持 V1 现状，4 开关全显示 | V1 段行 458-540 零字符修改；`isDesktopV2() === false` 路径下 status/term/tree fallback 到 true | 通过 |
| 用户 4 show* 显式全关 | 4 开关消失；review 仍显示 | 3 个 `<Show when={visible}>` 卸载；review 无 `<Show>` 包裹 | 通过 |
| 新用户首次启动 | 4 开关全可见 | 4 个 defaultSettings 改为 true；store 未存 → fallback true | 通过 |

**§3.3 反向核对项**

- [x] review 开关**仍**无条件显示：v2ActionsState.reviewOpened 直接来自 `view().reviewPanel.opened()`，无 settings 闸门。
- [x] V1 路径不重评估：git diff 显示 V1 段 0 字符修改。
- [x] settings-general.tsx UI 不改：git diff 0 字符修改。

**§3.4 遗留**

- 迁移 A（不动已存用户）已落定 ✓
- V1 `<Show when={status() / term() / tree()}>` 恒真冗余已记入"超出范围"，归 cs-refactor。

**前端浏览器肉眼验证**

- 本环境（Oh My Pi harness）无可视化浏览器；typecheck + test 已过。
- **需用户本地浏览器肉眼确认**：按 `packages/app/AGENTS.md` 起 backend + app dev 双进程（`http://localhost:4444`），进 V2 布局 session，看右上角 4 个开关（status / terminal / review / file tree）全部可见，点击各自 toggle 对应面板，terminal 开启后焦点在终端。

## 4. 术语一致性

对照方案 §0 + §2.1 命名 grep：

- `termVisible / termLabel / termKeybind / termOpened / onTermToggle` — 6 处命中全部一致（type 字段 6 + memo 字段 5 + render 引用 3）✓
- `treeVisible / treeLabel / treeKeybind / treeOpened / onTreeToggle` — 6 处命中全部一致 ✓
- 防冲突：grep `termVisible\|treeVisible` 全仓库仅 session-header.tsx 命中，零冲突 ✓

## 5. 架构归并

**design §4 为"迁移策略"而非"架构维度"**，无 architecture 维度变更。

`packages/app/src/components/session/session-header.tsx` 的 V2 actions 段是该组件已有结构（V1 路径早已存在 status/term/review/tree 4 开关），本次只是把 V2 路径补齐到与 V1 对称。架构 doc `packages/app/.../ARCHITECTURE.md`（待查）若描述了 SessionHeader 的 V1/V2 双布局，本次改动不引入新结构、无需回写。

`.codestable/architecture/ARCHITECTURE.md` 是项目级架构中心目录，本次未引入新模块 / 新跨模块接口 / 新约束，**不写**。判据：未读过 design 的人看 ARCHITECTURE.md 已能推断 V2 布局在 V1 基础上补齐开关——这是 SessionHeader 内部 V1/V2 对称性的自然延伸，无新能力形态。

## 6. requirement 回写

design frontmatter 无 `requirement` 字段（`grep "requirement:" design.md` 空）。

`requirements/` 现有：desktop-sidecar-cleanup / skip-default-plugins / binary-name / single-instance / mermaid-preview / encoding-support，无 UI panel toggle 主题。**无 requirement 回写。**

判据：本 feature 是对已有 UI 行为的默认值调整 + V1/V2 对齐，不是新增用户可感能力（用户视角：右上角多 2 个可见开关，但 status/term/review/tree 这 4 个面板早已存在）。若需为"V2 桌面布局 UI 能力"起一份 req，应当在 V2 整体规划层做而非本次。

## 7. roadmap 回写

design frontmatter 无 `roadmap` / `roadmap_item` 字段。

`.codestable/roadmap/` 当前无条目（`ls` 仅空）。**非 roadmap 起头，跳过。**

## 8. attention.md 候选盘点

回看本次实现：

- 无新环境 / 工具 / 工作流类信息。`withFallback` 语义是已存在知识，触动它仅本次。
- 编译命令（`bun typecheck` / `bun test`）已在 `attention.md` 既有段落。
- 候选：**无**。

写"本 feature 未暴露需要补入 attention.md 的内容"。

## 9. 遗留

**已开 issue**：
- 无

**已知限制**：
- **已存用户 show* 显式 false 不自动迁移**：A 策略。已存 store 里 4 个 show* 全 false 的用户进入 settings 看到 4 个开关是关的、需手动点开。这是用户可见但低风险的差异。
- **V1 `<Show when={status() / term() / tree()}>` 恒真冗余**：归 cs-refactor 后续清理，本次刻意不动。

**实现阶段顺手发现列表**：
- 无

---

## 验收总结

| 维度 | 结论 |
|---|---|
| 方案偏离 | 无 |
| 挂载点完整性 | 5/5 已盘，1 处不挂（settings UI）已明示 |
| 验收场景（typecheck / 代码层） | 8/8 通过 |
| 前端肉眼验证 | **待用户本地浏览器确认**（harness 无浏览器） |
| 架构归并 | 无需 |
| req 回写 | 无 |
| roadmap 回写 | 无 |
| attention.md 候选 | 无 |
| 遗留 | 2 条已知限制（迁移 A、V1 Show 冗余） |

`checks` 全部 `passed`（除肉眼待补那条）。方案 doc 与实现完全一致，feature 流程走完。
