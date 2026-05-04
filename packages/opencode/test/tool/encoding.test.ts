import { afterEach, describe, expect } from "bun:test"
import { Cause, Effect, Exit, Layer, Scope } from "effect"
import path from "path"
import os from "os"
import fs from "fs"
import { AppFileSystem } from "@opencode-ai/core/filesystem"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { LSP } from "@/lsp/lsp"
import { Permission } from "../../src/permission"
import { ReadTool } from "../../src/tool/read"
import { Truncate } from "@/tool/truncate"
import { Tool } from "@/tool/tool"
import { Instruction } from "../../src/session/instruction"
import { Agent } from "../../src/agent/agent"
import * as Bom from "../../src/util/bom"
import { disposeAllInstances, provideInstance, tmpdirScoped } from "../fixture/fixture"
import { testEffect } from "../lib/effect"

const ctx = {
  sessionID: "ses_test" as any,
  messageID: "" as any,
  callID: "",
  agent: "build",
  abort: AbortSignal.any([]),
  messages: [],
  metadata: () => Effect.void,
  ask: () => Effect.void,
}

afterEach(async () => {
  await disposeAllInstances()
})

const it = testEffect(
  Layer.mergeAll(
    Agent.defaultLayer,
    AppFileSystem.defaultLayer,
    CrossSpawnSpawner.defaultLayer,
    Instruction.defaultLayer,
    LSP.defaultLayer,
    Truncate.defaultLayer,
  ),
)

// ReadTool 相关辅助函数
const initRead = Effect.fn("ReadToolTest.init")(function* () {
  const info = yield* ReadTool
  return yield* info.init()
})

const runRead = Effect.fn("ReadToolTest.run")(function* (
  args: Tool.InferParameters<typeof ReadTool>,
  next: Tool.Context = ctx,
) {
  const tool = yield* initRead()
  return yield* tool.execute(args, next)
})

const execRead = Effect.fn("ReadToolTest.exec")(function* (
  dir: string,
  args: Tool.InferParameters<typeof ReadTool>,
  next: Tool.Context = ctx,
) {
  return yield* provideInstance(dir)(runRead(args, next))
})

const putFile = Effect.fn("ReadToolTest.put")(function* (p: string, content: string | Buffer | Uint8Array) {
  const fs = yield* AppFileSystem.Service
  yield* fs.writeWithDirs(p, content)
})

// 需要 iconv-lite 来创建 GBK 测试文件
let iconv: any
try {
  iconv = require("iconv-lite")
} catch {
  iconv = null
}

function createGbkFile(dir: string, name: string, content: string): string {
  if (!iconv) throw new Error("iconv-lite not available")
  const buf = iconv.encode(content, "gbk")
  const filePath = path.join(dir, name)
  fs.writeFileSync(filePath, buf)
  return filePath
}

function createUtf8File(dir: string, name: string, content: string): string {
  const filePath = path.join(dir, name)
  fs.writeFileSync(filePath, Buffer.from(content, "utf-8"))
  return filePath
}

// ============ Bom.readFileWithEncoding 测试 ============

describe("Bom.readFileWithEncoding", () => {
  it.live("should detect GBK encoding", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = os.tmpdir()
      const filePath = createGbkFile(dir, "test-gbk-read.txt", "Hello World 你好世界\r\n这是第二行 ABC 123\r\n")

      const result = yield* Bom.readFileWithEncoding(afs, filePath)

      expect(result.encoding).toBe("gbk")
      expect(result.text).toContain("你好世界")
      expect(result.text).toContain("这是第二行")

      fs.unlinkSync(filePath)
    }),
  )

  it.live("should detect UTF-8 encoding", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = os.tmpdir()
      const filePath = createUtf8File(dir, "test-utf8-read.txt", "Hello World 你好世界\nUTF-8 测试 123\n")

      const result = yield* Bom.readFileWithEncoding(afs, filePath)

      expect(result.encoding).toBe("utf-8")
      expect(result.text).toContain("你好世界")

      fs.unlinkSync(filePath)
    }),
  )

  it.live("should read GBK file with multiple lines", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = os.tmpdir()
      const content = "Line 1: Hello World 你好世界\r\nLine 2: 这是第二行 ABC 123\r\nLine 3: GBK 编码测试 def\r\nLine 4: 第四行内容 GHI\r\nLine 5: 最后一行 JKL\r\n"
      const filePath = createGbkFile(dir, "test-gbk-lines.txt", content)

      const result = yield* Bom.readFileWithEncoding(afs, filePath)

      expect(result.encoding).toBe("gbk")
      const lines = result.text.split(/\r?\n/)
      expect(lines.length).toBeGreaterThanOrEqual(5)
      expect(lines[0]).toBe("Line 1: Hello World 你好世界")
      expect(lines[1]).toBe("Line 2: 这是第二行 ABC 123")
      expect(lines[2]).toBe("Line 3: GBK 编码测试 def")
      expect(lines[3]).toBe("Line 4: 第四行内容 GHI")
      expect(lines[4]).toBe("Line 5: 最后一行 JKL")

      fs.unlinkSync(filePath)
    }),
  )
})

// ============ Bom.writeFileWithEncoding 测试 ============

describe("Bom.writeFileWithEncoding", () => {
  it.live("should write GBK file and preserve encoding", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = os.tmpdir()
      const filePath = path.join(dir, "test-gbk-write.txt")

      yield* Bom.writeFileWithEncoding(afs, filePath, {
        bom: false,
        text: "Hello World 你好世界\r\n这是测试 ABC 123\r\n",
        encoding: "gbk",
      })

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("gbk")
      expect(result.text).toContain("你好世界")
      expect(result.text).toContain("这是测试")

      fs.unlinkSync(filePath)
    }),
  )

  it.live("should write UTF-8 file and preserve encoding", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = os.tmpdir()
      const filePath = path.join(dir, "test-utf8-write.txt")

      yield* Bom.writeFileWithEncoding(afs, filePath, {
        bom: false,
        text: "Hello World 你好世界\nUTF-8 测试 123\n",
        encoding: "utf-8",
      })

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("utf-8")
      expect(result.text).toContain("你好世界")

      fs.unlinkSync(filePath)
    }),
  )

  it.live("should write GBK file with multiple lines", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = os.tmpdir()
      const filePath = path.join(dir, "test-gbk-multi-write.txt")

      const lines = [
        "Line 1: Hello World 你好世界",
        "Line 2: 这是第二行 ABC 123",
        "Line 3: GBK 编码测试 def",
        "Line 4: 第四行内容 GHI",
        "Line 5: 最后一行 JKL",
      ]
      yield* Bom.writeFileWithEncoding(afs, filePath, {
        bom: false,
        text: lines.join("\r\n") + "\r\n",
        encoding: "gbk",
      })

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("gbk")
      const readLines = result.text.split(/\r?\n/)
      expect(readLines.length).toBeGreaterThanOrEqual(5)
      expect(readLines[0]).toBe("Line 1: Hello World 你好世界")
      expect(readLines[1]).toBe("Line 2: 这是第二行 ABC 123")
      expect(readLines[2]).toBe("Line 3: GBK 编码测试 def")
      expect(readLines[3]).toBe("Line 4: 第四行内容 GHI")
      expect(readLines[4]).toBe("Line 5: 最后一行 JKL")

      fs.unlinkSync(filePath)
    }),
  )
})

// ============ Bom edit + preserve 测试 ============

describe("Bom edit and preserve encoding", () => {
  it.live("should edit GBK file and preserve encoding", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = os.tmpdir()
      const filePath = createGbkFile(
        dir,
        "test-gbk-edit.txt",
        "Hello World 你好世界\r\n这是第二行 ABC 123\r\n第三行\r\n",
      )

      const original = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(original.encoding).toBe("gbk")

      const editedText = original.text + "New line: 新增的一行内容\r\n"
      yield* Bom.writeFileWithEncoding(afs, filePath, {
        bom: original.bom,
        text: editedText,
        encoding: original.encoding,
      })

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("gbk")
      expect(result.text).toContain("你好世界")
      expect(result.text).toContain("新增的一行内容")

      fs.unlinkSync(filePath)
    }),
  )

  it.live("should edit GBK file multiple times and preserve encoding", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = os.tmpdir()
      const filePath = createGbkFile(dir, "test-gbk-multi-edit.txt", "Line 1: 你好\r\n")

      const r1 = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(r1.encoding).toBe("gbk")
      const text1 = r1.text + "Line 2: 你好世界\r\n"
      yield* Bom.writeFileWithEncoding(afs, filePath, { bom: r1.bom, text: text1, encoding: r1.encoding })

      const r2 = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(r2.encoding).toBe("gbk")
      const text2 = r2.text + "Line 3: ABC 123\r\n"
      yield* Bom.writeFileWithEncoding(afs, filePath, { bom: r2.bom, text: text2, encoding: r2.encoding })

      const r3 = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(r3.encoding).toBe("gbk")
      const text3 = r3.text + "Line 4: 第四次编辑 DEF\r\n"
      yield* Bom.writeFileWithEncoding(afs, filePath, { bom: r3.bom, text: text3, encoding: r3.encoding })

      const final = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(final.encoding).toBe("gbk")
      expect(final.text).toContain("Line 1: 你好")
      expect(final.text).toContain("Line 2: 你好世界")
      expect(final.text).toContain("Line 3: ABC 123")
      expect(final.text).toContain("Line 4: 第四次编辑 DEF")

      fs.unlinkSync(filePath)
    }),
  )

  it.live("should edit UTF-8 file and preserve encoding", () =>
    Effect.gen(function* () {
      const afs = yield* AppFileSystem.Service
      const dir = os.tmpdir()
      const filePath = createUtf8File(dir, "test-utf8-edit.txt", "Hello World 你好世界\n")

      const original = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(original.encoding).toBe("utf-8")

      const editedText = original.text + "New line: 新增行 JKL\n"
      yield* Bom.writeFileWithEncoding(afs, filePath, {
        bom: original.bom,
        text: editedText,
        encoding: original.encoding,
      })

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("utf-8")
      expect(result.text).toContain("你好世界")
      expect(result.text).toContain("新增行")

      fs.unlinkSync(filePath)
    }),
  )
})

// ============ ReadTool with limit/offset + 编码保持 测试 ============

describe("ReadTool with limit/offset encoding", () => {
  it.live("reads GBK file with limit and offset", () =>
    Effect.gen(function* () {
      const dir = yield* tmpdirScoped()
      const lines = [
        "Line 1: Hello World 你好世界",
        "Line 2: 这是第二行 ABC 123",
        "Line 3: GBK 编码测试 def",
        "Line 4: 第四行内容 GHI",
        "Line 5: 最后一行 JKL",
        "Line 6: 编码保持功能验证",
        "Line 7: 测试结束 END",
      ]
      const gbkBuf = iconv.encode(lines.join("\n"), "gbk")
      yield* putFile(path.join(dir, "gbk-lines.txt"), gbkBuf)

      // 读取全部
      const result1 = yield* execRead(dir, { filePath: path.join(dir, "gbk-lines.txt") })
      expect(result1.output).toContain("你好世界")
      expect(result1.output).toContain("测试结束")

      // 只读前3行
      const result2 = yield* execRead(dir, { filePath: path.join(dir, "gbk-lines.txt"), offset: 1, limit: 3 })
      expect(result2.output).toContain("Line 1: Hello World 你好世界")
      expect(result2.output).toContain("Line 2: 这是第二行 ABC 123")
      expect(result2.output).toContain("Line 3: GBK 编码测试 def")

      // 从第3行开始读2行
      const result3 = yield* execRead(dir, { filePath: path.join(dir, "gbk-lines.txt"), offset: 3, limit: 2 })
      expect(result3.output).toContain("Line 3: GBK 编码测试 def")
      expect(result3.output).toContain("Line 4: 第四行内容 GHI")

      // 读取最后2行
      const result4 = yield* execRead(dir, { filePath: path.join(dir, "gbk-lines.txt"), offset: 6, limit: 2 })
      expect(result4.output).toContain("Line 6: 编码保持功能验证")
      expect(result4.output).toContain("Line 7: 测试结束 END")
    }),
  )

  it.live("reads UTF-8 file with limit and offset", () =>
    Effect.gen(function* () {
      const dir = yield* tmpdirScoped()
      const lines = [
        "Line 1: Hello World 你好世界",
        "Line 2: UTF-8 测试 ABC 123",
        "Line 3: 编码测试 def",
        "Line 4: 第四行 GHI",
        "Line 5: 最后一行 JKL",
      ]
      yield* putFile(path.join(dir, "utf8-lines.txt"), lines.join("\n"))

      // 只读前2行
      const result = yield* execRead(dir, { filePath: path.join(dir, "utf8-lines.txt"), offset: 1, limit: 2 })
      expect(result.output).toContain("Line 1: Hello World 你好世界")
      expect(result.output).toContain("Line 2: UTF-8 测试 ABC 123")
    }),
  )
})
