---
doc_type: issue-analysis
created: 2026-05-21
severity: critical
tags: [crash, startup, bus, instanceref]
status: open
fix_strategy: graceful-degradation
---

# 根因分析：Bus publish 缺少 InstanceRef 崩溃

## 回顾

执行 `opencode-cli run` 时，启动阶段因 Bus 模块级函数无法获取 `InstanceRef` 而崩溃，日志出现 "disposing all instances" 后异常退出。

详见 `bus-publish-instance-ref-report.md`。

## 根因定位

### 错误链

```
非 Effect 代码调用 Bus.publish()
  → bus/index.ts 独立 makeRuntime 执行 publish 方法
    → Effect 内部 InstanceState.get(state)
      → InstanceState.directory → InstanceState.context
        → yield* InstanceRef → undefined
          → Effect.die("InstanceRef not provided") [instance-state.ts:17]
```

### 关键文件

| 文件 | 角色 |
|------|------|
| `src/bus/index.ts:87-107` | `publish` 方法调用 `InstanceState.get(state)` |
| `src/bus/index.ts:179-201` | 模块级 `publish()` / `subscribe()` / `subscribeAll()` 使用独立 `makeRuntime` |
| `src/effect/run-service.ts:24-31` | `attach()` 从 `Fiber.getCurrent()` 捕获 InstanceRef |
| `src/effect/instance-state.ts:15-18` | `context` 读取 `InstanceRef`，undefined 时 die |
| `src/config/command.ts:40` | 配置解析失败时调用 `Bus.publish()` |
| `src/config/agent.ts:120` | 同上 |

### 为什么是偶现

不是每次启动都触发，因为：
1. 需要 config 解析失败（有非法 command/agent markdown 文件）才会调用 `Bus.publish`
2. 启动中文件事件（FileWatcher 回调）也可能触发
3. 不同工作目录、不同配置文件的用户触发概率不同
4. 但代码缺陷是一直存在的——一旦触发就是崩溃

### 为何出现 "disposing all instances"

Effect.die（不可恢复缺陷）导致 fiber 异常退出，scope 关闭时 InstanceStore 的 `addFinalizer` 运行 `disposeAll()`，打印该日志。

## 修复策略（方案 A）

让 `Bus.publish` 在缺失 `InstanceRef` 时静默跳过，而非 `Effect.die`。

具体改动：
1. `src/bus/index.ts:87-107`：`publish` 方法中 `InstanceState.get(state)` 失败时，跳过整个发布操作
2. `src/bus/index.ts:110-129` / `subscribe` / `subscribeAll` / `subscribeCallback` / `subscribeAllCallback`：同策略

适用条件：没有 InstanceRef 时 Bus 事件不需要发布——因为没有实例上下文，事件没有订阅者。静默跳过是安全行为。

## 风险

- 低风险：`Bus.publish` 在非 Effect 上下文的调用本就不应该期望有订阅者
- 无破坏性：Effect 上下文内的正常调用不受影响（InstanceRef 正常提供）
