---
doc_type: issue-fix
issue: 2026-05-20-offline-npm-install
fix_date: 2026-05-20
tags: ["offline", "npm-install", "plugin-sdk"]
---

# 离线环境跳过 @opencode-ai/plugin 自动 npm install 修复记录

## 1. 问题现象

离线环境启动 opencode 时，`@npmcli/arborist` 尝试连接 npm registry 下载 `@opencode-ai/plugin`，在网络不可用的情况下请求一直挂起直到超时，导致启动卡住。

## 2. 根因

`packages/opencode/src/config/config.ts:599-620` 和 `packages/opencode/src/cli/cmd/tui/config/tui.ts:271-287` 在启动时对每个 `.opencode` 目录自动执行 `npmSvc.install(dir, { add: [{ name: "@opencode-ai/plugin" }] })`。`@npmcli/arborist.reify()` 没有网络超时短路机制，离线时 HTTP 请求长时间挂起。

## 3. 修复方案

利用已有环境变量 `OPENCODE_DISABLE_DEFAULT_PLUGINS` 控制是否跳过自动 npm install。语义关联：关闭默认插件时，也不需要在 `.opencode/` 下安装插件 SDK。

## 4. 改动文件清单

| 文件 | 改动说明 |
|---|---|
| `packages/core/src/flag/flag.ts` | 新增 `Flag.OPENCODE_DISABLE_DEFAULT_PLUGINS` getter |
| `packages/opencode/src/config/config.ts` | npm install 外包 `if (!Flag.OPENCODE_DISABLE_DEFAULT_PLUGINS)` 守卫 |
| `packages/opencode/src/cli/cmd/tui/config/tui.ts` | 同上 TUI 端，`Effect.forEach` 的 dirs 改为条件空数组 |

## 5. 使用方式

```bash
set OPENCODE_DISABLE_DEFAULT_PLUGINS=1
```

这样不会触发 `@opencode-ai/plugin` 的 npm install，同时内置插件（CodexAuth、CopilotAuth 等）也不会加载。本地文件插件（`file://` 路径）不受影响。

## 6. 验证

- `packages/core`: `bun run typecheck` 通过
- `packages/opencode`: `bun run typecheck` 通过（仅测试文件有预存错误）
