import { Context, Effect, Layer, Queue, Stream } from "effect"
import { eq } from "drizzle-orm"
import { Database } from "@opencode-ai/core/database/database"
import { EventV2Bridge } from "@/event-v2-bridge"
import { MessageV2 } from "@/session/message-v2"
import { Config } from "@/config/config"
import { HistoryFtsTable } from "./fts.sql"
import { extract, DEFAULT_KINDS, type Kind } from "./extract"

type Job =
  | { type: "upsert"; partID: string; sessionID: string; messageID: string; part: Record<string, unknown>; time: number }
  | { type: "delete"; partID: string }

export interface Interface {
  readonly init: () => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/History.Writer") {}

export const layer = Layer.effect(
  Service as any,
  Effect.gen(function* () {
    const { db } = yield* Database.Service
    const cfg = yield* Config.Service
    const events = yield* EventV2Bridge.Service
    const config = yield* cfg.get()
    const kinds = config.history?.kinds ?? DEFAULT_KINDS
    const enabled = new Set<Kind>(kinds as readonly Kind[])
    if (enabled.size === 0) {
      return Service.of({
        init: Effect.fn("History.Writer.init")(function* () {}),
      })
    }

    const queue = yield* Queue.unbounded<Job>()

    yield* events.subscribe(MessageV2.Event.PartUpdated).pipe(
      Stream.runForEach((evt) =>
        Effect.sync(() => {
          const d = evt.data as { sessionID: string; part: { id: string; messageID: string } & Record<string, unknown>; time: number }
          Queue.offerUnsafe(queue, {
            type: "upsert" as const,
            partID: d.part.id,
            sessionID: d.sessionID,
            messageID: d.part.messageID,
            part: d.part,
            time: d.time,
          })
        }),
      ),
      Effect.forkScoped,
    )

    yield* events.subscribe(MessageV2.Event.PartRemoved).pipe(
      Stream.runForEach((evt) =>
        Effect.sync(() => {
          const d = evt.data as { partID: string }
          Queue.offerUnsafe(queue, { type: "delete" as const, partID: d.partID })
        }),
      ),
      Effect.forkScoped,
    )

    yield* Effect.forever(
      Effect.gen(function* () {
        const job = yield* Queue.take(queue)
        yield* handle(db, job, enabled).pipe(Effect.catch(() => Effect.void))
      }),
    ).pipe(Effect.forkScoped)

    return Service.of({
      init: Effect.fn("History.Writer.init")(function* () {}),
    })
  }) as any,
) as any

function handle(db: { delete: any; insert: any }, job: Job, enabled: ReadonlySet<Kind>) {
  if (job.type === "delete") {
    return db.delete(HistoryFtsTable).where(eq(HistoryFtsTable.part_id, job.partID)).run().pipe(Effect.ignore)
  }
  return Effect.gen(function* () {
    const part = job.part as { type: string; text?: string; tool?: string; state?: { status?: string; input?: unknown; output?: unknown; error?: string } }
    const role = "assistant" as const
    const extracted = extract(part, role, enabled)
    if (!extracted) return

    yield* db
      .insert(HistoryFtsTable)
      .values({
        part_id: job.partID,
        session_id: job.sessionID,
        message_id: job.messageID,
        project_id: "",
        kind: extracted.kind,
        tool_name: extracted.toolName,
        body: extracted.body,
        time_created: job.time,
      })
      .onConflictDoUpdate({
        target: HistoryFtsTable.part_id,
        set: {
          kind: extracted.kind,
          tool_name: extracted.toolName,
          body: extracted.body,
          time_created: job.time,
        },
      })
      .run()
      .pipe(Effect.ignore)
  })
}
