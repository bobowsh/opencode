import { describe, expect, test } from "bun:test"
import { parsePath, buildPath } from "../../src/memory/paths"

describe("memory cc-paths", () => {
  test("parsePath handles legacy memory.md", () => {
    const result = parsePath("/data/memory/projects/uuid-1/memory.md")
    expect(result?.scope).toBe("project")
    expect(result?.scopeId).toBe("uuid-1")
    expect(result?.type).toBe("memory")
    expect(result?.key).toBe("memory")
  })

  test("buildPath reconstructs project memory path", () => {
    const built = buildPath({ root: "/data/memory", scope: "project", scopeId: "uuid-1", key: "MEMORY" })
    expect(built).toContain("projects")
    expect(built).toContain("uuid-1")
    expect(built).toContain("MEMORY.md")
  })
})
