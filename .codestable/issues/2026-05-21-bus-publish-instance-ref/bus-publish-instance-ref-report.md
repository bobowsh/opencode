---
doc_type: issue-report
created: 2026-05-21
severity: critical
tags: [crash, startup, bus, instanceref]
status: open
---

# Bus publish / subscribe 缺少 InstanceRef 导致启动崩溃

## 现象

执行 `opencode-cli run "1" --print-logs --model opencode/qwen3.6-plus-free` 时，启动过程崩溃，日志：

```
INFO  service=db count=20 mode=bundled applying migrations
INFO  service=default disposing all instances
ERROR ... InstanceRef not provided ... fatal
Error: Unexpected error
```

关键特征：
1. "creating instance" 日志未出现 —— 实例尚未开始创建
2. "disposing all instances" 日志出现 —— disposeAll 被触发
3. 崩溃是 Effect.die（不可恢复缺陷），非普通错误

## 复现步骤

1. 在项目目录外执行 `opencode-cli run "1" --print-logs`
2. 启动过程中触发 Bus 操作时崩溃
3. 偶现（与启动时序、文件事件、插件初始化顺序有关）

## 影响范围

- 启动阶段即崩溃，`opencode run` 命令无法使用
- 严重性：critical（功能完全不可用）
- 影响所有 `opencode-cli run` 非交互式调用
