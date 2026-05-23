---
doc_type: learning
track: pitfall
date: 2026-05-05
component: [bom, encoding, build, compile]
tags: [encoding, gbk, typescript, bun, windows, build]
severity: medium
status: resolved
---

# 文件编码检测功能开发踩坑记录

## 背景

为 opencode 添加 GBK 编码检测和保持功能，涉及 bom.ts、edit.ts、write.ts、file/index.ts 等文件。

## 坑点 1：修改公共 API 返回类型引发连锁类型错误

**现象**：修改 bom.ts 的 `readFile` 返回类型（加了 `encoding` 字段），导致 edit.ts、write.ts 等所有下游文件 typecheck 失败，错误信息为 `Type 'unknown'` 和 `Type 'any' is not assignable to type 'never'`。

**尝试过**：
- 直接改 readFile 返回类型 → 下游全部报错
- 用 as 类型断言 → 掩盖问题，不是正确做法

**根因**：Effect 系统中，返回类型改变会导致 Effect 的泛型参数链式变化，下游代码的类型推断全部失效。

**解法**：新增独立函数 `readFileWithEncoding` 和 `writeFileWithEncoding`，不修改原 `readFile` 的签名。原 API 保持不变，新功能通过新函数提供。

**教训**：改公共 API 时用"新增函数"策略，不改原函数签名。特别是在 Effect 这种泛型链式推断的系统中。

## 坑点 2：纯 ASCII 文件编码检测为 UTF-8

**现象**：测试用例用 `"Line 1: Hello\r\n"` 作为初始内容创建 GBK 文件，但编码检测结果为 UTF-8，断言 `expect(encoding).toBe("gbk")` 失败。

**根因**：GBK 和 UTF-8 对 ASCII 字节（0x00-0x7F）编码完全相同。只有包含高位字节（中文字符）时才能区分。`detectEncoding` 函数看到纯 ASCII 就返回 "utf-8"。

**解法**：测试用例初始内容必须包含中文字符，如 `"Line 1: 你好\r\n"`。

**教训**：编码检测测试必须包含高位字节（中文字符）才能被正确识别为 GBK。

## 坑点 3：Windows 上 `rm -rf dist` 失败

**现象**：编译时 `rm -rf dist` 报错 `rm: opencode.exe: unknown error`。

**根因**：dist 目录下的 opencode.exe 文件被占用（可能有进程在运行），Windows 不允许删除正在使用的文件。

**解法**：先手动 `rm -rf dist`（确保没有进程占用），再执行编译。

**教训**：Windows 环境下编译前先清理 dist 目录，确保没有文件被占用。

## 坑点 4：bun 版本不满足 husky hook 要求

**现象**：`git push` 时 husky pre-push hook 报错 `This script requires bun@^1.3.13, but you are using bun@1.3.11`。

**尝试过**：
- `bun upgrade` → SSL 证书错误 `UNABLE_TO_VERIFY_LEAF_SIGNATURE`
- PowerShell 下载 → 同样 SSL 问题
- `set NODE_TLS_REJECT_UNAUTHORIZED=0` → bun upgrade 不认这个环境变量

**根因**：公司网络或代理的 SSL 证书链不完整，导致 HTTPS 验证失败。

**解法**：`npm install -g bun@latest`，npm 走不同的 SSL 验证路径，可以正常下载。

**教训**：bun 升级优先用 npm，避免 SSL/网络问题。如果 `bun upgrade` 失败，直接用 npm 安装。

## 知识 1：编译命令

**单文件编译命令**：
```bash
OPENCODE_VERSION=1.14.33; bun run --cwd packages/opencode build -- --single --skip-embed-web-ui --no-install
```

- `OPENCODE_VERSION`：设置版本号，不设置则从 npm registry 获取最新版再 bump
- `--single`：只编译当前平台的单个二进制，不交叉编译
- `--skip-embed-web-ui`：跳过嵌入 Web UI，加快编译速度（本地调试用）
- `--no-install`：跳过 `bun install`，已有依赖时节省时间

**编译产物**：`packages/opencode/dist/opencode-windows-x64/bin/opencode.exe`

**注意**：编译前需确保 dist 目录无文件被占用，否则 Windows 上会报 `rm: unknown error`。

## 可复用模式

- **新增函数策略**：需要改变函数行为但又不能破坏现有调用方时，新增独立函数而非修改原函数
- **编码检测测试规范**：测试编码相关功能时，必须包含目标编码的特征字节（如 GBK 的中文高位字节）
- **跨平台编译注意**：Windows 上的文件锁定问题需要提前处理，不能假设 `rm -rf` 总是成功
- **编译参数记忆**：本地调试用 `--single --skip-embed-web-ui --no-install`，正式发布去掉 `--skip-embed-web-ui`
