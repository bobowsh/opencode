---
doc_type: feature-design
feature: 2026-06-21-memory-system
status: draft
summary: 将 MiMo-Code 的四层持久记忆系统（Memory FTS + History FTS + Checkpoint + Compaction + Dream）移植到 opencode，适配 opencode 的存储路径、EventV2 事件系统、Drizzle ORM 和工具注册体系
tags: [memory, history, checkpoint, fts5, dream, compaction]
---

## 0. 术语约定

| 术语                | 定义                                                                                        | 防冲突结论                                                                    |
| ----------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Memory（记忆）        | 基于 SQLite FTS5 全文索引的文件级记忆：`MEMORY.md` / `checkpoint.md` / `notes.md` / `tasks/<tid>/*.md` | 新建模块 `packages/opencode/src/memory/`，已有空目录                               |
| History（历史轨迹）     | 基于 SQLite FTS5 全文索引的会话消息历史搜索                                                              | 新建模块 `packages/opencode/src/history/`                                    |
| Checkpoint Writer | 由 LLM 驱动的子智能体，维护 `checkpoint.md` 结构化状态                                                    | opencode 现有 `Agent` 系统可注册为 built-in agent                                |
| Compaction        | 会话上下文窗口溢出时的历史消息压缩                                                                         | opencode 已有 `Compaction.Service`（`@opencode/SessionCompaction`），需扩展      |
| Dream             | 记忆整合子代理，由 LLM 驱动的子智能体，扫描会话轨迹 → 提取耐久知识写入 MEMORY.md                                  | 注册为 `SYSTEM_SPAWNED_AGENT_TYPE` 内置 agent，含 dream.txt prompt          |
| Distill           | 工作流打包子代理，由 LLM 驱动的子智能体，发现重复工作流 → 打包为 skill/agent/command                               | 注册为 `SYSTEM_SPAWNED_AGENT_TYPE` 内置 agent，含 distill.txt prompt        |
| Project ID        | 项目标识符                                                                                     | opencode 的 `ProjectV2.ID`（branded string），**不**用 MiMo-Code 的 SHA256 hash |
| Session ID        | 会话标识符                                                                                     | opencode 的 `SessionSchema.ID`（`ses_` 前缀）                                 |
| Config Directory  | 全局配置目录                                                                                    | `$OPENCODE_CONFIG_DIR` 或默认 `~/.config/opencode`                          |

## 1. 决策与约束

### 需求摘要

- **做什么**：将 MiMo-Code 的四层记忆系统完整移植到 opencode，包括持久化文件记忆（Memory FTS）、会话历史搜索（History FTS）、检查点管理（Checkpoint）、上下文压缩（Compaction）、记忆整合（Dream/Distill）
- **为谁**：opencode 用户——所有 Agent 会话自动享有跨会话持久记忆和历史检索能力
- **成功标准**：
   1. 项目级记忆文件 `<data>/memory/projects/<project_id>/MEMORY.md` 可被 FTS5 索引和 BM25 搜索
  2. 会话消息自动索引到 history_fts，支持 `search` 和 `around` 查询
  3. Checkpoint writer 子智能体能在会话边界自动写 `checkpoint.md`
  4. Compaction 在上下文超限时自动触发并重建
  5. `/dream` 命令能提取会话知识到项目记忆
   6. 全部 ~22 个测试文件移植后通过
- **明确不做**：
  1. 本次不移植 Claude Code 兼容（`cc_index`）——opencode 不直接消费 CC 记忆文件
  2. 本次不移植 checkpoint-progress-reconcile（子代理进度归并到主会话）——opencode 子代理模型不同
  3. 本次不修改 opencode 现有的 `SessionCompaction` 接口，只扩展其能力
   4. Session-level 持久化数据走 `<data>/memory/sessions/<session_id>/`，不走全局目录

### 复杂度档位

走"默认 CLI 工具"档位，无偏离。

### 关键决策

| 决策               | 选项                                                                            | 选择理由                                                                                  |
| ---------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| 存储路径             | 见下方路径规则                                                                       | 代码已落地：项目级和全局级均落在 `<data>/memory/` 下，由 `Global.Path.data` 统一管控                     |
| 事件系统适配           | 用 opencode EventV2 替代 MiMo-Code Bus                                           | opencode 已有 EventV2 事件系统，`MessageV2.Event.PartUpdated` / `PartRemoved` 可通过 EventV2 订阅 |
| Database API     | 用 opencode 的 `Database.Service` + Drizzle 替代 MiMo-Code 的 `Database.prepare()` | opencode 的 Drizzle ORM 模式更类型安全；FTS5 原生查询用 `sql` template 处理                           |
| 配置扩展             | 在 opencode 的 `InfoSchema` 中追加 `memory` / `history` 字段                         | 沿用现有扩展模式（`fileEncoding` 先例）                                                           |
| Project ID       | 用 opencode 的 `ProjectV2.ID`，不移植 `resolveProjectId()`                          | opencode 已有完整的 project ID 决议机制                                                        |
| Checkpoint Agent | 注册为 opencode built-in agent                                                   | opencode 的 `Agent` 系统已支持注册子智能体                                                        |
| 数据库表定义 | `packages/opencode/src/memory/fts.sql.ts` + `packages/opencode/src/history/fts.sql.ts` | 和业务代码放一起（同 MiMo-Code），通过 `storage/schema.ts` re-export 给 core 引用 |
| 迁移 | TypeScript 手写迁移 `packages/core/src/database/migration/`（FTS5 虚拟表 Drizzle Kit 生成不了） | opencode 迁移系统是 TypeScript 手写模式。基础表和虚拟表都通过 `tx.run(sql\`...\`)` 在迁移中建 |

### 存储路径规则（代码已落地）

```
# 项目级记忆（落在 <data>/memory/projects/<project_id>/）
<data>/memory/projects/<project_id>/
└── MEMORY.md                     ← 项目级跨会话持久知识

# Session 级记忆（落在 <data>/memory/sessions/<session_id>/）
<data>/memory/sessions/<session_id>/
├── checkpoint.md                 ← 会话检查点（checkpoint-writer 维护）
├── notes.md                      ← Agent 临时记录区
└── tasks/
    └── <task_id>/
        └── progress.md           ← 任务进展

# 全局级记忆（落在 <data>/memory/global/）
<data>/memory/global/
└── MEMORY.md                     ← 用户全局偏好/习惯（只读）
```

其中 `<data>` 为 `Global.Path.data`（默认 `~/.local/share/opencode`），不放在项目目录 `.opencode/` 或配置目录下。

项目 ID 用 opencode 的 `ProjectV2.ID` 决议，不移植 SHA256 hash。

## 2. 名词与编排

### 2.1 名词层

#### 现状

opencode 现有相关类型/基础设施：

- `Database.Service`（`packages/core/src/database/database.ts`）— Drizzle ORM + bun:sqlite
- `EventV2` 事件系统（`packages/core/src/event.ts`）— 发布/订阅/投影
- `Config.Service` + `InfoSchema`（`packages/opencode/src/config/config.ts`）— 配置扩展点
- `ProjectV2.ID`（`packages/core/src/project.ts`）— 项目标识符
- `SessionSchema.ID`（`packages/core/src/session/schema.ts`）— 会话标识符
- `Agent.Info` / `Agent.Service`（`packages/opencode/src/agent/agent.ts`）— 智能体注册
- `Tool.Registry`（`packages/opencode/src/tool/registry.ts`）— 工具注册
- `Tool.Def`（`packages/opencode/src/tool/tool.ts`）— 工具定义类型
- `Global.Path`（`packages/core/src/global.ts`）— 全局路径
- `Session.Info` / `SessionTable` — Session 表（含 `directory`、`path` 字段）
- `MessageTable` / `PartTable` / `SessionMessageTable` — 消息相关表

现有 Compaction 表字段（`session/time_compacting`）已存在。

#### 变化

**新增表（在 `packages/opencode/src/memory/fts.sql.ts` 和 `packages/opencode/src/history/fts.sql.ts`）：**

```ts
// memory_fts 表 — 文件记忆全文索引
export const MemoryFtsTable = sqliteTable("memory_fts", {
  id: integer().primaryKey({ autoIncrement: true }),
  path: text().notNull().unique(),
  scope: text().notNull(),
  scope_id: text().notNull().default(""),
  type: text().notNull(),
  body: text().notNull(),
  fingerprint: text().notNull(),
  last_indexed_at: integer().notNull(),
}, (table) => [
  index("memory_fts_scope_idx").on(table.scope, table.scope_id),
  index("memory_fts_type_idx").on(table.type),
])
```

对应的 FTS5 虚拟表（通过 `packages/core/src/database/migration/` 下的 TypeScript 迁移文件创建，迁移里手写 raw SQL, Drizzle Kit 无法生成 FTS5 虚拟表）：

> Drizzle 表定义仅给代码提供类型安全查询用。表的真正创建（`CREATE TABLE` + `CREATE VIRTUAL TABLE` + 触发器）在迁移中执行。另在 `packages/opencode/src/storage/schema.ts` 中 re-export 两个表。

```sql
CREATE VIRTUAL TABLE memory_fts_idx USING fts5(
  body, content='memory_fts', content_rowid='id',
  tokenize='unicode61 remove_diacritics 1'
);
```

```ts
// history_fts 表 — 会话历史全文索引
export const HistoryFtsTable = sqliteTable("history_fts", {
  part_id: text().primaryKey(),
  session_id: text().notNull(),
  message_id: text().notNull(),
  project_id: text().notNull(),
  kind: text().notNull(),
  tool_name: text(),
  body: text().notNull(),
  time_created: integer().notNull(),
}, (t) => [
  index("history_fts_session_idx").on(t.session_id, t.time_created),
  index("history_fts_project_idx").on(t.project_id, t.time_created),
  index("history_fts_message_idx").on(t.message_id),
])
```

对应的 FTS5 虚拟表（迁移方式同上）：

```sql
CREATE VIRTUAL TABLE history_fts_idx USING fts5(
  body, content='history_fts', content_rowid='part_id',
  tokenize='unicode61 remove_diacritics 1'
);
```

**新增 Service Tag：**

| Tag                           | 文件                          | 职责        |
| ----------------------------- | --------------------------- | --------- |
| `@opencode/Memory`            | `src/memory/service.ts`     | 文件记忆索引与搜索 |
| `@opencode/History`           | `src/history/service.ts`    | 会话历史搜索    |
| `@opencode/History.Writer`    | `src/history/writer.ts`     | 历史事件写入器   |
| `@opencode/History.Backfill`  | `src/history/backfill.ts`   | 启动历史回填    |
| `@opencode/SessionCheckpoint` | `src/session/checkpoint.ts` | 检查点管理（新增） |
| 扩展现有 `SessionCompaction`      | `src/session/compaction.ts` | 现有，扩展能力   |

**新增配置字段（在 `ConfigV1.Info` 的 `InfoSchema` 扩展中）：**

```ts
// 对应 memory/config.ts 和 history/config.ts
memory: Schema.optional(Schema.Struct({
  reconcile_on_search: Schema.optional(Schema.Boolean).annotate({ description: "搜索前是否自动 reconcile" }),
  search_score_floor: Schema.optional(Schema.Number).annotate({ description: "BM25 相对分数阈值" }),
  // checkpoint budgets
  budget: Schema.optional(Schema.Struct({
    memory: Schema.optional(Schema.Number),       // 项目记忆 token 上限
    memory_titles: Schema.optional(Schema.Number), // 记忆标题 token 上限
    notes: Schema.optional(Schema.Number),         // 笔记 token 上限
    global: Schema.optional(Schema.Number),        // 全局记忆 token 上限
  })),
})),
history: Schema.optional(Schema.Struct({
  kinds: Schema.optional(Schema.Array(Kind)).annotate({ description: "哪些 kind 被索引" }),
})),
dream: Schema.optional(Schema.Struct({
  auto: Schema.optional(Schema.Boolean).annotate({ description: "是否在新会话启动时自动触发 dream" }),
  interval_days: Schema.optional(Schema.Number).annotate({ description: "最小间隔天数，默认 7" }),
})),
distill: Schema.optional(Schema.Struct({
  auto: Schema.optional(Schema.Boolean).annotate({ description: "是否在新会话启动时自动触发 distill" }),
  interval_days: Schema.optional(Schema.Number).annotate({ description: "最小间隔天数，默认 30" }),
})),
```

**新增命令（注册到 `Command` 系统）：**

```ts
// /dream — 手动触发一次记忆整合
{ name: "dream", agent: "dream", template: "...", ... }
// /distill — 手动触发一次工作流打包
{ name: "distill", agent: "distill", template: "...", ... }
```

**新增工具（注册到 `ToolRegistry`）：**

```ts
export const MemoryTool = Tool.define("memory", ...)   // @/tool/memory.ts
export const HistoryTool = Tool.define("history", ...)  // @/tool/history.ts
```

**新增 Agent（注册到 `Agent` 系统）：**

三个 agent 都标记为 `SYSTEM_SPAWNED_AGENT_TYPE`（`agent/config.ts`），系统按配置自动触发：

```ts
// checkpoint-writer: 内置子智能体，自动维护 checkpoint.md
{ name: "checkpoint-writer", mode: "subagent", native: true, hidden: true, ... }
// dream: 记忆整合子代理，扫描会话轨迹 → 写入 MEMORY.md
{ name: "dream", mode: "subagent", native: true, hidden: true, prompt: PROMPT_DREAM, toolAllowlist: ["read", "write", "edit", "glob", "grep", "memory", "bash"], ... }
// distill: 工作流打包子代理，发现重复工作流 → 打包为 skill/agent/command
{ name: "distill", mode: "subagent", native: true, hidden: true, prompt: PROMPT_DISTILL, toolAllowlist: ["read", "write", "edit", "glob", "grep", "memory", "bash"], ... }
```

#### 接口示例

**Memory.Service.search：**

```
 输入: { query: "permission deadlock", scope: "projects", limit: 5 }
 输出: [{ path: "<data>/memory/projects/abc/MEMORY.md",
         snippet: "...permission deadlock occurs when...",
         score: 3.24, scope: "projects", scope_id: "abc", type: "memory" }]
来源: packages/opencode/src/memory/service.ts
```

**History.Service.search：**

```
输入: { query: "port 5433", scope: "project" }
输出: [{ part_id: "par_xxx", session_id: "ses_yyy", message_id: "msg_zzz",
         kind: "assistant_text", snippet: "...port 5433 is...", score: 2.15 }]
来源: packages/opencode/src/history/service.ts
```

**History.Service.around：**

```
输入: { message_id: "msg_zzz", before: 3, after: 2 }
输出: { session_id: "ses_yyy",
         messages: [{ message_id: "msg_www", matched: false, parts: [...] },
                    { message_id: "msg_zzz", matched: true, parts: [...] }] }
来源: packages/opencode/src/history/service.ts
```

### 2.2 编排层

#### 主流程图

```mermaid
flowchart TB
    subgraph "Session Runtime"
        A[用户输入/LLM响应] --> B[Part 变更]
        B --> C[EventV2: PartUpdated / PartRemoved]
    end

    subgraph "History FTS"
        C --> D[HistoryWriter<br/>订阅事件 → upsert/delete history_fts]
        E[启动时] --> F[HistoryBackfill<br/>扫描 PartTable → 回填 history_fts]
    end

    subgraph "Memory FTS"
        G[磁盘文件变更] --> H[Memory.reconcile<br/>扫描 <data>/memory/ → 同步 memory_fts]
        I[Memory.search] --> J[FTS5 BM25 查询]
        J --> K[自动 reconcile（可选） → 返回结果]
    end

    subgraph "Checkpoint"
        L[token 阈值触发] --> M[checkpoint-writer<br/>子智能体启动]
        M --> N[读会话消息 → 写 checkpoint.md]
        N --> O[更新 MEMORY.md（知识提炼）]
    end

    subgraph "Compaction"
        P[上下文窗口溢出] --> Q[Compaction<br/>压缩历史 → 保留尾部]
        Q --> R[重建上下文：checkpoint + memory + 近期消息]
    end

    subgraph "Dream / Distill"
        S[定时/手动 /dream] --> T[Dream 子智能体<br/>扫描会话轨迹]
        T --> U[提取知识 → 写入 MEMORY.md]
        V[定时/手动 /distill] --> W[Distill<br/>发现重复工作流]
        W --> X[打包为 skill/subagent/command]
    end

    subgraph "LLM Agent"
        Y[system prompt] --> Z[buildMemoryInstructions<br/>注入四层文件说明]
        AA[memory tool] --> I
        AB[history tool] --> AC[History.search / around]
    end
```

#### 现状

opencode 现有相关流程：

- `SessionProcessor`（`processor.ts`）— 编排 LLM 调用循环，当前无 checkpoint 触发逻辑
- `Compaction.Service`（`compaction.ts`）— 已有上下文压缩，但无 checkpoint-aware 重建
- `EventV2` 事件 — `MessageV2.Event.PartUpdated` / `PartRemoved` 已定义
- `SystemPrompt`（`system.ts`）— 构建系统提示词，当前无记忆指令
- `ToolRegistry`（`registry.ts`）— 注册内置工具，当前无 memory/history 工具

#### 变化

1. **SessionProcessor 扩展**：
   
   - 在 LLM 调用循环中插入 `SessionCheckpoint.tryStartCheckpointWriter()` 触发逻辑
   - 在 Compaction 重建上下文时注入 checkpoint + memory + notes 内容

2. **Compaction 扩展**：
   
   - `prune()` — 新增 `session_id` 参数
   - 重建上下文时从 `SessionCheckpoint.loadLatest()` 读取当前 checkpoint
   - 从 `Memory.Service.root()` 获取项目记忆路径 → 读取 MEMORY.md

3. **EventV2 接入**：
   
   - `EventV2.subscribe(MessageV2.Event.PartUpdated)` → `HistoryWriter` 处理 upsert
   - `EventV2.subscribe(MessageV2.Event.PartRemoved)` → `HistoryWriter` 处理 delete

4. **System Prompt 注入**：
   
   - 在 `system.ts` 中添加 `buildMemoryInstructions()` 输出四层文件说明

5. **Bootstrap 扩展**：
   
   - `InstanceBootstrap.run` 中添加 `History.Backfill.init()`
   - 注册 memory 和 history 工具到 `ToolRegistry`

6. **Dream/Distill 自动触发**：
   
   - `session/prompt.ts` 在新会话启动时检查 `shouldAutoDream()` / `shouldAutoDistill()`（基于 `auto-dream.ts`）
   - 检查逻辑：配置 `{dream,distill}.auto` 是否启用 → 上次同类 session 距今是否超过 `interval_days` → 项目是否够老（首次检查最早 session 时间）
   - 条件满足时 spawn 对应的 system agent（`interactive: false`），注入任务 prompt
   - `MIN_SPAWN_GAP_MS = 10_000` 防止并发触发
   - `/dream` 和 `/distill` 命令绕过间隔检查，直接触发

#### 流程级约束

- **幂等性**：Memory.reconcile 基于 `fingerprint`（`size-mtimeMs`）检测变更；History.Backfill 用 `NOT EXISTS` 跳过已索引行
- **并发**：HistoryWriter 使用无界队列单消费者；Checkpoint writer 同一 session 有 F40 pending 队列（新请求覆盖旧请求）
- **错误语义**：HistoryWriter 写失败记录 warn 不阻塞；Checkpoint writer 失败触发重试循环（validate-retry）
- **扩展点**：Checkpoint 验证规则（16 条）可扩展；History kind 列表可配置

### 2.3 挂载点清单

| 挂载位置                                                          | 动作  | 说明                              |
| ------------------------------------------------------------- | --- | ------------------------------- |
| 数据库 `memory_fts` + `memory_fts_idx` 表                         | 新增  | FTS5 核心表，删除则 memory search 不可用  |
| 数据库 `history_fts` + `history_fts_idx` 表                       | 新增  | FTS5 核心表，删除则 history search 不可用 |
| Config `InfoSchema` 中 `memory`/`history`/`dream`/`distill` 字段 | 新增  | 删除则所有配置默认值硬编码                   |
| `ToolRegistry.builtin` 数组中 `memory`/`history`                 | 新增  | 删除则 LLM 无法调用对应工具                |
| `Agent` 系统中 `checkpoint-writer` 注册                            | 新增  | 删除则不自动写 checkpoint              |
| `InstanceBootstrap.run` 中 `Backfill.init()` + `Dream.init()`  | 新增  | 删除则启动时不回填、不定时 dream             |
| EventV2 `subscribe(PartUpdated/PartRemoved)`                  | 新增  | 删除则 history 索引不再实时更新            |
| `SystemPrompt` 中 `buildMemoryInstructions()` 注入               | 新增  | 删除则 agent 不知道内存文件规则             |
| `packages/core/src/database/migration/` 下 2 个迁移 TS 文件 + `migration.gen.ts` 注册 | 新增 | 删除则未创建 FTS5 表和虚拟表 |

### 2.4 推进策略

```
1. 核心 FTS 基础设施：在 `packages/opencode/src/memory/fts.sql.ts` 和 `packages/opencode/src/history/fts.sql.ts` 定义 Drizzle 表；在 `packages/core/src/database/migration/` 下手写 2 个 TypeScript 迁移（含基础表 `CREATE TABLE` + FTS5 虚拟表 + 同步触发器）；在 `migration.gen.ts` 注册；在 `packages/opencode/src/storage/schema.ts` re-export 表
   退出信号：bun typecheck 通过，启动后 `memory_fts` 和 `history_fts` 表存在，FTS5 虚拟表可用

2. Memory 模块移植：移植 memory/service.ts / paths.ts / reconcile.ts / fts.sql.ts / fts-query.ts
   适配：路径改为 opencode 的 Global.Path + 项目 .opencode 目录
    退出信号：Memory.reconcile 可扫描 `<data>/memory/` 目录并写 FTS 表

3. History 模块移植：移植 history/service.ts / writer.ts / backfill.ts / extract.ts / fts.sql.ts / fts-query.ts / resolve.ts
   适配：事件系统从 Bus 改为 EventV2 subscribe；Database API 适配 opencode
   退出信号：History.search 可返回实时索引的会话消息

4. Memory/History 工具注册：移植 tool/memory.ts / memory.txt / memory-path-guard.ts / history.ts / history.txt
   适配：遵循 opencode 的 Tool.define 模式，注册到 ToolRegistry
   退出信号：memory 和 history 工具出现在工具列表中

5. Config 扩展：添加 memory / history / dream / distill 配置字段到 InfoSchema，配置项默认值管理
   退出信号：配置读取返回正确默认值，用户可在 opencode.json 覆盖

6. Checkpoint 系统移植：移植 checkpoint-paths.ts / checkpoint-templates.ts 作为起点
   移植 checkpoint-writer agent（checkpoint.ts / checkpoint-validator.ts / checkpoint-retry.ts / checkpoint-context.ts / checkpoint-align.ts）
   适配：注册为 opencode built-in Agent
   退出信号：checkpoint-writer 可被触发并写入 checkpoint.md

7. Compaction 扩展：在现有 Compaction 中集成 checkpoint-aware 上下文重建
   适配：读取 memory root + checkpoint 内容注入重建上下文
   退出信号：Compaction 触发后上下文包含 checkpoint + memory 内容

8. Dream/Distill 移植：移植 dream.txt / distill.txt / auto-dream.ts
    适配：注册为 `SYSTEM_SPAWNED_AGENT_TYPE` 内置 agent + `/dream` `/distill` 命令 + 在 `session/prompt.ts` 新会话触发时检查 shouldAutoDream/shouldAutoDistill
    退出信号：/dream 命令可提取会话知识和写 MEMORY.md；新会话启动时按配置自动触发 dream/distill 子代理

9. System Prompt 集成：在 system.ts 中添加 buildMemoryInstructions
   退出信号：agent 系统提示中包含四层记忆文件说明

10. Bootstrap 集成：在 InstanceBootstrap 中添加 History.Backfill.init / Dream.init
    退出信号：启动时自动回填 + 定时 dream 自动触发

11. 测试移植与适配：移植全部 ~22 个测试文件（含 memory/ + history/ + tool/ 测试 + runloop 不变量），适配 opencode 的测试基础设施
    退出信号：bun test 全部通过
```

### 2.5 结构健康度与微重构

##### 评估

- **文件级 — `packages/opencode/src/config/config.ts`**：687 行，已偏胖。改动密度：本次要加 4 个新配置字段扩展，涉及 1 处 `InfoSchema` 修改。**结论：不做微重构**，`InfoSchema` 扩展模式本身是健康的 config 扩展惯例，新增字段不改变文件职责
- **文件级 — `packages/opencode/src/tool/registry.ts`**：440 行，职责清晰。改动密度：新增 2 个工具注册（memory + history），涉及 ~4 行代码。**结论：不做微重构**
- **目录级 — `packages/opencode/src/session/`**：已有 22 个文件，本次要加 10+ 个 checkpoint 相关文件。**结论：做微重构（重组目录）** — checkpoint 文件应按功能拆到 `src/session/checkpoint/` 子目录


##### 结论：微重构（重组目录）

##### 方案

- **搬什么**：将 `src/session/checkpoint.ts`、`src/session/checkpoint-validator.ts`、`src/session/checkpoint-retry.ts`、`src/session/checkpoint-context.ts`、`src/session/checkpoint-align.ts`、`src/session/checkpoint-progress-reconcile.ts` 移到 `src/session/checkpoint/` 子目录
- **搬到哪**：`src/session/checkpoint/`，每个文件保留下划线命名（`checkpoint-validator.ts` → `checkpoint/validator.ts`）
- **行为不变怎么验证**：编译绿灯 + import 路径更新后全部测试通过
- **步骤序列**：
  1. 创建 `src/session/checkpoint/` 目录
  2. 移动文件，更新内部 import 路径
  3. 更新所有外部 import（如 `@/session/checkpoint` → `@/session/checkpoint/checkpoint`）
  4. 编译校验 + 测试通过

##### 建议沉淀的 convention

- 是否稳定模式：是
- 规则一句适：`src/session/` 下的大型子系统应拆到 `src/session/<subsystem>/` 子目录，每个文件用短名称
- 适用范围：仅 `packages/opencode`

##### 超出范围的观察

- `src/session/compaction.ts`（620 行）已有独立职责，建议后续走 `cs-refactor` 拆为 `src/session/compaction/` 子目录，本次不做

## 3. 验收契约

### 关键场景清单

1. **Memory.reconcile — 全量同步**：在 `<data>/memory/projects/<pid>/MEMORY.md` 中写入内容 → 调用 `memory.reconcile` → FTS5 表中有对应行
2. **Memory.search — BM25 排序**：插入多条含不同关键词的记忆 → 搜索关键词 → 返回按 BM25 降序排列的结果
3. **Memory.search — scope 过滤**：写入 global + projects 两个范围的文件 → 搜索时指定 `scope: "global"` → 只返回 global 范围结果
4. **Memory.search — score floor 降噪**：写入一条含罕见词 + 一条只含常见词的记忆 → 搜索罕见词 → 常见词结果被 score floor 过滤
5. **History.search — 实时索引**：通过 SessionProcessor 发送一条消息 → 等待 PartUpdated 事件 → 搜索该消息内容 → 命中
6. **History.around — 上下文窗口**：连续发送 10 条消息 → 搜索第 5 条的 message_id → 返回前后 ±3 条消息
7. **History.backfill — 启动扫描**：在已有会话数据上启动 opencode → history FTS 表中有对应的历史消息索引
8. **Checkpoint 触发**：在一个会话中累积超过 token 阈值 → checkpoint-writer 自动启动并写入 `checkpoint.md`
9. **Checkpoint 上下文重建**：Compaction 触发后 → 检查重建的上下文是否包含 checkpoint 和 MEMORY.md 内容
10. **`/dream` 命令**：运行 `/dream` → 扫描近期会话 → 知识提取到 MEMORY.md
11. **`/distill` 命令**：运行 `/distill` → 发现重复工作流 → 打包为 skill/subagent/command
12. **Dream 自动触发**：配置 `dream.auto: true` + 距上次 dream >= interval_days → 新会话启动时自动 spawn dream 子代理
13. **Distill 自动触发**：配置 `distill.auto: true` + 距上次 distill >= interval_days → 新会话启动时自动 spawn distill 子代理
14. **Memory 工具调用**：LLM 调用 `memory` 工具 → 返回格式化搜索结果
15. **History 工具调用**：LLM 调用 `history` 工具（search/around） → 返回格式化结果
16. **System Prompt 注入**：检查构建的 system prompt 中是否包含 `MEMORY.md`、`checkpoint.md`、`notes.md`、`progress.md` 说明

### 测试移植清单

全部移植来自 MiMo-Code 的 ~22 个测试文件：

**Memory 模块（`test/memory/`）：**
- `paths.test.ts`（211 行）— parsePath/buildPath 路径解析
- `reconcile.test.ts`（115 行）— 通用 reconcile 同步 FTS
- `service.test.ts`（168 行）— Memory.Service CRUD + search
- `fts-query.test.ts`（48 行）— buildFtsQuery tokenization
- `fts-rowid-stability.test.ts`（271 行）— FTS5 rowid 漂移验证
- `cc-paths.test.ts`（60 行）— 路径解析（适配非 CC 路径）
- `cc-frontmatter.test.ts`（85 行）— frontmatter 解析
- `cc-reconcile.test.ts`（239 行）— reconcile（适配非 CC）
- `cc-search.test.ts`（151 行）— search scope 过滤
- `abort-leak.test.ts`（127 行）— AbortController 泄漏
- `abort-leak-webfetch.ts`（49 行）— 辅助工作进程

**History 模块（`test/history/`）：**
- `service.test.ts`（210 行）— History.Service CRUD + FTS
- `writer.test.ts`（~130 行）— 事件写入器
- `backfill.test.ts`（~120 行）— 启动回填
- `extract.test.ts`（~110 行）— kind 提取
- `fts-query.test.ts`（~30 行）— FTS 查询构建
- `resolve.test.ts`（~120 行）— 角色/projectID 解析

**Tool 测试（`test/tool/`）：**
- `memory.test.ts`（71 行）— MemoryTool 调用
- `memory-path-guard.test.ts`（594 行）— 路径守卫
- `memory-edit-ask-skip.test.ts`（62 行）— 编辑弹窗跳过
- `history.test.ts`（144 行）— HistoryTool search/around

**其他：**
- `main-runloop-history-invariant.test.ts`（182 行）— runloop 不变量
- `lib/effect.ts`（53 行）— testEffect 辅助函数

**Agent/Plugin 测试（含 dream/distill 引用）：**
- `agent.test.ts`（736 行起）— bounded computation agents 包括 dream/distill
- `plugin/matcher.test.ts`（17 行）— 排除内置 agent 列表包括 dream/distill
- `plugin/checkpoint-splitover.test.ts`（412 行）— dream/distill 形状 (no parentSessionID)
- `plugin/subagent-progress-checker.test.ts`（215 行）— 排除 dream/distill

### 明确不做的反向核对项

1. 代码中不应出现 `cc_index` 或 `resolveProjectId`（SHA256）调用
2. 不应引用 `@mimo-ai/shared` 或 `Bus.Service`
3. 不应使用 `Database.prepare()` 模式（改为 `Database.Service` + Drizzle）

## 4. 与项目级架构文档的关系

### 架构总入口

在 `packages/core/src/global.ts` 的 `Path` 对象旁添加内存目录说明。

### 名词层 → Architecture

- `memory_fts` / `history_fts` 表定义 → architecture 的"数据与状态"节
- `Memory.Service` / `History.Service` → architecture 的"模块职责"节

### 动词骨架 → Architecture

- 记忆数据流图（Part → EventV2 → HistoryWriter → history_fts）→ architecture 的"结构与交互"节
- Checkpoint 触发流程 → architecture 的"模块交互"节
