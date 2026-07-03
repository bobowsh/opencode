# 四层记忆系统移植计划 → `E:\work\opencode\`

> 源仓库: `E:\work\MiMo-Code\packages\opencode\` (MiMo-Code, 基于 opencode fork)  
> 目标仓库: `E:\work\opencode\` (opencode v1.17.1)  
> 撰写日期: 2026-06-20

---

## 一、目标仓库现状确认

| 维度        | Target 现状                                                                       | 移植影响                                   |
| --------- | ------------------------------------------------------------------------------- | -------------------------------------- |
| 数据库       | drizzle-orm + SQLite（`db.run()/all()/get()`）                                    | 可用；FTS5 需通过 migration raw SQL 创建       |
| Storage   | 纯 JSON 文件 KV 存储                                                                 | 不用；记忆数据全走 SQLite + Markdown            |
| Effect 体系 | `Context.Service` + `Layer.effect` + `Effect.gen`                               | 和 Source 一致，模式直接复用                     |
| 插件钩子      | v2，有 `tool.execute.after`，**无** `actor.preStop`                                 | checkpoint 验证用 `tool.execute.after` 替代 |
| Subagent  | 仅 Task Tool，支持 `background: true`                                               | writer 用 Task Tool 后台跑                 |
| Agent 定义  | 硬编码在 `agent.ts` 的 `agents` 对象                                                   | 新 agent 加到此对象                          |
| Session 表 | 有 `tokens_input/output/reasoning/cache_read/cache_write`，**无** `actor_registry` | dream 的 SQL 查询需适配                      |
| 溢出处理      | 只有 compaction（LLM 摘要压缩），无 checkpoint                                            | 需在 overflow 路径加入 checkpoint 分支         |
| 路径        | `Global.Path.data` = `~/.local/share/opencode`                                  | 记忆文件统一放 `data/memory/` 下                 |

---

## 二、四层架构在 Target 的实现方案

```
┌────────────────────────────────────────────────────────────────┐
│ L1 基于文件的内存    Markdown 文件 on disk                       │
│   项目: <data>/memory/projects/<id>/                            │
│      MEMORY.md                                                  │
│   全局: <data>/memory/global/                                    │
│      MEMORY.md                                                  │
│   sessions/<sid>/{checkpoint,notes,tasks}/  ← 存文件层          │
│   → paths.ts + templates.ts + budgeted-read.ts                  │
├────────────────────────────────────────────────────────────────┤
│ L2 FTS5 索引层      SQLite FTS5 虚拟表 + BM25 搜索              │
│   memory_fts 表 + memory_fts_idx 虚拟表                          │
│   → fts.sql.ts(migration) + fts-query.ts + reconcile.ts         │
│     + service.ts + tool/memory.ts                                │
├────────────────────────────────────────────────────────────────┤
│ L3 检查点系统       后台 Task Tool + tool.execute.after 验证回调  │
│   overflow → taskTool(background) → writer subagent              │
│   → tool.execute.after → validate → retry if needed             │
│   → insertRebuildBoundary(合成 user message 注入上下文)          │
│   → checkpoint.ts + templates/validator/retry/                  │
│     + budgeted-read + prompt.ts overflow hook                    │
├────────────────────────────────────────────────────────────────┤
│ L4 整合代理          Dream / Distill hidden subagent              │
│   → dream.txt + distill.txt + auto-dream.ts                     │
│     + agent.ts 注册 + 命令注册                                   │
└────────────────────────────────────────────────────────────────┘
```

> **路径约定**：
> 
> - 项目级记忆文件：`<data>/memory/projects/<project_id>/MEMORY.md`（`<data>` = `Global.Path.data`）
> - 全局级记忆文件：`<data>/memory/global/MEMORY.md`
> - Session 级文件：`<data>/memory/sessions/<session_id>/`（`checkpoint.md` / `notes.md` / `tasks/`）

---

## 三、逐文件移植清单

### 3.1 L1+L2 基础记忆层（8 新文件 + 2 新 migration）

| 操作     | 文件                        | 说明                                                                                                                                                                    |
| ------ | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **新建** | `src/memory/paths.ts`     | 路径解析 + 类型定义。`root` 统一为 `<Global.Path.data>/memory`；`parsePath()` 匹配 `memory/(projects|sessions|global)/...` 结构。`buildPath()` 按 scope 拼接相对路径，服务层再拼 `Global.Path.data`。 |
| **新建** | `src/memory/fts.sql.ts`   | 仅定义 drizzle `sqliteTable` schema（不含 FTS5 虚拟表，虚拟表在 migration 中 raw SQL 创建）                                                                                             |
| **新建** | `src/memory/fts-query.ts` | 纯函数，token 化 + OR 连接 + 短语引用。**零改动复制**                                                                                                                                  |
| **新建** | `src/memory/reconcile.ts` | 磁盘文件 → SQLite 双向同步。逻辑可复用，将 Storage 层调用改为 SQLite 调用                                                                                                                    |
| **新建** | `src/memory/service.ts`   | `Memory.Service` Effect 服务：`reconcile()` + `search()`。依赖 `Database.Service`                                                                                           |
| **新建** | `src/memory/index.ts`     | re-export                                                                                                                                                             |
| **新建** | `src/tool/memory.ts`      | Agent 可用的 `memory` 搜索工具。调用 `Memory.Service.search()`                                                                                                                  |
| **新建** | `src/tool/memory.txt`     | 工具描述文案。直接复制                                                                                                                                                           |

**新增 migration**（`packages/core/src/database/migration/`）：

| 文件                    | 内容                                                                                                                                                                                                                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `memo_fts_table.ts`   | `CREATE TABLE IF NOT EXISTS memory_fts (id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT NOT NULL UNIQUE, scope TEXT NOT NULL, scope_id TEXT NOT NULL DEFAULT '', type TEXT NOT NULL, body TEXT NOT NULL, fingerprint TEXT NOT NULL, last_indexed_at INTEGER NOT NULL)` + 两个 index |
| `memo_fts_virtual.ts` | `CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts_idx USING fts5(body, content='memory_fts', content_rowid='id')`                                                                                                                                                                    |

两文件均需加入 `packages/core/src/database/migration.gen.ts` 的 `Promise.all([...])` 列表。

---

### 3.2 L3 检查点系统（9 新文件 + 1 修改）

| 操作     | 文件                                             | 说明                                                                                                                       |
| ------ | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **新建** | `src/session/checkpoint-paths.ts`              | 路径工具。项目 scope: `<data>/memory/sessions/<sid>/`；全局 scope: `<data>/memory/global/`；项目记忆: `<data>/memory/projects/<project_id>/MEMORY.md` |
| **新建** | `src/session/checkpoint-templates.ts`          | 11 节 checkpoint 模板 + MEMORY.md 模板 + notes.md 模板。**零改动复制**                                                                |
| **新建** | `src/session/budgeted-read.ts`                 | Token 预算文件读取。**零改动复制**                                                                                                   |
| **新建** | `src/session/checkpoint-context.ts`            | 内存映射（priorTitles + expectedRevisions）。逻辑可复用                                                                              |
| **新建** | `src/session/checkpoint-progress-reconcile.ts` | 子 agent 进度汇总。逻辑可复用                                                                                                       |
| **新建** | `src/session/checkpoint-validator.ts`          | 预算/结构验证器 + Violation 类型。**零改动复制**                                                                                        |
| **新建** | `src/session/checkpoint-retry.ts`              | 验证失败 → 反射消息 → 重试。**零改动复制**                                                                                               |
| **新建** | `src/session/checkpoint-align.ts`              | Delta 切片对齐。逻辑可复用                                                                                                         |
| **新建** | `src/session/checkpoint.ts`                    | **最大改动点**：                                                                                                               |
|        |                                                | • 去掉 `tryStartCheckpointWriter` 里的 actor spawn 逻辑                                                                        |
|        |                                                | • 改为 `taskTool.execute({ description, prompt, subagent_type: "checkpoint-writer", background: true })`                   |
|        |                                                | • 新增 `validateAfterCompletion(sessionID, taskID)` — 供 plugin hook 调用                                                     |
|        |                                                | • `renderRebuildContext()` 逻辑直接复制，适配 target 的 session/message API                                                        |
|        |                                                | • 新增 `insertRebuildBoundary()` — 合成 user message 注入上下文（适配 target session API）                                            |
| **修改** | `src/session/prompt.ts`                        | 在 overflow 分支（约 line 1220）加入 checkpoint 路径：                                                                              |

```typescript
// 伪代码位置：runLoop 中 overflow 检测之后
if (isOverflow && isMainAgent) {
  const hasCP = yield* checkpoint.hasCheckpoint(sessionID)
  if (hasCP) {
    yield* checkpoint.waitForWriter(sessionID).pipe(Effect.ignore)
    const inserted = yield* checkpoint.insertRebuildBoundary({ sessionID, ... })
    if (inserted) { skipOverflowCheck = true; continue }
  }
  // 没有 checkpoint → 降级到 compaction（target 原有逻辑不变）
}
```

---

### 3.3 L4 整合代理（3 新文件 + 2 修改）

| 操作     | 文件                                       | 说明                                                                                        |
| ------ | ---------------------------------------- | ----------------------------------------------------------------------------------------- |
| **新建** | `src/agent/prompt/checkpoint-writer.txt` | checkpoint-writer 任务 prompt。**零改动复制**                                                     |
| **新建** | `src/agent/prompt/dream.txt`             | Dream 整合 prompt。复制后**去掉 `actor_registry` 相关 SQL 查询**，用 `session` + `message` + `todo` 表替代 |
| **新建** | `src/agent/prompt/distill.txt`           | Distill 打包 prompt。复制，检查 SQL 查询是否依赖 `actor_registry`，如有则同样去掉                               |
| **修改** | `src/agent/agent.ts`                     | 加入 3 个新 agent：                                                                            |

```typescript
"checkpoint-writer": {
  mode: "subagent", hidden: true, native: true,
  permission: [
    { permission: "*", pattern: "*", action: "deny" },
    { permission: "read", pattern: "data/memory/**", action: "allow" },
    { permission: "write", pattern: "data/memory/**", action: "allow" },
    { permission: "bash", pattern: "*", action: "allow" },
  ],
  steps: 50,
},
"dream": {
  mode: "subagent", hidden: true, native: true,
  permission: [
    { permission: "*", pattern: "*", action: "deny" },
    { permission: "read", pattern: "data/memory/**", action: "allow" },
    { permission: "write", pattern: "data/memory/**", action: "allow" },
    { permission: "memory", pattern: "*", action: "allow" },
    { permission: "bash", pattern: "*", action: "allow" },
  ],
  steps: 100,
},
"distill": { /* 类似 dream */ }
```

| 修改 | `src/agent/config.ts` | 加入 `SYSTEM_SPAWNED_AGENT_TYPES = new Set(["checkpoint-writer", "dream", "distill"])` |

---

### 3.4 配置（1 修改）

在 `src/config/config.ts` 的 `InfoSchema` 中新增：

```typescript
memory: Schema.optional(Schema.Struct({
  cc_index: Schema.optional(Schema.Boolean),
})),

checkpoint: Schema.optional(Schema.Struct({
  thresholds: Schema.optional(Schema.Array(Schema.String)),
  reserved: Schema.optional(Schema.NonNegativeInt),
  max_writer_failures: Schema.optional(Schema.PositiveInt),
  fork: Schema.optional(Schema.Boolean),
  task_archive_days: Schema.optional(Schema.NonNegativeInt),
  memory_reconcile_on_search: Schema.optional(Schema.Boolean),
  memory_search_score_floor: Schema.optional(Schema.Number),
  push_caps: Schema.optional(Schema.Struct({
    tasks_ledger: Schema.optional(Schema.NonNegativeInt),
    focus_task: Schema.optional(Schema.NonNegativeInt),
    actor_ledger: Schema.optional(Schema.NonNegativeInt),
    memory_titles: Schema.optional(Schema.NonNegativeInt),
    global: Schema.optional(Schema.NonNegativeInt),
    checkpoint: Schema.optional(Schema.NonNegativeInt),
    memory: Schema.optional(Schema.NonNegativeInt),
    notes: Schema.optional(Schema.NonNegativeInt),
    design_decisions: Schema.optional(Schema.NonNegativeInt),
    open_notes: Schema.optional(Schema.NonNegativeInt),
  })),
})),

dream: Schema.optional(Schema.Struct({
  auto: Schema.optional(Schema.Boolean),
  interval_days: Schema.optional(Schema.NonNegativeInt),
})),

distill: Schema.optional(Schema.Struct({
  auto: Schema.optional(Schema.Boolean),
  interval_days: Schema.optional(Schema.NonNegativeInt),
})),
```

---

### 3.5 命令（1 修改）

在 `src/command/index.ts` 注册：

| 命令            | Agent               | 说明        |
| ------------- | ------------------- | --------- |
| `/checkpoint` | `checkpoint-writer` | 手动触发检查点写入 |
| `/dream`      | `dream`             | 手动触发记忆整合  |
| `/distill`    | `distill`           | 手动触发工作流打包 |

---

### 3.6 插件：checkpoint 验证回调（1 修改）

**新建** `src/plugin/checkpoint-validator.ts`，在 `internalPlugins()` 中注册：

```typescript
const CheckpointValidatorPlugin = () => ({
  "tool.execute.after": async ({ tool, sessionID, callID, output }) => {
    if (tool !== "task") return
    if (!output.metadata?.agent_type?.includes("checkpoint-writer")) return
    // 调用 SessionCheckpoint.validateAfterCompletion(sessionID, callID)
    // 失败则重新 taskTool 执行，带上纠正 prompt
  }
})
```

---

### 3.7 自动触发（1 新文件 + 1 修改）

| 操作     | 文件                          | 说明                                                                                                       |
| ------ | --------------------------- | -------------------------------------------------------------------------------------------------------- |
| **新建** | `src/session/auto-dream.ts` | `shouldAutoDream()` / `shouldAutoDistill()` + 触发逻辑。逻辑可复用，改 session 查询 API                                |
| **修改** | `src/session/prompt.ts`     | runLoop 的 step === 1 时，调用 `shouldAutoDream()` / `shouldAutoDistill()`，触发条件满足时 taskTool 后台跑 dream/distill |

---

## 四、已确认的关键决策

| #   | 问题                                | 决策                                                                                                                                    |
| --- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Overflow 处理策略                     | **并行存在**：overflow 优先 checkpoint（有则用，无则降级 compaction）。改动最小                                                                             |
| 2   | Dream agent 的 `actor_registry` 查询 | **改 prompt**：去掉 `actor_registry` 查询，用现有 `session` + `message` 表替代。不建新表                                                                |
| 3   | 记忆文件存放目录                          | **项目记忆**：`<data>/memory/projects/<project_id>/MEMORY.md`<br>**全局记忆**：`<data>/memory/global/MEMORY.md`<br>**Session 文件**：`<data>/memory/sessions/<session_id>/` |
| 4   | 实现批次                              | **分批 P0→P1→P2→P3**，每批带测试                                                                                                              |

---

## 五、测试策略

### 5.1 测试原则

- 优先在 `test/` 目录下添加集成测试和单元测试
- 避免 mock，测试实际实现
- 每批完成后必须跑通相关测试才能进入下一批

### 5.2 P0 测试（L1+L2）

**单元测试**：

| 测试文件                                 | 测什么                                                          |
| ------------------------------------ | ------------------------------------------------------------ |
| `test/unit/memory-paths.test.ts`     | `parsePath()` / `buildPath()` / `resolveProjectId()` 路径解析正确性 |
| `test/unit/memory-fts-query.test.ts` | `buildFtsQuery()` token 化、OR 连接、短语引用、空输入处理                   |
| `test/unit/memory-reconcile.test.ts` | fingerprint 变更检测、双向同步逻辑（可隔离 Database 层）                      |

**集成测试**：

| 测试文件                                      | 测什么                                                                              |
| ----------------------------------------- | -------------------------------------------------------------------------------- |
| `test/integration/memory-service.test.ts` | 创建 MEMORY.md → 跑 reconcile → FTS 搜索能命中；修改文件 → 再 reconcile → 索引更新；删除文件 → prune 生效 |

### 5.3 P1 测试（L3）

**单元测试**：

| 测试文件                                     | 测什么                  |
| ---------------------------------------- | -------------------- |
| `test/unit/checkpoint-validator.test.ts` | 预算超限检测、结构错误检测、重复标题检测 |
| `test/unit/checkpoint-retry.test.ts`     | 验证失败 → 反射消息 → 重试循环   |
| `test/unit/budgeted-read.test.ts`        | token 预算截断、节感知截断     |
| `test/unit/checkpoint-paths.test.ts`     | 路径生成正确性              |

**集成测试**：

| 测试文件                                  | 测什么                                                                                    |
| ------------------------------------- | -------------------------------------------------------------------------------------- |
| `test/integration/checkpoint.test.ts` | 模拟 overflow → checkpoint-writer 被触发 → checkpoint.md 被创建 → insertRebuildBoundary 注入合成消息 |

### 5.4 P2 测试（插件）

| 测试文件                                  | 测什么                                                               |
| ------------------------------------- | ----------------------------------------------------------------- |
| `test/unit/checkpoint-plugin.test.ts` | `tool.execute.after` 钩子正确识别 checkpoint-writer 完成 → 调用验证 → 失败时触发重跑 |

### 5.5 P3 测试（L4）

| 测试文件                                   | 测什么                                       |
| -------------------------------------- | ----------------------------------------- |
| `test/unit/auto-dream.test.ts`         | `shouldAutoDream()` 时间间隔判断、首次运行项目年龄判断     |
| `test/integration/dream-agent.test.ts` | dream agent 能正确读取 memory 文件并整合到 MEMORY.md |

### 5.6 每批验证命令

```bash
# 单元测试
bun test test/unit/

# 集成测试（需要数据库）
bun test test/integration/

# 类型检查
bun typecheck

# 构建检查
bun build
```

---

## 五、工作量估算

| 阶段         | 新文件             | 改文件                                                         | 估算         |
| ---------- | --------------- | ----------------------------------------------------------- | ---------- |
| P0 L1+L2   | 8 + 2 migration | 1 (config)                                                  | 2-3 天      |
| P1 L3 检查点  | 9               | 1 (prompt.ts)                                               | 3-4 天      |
| P2 插件 + 验证 | 1               | 1 (plugin/index.ts)                                         | 1 天        |
| P3 L4 整合代理 | 3               | 2 (agent.ts, config.ts) + 1 (auto-dream.ts) + 1 (prompt.ts) | 2-3 天      |
| **总计**     | **~23**         | **~6**                                                      | **8-11 天** |

---

## 六、关键依赖关系图

```
P0 ──────────────────────────────────────────────────────────┐
  paths.ts ─→ fts.sql.ts(migration)                           │
  fts-query.ts ─→ reconcile.ts ─→ service.ts                  │
  service.ts ─→ tool/memory.ts                                │
  config.ts (新增 memory/checkpoint/dream/distill 配置节)      │
                                                              ▼
P1 ──────────────────────────────────────────────────────────┐
  checkpoint-paths.ts ─→ templates.ts ─→ budgeted-read.ts     │
  checkpoint-validator.ts ← checkpoint-retry.ts               │
  checkpoint-align.ts ← checkpoint-progress-reconcile.ts      │
  checkpoint-context.ts                                       │
  ↓                                                           │
  checkpoint.ts (最大改动，依赖上面全部 + taskTool API)         │
  ↓                                                           │
  prompt.ts overflow hook (依赖 checkpoint.ts)                │
                                                              ▼
P2 ──────────────────────────────────────────────────────────┐
  plugin/checkpoint-validator.ts (依赖 checkpoint.ts)         │
                                                              ▼
P3 ──────────────────────────────────────────────────────────┐
  checkpoint-writer.txt ─→ agent.ts (注册新 agent)            │
  dream.txt ─→ agent.ts                                       │
  distill.txt ─→ agent.ts                                     │
  auto-dream.ts ─→ prompt.ts (step===1 触发点)               │
  command/index.ts (注册 /checkpoint /dream /distill)         │
└─────────────────────────────────────────────────────────────┘
```

---

## 七、风险与缓解

| 风险                                                 | 影响                  | 缓解                                                               |
| -------------------------------------------------- | ------------------- | ---------------------------------------------------------------- |
| FTS5 在目标 SQLite 版本不可用                              | L2 完全无法工作           | 降级到 `LIKE` 查询（service.ts 加 fallback）                             |
| `taskTool.execute(background)` 在 target 行为不同       | L3 验证回调无法触发         | 降级为前台阻塞模式，牺牲非阻塞但保留功能                                             |
| dream prompt 的 SQL 查询依赖 `actor_registry` 表         | L4 无法查询完整轨迹         | 改 prompt 去掉该查询，或先建该表                                             |
| `prompt.ts` 的 overflow 路径改法破坏 target 原有逻辑          | 影响所有会话的 overflow 处理 | 先加新分支，保留原有 compaction 分支作为 fallback                              |
| migration 系统对 FTS5 虚拟表的支持                          | 表创建失败               | 在 migration 的 `up()` 里用 `tx.run()` 执行 raw SQL                    |
| `insertRebuildBoundary` 依赖 target 不存在的 session API | 上下文无法重建             | 适配 target 的 `sessions.createMessage` + `sessions.createPart` API |
