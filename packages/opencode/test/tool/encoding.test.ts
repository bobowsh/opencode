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

describe("Bom.normalizeEncoding", () => {
  test("normalizes utf8 aliases", () => {
    expect(Bom.normalizeEncoding("utf8")).toBe("utf8")
    expect(Bom.normalizeEncoding("utf-8")).toBe("utf8")
    expect(Bom.normalizeEncoding("UTF-8")).toBe("utf8")
    expect(Bom.normalizeEncoding("UTF8")).toBe("utf8")
  })
  test("normalizes utf16le and utf16be", () => {
    expect(Bom.normalizeEncoding("utf16le")).toBe("utf16le")
    expect(Bom.normalizeEncoding("UTF-16LE")).toBe("utf16le")
    expect(Bom.normalizeEncoding("utf16be")).toBe("utf16be")
    expect(Bom.normalizeEncoding("UTF-16BE")).toBe("utf16be")
  })
  test("normalizes gbk and gb18030 case-insensitively", () => {
    expect(Bom.normalizeEncoding("gbk")).toBe("gbk")
    expect(Bom.normalizeEncoding("GBK")).toBe("gbk")
    expect(Bom.normalizeEncoding("gb18030")).toBe("gb18030")
    expect(Bom.normalizeEncoding("GB18030")).toBe("gb18030")
  })
  test("unknown encoding falls back to utf8", () => {
    expect(Bom.normalizeEncoding("shift-jis")).toBe("utf8")
    expect(Bom.normalizeEncoding("unknown-encoding")).toBe("utf8")
  })
})

describe("Bom.looksLikeUtf8", () => {
  test("returns true for plain UTF-8 text (no BOM)", () => {
    const buffer = new TextEncoder().encode("Hello, 世界\nLine 2")
    expect(Bom.looksLikeUtf8(buffer)).toBe(true)
  })

  test("returns true for empty buffer (vacuously valid UTF-8)", () => {
    expect(Bom.looksLikeUtf8(new Uint8Array())).toBe(true)
  })

  test("returns false for UTF-8 BOM (BOM requires full-read path to strip)", () => {
    const buffer = new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x62, 0x63])
    expect(Bom.looksLikeUtf8(buffer)).toBe(false)
  })

  test("returns false for UTF-16 LE BOM", () => {
    const buffer = new Uint8Array([0xff, 0xfe, 0x61, 0x00])
    expect(Bom.looksLikeUtf8(buffer)).toBe(false)
  })

  test("returns false for GBK bytes (invalid as strict UTF-8)", () => {
    const buffer = gbkEncode("中文测试")
    expect(Bom.looksLikeUtf8(buffer)).toBe(false)
  })
})

describe("Bom.readFileWithEncoding - GB18030 + UTF-16", () => {
  it.instance("decodes GB18030 file (bytes identical to GBK, label is gbk)", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "test-gb18030.txt")

      const raw = iconv.encode("中文GB18030", "gb18030")
      yield* Effect.promise(() => fsp.writeFile(filePath, raw))

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      // GB18030 字节与 GBK 在公共字符上完全相同，detectEncoding 优先返回 gbk（行为不变）
      expect(result.encoding).toBe("gbk")
      expect(result.text).toBe("中文GB18030")
    }),
  )

  it.instance("decodes UTF-16 LE file with manual BOM prefix", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "test-utf16le.txt")

      // iconv.encode utf16le 默认不写 BOM；手动加 0xFF 0xFE 前缀
      const bom = new Uint8Array([0xff, 0xfe])
      const body = iconv.encode("中文UTF16LE", "utf16le")
      const raw = Buffer.concat([bom, Buffer.from(body)])
      yield* Effect.promise(() => fsp.writeFile(filePath, raw))

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("utf16le")
      // BOM 剥离由 iconv.decode stripBOM: true 处理（text 已剥离）
      expect(result.text).toBe("中文UTF16LE")
      expect(result.text.charCodeAt(0)).not.toBe(0xfeff)
    }),
  )

  it.instance("decodes UTF-16 BE file with manual BOM prefix", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "test-utf16be.txt")

      const bom = new Uint8Array([0xfe, 0xff])
      const body = iconv.encode("中文UTF16BE", "utf16be")
      const raw = Buffer.concat([bom, Buffer.from(body)])
      yield* Effect.promise(() => fsp.writeFile(filePath, raw))

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("utf16be")
      // BOM 剥离由 iconv.decode stripBOM: true 处理（text 已剥离）
      expect(result.text).toBe("中文UTF16BE")
      expect(result.text.charCodeAt(0)).not.toBe(0xfeff)
    }),
  )
})

describe("Bom.writeFileWithEncoding - GB18030 + UTF-16 BOM", () => {
  it.instance("writes GB18030 file without BOM (standard)", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "write-gb18030.txt")

      yield* Bom.writeFileWithEncoding(afs, filePath, "中文GB18030写入", { encoding: "gb18030" })

      const raw = yield* Effect.promise(() => fsp.readFile(filePath))
      // GB18030 头两字节不应是 BOM 头（无 BOM）
      expect(raw[0]).not.toBe(0x84)
      const decoded = iconv.decode(raw, "gb18030")
      expect(decoded).toBe("中文GB18030写入")
    }),
  )

  it.instance("writes UTF-16 LE file with BOM", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "write-utf16le-bom.txt")

      yield* Bom.writeFileWithEncoding(afs, filePath, "中文UTF16LE写入", { encoding: "utf16le", bom: true })

      const raw = yield* Effect.promise(() => fsp.readFile(filePath))
      expect(raw[0]).toBe(0xff)
      expect(raw[1]).toBe(0xfe)
      const decoded = iconv.decode(raw, "utf16le")
      expect(decoded).toBe("中文UTF16LE写入")
    }),
  )

  it.instance("writes UTF-16 BE file with BOM", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "write-utf16be-bom.txt")

      yield* Bom.writeFileWithEncoding(afs, filePath, "中文UTF16BE写入", { encoding: "utf16be", bom: true })

      const raw = yield* Effect.promise(() => fsp.readFile(filePath))
      expect(raw[0]).toBe(0xfe)
      expect(raw[1]).toBe(0xff)
      const decoded = iconv.decode(raw, "utf16be")
      expect(decoded).toBe("中文UTF16BE写入")
    }),
  )
})

describe("Bom.readFileWithEncoding - fallback to UTF-8", () => {
  it.instance("falls back to UTF-8 when iconv decode fails on corrupted GBK-like bytes", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "corrupted-gbk.bin")

      // 构造不合法 GBK 序列：所有高位字节但不在 GBK 字符集内
      // GBK 第一字节范围 0x81-0xFE，第二字节范围 0x40-0xFE（排除 0x7F）
      // 用 0x81 0x40 后跟不合法序列使 iconv 拋错
      const corrupted = new Uint8Array([0x81, 0x40, 0xFF, 0xFE, 0xFD, 0xFC])
      yield* Effect.promise(() => fsp.writeFile(filePath, corrupted))

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("utf8")
      expect(result.fallback).toBeDefined()
      expect(result.fallback?.reason).toBe("decode-failed")
      expect(result.fallback?.fromEncoding).toBe("gbk")
      expect(typeof result.fallback?.message).toBe("string")
    }),
  )
})

describe("Bom.writeFileWithEncoding - WriteEncodingError", () => {
  it.instance("fails with WriteEncodingError when iconv cannot encode the text", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "invalid-gbk.txt")

      // "🎉" emoji 不在 GBK 字符集内，iconv.encode 会拋错
      let caughtError: unknown = null
      yield* Bom.writeFileWithEncoding(afs, filePath, "中文🎉GBK", {
        encoding: "gbk",
      }).pipe(
        Effect.catch((e) => {
          caughtError = e
          return Effect.void
        }),
      )

      expect(caughtError).toBeInstanceOf(Bom.WriteEncodingError)
      if (caughtError instanceof Bom.WriteEncodingError) {
        expect(caughtError.encoding).toBe("gbk")
        expect(caughtError.message).toContain("gbk")
      }
    }),
  )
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

      let encoding: Bom.SupportedEncoding = "gbk"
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
