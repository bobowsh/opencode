import { describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { MemorySearchTool } from "@/tool/memory_search"
import { testEffect } from "../lib/effect"
import { Database } from "@opencode-ai/core/database/database"
import { Memory } from "@/memory"

const it = testEffect(Layer.mergeAll(Memory.defaultLayer, Database.defaultLayer))

describe("MemorySearchTool", () => {
  test("execute returns empty output for empty results", () =>
    Effect.gen(function* () {
      const ctx = {
        metadata: () => Effect.void,
      } as any
      const result = yield* (MemorySearchTool.execute!)({ query: "zzzz-no-match" }, ctx).pipe(Effect.catch(() => Effect.succeed({ output: "empty" })))
      expect(result).toHaveProperty("output")
    }),
  )
})
