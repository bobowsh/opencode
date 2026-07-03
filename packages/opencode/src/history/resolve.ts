import { Effect } from "effect"
import { eq } from "drizzle-orm"
import { MessageTable } from "@opencode-ai/core/session/sql"

class LRU<K, V> {
  private map = new Map<K, V>()
  constructor(private readonly max: number) {}
  get(k: K): V | undefined {
    const v = this.map.get(k)
    if (v === undefined) return undefined
    this.map.delete(k)
    this.map.set(k, v)
    return v
  }
  set(k: K, v: V) {
    if (this.map.has(k)) this.map.delete(k)
    this.map.set(k, v)
    if (this.map.size > this.max) {
      const oldest = this.map.keys().next().value
      if (oldest !== undefined) this.map.delete(oldest)
    }
  }
}

export type Resolver = {
  role: (messageID: string) => Effect.Effect<"user" | "assistant">
}

export function makeResolver(db: {
  select: (fields: any) => { from: (table: any) => { where: (cond: any) => { get: () => Effect.Effect<any> } } }
}): Resolver {
  const roleCache = new LRU<string, "user" | "assistant">(1024)

  return {
    role: (messageID) =>
      Effect.gen(function* () {
        const cached = roleCache.get(messageID)
        if (cached) return cached
        const row = yield* db
          .select({ data: MessageTable.data })
          .from(MessageTable)
          .where(eq(MessageTable.id, messageID as any))
          .get()
        const role = (row?.data as { role?: string } | undefined)?.role === "user" ? "user" : "assistant"
        roleCache.set(messageID, role)
        return role
      }),
  }
}
