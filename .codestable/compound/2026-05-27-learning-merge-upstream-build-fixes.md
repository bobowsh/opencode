---
doc_type: learning
track: pitfall
date: 2026-05-27
slug: merge-upstream-build-fixes
component: build-system
severity: high
tags:
  - merge
  - bun
  - tauri
  - vite
  - rollup
  - cargo
  - windows
---

# 合并上游版本时的构建修复经验

## 1. 问题

合并 v1.15.10 到 dev-wsh 后，`packages/desktop-tauri` 的构建全面失败：vite 打包报模块未找到，Rust 编译报 crate 版本冲突。

## 2. 症状

- `vite build` 报 `[rollup-plugin-native] Could not resolve 'd3-array'`、`'d3-sankey'`、`'cose-base'` 等模块
- `cargo check` 报 `tauri` crate 的 specta rename 编译错误
- `bun install` 在 Windows 上因 SSL 证书吊销检查失败无法下载 `ghostty-web`

## 3. 没用的做法

- **在 `desktop-tauri/package.json` 里显式添加缺失的 transitive deps**（如 `mermaid`、`es-toolkit`、`ts-dedent`、`@solid-primitives/scheduled`）——治标不治本，问题在于 bun 的链接机制而非依赖缺失
- **保持 bun 默认 linker**——bun 1.3.x 默认把 transitive deps 存在 `.bun/` 虚拟存储里，传统打包工具（rollup/vite）读不到

## 4. 解法

### 4.1 vite 构建失败

```bash
bun install --linker hoisted
```

让 bun 像 npm 一样把所有 dep（包括 transitive）提升到 `node_modules/` 根目录，rollup 就能正常解析。

同时清理 `desktop-tauri/package.json` 中不直接 import 的冗余依赖（`mermaid`、`es-toolkit`、`ts-dedent`、`@solid-primitives/scheduled`），只保留直接 import 的依赖。

### 4.2 Rust 编译失败

```toml
# 移除 git patch（PR #14812 已合入 tauri 2.11 正式版）
# 旧：
# tauri = { git = "https://github.com/tauri-apps/tauri", rev = "..." }
# 新：
tauri = { version = "2.11", features = ["macos-private-api"] }
```

同时升级 `tauri-plugin-dialog` 和 `tauri-plugin-updater` 到与 npm 侧匹配的版本。

### 4.3 Windows SSL 证书吊销检查（仅影响 bun install）

```bash
set BUN_CONFIG_VERIFY_SSL=0&&set NODE_TLS_REJECT_UNAUTHORIZED=0&&bun install
```

注意：cmd 中 `set` 的有效期只限同一行（用 `&&` 连接），每行都需重新 set。若 `ghostty-web` 已在 `node_modules/` 中存在，可跳过 reinstall，不影响构建。

## 5. 为什么有效

- `--linker hoisted` 让 bun 的行为接近 npm，兼容传统打包工具的解析逻辑
- 移除不直接 import 的依赖避免了维护负担和版本冲突
- Git patch 移回 crates.io 正式版后，能正常使用 semver 解析和 `cargo update`
- SSL 环境变量绕过了 Windows 上 GitHub codeload 的证书吊销检查（已知的 bun Windows 兼容问题）

## 6. 预防

### 下次合并版本时的检查清单

- [ ] `vite build` 能否正常通过？重点关注 rollup 能否解析所有 transitive deps
- [ ] `cargo check` 能否正常通过？检查 Cargo.toml 中是否有过时的 git patch
- [ ] `bun install` 能否正常执行？Windows 上注意 SSL 环境变量
- [ ] 对照正常工作的分支（如 `Branch_v1.15.7`）确认构建配置差异
- [ ] `packages/desktop-tauri/package.json` 中的依赖是否都是项目直接 import 的？

### 长期

- 上游 PR 合入正式版后，**立即注释 TODO 并切回 crates.io**，git patch 必须有 TODO 追踪生命周期
- Bun 的 `--linker hoisted` 应作为 Windows + 传统打包工具场景的默认配置
