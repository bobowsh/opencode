import { Effect, Schema } from "effect"
import { Memory } from "@/memory"
import * as Tool from "./tool"
import DESCRIPTION from "./memory_search.txt"

export const Parameters = Schema.Struct({
  query: Schema.String.annotate({
    description: "The search query — natural language keywords describing the memory to recall",
  }),
  scope: Schema.optional(Schema.Literals(["global", "project", "session"])).annotate({
    description: "Filter results to a specific memory scope. Defaults to all scopes.",
  }),
  type: Schema.optional(Schema.String).annotate({
    description: "Optional memory type filter (e.g., 'project-notes', 'preferences', 'facts')",
  }),
  limit: Schema.optional(Schema.Number).annotate({
    description: "Maximum number of results to return (default: 10)",
  }),
})

export const MemorySearchTool = Tool.define(
  "memory_search",
  Effect.gen(function* () {
    const memory = yield* Memory.Service

    return {
      description: DESCRIPTION,
      parameters: Parameters,
      execute: (params: Schema.Schema.Type<typeof Parameters>, ctx: Tool.Context) =>
        Effect.gen(function* () {
          yield* ctx.metadata({
            title: `Memory search: ${params.query}`,
            metadata: { query: params.query, scope: params.scope, type: params.type, limit: params.limit },
          })

          const results = yield* memory
            .search({
              query: params.query,
              scope: params.scope,
              type: params.type,
              limit: params.limit ?? 10,
            })
            .pipe(Effect.catch(() => Effect.succeed([])))

          if (results.length === 0) {
            return {
              title: `Memory search: ${params.query}`,
              output: `No memory entries matched "${params.query}". The memory index may be empty or no entries match the query terms.`,
              metadata: { query: params.query, hits: 0 },
            }
          }

          const lines = results.map(
            (r) =>
              `- [${r.scope}/${r.type}] ${r.path} (score=${r.score.toFixed(2)})\n  ${r.snippet.replace(/<<|>>/g, "")}`,
          )
          const output = `Found ${results.length} memory entr${results.length === 1 ? "y" : "ies"}:\n\n${lines.join("\n\n")}`

          return {
            title: `Memory search: ${params.query}`,
            output,
            metadata: { query: params.query, hits: results.length },
          }
        }).pipe(Effect.orDie),
    }
  }),
)
