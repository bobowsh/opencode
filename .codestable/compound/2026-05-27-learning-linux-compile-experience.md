---
doc_type: learning
track: pitfall
date: 2026-05-27
slug: linux-compile-experience
component: build-system
severity: medium
tags:
  - linux
  - wsl
  - build
  - cross-platform
  - nodejs
  - avx2
---

# Linux 编译经验总结

## 1. 问题

在 WSL（Ubuntu 24.04）或物理 Linux 机器上编译 opencode 的 standalone 二进制时，遇到了一系列环境兼容性问题。

## 2. 症状

- `./opencode` 跑起来报 `Illegal instruction`
- `bun run build` 报 `vite: command not found`
- `bun run build` 卡死在 `vite build transforming...`
- `bun run build-node.ts --single --baseline` 啥也没构建

## 3. 没用的做法

- **用 `build-node.ts` 代替 `build.ts`**——`build-node.ts` 只产出 Node.js 版代码，不支持 `--single` / `--baseline` 等参数，跑完发现 dist 里没 standalone 二进制
- **直接加 `--skip-embed-web-ui`**——虽然能编译成功，但产物没有内嵌 Web 管理页面，用户无法用 `open-code` 启动本地 Web 服务
- **依赖 WSL 自带 Node.js**——Ubuntu 24.04 带的 Node.js 18 太旧，Vite 7 要求 20.19+

## 4. 解法

### 4.1 Illegal instruction（AVX2 兼容性）

```
# 编译时加 --baseline 生成不依赖 AVX2 指令集的版本
bun run build --single --baseline
```

产物在 `dist/opencode-linux-x64-baseline/bin/opencode-cli`，可在旧 CPU 上运行。

**原理**：默认构建启用了 AVX2 指令集优化以提升性能。`--baseline` 让 Bun 下载不含 AVX2 的运行时，牺牲少量性能换取兼容性。

### 4.2 确认正确的构建脚本

```
# 正确：跑 build.ts（通过 package.json 的 build script）
bun run build --single --baseline

# 错误：跑 build-node.ts（这是 Node.js 版，不是 standalone 二进制）
# bun run script/build-node.ts --single --baseline
```

项目中有两个构建脚本：
- `build.ts` → 产出 standalone 二进制（`opencode-cli-linux-x64-*`）
- `build-node.ts` → 产出 Node.js 模块（`dist/node/node.js`），供 cloud/console 使用

### 4.3 WSL 中缺少 vite

```bash
# 升级 Node.js 到 22.x
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash -
sudo apt-get install -y nodejs
```

Vite 7 需要 Node.js 20.19+ 或 22.12+。Ubuntu 24.04 自带的 Node.js 18 会报错或卡死。

### 4.4 全量构建（含 Web UI）

```
OPENCODE_VERSION=1.15.11.00 bun run build --single --baseline
```

不要加 `--skip-embed-web-ui`，否则产物无法启动 Web 管理页面。

## 5. 为什么有效

- `--baseline` 让 Bun 下载不含 AVX2 的基础运行时镜像，绕过了 CPU 指令集限制
- `build.ts` 是唯一能产出 standalone 二进制的构建入口
- Node.js 22 满足 Vite 7 的最低版本要求，避免了 "transforming..." 卡死
- Web UI 内嵌是前端资源（HTML/CSS/JS），不依赖构建平台，Windows 构建的 dist 可以在 WSL 中使用

## 6. 预防

### Linux 编译检查清单

- [ ] 用 `bun run build`（走 package.json 的 build script），不是 `build-node.ts`
- [ ] 旧 CPU 必须加 `--baseline`
- [ ] 需要 Web 管理页面就不要加 `--skip-embed-web-ui`
- [ ] 检查 Node.js 版本 ≥ 20.19（`node --version`）
- [ ] 构建完成后跑 smoke test：`dist/*/bin/opencode-cli --version`
- [ ] 确认产物文件类型：`file dist/*/bin/opencode-cli`

### 平台差异速查

| 场景 | 构建命令 | 产物 |
|---|---|---|
| Windows 本地 | `bun run build --single` | `dist/opencode-windows-x64/bin/opencode-cli.exe` |
| Linux 新 CPU | `bun run build --single` | `dist/opencode-linux-x64/bin/opencode-cli` |
| Linux 旧 CPU | `bun run build --single --baseline` | `dist/opencode-linux-x64-baseline/bin/opencode-cli` |
| 只需 Node 模块 | `bun run script/build-node.ts` | `dist/node/node.js` |
