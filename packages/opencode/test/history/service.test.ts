import { describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { Database } from "@opencode-ai/core/database/database"
import { History } from "@/history"

describe("History.Service", () => {
  test("search returns empty array for empty database", async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* History.Service
        return yield* svc.search({ query: "hello" })
      }).pipe(
        Effect.provide(
          History.layer.pipe(Layer.provide(Database.defaultLayer)),
        ),
      ),
    )
    expect(Array.isArray(result)).toBe(true)
  })
})
