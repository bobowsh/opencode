import { describe, expect, test } from "bun:test"
import * as fs from "fs/promises"
import path from "path"
import { walkMemoryDir, readFileContent } from "../../src/memory/reconcile"
import { tmpdir } from "../fixture/fixture"

describe("walkMemoryDir", () => {
  test("returns all .md files under root", async () => {
    await using tmp = await tmpdir()
    await fs.writeFile(path.join(tmp.path, "a.md"), "A")
    await fs.writeFile(path.join(tmp.path, "b.md"), "B")
    await fs.writeFile(path.join(tmp.path, "c.txt"), "ignore me")

    const sub = path.join(tmp.path, "sub")
    await fs.mkdir(sub, { recursive: true })
    await fs.writeFile(path.join(sub, "d.md"), "D")

    const files = await walkMemoryDir(tmp.path)
    const names = files.map((f) => path.basename(f)).sort()
    expect(names).toEqual(["a.md", "b.md", "d.md"])
  })

  test("returns empty array for empty directory", async () => {
    await using tmp = await tmpdir()
    const files = await walkMemoryDir(tmp.path)
    expect(files).toEqual([])
  })

  test("returns empty array for nonexistent directory", async () => {
    const files = await walkMemoryDir("/nonexistent/zzz")
    expect(files).toEqual([])
  })

  test("walks deeply nested subdirectories", async () => {
    await using tmp = await tmpdir()
    const deep = path.join(tmp.path, "a", "b", "c")
    await fs.mkdir(deep, { recursive: true })
    await fs.writeFile(path.join(deep, "deep.md"), "deep")

    const files = await walkMemoryDir(tmp.path)
    expect(files.length).toBe(1)
    expect(files[0]).toContain("deep.md")
  })
})

describe("readFileContent", () => {
  test("returns body and fingerprint for a valid file", async () => {
    await using tmp = await tmpdir()
    const filePath = path.join(tmp.path, "test.md")
    await fs.writeFile(filePath, "hello world")
    const result = await readFileContent(filePath)
    expect(result).not.toBeNull()
    expect(result?.body).toBe("hello world")
    expect(result?.fingerprint).toBeTruthy()
    expect(result?.fingerprint.length).toBeGreaterThan(0)
  })

  test("returns null for nonexistent file", async () => {
    const result = await readFileContent("/nonexistent/zzz.md")
    expect(result).toBeNull()
  })

  test("same content produces same fingerprint", async () => {
    await using tmp = await tmpdir()
    const filePath = path.join(tmp.path, "test.md")
    await fs.writeFile(filePath, "same content")
    const r1 = await readFileContent(filePath)
    const r2 = await readFileContent(filePath)
    expect(r1?.fingerprint).toBe(r2?.fingerprint)
  })

  test("different content produces different fingerprint", async () => {
    await using tmp = await tmpdir()
    const f1 = path.join(tmp.path, "a.md")
    const f2 = path.join(tmp.path, "b.md")
    await fs.writeFile(f1, "content A")
    await new Promise((r) => setTimeout(r, 10))
    await fs.writeFile(f2, "content B")
    const r1 = await readFileContent(f1)
    const r2 = await readFileContent(f2)
    expect(r1?.fingerprint).not.toBe(r2?.fingerprint)
  })
})
