---
doc_type: issue-report
issue: 2026-05-10-desktop-taskbar-icon
summary: 桌面版任务栏显示默认文档图标而非 OpenCode Logo
severity: P2
tags: [desktop, icon, taskbar, windows]
status: confirmed
created_at: 2026-05-10
---

# 桌面版任务栏图标错误 Issue Report

## 1. 问题现象

桌面版启动后，任务栏上显示的是系统默认的文档图标，而不是 OpenCode 的 Logo 图标。

## 2. 复现步骤

1. 安装桌面版
2. 启动 OpenCode 桌面版
3. 查看任务栏图标

复现频率：**稳定（每次都出现）**

## 3. 期望 vs 实际

**期望行为**：任务栏显示 OpenCode 的 Logo 图标

**实际行为**：显示系统默认的文档图标

## 4. 环境信息

- 涉及模块：桌面版窗口 / 图标设置
- 相关文件：待定
- 运行环境：Windows 桌面版

## 5. 严重程度

**P2 中等** — 不影响核心功能使用，但影响品牌展示和用户体验