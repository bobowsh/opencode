---
doc_type: learning
track: knowledge
date: 2026-05-23
slug: online-upgrade-system
component: installation, desktop-electron, desktop-tauri, cli
tags: [update, upgrade, electron, tauri, installation, ci, release]
---

# 在线升级体系完整分析

## 背景

opencode 实现了三套并行的在线升级体系：CLI（包管理器）、Electron 桌面端、Tauri 桌面端。三者共享同一套 GitHub Release 分发体系，CI 流水线统一生成所有平台的安装包和更新清单。

## 指导原则

1. **统一分发** — 三端共用 GitHub Release，CI 统一构建和上传
2. **渠道隔离** — dev/beta/prod 三个频道通过构建时环境变量切换
3. **安全签名** — Tauri 端要求 Ed25519 签名，仅在有签名密钥时启用更新
4. **手动确认** — 桌面端下载后弹窗询问，不做静默安装
5. **Patch 自动** — CLI 端仅 patch 级别更新自动执行，minor/major 只通知

## 为什么重要

理解三套升级体系的全貌，对于以下场景至关重要：
- 排查更新失败问题时需要区分是清单生成、下载、签名还是安装环节的问题
- 新增或修改更新行为时要同步改动三个端
- CI 发布流程故障时能快速定位是构建、签名还是上传环节

## 体系结构

```
用户触发方式（菜单/HTTP API/CLI/后台自动）
  → Installation 模块（packages/opencode/src/installation/index.ts）
    → method() 检测安装方式
    → latest() 获取最新版本
    → upgrade() 执行升级
```

### 三端对比

| 维度 | CLI | Electron 桌面端 | Tauri 桌面端 |
|------|-----|----------------|-------------|
| **核心文件** | `packages/opencode/src/installation/index.ts` | `packages/desktop/src/main/updater.ts` | `packages/desktop-tauri/src/updater.ts` |
| **技术方案** | 包管理器 (npm/brew/choco/scoop) | `electron-updater` + `latest.yml` | `@tauri-apps/plugin-updater` + `latest.json` |
| **更新清单** | 无（包管理器自带） | `latest.yml` / `latest-mac.yml` / `latest-linux.yml` | `latest.json`（含 Ed25519 签名） |
| **更新开关** | `config.autoupdate` | `app.isPackaged && CHANNEL !== "dev"` | `option_env!("TAURI_SIGNING_PRIVATE_KEY")` |
| **安装方式** | npm/pnpm/bun/brew/choco/scoop/curl 脚本 | NSIS 安装器 (.exe) / DMG (.dmg) / AppImage | 同上（tauri bundle） |

## 升级流程

### Electron 桌面端

1. **初始化** — `setupAutoUpdater()`：配置 `autoDownload=false`、`autoInstallOnAppQuit=false`
2. **检查更新** — `autoUpdater.checkForUpdates()` → 请求 GitHub API → 读取 `latest.yml`
3. **下载** — `autoUpdater.downloadUpdate()` 下载安装包到本地缓存
4. **用户确认** — 弹窗：有更新 → "立即重启还是稍后"；失败 → 错误提示；无更新 → "已是最新"
5. **安装** — `killSidecar()` 停后端进程 → `quitAndInstall()`

### Tauri 桌面端

1. **检查** — `check()` → 请求配置的 `latest.json` URL
2. **下载** — `update.download()`
3. **用户确认** — `ask()` 弹窗
4. **安装并重启** — Windows 先 `killSidecar()` → `update.install()` → `relaunch()`

### CLI 升级

1. **检测安装方式** — `Installation.method()`：检查 `process.execPath` + 执行包管理器命令确认
2. **获取最新版本** — `Installation.latest()`：npm 查 NPM Registry，brew 查 Homebrew API，choco 查 Chocolatey API，其余查 GitHub API
3. **比较版本** — 已是最新则跳过
4. **执行升级** — 按安装方式执行对应命令：
   - npm: `npm install -g opencode-ai@<target>`
   - brew: `brew upgrade opencode`
   - choco: `choco upgrade opencode --version=<target> -y`
   - scoop: `scoop install opencode@<target>`
   - curl: 下载安装脚本执行

### 后台自动升级

1. 读取全局配置 `config.autoupdate` 和 `OPENCODE_DISABLE_AUTOUPDATE` flag
2. 仅当 `autoupdate === true` 且版本变更为 patch 级别时自动执行
3. `autoupdate === "notify"` 或 minor/major 更新仅发送 `UpdateAvailable` 通知
4. 成功发送 `installation.updated` 事件，失败静默吞掉

## HTTP API

`POST /global/upgrade`

```typescript
// 请求体
{ target?: string }  // 目标版本，不指定则升级到最新

// 响应
{ success: true; version: string }
// 或
{ success: false; error: string }
```

## 更新清单文件

### Electron: `latest.yml`

```yaml
version: 0.1.48
files:
  - url: opencode-desktop-win-x64-0.1.48.exe
    sha512: abcdef...
  - url: opencode-desktop-win-x64-0.1.48.exe.blockmap
    sha512: abcdef...
```

平台对应：Windows → `latest.yml`，macOS → `latest-mac.yml`，Linux → `latest-linux.yml`

### Tauri: `latest.json`

```json
{
  "version": "0.1.48",
  "notes": "",
  "pub_date": "2026-05-18T12:00:00.000Z",
  "platforms": {
    "windows-x86_64-nsis": { "url": "...", "signature": "..." },
    "darwin-aarch64-app": { "url": "...", "signature": "..." },
    "linux-x86_64-appimage": { "url": "...", "signature": "..." }
  }
}
```

## 接口 / API 定义

### Electron IPC 通道

| Channel | 参数 | 返回值 |
|---------|------|--------|
| `run-updater` | `alertOnFail: boolean` | `void` |
| `check-update` | 无 | `{ updateAvailable: boolean; version?: string }` |
| `install-update` | 无 | `void` |

### Tauri 命令

```typescript
const update = await check()        // 检查更新，返回 Update | null
await update.download()             // 下载
await update.install()              // 安装
// update.version — 更新版本号
```

### 事件总线

```typescript
BusEvent.define("installation.updated", { version: Schema.String })
BusEvent.define("installation.update-available", { version: Schema.String })
```

### Installation 模块接口

```typescript
info: () => Effect<{ version: string; latest: string }>
method: () => Effect<Method>  // "curl"|"npm"|"yarn"|"pnpm"|"bun"|"brew"|"scoop"|"choco"|"unknown"
latest: (method?: Method) => Effect<string>  // 获取最新版本
upgrade: (method: Method, target: string) => Effect<void, UpgradeFailedError>
```

## 版本与频道管理

- 版本号通过构建时全局变量 `OPENCODE_VERSION` 注入
- 三个频道：`dev`（禁用更新）、`beta`（使用 opencode-beta repo）、`prod`（使用 opencode repo）
- Tauri 端仅在有 `TAURI_SIGNING_PRIVATE_KEY` 环境变量时启用更新

## CI 发布流程

1. `script/version.ts` — 计算版本号 → `gh release create` 创建 Draft Release
2. 各平台构建 job — 构建并上传 artifact
3. 签名/发布 job — 签名 Windows CLI、上传产物到 GitHub Release
4. `finalize-latest-json.ts` — 下载各架构产物 → 签名 → 生成 `latest.json` → 上传到 Release

## 关键文件清单

| 路径 | 职责 |
|------|------|
| `packages/opencode/src/installation/index.ts` | CLI 升级核心 |
| `packages/opencode/src/cli/upgrade.ts` | 后台自动升级触发器 |
| `packages/opencode/src/cli/cmd/upgrade.ts` | `opencode upgrade` 命令 |
| `packages/desktop/src/main/updater.ts` | Electron 桌面端升级 |
| `packages/desktop/src/main/ipc.ts` | Electron IPC 处理器 |
| `packages/desktop/src/preload/types.ts` | Electron API 类型定义 |
| `packages/desktop-tauri/src/updater.ts` | Tauri 桌面端升级 |
| `packages/desktop-tauri/src-tauri/tauri.{prod,beta}.conf.json` | Tauri 更新端点配置 |
| `packages/desktop/electron-builder.config.ts` | Electron 发布目标配置 |
| `packages/desktop/scripts/finalize-latest-json.ts` | latest.json 清单生成 |
| `packages/core/src/installation/version.ts` | 版本号注入 |
| `.github/workflows/publish.yml` | CI 发布流水线 |
| `script/version.ts` | 版本发布脚本 |
