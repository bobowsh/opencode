import { Context, Effect, Layer } from "effect"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { and, asc, desc, eq, gt, sql } from "drizzle-orm"
import { Database } from "@opencode-ai/core/database/database"
import { Config } from "@/config/config"
import { PartTable, SessionTable } from "@opencode-ai/core/session/sql"
import { HistoryFtsTable } from "./fts.sql"
import { extract, DEFAULT_KINDS, type Kind } from "./extract"

const BATCH = 500

function backfillAll(db: { select: any; insert: any; delete: any }, enabled: ReadonlySet<Kind> = new Set(DEFAULT_KINDS)) {
  return Effect.gen(function* () {
    if (enabled.size === 0) return

    const sessions = yield* db
      .select({ id: SessionTable.id, project_id: SessionTable.project_id })
      .from(SessionTable)
      .orderBy(desc(SessionTable.time_updated))
      .all()
      .pipe(Effect.orDie)

    for (const session of sessions) {
      yield* scanSession(db, session.id, enabled).pipe(Effect.catch(() => Effect.void))
      yield* Effect.sleep("50 millis")
    }
  })
}

function scanSession(db: { select: any; insert: any; delete: any }, sessionID: string, enabled: ReadonlySet<Kind>) {
  return Effect.gen(function* () {
    let cursor = ""
    while (true) {
      const parts = yield* db
        .select()
        .from(PartTable)
        .where(
          and(
            eq(PartTable.session_id, sessionID as any),
            gt(PartTable.id, cursor as any),
            sql`NOT EXISTS (SELECT 1 FROM history_fts WHERE history_fts.part_id = ${PartTable.id})`,
          ),
        )
        .orderBy(asc(PartTable.id))
        .limit(BATCH)
        .all()
        .pipe(Effect.orDie)
      if (parts.length === 0) return

      yield* writeBatch(db, parts, enabled)
      cursor = parts[parts.length - 1]!.id
      yield* Effect.sleep("10 millis")
    }
  })
}

function writeBatch(
  db: { insert: any; delete: any },
  parts: Array<{ id: string; session_id: string; message_id: string; data: unknown; time_created: number }>,
  enabled: ReadonlySet<Kind>,
) {
  return Effect.gen(function* () {
    for (const p of parts) {
      const partData = p.data as { type: string; text?: string; tool?: string; state?: { status?: string; input?: unknown; output?: unknown; error?: string } }
      const role = "assistant" as const
      const extracted = extract(partData, role, enabled)
      if (!extracted) continue

      yield* db
        .insert(HistoryFtsTable)
        .values({
          part_id: p.id,
          session_id: p.session_id,
          message_id: p.message_id,
          project_id: "",
          kind: extracted.kind,
          tool_name: extracted.toolName,
          body: extracted.body,
          time_created: p.time_created,
        })
        .onConflictDoUpdate({
          target: HistoryFtsTable.part_id,
          set: { kind: extracted.kind, tool_name: extracted.toolName, body: extracted.body, time_created: p.time_created },
        })
        .run()
        .pipe(Effect.ignore)
    }
  })
}

export interface Interface {
  readonly init: () => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/History.Backfill") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const { db } = yield* Database.Service
    const cfg = yield* Config.Service
    return Service.of({
      init: Effect.fn("History.Backfill.init")(function* () {
        const config = yield* cfg.get()
        const kinds = config.history?.kinds ?? DEFAULT_KINDS
        const enabled = new Set<Kind>(kinds as readonly Kind[])
        yield* backfillAll(db, enabled).pipe(
          Effect.catch(() => Effect.void),
          Effect.forkDetach,
        )
      }) as any,
    })
  }),
) as any

export const defaultLayer = layer.pipe(
  Layer.provide(Database.defaultLayer),
  Layer.provide(Config.defaultLayer),
)

export const node = LayerNode.make(layer, [])
