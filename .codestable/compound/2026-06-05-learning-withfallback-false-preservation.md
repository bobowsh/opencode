---
doc_type: learning
track: knowledge
date: 2026-06-05
component: [settings, store, persisted]
tags: [settings, withfallback, nullish-coalescing, migration, defaults, typescript]
severity: low
status: current
---

# settings `withFallback` 语义：改 defaultSettings 不影响已存用户

## 背景

V2 Session Header 面板开关默认显示 feature（`.codestable/features/2026-06-05-session-header-v2-show-all-panel-toggles/`）开发时，需要把 4 个 `show*` 设置默认值从 `false` 改为 `true`。最初想"改 defaultSettings 就行"，实际跑通后才发现对已存用户无效。

## 知识 1：`withFallback` 用 `??` 而不是 `||`

`packages/app/src/context/settings.tsx` 的 `withFallback` 实现：

```typescript
function withFallback<T>(read: () => T | undefined, fallback: T) {
  return createMemo(() => read() ?? fallback)
}
```

用的是 **nullish-coalescing**（`??`），不是 logical-OR（`||`）。关键差异：

| 表达式 | `undefined` | `false` | `0` | `""` | `null` |
|---|---|---|---|---|---|
| `?? fallback` | fallback | **false** | **0** | **""** | fallback |
| `\|\| fallback` | fallback | fallback | fallback | fallback | fallback |

`false` 是**有效值**，不会被 `??` 当作"未设置"。

## 知识 2：settings store 的回填路径

```typescript
const [store, setStore, _, ready] = persisted("settings.v3", createStore<Settings>(defaultSettings))

// ...
showStatus: withFallback(() => store.general?.showStatus, defaultSettings.general.showStatus)
```

回填只在 `store.general?.showStatus === undefined` 时触发。已存用户 `settings.v3` 里**有** `showStatus: false`（哪怕是旧默认给的），`??` 永远拿 `false` 出来。

所以"改 `defaultSettings`"对**新用户**走新默认（store 未存，走 fallback），对**已存用户**完全无效（store 有值，`??` 不触发 fallback）。

## 知识 3：settings 默认值变更的标准处理范式（A / B / C 三选一）

碰到"想改 settings 默认值"的需求，按用户量级选一种：

- **A（不动已存用户）**：仅改 `defaultSettings`。语义：已存用户的旧选择**保留**。新用户走新默认。
  - 适用：settings 是"偏好"类（用户可独立开关），且默认变化不破坏性。
  - 用户体验：已存用户进 settings 看到开关是关的，需手动打开。
  - 风险：低（用户可见但低风险）。

- **B（启发式迁移）**：在 `SettingsProvider` 初始化时检测"看起来像旧默认"的模式，批量更新。
  - 例：4 个 show* 全 false → 视作"从未主动设过"，批量改 true。
  - 适用：能清晰区分"旧默认"与"用户主动选择"的场景。
  - 风险：中（"用户主动全关"这种小众选择会被误覆盖）。

- **C（显式迁移标志）**：加 `vN_MIGRATED: boolean` 字段，初始化时检查 + 一次性迁移。
  - 适用：默认值变化是"必须迁移"（行为不兼容旧默认）。
  - 风险：低（语义最干净，但多一个字段）。

本次 V2 panel toggle 选 A。理由：4 个 show* 是用户偏好类，新用户走新默认、已存用户保留其选择是低风险差异。如果未来某个 settings 变化是"必须迁移"（如砍掉某个旧选项），回过来走 C。

## 反例 / 不适用

- **不算 withFallback 问题的场景**：UI 控件的 `checked` 默认值（"settings-general.tsx 里的 `<Switch checked={showStatus()} />`）走 `showStatus()` 的实时值，已存用户改了 settings 后 UI 立即反映——这是**正确**的副作用，不是 bug。
- **改了 defaultSettings 但 withFallback 没改的 bug 模式**：确保 `withFallback` 的 fallback 参数引用的是 `defaultSettings.xxx`（而不是写死的字面量）。本次确认 settings.tsx 的 4 处 `withFallback(..., defaultSettings.general.show*)` 引用都是动态的，改 defaultSettings 后下次启动会拿到新值（仅对未存 store 的用户生效）。

## 可复用模式

- **改 settings 默认值前先查 withFallback 语义**：明确"是 A 不动已存用户 / B 启发式 / C 显式迁移"再动手，不要默认"改 defaultSettings 就完事"。
- **migration 决策看用户量级**：A 适合 90% 场景，B 适合小众特定场景，C 适合必迁场景。决策点写进 design doc 的开放问题里让用户拍。
- **`withFallback` 的 fallback 参数必须动态引用 `defaultSettings.xxx`**：否则改了 defaultSettings 但 withFallback 仍用旧字面量，bug 隐蔽。

## 相关文件

- `packages/app/src/context/settings.tsx` — `withFallback` 实现 + 4 个 show* 调用点
- `.codestable/features/2026-06-05-session-header-v2-show-all-panel-toggles/session-header-v2-show-all-panel-toggles-design.md` — 4. 迁移策略段
