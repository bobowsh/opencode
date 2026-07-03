import { Effect } from "effect"
import { desc, asc, eq, isNull } from "drizzle-orm"
import { Database } from "@opencode-ai/core/database/database"
import { SessionTable } from "@opencode-ai/core/session/sql"

type ConfigShape = {
  dream?: { auto?: boolean; interval_days?: number }
  distill?: { auto?: boolean; interval_days?: number }
}

const DAY_MS = 24 * 60 * 60 * 1000
const DEFAULT_DREAM_INTERVAL_DAYS = 7
const DEFAULT_DISTILL_INTERVAL_DAYS = 30
const MIN_SPAWN_GAP_MS = 10_000

export const AUTO_DREAM_TITLE = "Auto Dream"
export const AUTO_DISTILL_TITLE = "Auto Distill"

let lastDreamSpawnTime = 0
let lastDistillSpawnTime = 0

export const DREAM_TASK = [
  "Run one automatic dream memory consolidation pass for the current project.",
  "",
  "Use the memory files as the working index and the opencode session database as the source of truth.",
  "Use bash for read-only SQLite and filesystem inspection. Do not modify the database.",
  "Consolidate only durable, verified information into project memory.",
].join("\n")

export const DISTILL_TASK = [
  "Run one automatic distill pass for the current project.",
  "",
  "Review the past month of sessions and identify repeated manual workflows worth packaging.",
  "Use the opencode session database as the source of truth and memory files to spot cross-session patterns.",
  "Inventory existing skills, agents, and commands first so you reuse or extend instead of duplicating.",
  "Use bash for read-only SQLite and filesystem inspection. Do not modify the database.",
  "Produce a compact shortlist, then create only the high-confidence missing assets.",
].join("\n")

interface ShouldAutoRunInput {
  enabled: boolean
  intervalDays: number
  title: string
  label: string
}

function shouldAutoRun(input: ShouldAutoRunInput) {
  return Effect.gen(function* () {
    if (!input.enabled) return false

    const intervalMs = input.intervalDays * DAY_MS
    const { db } = yield* Database.Service

    const lastRun = yield* db
      .select({ time_created: SessionTable.time_created })
      .from(SessionTable)
      .where(eq(SessionTable.title, input.title))
      .orderBy(desc(SessionTable.time_created))
      .limit(1)
      .get()
      .pipe(Effect.orDie)

    const now = Date.now()
    const elapsed = lastRun ? now - lastRun.time_created : Infinity

    if (!lastRun) {
      const earliest = yield* db
        .select({ time_created: SessionTable.time_created })
        .from(SessionTable)
        .where(isNull(SessionTable.parent_id))
        .orderBy(asc(SessionTable.time_created))
        .limit(1)
        .get()
        .pipe(Effect.orDie)
      if (!earliest || now - earliest.time_created < intervalMs) {
        return false
      }
    }

    if (elapsed < intervalMs) {
      return false
    }

    return true
  })
}

export function shouldAutoDream(cfg: ConfigShape) {
  const enabled = cfg.dream?.auto !== false
  if (!enabled) return Effect.succeed(false)
  const now = Date.now()
  if (now - lastDreamSpawnTime < MIN_SPAWN_GAP_MS) return Effect.succeed(false)
  lastDreamSpawnTime = now
  const intervalDays = cfg.dream?.interval_days ?? DEFAULT_DREAM_INTERVAL_DAYS
  return shouldAutoRun({ enabled, intervalDays, title: AUTO_DREAM_TITLE, label: "dream" })
}

export function shouldAutoDistill(cfg: ConfigShape) {
  const enabled = cfg.distill?.auto !== false
  if (!enabled) return Effect.succeed(false)
  const now = Date.now()
  if (now - lastDistillSpawnTime < MIN_SPAWN_GAP_MS) return Effect.succeed(false)
  lastDistillSpawnTime = now
  const intervalDays = cfg.distill?.interval_days ?? DEFAULT_DISTILL_INTERVAL_DAYS
  return shouldAutoRun({ enabled, intervalDays, title: AUTO_DISTILL_TITLE, label: "distill" })
}

export * as AutoDream from "./auto-dream"
