import { describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { Database } from "@opencode-ai/core/database/database"
import { Config } from "@/config/config"
import { Memory } from "@/memory"

describe("Memory.Service", () => {
  test("root returns memory directory", async () => {
    const root = await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* Memory.Service
        return yield* svc.root()
      }).pipe(
        Effect.provide(
          Memory.layer.pipe(
            Layer.provide(Config.defaultLayer),
            Layer.provide(Database.defaultLayer),
          ),
        ),
      ),
    )
    expect(root).toBeTruthy()
    expect(typeof root).toBe("string")
  })
})
