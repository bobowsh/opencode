---
doc_type: issue-report
title: Shell 输出 GBK/GB2312 编码显示乱码
severity: medium
tags: [shell, encoding, gbk, output]
status: open
created_at: 2026-05-08
---

## 问题描述

Shell 输出的内容如果是 GBK 或 GB2312 编码，显示为乱码。

## 复现步骤

1. 在 Windows 上执行输出 GBK 编码内容的 shell 命令（如 `chcp 936` 后的中文输出）
2. 查看输出结果，显示乱码

## 预期行为

能够正确识别并显示 GBK/GB2312 编码的输出内容。

## 实际行为

显示乱码，因为代码使用 `Stream.decodeText` 假设 UTF-8 编码。

## 环境信息

- 平台：Windows
- 涉及文件：`packages/opencode/src/tool/bash.ts`