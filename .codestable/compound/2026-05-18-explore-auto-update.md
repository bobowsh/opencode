---
doc_type: explore
type: question
status: active
created: 2026-05-18
slug: auto-update
summary: 自动更新的下载来源和完整流程——覆盖 Electron 和 Tauri 两套桌面端
tags: [update, electron, tauri, github-releases]
---

# 自动更新流程探索

## 速答

**两套桌面端（Electron / Tauri）共用同一个 GitHub Release 分发体系，更新清单文件通过 CI 发布脚本生成并上传。**

| 维度 | Electron | Tauri |
|------|----------|-------|
| **下载来源（prod）** | `github.com/anomalyco/opencode`（electron-updater 自动获取 latest.yml） | `github.com/anomalyco/opencode/releases/latest/download/latest.json` |
| **下载来源（beta）** | `github.com/anomalyco/opencode-beta` | `github.com/anomalyco/opencode-beta/releases/latest/download/latest.json` |
| **更新清单** | `latest.yml` / `latest-mac.yml` / `latest-linux.yml` | `latest.json`（含签名） |
| **流程** | 检查 → 下载 → 弹窗询问 → quitAndInstall | 检查 → 下载 → 弹窗询问 → install → relaunch |
| **更新开关** | 仅 `isPackaged && CHANNEL !== "dev"` | `window.__OPENCODE__.updaterEnabled` |

```mermaid
flowchart LR
  subgraph User["用户操作"]
    Menu["菜单栏 Check for Updates"]
    Settings["设置页 检查更新"]
  end

  subgraph Electron["Electron 端"]
    EU["updater.ts<br/>checkUpdate()"] --> ED["autoUpdater.checkForUpdates()<br/>→ GitHub API"]
    ED --> EDL["autoUpdater.downloadUpdate()"]
    EDL --> EP["弹窗确认"]
    EP --> EI["autoUpdater.quitAndInstall()"]
  end

  subgraph Tauri["Tauri 端"]
    TU["updater.ts<br/>runUpdater()"] --> TC["check()<br/>→ GitHub Release"]
    TC --> TDL["update.download()"]
    TDL --> TP["弹窗确认"]
    TP --> TI["update.install()"]
    TI --> TR["relaunch()"]
  end

  subgraph Release["GitHub Release"]
    R1["anomalyco/opencode<br/>(prod)"]
    R2["anomalyco/opencode-beta<br/>(beta)"]
    LM["latest.yml /.json"]
  end

  subgraph CI["CI 发布脚本"]
    F1["finalize-latest-yml.ts<br/>合并多架构 latest.yml"]
    F2["finalize-latest-json.ts<br/>签名 + 生成 latest.json"]
  end

  User --> Menu & Settings
  Menu & Settings --> Electron & Tauri
  ED --> R1 & R2
  TC --> R1 & R2
  CI --> R1 & R2
```

---

## 关键证据

### 证据 1：Electron 发布目标配置（决定从哪里下载）

`packages/desktop/electron-builder.config.ts:93-111`

```ts
// beta (第 99 行)
publish: { provider: "github", owner: "anomalyco", repo: "opencode-beta", channel: "latest" }
// prod (第 109 行)
publish: { provider: "github", owner: "anomalyco", repo: "opencode", channel: "latest" }
```

electron-updater 在运行时根据此配置向 `https://api.github.com/repos/{owner}/{repo}/releases/latest` 获取 Release 元数据，再下载其中的 `latest.yml`（Windows 用 `latest.yml`，macOS 用 `latest-mac.yml`）。

---

### 证据 2：Tauri 更新端点配置

`packages/desktop-tauri/src-tauri/tauri.prod.conf.json:37-40`

```json
"updater": {
  "pubkey": "dW50cnR1...",
  "endpoints": ["https://github.com/anomalyco/opencode/releases/latest/download/latest.json"]
}
```

`packages/desktop-tauri/src-tauri/tauri.beta.conf.json:32-35`

```json
"endpoints": ["https://github.com/anomalyco/opencode-beta/releases/latest/download/latest.json"]
```

Tauri 插件直接请求该 URL 下载 `latest.json`（含各平台安装包地址 + 签名）。

---

### 证据 3：更新开关——只在打包后且非 dev 频道启用

`packages/desktop/src/main/constants.ts:10`

```ts
export const UPDATER_ENABLED = app.isPackaged && CHANNEL !== "dev"
```

Electron 端：`isPackaged`（打包后）且 `CHANNEL` 非 `"dev"` 时才启用。dev 模式下不触发任何更新检查。

---

### 证据 4：Electron 更新流程——检查→下载→弹窗→安装

`packages/desktop/src/main/updater.ts`

- **配置**（第 14-18 行）：`autoDownload = false`（手动下载），`autoInstallOnAppQuit = false`（手动安装），`allowPrerelease = false`
- **检查**（第 42 行）：`autoUpdater.checkForUpdates()` → 到 GitHub API 查询
- **下载**（第 58 行）：`await autoUpdater.downloadUpdate()` → 下载安装包到本地缓存
- **安装**（第 79 行）：先 `killSidecar()` > `autoUpdater.quitAndInstall()` — 停掉本地后端进程后才安装，避免 Windows 文件锁
- **带 UI 的完整流程**（第 82-123 行）：checkUpdate → 失败弹 error → 无更新弹"已是最新" → 有更新弹"立即重启还是稍后"

---

### 证据 5：Tauri 更新流程——检查→下载→弹窗→安装→重启

`packages/desktop-tauri/src/updater.ts`

- **检查**（第 16 行）：`check()` — Tauri updater 插件读取 `latest.json`
- **下载**（第 29 行）：`update.download()`
- **询问**（第 36 行）：`ask()` — 弹窗问是否安装
- **安装**（第 43 行）：`update.install()` — Windows 上先 `killSidecar()`
- **重启**（第 50 行）：`relaunch()` — 安装后显式重启

---

### 证据 6：CI 最终化脚本——从 Release 读取产物、签名、生成清单

`packages/desktop-tauri/scripts/finalize-latest-json.ts:32-50`

```ts
const rel = await fetch(`https://api.github.com/repos/${repo}/releases/${releaseId}`, {
  headers: { Authorization: `token ${token}` }
})
```

流程：
1. 从 GitHub API 获取当前 Release 的所有 asset
2. 解析出各平台（win-x86_64 / win-aarch64 / darwin-aarch64 / linux-x86_64）的安装包 URL
3. 下载安装包 → `@tauri-apps/cli signer sign` 签名 → 生成 `latest.json`（含 `version` / `pub_date` / 各平台 `url+signature`）
4. `gh release upload` 上传到对应仓库

Electron 端也有关键脚本 `finalize-latest-yml.ts`，负责把多架构（win arm64+x64, mac arm64+x64）产物合并进同一份 `latest.yml`。

---

## 后续建议

- 如果要确认当前版本具体用哪个端点，可以在 `packages/desktop-tauri/src-tauri/` 下找对应频道的 conf.json（dev/beta/prod 三套独立配置文件），Electron 端看 `electron-builder.config.ts` 第 24-27 行的 `OPENCODE_CHANNEL` 环境变量
- 需要修改更新逻辑（如改为静默更新、增加进度通知等）可以分别在 `packages/desktop/src/main/updater.ts` 和 `packages/desktop-tauri/src/updater.ts` 入手
