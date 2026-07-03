import path from "path"

export type Scope = "global" | "project" | "session"
export type MemoryType = "free" | "memory" | "checkpoint" | "progress" | "notes"

export interface MemoryLocator {
  scope: Scope
  scopeId: string
  type: MemoryType
  key: string
}

const TYPE_PATTERNS: Array<{ match: RegExp; type: MemoryType }> = [
  // Only `memory` is case-insensitive: it's the one file renamed lowercase
  // memory.md → MEMORY.md, so the index must bridge both casings during/after
  // migration. checkpoint/tasks/notes have no legacy-casing bridge and stay
  // exact.
  { match: /^memory$/i, type: "memory" },
  { match: /^memory-/i, type: "memory" },
  { match: /^checkpoint$/, type: "checkpoint" },
  { match: /^checkpoint-/, type: "checkpoint" },
  { match: /^tasks\/[^/]+\/progress$/, type: "progress" },
  { match: /^tasks\/[^/]+\/notes$/, type: "notes" },
]

function detectType(key: string): MemoryType {
  for (const p of TYPE_PATTERNS) if (p.match.test(key)) return p.type
  return "free"
}

export function parsePath(absPath: string): MemoryLocator | null {
  const normalized = absPath.replace(/\\/g, "/")
  const m = normalized.match(/\/memory\/(global|projects|sessions)(?:\/([^/]+))?\/(.+)\.md$/)
  if (!m) return null
  const [, scopeRaw, idMaybe, keyRaw] = m
  const scope: Scope = scopeRaw === "global" ? "global" : scopeRaw === "projects" ? "project" : "session"
  const scopeId = scope === "global" ? "" : (idMaybe ?? "")
  return { scope, scopeId, type: detectType(keyRaw), key: keyRaw }
}

function assertSafeComponent(value: string) {
  for (const segment of value.split("/")) {
    if (segment === "..") throw new Error(`buildPath: invalid path component: ${value}`)
  }
  if (value.startsWith("/")) throw new Error(`buildPath: invalid path component: ${value}`)
}

export function buildPath(input: { root: string; scope: Scope; scopeId?: string; key: string }): string {
  if (input.scopeId !== undefined) assertSafeComponent(input.scopeId)
  assertSafeComponent(input.key)
  const scopeDir = input.scope === "global" ? "global" : input.scope === "project" ? "projects" : "sessions"
  const parts = [input.root, scopeDir]
  if (input.scope !== "global") parts.push(input.scopeId ?? "")
  parts.push(`${input.key}.md`)
  return path.join(...parts)
}

export * as MemoryPaths from "./paths"
