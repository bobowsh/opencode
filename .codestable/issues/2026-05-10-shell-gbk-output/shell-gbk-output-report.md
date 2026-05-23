---
doc_type: issue-report
issue: 2026-05-10-shell-gbk-output
title: Windows Shell 模式 GBK 编码输出乱码
severity: medium
tags: [shell, encoding, gbk, windows, terminal]
status: closed
created_at: 2026-05-10
resolved_at: 2026-05-10
---

## 问题描述

Windows 下 Shell 模式（按 `!` 切换）执行 shell 命令（如 `dir`），GBK 编码的输出显示为乱码。

## 复现步骤

1. 打开 PTY 终端
2. 按 `!` 切换到 Shell 模式
3. 执行 `dir` 命令
4. 查看输出，显示乱码

## 预期行为

Shell 模式能正确显示 GBK/GB2312 编码的输出内容。

## 实际行为

Shell 模式和 PTY 终端模式都出现乱码。

## 环境信息

- 平台：Windows
- 代码页：936 (GBK)
- 涉及文件：`packages/opencode/src/session/prompt.ts`

## 错误分析记录

最初分析认为根因在 PTY 层（`src/pty/index.ts`），并在 `onData` 回调中添加了编码转换。

后来验证发现该修复**无效**，真正需要修复的位置是 **Shell 模式**的输出处理。

正确根因见 `shell-gbk-output-fix-note.md`。

## 相关文件

- `packages/opencode/src/session/prompt.ts`（正确修复位置）
- `packages/opencode/src/pty/index.ts`（误判位置，无效修复）