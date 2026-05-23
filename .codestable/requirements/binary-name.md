---
doc_type: requirement
slug: binary-name
pitch: 编译产物文件名和项目名明确区分，避免和平台命令重名
status: current
last_reviewed: 2026-05-23
implemented_by: []
tags: [build, naming]
---

# 编译产物以 opencode-cli 命名

## 用户故事

- 作为一个从 GitHub 下载二进制的人，我希望拿到手的文件名能说清它是 opencode 的命令行版本，而不是和 `opencode` SDK、桌面版等东西混在一起。
- 作为一个在系统里装多个 opencode 组件的人，我不希望"opencode"这个名字被 PATH 里不知哪个版本占了，排查时还得翻 bin 目录。

## 为什么需要

opencode 项目既有 CLI 工具、又有 SDK、又有桌面端 Tauri 应用。如果编译产物直接叫 `opencode`（或 `opencode.exe`），用户在 PATH 里看到它时无法区分是 CLI 还是别的组件。另外 `opencode` 这个名字在某些语境下容易被误解为平台命令，加 `-cli` 后缀让命名自解释。

## 怎么解决

编译脚本中把输出文件从 `opencode` 改为 `opencode-cli`。安装程序、smoke test 的路径随之更新。用户下载运行 `opencode-cli`，名字本身就说明它是命令行版本。

## 边界

- 不改项目名（repository/package name 保持 `opencode`），只改编译产物文件名。
- 不涉及 SDK、桌面端或其他组件的命名。
- 安装包的快捷方式、菜单入口名不受影响（依然叫"opencode"）。
