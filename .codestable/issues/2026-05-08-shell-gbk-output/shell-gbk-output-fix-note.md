---
doc_type: issue-fix
title: Shell 输出 GBK/GB2312 编码修复
severity: medium
tags: [shell, encoding, gbk, output]
status: fixed
created_at: 2026-05-08
resolved_at: 2026-05-23
last_verified_at: 2026-06-05
last_verified_commit: 451bff03e
---

## 问题

Shell 输出的内容如果是 GBK 或 GB2312 编码，显示为乱码。

## 根因分析

`packages/opencode/src/tool/shell.ts` 旧版本使用 `Stream.decodeText(handle.all)` 解码，
假设 UTF-8 编码，无法处理 GBK/GB2312 编码的输出。

## 修复方案

采用**流式编码检测**策略：

1. **即时检测**：每个 chunk 包含高位字节时立即检测编码
2. **流式解码**：检测到非 UTF-8 编码（如 GBK）后，使用 iconv-lite 解码
3. **避免重复**：检测到编码后不再重复解码当前 chunk
4. **保持实时性**：边接收数据边处理，用户无需等待命令完成

### 代码改动

**文件**: `packages/opencode/src/tool/shell.ts`（原 `bash.ts`，已重命名）

- `import iconv from "iconv-lite"`（L11）
- `Stream.runForEach(handle.all, ...)` 流处理（L537-567）使用内联编码检测逻辑：
  - `encoding === "gbk"` 时直接 `iconv.decode(chunk, "gbk")`
  - chunk 无高位字节（`b > 127`）→ 按 UTF-8 解码
  - 含高位字节 → buffer 累积到 ≥4 字节后用 `TextDecoder("utf-8", { fatal: true })` 试解
  - 试解失败则判定为 GBK，`iconv.decode(buf, "gbk")` 并锁定 `encoding = "gbk"`

> **重构历史**：早期版本曾抽出独立 `detectEncoding()` / `decodeWithEncoding()` 函数，
> 在 tool shell 大重构（`3f459819b feat: refactor bash tool with shell-aware prompts`）后
> 函数被内联，GBK 检测逻辑一度丢失，由 commit `451bff03e fix(shell): reapply GBK encoding
> detection for shell output after refactor` 重新应用为当前的内联实现。

### 依赖

- `iconv-lite`（运行时通过传递依赖获得，**未在 `packages/opencode/package.json` 显式声明**，
  建议补 `dependencies` 声明以避免上游清理传递依赖时回归）

## 验证

### 2026-05-09 实际工具测试

**测试方法**：创建 GBK 编码的 .bat 脚本，使用 shell 工具执行。

**测试结果**：✅ 通过

| 测试项 | 期望结果 | 实际结果 |
|--------|-----------|----------|
| 执行 GBK 脚本 | 正确显示中文 | 中文正确显示 (`中文GBK输出`、`完成`) |

**测试文件**：`d:\Users\bobowsh\AppData\Local\Temp\test-encoding\test-gbk.bat`
脚本内容：GBK 编码的 `echo 中文GBK输出` 和 `echo 完成`，测试版本 1.14.44。

### 2026-06-05 复查（commit 451bff03e）

字节级回归测试：
- 构造 GBK 字节流 `d6 d0 ce c4 47 42 4b ca e4 b3 f6 0d 0a`（"中文GBK输出\r\n"）
- 喂入与 `shell.ts:537-567` 等价的 Node 脚本
- 输出：`"中文GBK输出\r\n"` ✓

TypeScript 类型检查通过。

## 相关文件

- `packages/opencode/src/tool/shell.ts`（当前实现，commit 451bff03e）
- `packages/opencode/src/tool/read.ts`（编码检测思路参考）

## 改进建议

- 把 `iconv-lite` 显式加入 `packages/opencode/package.json` 的 `dependencies`
- 抽取 `detectEncoding()` / `decodeWithEncoding()` 为命名函数并加单元测试
  （避免再次重构时被误删且没有回归覆盖）
