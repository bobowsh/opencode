export type Kind =
  | "user_text"
  | "assistant_text"
  | "tool_input"
  | "tool_error"
  | "reasoning"
  | "tool_output"

export const DEFAULT_KINDS: ReadonlyArray<Kind> = [
  "user_text",
  "assistant_text",
  "tool_input",
  "tool_error",
]

export type Extracted = { kind: Kind; body: string; toolName: string | null }

export function extract(
  part: { type: string; text?: string; tool?: string; state?: { status?: string; input?: unknown; output?: unknown; error?: string } },
  messageRole: "user" | "assistant",
  enabledKinds: ReadonlySet<Kind>,
): Extracted | null {
  switch (part.type) {
    case "text": {
      const kind: Kind = messageRole === "user" ? "user_text" : "assistant_text"
      if (!enabledKinds.has(kind)) return null
      if (!part.text) return null
      return { kind, body: part.text, toolName: null }
    }
    case "reasoning": {
      if (!enabledKinds.has("reasoning")) return null
      if (!part.text) return null
      return { kind: "reasoning", body: part.text, toolName: null }
    }
    case "tool": {
      const state = part.state
      if (!state || state.status === "pending" || state.status === "running") return null

      if (state.status === "error" && enabledKinds.has("tool_error")) {
        return {
          kind: "tool_error",
          body: `${part.tool} ${JSON.stringify(state.input ?? {})} ${state.error ?? ""}`,
          toolName: part.tool ?? null,
        }
      }
      if (state.status === "completed" && enabledKinds.has("tool_output")) {
        return {
          kind: "tool_output",
          body: `${part.tool} ${JSON.stringify(state.input ?? {})} ${JSON.stringify(state.output ?? "")}`,
          toolName: part.tool ?? null,
        }
      }
      if (enabledKinds.has("tool_input")) {
        return {
          kind: "tool_input",
          body: `${part.tool} ${JSON.stringify(state.input ?? {})}`,
          toolName: part.tool ?? null,
        }
      }
      return null
    }
    default:
      return null
  }
}
