import { Effect, Schema } from "effect"
import { SessionCheckpoint } from "@/session/checkpoint"
import * as Tool from "./tool"
import DESCRIPTION from "./checkpoint_write.txt"

export const Parameters = Schema.Struct({
  content: Schema.String.annotate({
    description:
      "The full content of the new checkpoint.md file. Must start with a `Topic:` line on the first non-blank line and contain all required §1-§11 sections.",
  }),
  session_id: Schema.optional(Schema.String).annotate({
    description: "Optional session ID. Defaults to the current session.",
  }),
})

export const CheckpointWriteTool = Tool.define(
  "checkpoint_write",
  Effect.gen(function* () {
    const ckpt = yield* SessionCheckpoint.Service

    return {
      description: DESCRIPTION,
      parameters: Parameters,
      execute: (params: Schema.Schema.Type<typeof Parameters>, ctx: Tool.Context) =>
        Effect.gen(function* () {
          const sessionID = (params.session_id ?? ctx.sessionID) as typeof ctx.sessionID

          yield* ctx.metadata({
            title: "Writing checkpoint",
            metadata: { sessionID, contentBytes: params.content.length },
          })

          yield* ctx.ask({
            permission: "edit",
            patterns: ["*.md"],
            always: ["*.md"],
            metadata: { kind: "checkpoint" },
          })

          const violations = yield* ckpt.write({ sessionID, content: params.content })

          const errors = violations.filter((v) => v.severity === "error")
          const warnings = violations.filter((v) => v.severity === "warn")
          const extractRequired = violations.filter((v) => v.severity === "extract-required")

          if (errors.length === 0 && extractRequired.length === 0) {
            const warnText = warnings.length > 0 ? `\n\nWarnings:\n${warnings.map((w) => `- ${w.detail}`).join("\n")}` : ""
            return {
              title: "Checkpoint written",
              output: `Checkpoint written successfully. ${warnings.length} warning(s).${warnText}`,
              metadata: { errors: 0, warnings: warnings.length, extractRequired: 0 },
            }
          }

          const lines: string[] = []
          if (errors.length > 0) {
            lines.push(`Errors (must fix):`)
            for (const v of errors) lines.push(`  [${v.file}] ${v.rule}: ${v.detail}`)
          }
          if (extractRequired.length > 0) {
            lines.push(`Budget violations (extract to spillover):`)
            for (const v of extractRequired) lines.push(`  [${v.file}] ${v.rule}: ${v.detail}`)
          }
          if (warnings.length > 0) {
            lines.push(`Warnings:`)
            for (const v of warnings) lines.push(`  [${v.file}] ${v.rule}: ${v.detail}`)
          }
          lines.push(``)
          lines.push(`Fix the issues above and call checkpoint_write again.`)

          return {
            title: "Checkpoint validation failed",
            output: lines.join("\n"),
            metadata: {
              errors: errors.length,
              warnings: warnings.length,
              extractRequired: extractRequired.length,
            },
          }
        }).pipe(Effect.orDie),
    }
  }),
)
