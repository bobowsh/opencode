---
doc_type: requirement
slug: skip-default-plugins
pitch: 不想装默认插件时设个环境变量，启动快、不联网
status: current
last_reviewed: 2026-05-23
implemented_by: []
tags: [startup, plugin, environment, offline]
---

# 通过环境变量跳过默认插件安装

## 用户故事

- 作为一个离线环境的使用者，我启动 opencode 时它卡在 npm install 默认插件上然后超时——我只想要一个不联网能跑的最小版本。
- 作为一个在 CI/CD 里跑自动化脚本的人，我每次启动都要白等几十秒装插件，而插件对自动化场景没用。
- 作为一个对默认插件不感兴趣的用户，我想要一个干净的开箱体验，不要每次启动都下载东西。

## 为什么需要

opencode 启动时自动安装 `@opencode-ai/plugin` 包。联网环境没问题，但在离线环境、CI 服务器、或者对默认插件没需求的情况下，这个安装步骤白白浪费时间，失败还会阻塞启动。

## 怎么解决

加一个环境变量 `OPENCODE_DISABLE_DEFAULT_PLUGINS`，设了就不执行默认插件安装。用户按需选择要不要它，不需要的不受影响。

## 边界

- 只跳过 `@opencode-ai/plugin` 这个默认包的安装，不影响用户在 `opencode.json` 里手动配置的其他插件。
- 环境变量只在当前进程的生命周期内生效，不影响全局配置。
- 不删已有插件缓存，只跳过安装步骤——下次不设该变量时还会装。
