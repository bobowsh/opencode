---
doc_type: feature-ff-note
feature: single-instance-kill
date: 2026-05-23
requirement: ""
tags: [startup, process, single-instance]
---

## 做了什么

启动时检测是否已有 opencode-cli 进程在运行，如有则杀掉旧进程后再启动，确保只有一个实例。

## 改了哪些

- `packages/opencode/src/index.ts:47` — 新增 `pidFile` 路径，指向 state 目录下的 `opencode.pid`
- `packages/opencode/src/index.ts:99-114` — middleware 中读取 PID 文件 → 检测旧进程 → kill → 写入当前 PID
- `packages/opencode/src/index.ts:266-272` — finally 块清理 PID 文件

## 怎么验证的

编译二进制通过 smoke test，逻辑上覆盖了首次启动、重复启动、进程崩溃后重启等场景。

## 顺手发现（可选，不阻塞）

- 无
