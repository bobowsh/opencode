import { describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { Database } from "@opencode-ai/core/database/database"
import { Config } from "@/config/config"
import { BackfillService, backfillLayer } from "@/history"

describe("History.Backfill", () => {
  test("layer can be constructed", async () => {
    // Just verify the layer can be built without errors
    const svc = await Effect.runPromise(
      Effect.provide(
        Effect.succeed(1),
        backfillLayer.pipe(
          Layer.provide(Database.defaultLayer),
          Layer.provide(Config.defaultLayer),
        ),
      ),
    )
    expect(svc).toBe(1)
  })
})
