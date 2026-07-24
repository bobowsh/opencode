# OpenCode 离线编译与部署指南

## 目录

1. [离线环境准备](#1-离线环境准备)
2. [编译打包](#2-编译打包)
3. [部署运行](#3-部署运行)
4. [功能模块说明](#4-功能模块说明)
5. [Web 界面二次开发](#5-web-界面二次开发)
6. [常见问题](#6-常见问题)

---

## 1. 离线环境准备

### 1.1 在联网机器上打包

**前置条件：** 联网机器和离线机器必须是同一平台。

#### Windows 打包

```powershell
# 1. 克隆项目
git clone https://github.com/anomalyco/opencode.git

# 2. 安装依赖
cd opencode
bun install

# 3. 打包整个目录（含 node_modules）
cd ..
Compress-Archive -Path opencode -DestinationPath opencode-full.zip
```

#### Linux 打包

```bash
# 1. 克隆项目
git clone https://github.com/anomalyco/opencode.git

# 2. 安装依赖
cd opencode
bun install

# 3. 打包整个目录（含 node_modules）
cd ..
tar -czf opencode-full.tar.gz opencode
```

> 需要提前安装好 Node.js 22+ 和 Bun 1.3.14+。

### 1.2 在离线机器上恢复

**前置条件：** 离线机器也需要安装 Node.js 和 Bun。

#### Windows 恢复

```powershell
# 1. 解压项目
Expand-Archive -Path opencode-full.zip -DestinationPath .

# 2. 进入目录
cd opencode

# 3. 验证依赖完整
dir node_modules
```

#### Linux 恢复

```bash
# 1. 解压项目
tar -xzf opencode-full.tar.gz
cd opencode

# 2. 验证依赖完整
ls node_modules
```

解压后可以直接编译，无需再次 `bun install`。

---

## 2. 编译打包

### 2.1 编译后端（分离部署用）

```bash
bun run ./packages/opencode/script/build.ts --single --skip-embed-web-ui
```

### 2.2 编译 Web 前端

```bash
cd packages/app

# 默认连接 localhost:4096
bun run build

# 指定后端地址
VITE_OPENCODE_SERVER_HOST=your-server VITE_OPENCODE_SERVER_PORT=4096 bun run build
```

### 2.3 编译完整版本

```bash
bun run ./packages/opencode/script/build.ts --single
```

### 2.4 编译桌面应用（Electron）

```bash
# 在项目根目录执行
bun run --cwd packages/desktop build

# 打包为安装程序
bun run --cwd packages/desktop package:win    # Windows
bun run --cwd packages/desktop package:mac    # macOS
bun run --cwd packages/desktop package:linux  # Linux
```

产物位于 `packages/desktop/out/` 目录。

---

## 3. 部署运行

### 3.1 Windows 运行

```powershell
# 完整版本（内嵌 Web UI）
.\packages\opencode\dist\opencode-windows-x64\bin\opencode.exe

# 后端分离部署
.\packages\opencode\dist\opencode-windows-x64\bin\opencode.exe serve --port 4096
```

### 3.2 Linux x64 运行

```bash
./packages/opencode/dist/opencode-linux-x64/bin/opencode
# 或分离部署
./packages/opencode/dist/opencode-linux-x64/bin/opencode serve --port 4096
```

### 3.3 Linux aarch64 运行

```bash
./packages/opencode/dist/opencode-linux-arm64/bin/opencode
# 或分离部署
./packages/opencode/dist/opencode-linux-arm64/bin/opencode serve --port 4096
```

### 3.4 前后端分离部署（推荐）

**架构：**
```
Nginx (:80)
  ├── / → Web 前端静态文件
  └── /api/ → 后端 (:4096)
```

**Nginx 配置：**
```nginx
server {
    listen 80;
    root /opt/opencode/web;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:4096;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

---

## 4. 功能模块说明

| 模块 | 路径 | 说明 |
|------|------|------|
| `@opencode-ai/core` | `packages/core/` | 核心业务逻辑 |
| `@opencode-ai/opencode` | `packages/opencode/` | 主入口，CLI 和服务器 |
| `@opencode-ai/llm` | `packages/llm/` | LLM 集成 |
| `@opencode-ai/app` | `packages/app/` | Web 前端应用 |
| `@opencode-ai/ui` | `packages/ui/` | UI 组件库 |
| `@opencode-ai/session-ui` | `packages/session-ui/` | 会话 UI 组件 |
| `@opencode-ai/tui` | `packages/tui/` | 终端 UI |
| `@opencode-ai/desktop` | `packages/desktop/` | Electron 桌面应用 |

---

## 5. Web 界面二次开发

### 5.1 开发环境

```bash
# 终端 1：启动后端
cd packages/opencode
bun run --conditions=browser ./src/index.ts serve --port 4096

# 终端 2：启动前端
cd packages/app
bun dev -- --port 4444

# 访问 http://localhost:4444
```

### 5.2 项目结构

```
packages/app/src/
├── components/          # UI 组件
│   ├── dialog-*.tsx     # 弹窗组件
│   ├── prompt-input*.tsx # 输入框
│   └── session/         # 会话相关
├── pages/               # 页面
├── context/             # 状态管理
├── hooks/               # Hooks
└── i18n/                # 国际化
```

### 5.3 常用组件

| 功能 | 文件 |
|------|------|
| 输入框 | `components/prompt-input*.tsx` |
| 设置弹窗 | `components/dialog-settings.tsx` |
| 模型选择 | `components/dialog-select-model.tsx` |
| 文件树 | `components/file-tree*.tsx` |

---

## 6. 常见问题

### SSL 证书验证失败

**错误信息：**
```
error: UNABLE_TO_VERIFY_LEAF_SIGNATURE downloading tarball
```

**原因：** 公司网络环境或代理导致 SSL 证书无法验证。

**解决方法：** 设置环境变量跳过 SSL 验证：

```powershell
# Windows PowerShell - 安装依赖和编译时都需要加
$env:NODE_TLS_REJECT_UNAUTHORIZED=0
bun install
bun run ./packages/opencode/script/build.ts --single

# 或永久设置
[System.Environment]::SetEnvironmentVariable("NODE_TLS_REJECT_UNAUTHORIZED", "0", "User")
```

```bash
# Linux/macOS
export NODE_TLS_REJECT_UNAUTHORIZED=0
bun install
```

> 注意：设置后会跳过所有 SSL 验证，仅在可信网络环境下使用。

---

## 附录：常用命令

| 命令 | 说明 |
|------|------|
| `bun dev` | 运行终端 UI |
| `bun dev web` | 运行 Web 界面 |
| `bun run ./packages/opencode/script/build.ts --single --skip-embed-web-ui` | 编译后端 |
| `bun run --cwd packages/app build` | 编译 Web 前端 |
| `bun run --cwd packages/desktop build` | 编译桌面应用 |
| `bun run --cwd packages/desktop package:win` | 打包 Windows 安装程序 |
| `bun typecheck` | 类型检查 |
