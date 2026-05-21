import { afterEach, describe, expect, test } from "bun:test"
import path from "path"
import fsp from "fs/promises"
import { Effect, Layer } from "effect"
import iconv from "iconv-lite"
import * as Bom from "../../src/util/bom"
import { AppFileSystem } from "@opencode-ai/core/filesystem"
import { testEffect } from "../lib/effect"
import { TestInstance } from "../fixture/fixture"

const it = testEffect(Layer.mergeAll(AppFileSystem.defaultLayer))

const gbkEncode = (text: string) => iconv.encode(text, "gbk")

describe("Bom.detectEncoding", () => {
  test("detects UTF-8 BOM", () => {
    const buffer = new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x62, 0x63])
    expect(Bom.detectEncoding(buffer)).toBe("utf8")
  })

  test("detects UTF-8 without BOM", () => {
    const buffer = new TextEncoder().encode("Hello, 世界")
    expect(Bom.detectEncoding(buffer)).toBe("utf8")
  })

  test("detects GBK encoding", () => {
    const buffer = gbkEncode("中文测试")
    expect(Bom.detectEncoding(buffer)).toBe("gbk")
  })

  test("detects GBK multi-byte characters", () => {
    const buffer = gbkEncode("中文注释测试")
    expect(Bom.detectEncoding(buffer)).toBe("gbk")
  })
})

describe("Bom.readFileWithEncoding", () => {
  it.instance("detects GBK encoding on read", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "test-gbk.txt")

      const raw = gbkEncode("中文测试")
      yield* Effect.promise(() => fsp.writeFile(filePath, raw))

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("gbk")
      expect(result.text).toBe("中文测试")
    }),
  )

  it.instance("detects UTF-8 encoding on read", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "test-utf8.txt")

      yield* Effect.promise(() => fsp.writeFile(filePath, new TextEncoder().encode("Hello, UTF-8 测试")))

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("utf8")
      expect(result.text).toBe("Hello, UTF-8 测试")
    }),
  )

  it.instance("reads GBK multi-line file", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "test-gbk-multi.txt")

      const content = "第一行\n第二行\n第三行"
      const raw = gbkEncode(content)
      yield* Effect.promise(() => fsp.writeFile(filePath, raw))

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("gbk")
      expect(result.text.split("\n")).toEqual(["第一行", "第二行", "第三行"])
    }),
  )
})

describe("Bom.writeFileWithEncoding", () => {
  it.instance("writes GBK file and preserves encoding", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "write-gbk.txt")

      yield* Bom.writeFileWithEncoding(afs, filePath, "中文测试", { encoding: "gbk" })

      const raw = yield* Effect.promise(() => fsp.readFile(filePath))
      const decoded = iconv.decode(raw, "gbk")
      expect(decoded).toBe("中文测试")

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("gbk")
      expect(result.text).toBe("中文测试")
    }),
  )

  it.instance("writes UTF-8 file and preserves encoding", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "write-utf8.txt")

      yield* Bom.writeFileWithEncoding(afs, filePath, "Hello UTF-8 测试", { encoding: "utf8" })

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("utf8")
      expect(result.text).toBe("Hello UTF-8 测试")
    }),
  )

  it.instance("writes GBK multi-line and preserves encoding", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "write-gbk-multi.txt")

      const content = "第一行\n第二行\n第三行"
      yield* Bom.writeFileWithEncoding(afs, filePath, content, { encoding: "gbk" })

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("gbk")
      expect(result.text.split("\n")).toEqual(["第一行", "第二行", "第三行"])
    }),
  )
})

describe("edit + encoding preservation", () => {
  it.instance("editing GBK file preserves encoding", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "edit-gbk.txt")

      yield* Bom.writeFileWithEncoding(afs, filePath, "// 中文注释测试", { encoding: "gbk" })

      const before = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(before.encoding).toBe("gbk")

      const newContent = "// 中文注释测试\n// 追加内容"
      yield* Bom.writeFileWithEncoding(afs, filePath, newContent, {
        encoding: before.encoding,
        bom: before.bom,
      })

      const after = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(after.encoding).toBe("gbk")
      expect(after.text).toBe("// 中文注释测试\n// 追加内容")
    }),
  )

  it.instance("multiple edits to GBK file preserve encoding", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "edit-gbk-multi.txt")

      yield* Bom.writeFileWithEncoding(afs, filePath, "第一行", { encoding: "gbk" })

      let encoding = "gbk"
      let bom = false

      const r1 = yield* Bom.readFileWithEncoding(afs, filePath)
      encoding = r1.encoding
      bom = r1.bom
      yield* Bom.writeFileWithEncoding(afs, filePath, r1.text + "\n第二行", { encoding, bom })

      const r2 = yield* Bom.readFileWithEncoding(afs, filePath)
      encoding = r2.encoding
      bom = r2.bom
      yield* Bom.writeFileWithEncoding(afs, filePath, r2.text + "\n第三行", { encoding, bom })

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("gbk")
      expect(result.text.split("\n")).toEqual(["第一行", "第二行", "第三行"])
    }),
  )

  it.instance("editing UTF-8 file preserves encoding", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "edit-utf8.txt")

      yield* Bom.writeFileWithEncoding(afs, filePath, "// UTF-8 测试", { encoding: "utf8" })

      const before = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(before.encoding).toBe("utf8")

      const newContent = "// UTF-8 测试\n// 追加内容"
      yield* Bom.writeFileWithEncoding(afs, filePath, newContent, {
        encoding: before.encoding,
        bom: before.bom,
      })

      const after = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(after.encoding).toBe("utf8")
      expect(after.text).toBe(newContent)
    }),
  )
})

describe("ReadTool limit/offset with encoded files", () => {
  it.instance("reads GBK file line ranges correctly", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "read-gbk-lines.txt")

      const lines = ["行一", "行二", "行三", "行四", "行五"]
      yield* Bom.writeFileWithEncoding(afs, filePath, lines.join("\n"), { encoding: "gbk" })

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      const readLines = result.text.split("\n")
      expect(readLines.slice(0, 3)).toEqual(["行一", "行二", "行三"])
      expect(readLines.slice(2)).toEqual(["行三", "行四", "行五"])
    }),
  )

  it.instance("reads UTF-8 file line ranges correctly", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "read-utf8-lines.txt")

      const lines = ["line one", "line two", "line three", "line four", "line five"]
      yield* Bom.writeFileWithEncoding(afs, filePath, lines.join("\n"), { encoding: "utf8" })

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      const readLines = result.text.split("\n")
      expect(readLines.slice(0, 3)).toEqual(["line one", "line two", "line three"])
      expect(readLines.slice(2)).toEqual(["line three", "line four", "line five"])
    }),
  )
})

describe("Bom.syncFileWithEncoding", () => {
  it.instance("syncs file back to original encoding after format changes", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "sync-gbk.txt")

      yield* Bom.writeFileWithEncoding(afs, filePath, "// 中文注释测试", { encoding: "gbk" })

      yield* afs.writeWithDirs(filePath, "// 中文注释测试")

      yield* Bom.syncFileWithEncoding(afs, filePath, { encoding: "gbk", bom: false })

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("gbk")
    }),
  )
})
