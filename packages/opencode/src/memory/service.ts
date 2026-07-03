import { Context, Effect, Layer } from "effect"
import path from "path"
import { eq } from "drizzle-orm"
import { Global } from "@opencode-ai/core/global"
import { Database } from "@opencode-ai/core/database/database"
import { Config } from "@/config/config"
import { MemoryFtsTable } from "./fts.sql"
import { buildFtsQuery } from "./fts-query"
import { walkMemoryDir, readFileContent } from "./reconcile"
import { parsePath } from "./paths"

export interface Interface {
  readonly root: () => Effect.Effect<string>
  readonly reconcile: () => Effect.Effect<{ indexed: number; pruned: number }>
  readonly search: (input: {
    query: string
    scope?: string
    scopeId?: string
    type?: string
    limit?: number
  }) => Effect.Effect<
    Array<{ path: string; snippet: string; score: number; scope: string; scopeId: string; type: string }>
  >
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Memory") {}

export const layer: Layer.Layer<Service, never, Config.Service | Database.Service> = Layer.effect(
  Service,
  Effect.gen(function* () {
    const { db } = yield* Database.Service
    const config = yield* Config.Service
    const root = path.join(Global.Path.data, "memory")

    const rootEff = Effect.fn("Memory.root")(function* () {
      return root
    })

    const reconcile = Effect.fn("Memory.reconcile")(function* () {
      const diskPaths = new Set(
        yield* Effect.promise(() => walkMemoryDir(root)).pipe(Effect.orDie),
      )

      const indexed = new Map<string, string>(
        (yield* db
          .select({ path: MemoryFtsTable.path, fingerprint: MemoryFtsTable.fingerprint })
          .from(MemoryFtsTable)
          .all()
          .pipe(Effect.orDie)).map((r) => [r.path, r.fingerprint]),
      )

      let pruned = 0
      for (const p of indexed.keys()) {
        if (!diskPaths.has(p)) {
          yield* db.delete(MemoryFtsTable).where(eq(MemoryFtsTable.path, p)).run().pipe(Effect.orDie)
          pruned++
        }
      }

      let indexedCount = 0
      for (const p of diskPaths) {
        const loc = parsePath(p)
        if (!loc) continue
        const oldFingerprint = indexed.get(p)
        const content = yield* Effect.promise(() => readFileContent(p)).pipe(Effect.orDie)
        if (!content) continue
        if (content.fingerprint === oldFingerprint) continue

        yield* db
          .insert(MemoryFtsTable)
          .values({
            path: p,
            scope: loc.scope,
            scope_id: loc.scopeId,
            type: loc.type,
            body: content.body,
            fingerprint: content.fingerprint,
            last_indexed_at: Date.now(),
          })
          .onConflictDoUpdate({
            target: MemoryFtsTable.path,
            set: {
              scope: loc.scope,
              scope_id: loc.scopeId,
              type: loc.type,
              body: content.body,
              fingerprint: content.fingerprint,
              last_indexed_at: Date.now(),
            },
          })
          .run()
          .pipe(Effect.orDie)

        indexedCount++
      }

      return { indexed: indexedCount, pruned }
    })

    const search = Effect.fn("Memory.search")(function* (input: {
      query: string
      scope?: string
      scopeId?: string
      type?: string
      limit?: number
    }) {
      const cfg = yield* config.get()
      if (cfg.memory?.reconcile_on_search !== false) {
        yield* reconcile()
      }

      const limit = input.limit ?? 10
      const ftsQuery = buildFtsQuery(input.query)
      if (!ftsQuery) return []

      const floorRatio = cfg.memory?.search_score_floor ?? 0.15

      const conditions: string[] = []
      if (input.scope) conditions.push(`memory_fts.scope = '${input.scope.replace(/'/g, "''")}'`)
      if (input.scopeId) conditions.push(`memory_fts.scope_id = '${input.scopeId.replace(/'/g, "''")}'`)
      if (input.type) conditions.push(`memory_fts.type = '${input.type.replace(/'/g, "''")}'`)
      const whereClause = conditions.length > 0 ? `AND ${conditions.join(" AND ")}` : ""

      const fetchLimit = Math.min(limit * 3, 50)
      const sql = `
        SELECT memory_fts.path, memory_fts.scope, memory_fts.scope_id, memory_fts.type,
               snippet(memory_fts_idx, 0, '<<', '>>', '...', 32) AS snippet,
               bm25(memory_fts_idx) AS score
        FROM memory_fts_idx
        JOIN memory_fts ON memory_fts.id = memory_fts_idx.rowid
        WHERE memory_fts_idx MATCH '${ftsQuery.replace(/'/g, "''")}'
        ${whereClause}
        ORDER BY score
        LIMIT ${fetchLimit}
      `

      type Row = {
        path: string; scope: string; scope_id: string; type: string
        snippet: string; score: number
      }
      const rows = yield* db.all<Row>(sql).pipe(Effect.orDie)

      const mapped = rows.map((r) => ({
        path: r.path,
        snippet: r.snippet,
        score: -r.score,
        scope: r.scope,
        scopeId: r.scope_id,
        type: r.type,
      }))
      if (mapped.length === 0) return []

      const topScore = mapped[0].score
      const cutoff = floorRatio > 0 ? topScore * floorRatio : -Infinity
      return mapped.filter((r, i) => i === 0 || r.score >= cutoff).slice(0, limit)
    })

    return Service.of({
      root: rootEff,
      reconcile,
      search,
    })
  }),
)

export const defaultLayer = Layer.suspend(() => layer.pipe(Layer.provide(Config.defaultLayer)))
