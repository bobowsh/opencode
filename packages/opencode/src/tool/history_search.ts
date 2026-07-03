import { Effect, Schema } from "effect"
import { History } from "@/history"
import * as Tool from "./tool"
import DESCRIPTION from "./history_search.txt"

export const Parameters = Schema.Struct({
  query: Schema.String.annotate({
    description: "The search query — keywords or phrases to find in past conversation history",
  }),
  session_id: Schema.optional(Schema.String).annotate({
    description: "Restrict results to a specific session ID",
  }),
  kind: Schema.optional(
    Schema.Literals(["user_text", "assistant_text", "tool_input", "tool_error", "reasoning", "tool_output"]),
  ).annotate({
    description: "Filter by part kind (e.g., 'tool_input' to find past tool invocations)",
  }),
  tool_name: Schema.optional(Schema.String).annotate({
    description: "Filter to parts from a specific tool (e.g., 'bash', 'read', 'edit')",
  }),
  time_after: Schema.optional(Schema.Number).annotate({
    description: "Only return parts created after this timestamp (Unix milliseconds)",
  }),
  time_before: Schema.optional(Schema.Number).annotate({
    description: "Only return parts created before this timestamp (Unix milliseconds)",
  }),
  limit: Schema.optional(Schema.Number).annotate({
    description: "Maximum number of results to return (default: 10, hard cap: 50)",
  }),
})

export const HistorySearchTool = Tool.define(
  "history_search",
  Effect.gen(function* () {
    const history = yield* History.Service

    return {
      description: DESCRIPTION,
      parameters: Parameters,
      execute: (params: Schema.Schema.Type<typeof Parameters>, ctx: Tool.Context) =>
        Effect.gen(function* () {
          yield* ctx.metadata({
            title: `History search: ${params.query}`,
            metadata: {
              query: params.query,
              session_id: params.session_id,
              kind: params.kind,
              tool_name: params.tool_name,
              limit: params.limit,
            },
          })

          const hits = yield* history
            .search({
              query: params.query,
              session_id: params.session_id,
              kind: params.kind,
              tool_name: params.tool_name,
              time_after: params.time_after,
              time_before: params.time_before,
              limit: params.limit ?? 10,
            })
            .pipe(Effect.catch(() => Effect.succeed([])))

          if (hits.length === 0) {
            return {
              title: `History search: ${params.query}`,
              output: `No past conversation parts matched "${params.query}". The history index may not yet cover this period.`,
              metadata: { query: params.query, hits: 0 },
            }
          }

          const lines = hits.map((h) => {
            const ts = new Date(h.time_created).toISOString()
            const tool = h.tool_name ? ` tool=${h.tool_name}` : ""
            return `- [${ts} session=${h.session_id.slice(0, 8)} kind=${h.kind}${tool}] (score=${h.score.toFixed(2)})\n  ${h.snippet.replace(/<<|>>/g, "")}`
          })
          const output = `Found ${hits.length} matching part${hits.length === 1 ? "" : "s"} from prior conversation:\n\n${lines.join("\n\n")}`

          return {
            title: `History search: ${params.query}`,
            output,
            metadata: { query: params.query, hits: hits.length },
          }
        }).pipe(Effect.orDie),
    }
  }),
)
