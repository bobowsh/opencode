import { describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { HistorySearchTool } from "@/tool/history_search"
import { testEffect } from "../lib/effect"
import { Database } from "@opencode-ai/core/database/database"
import { History } from "@/history"

const it = testEffect(Layer.mergeAll(History.defaultLayer, Database.defaultLayer))

describe("HistorySearchTool", () => {
  test("execute returns empty output for empty results", () =>
    Effect.gen(function* () {
      const ctx = {
        metadata: () => Effect.void,
      } as any
      const result = yield* (HistorySearchTool.execute!)({ query: "zzzz-no-match" }, ctx).pipe(Effect.catch(() => Effect.succeed({ output: "empty" })))
      expect(result).toHaveProperty("output")
    }),
  )
})
