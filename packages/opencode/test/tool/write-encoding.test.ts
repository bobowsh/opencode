import { describe, expect, test } from "bun:test"
import path from "path"
import { Effect, Layer } from "effect"
import iconv from "iconv-lite"
import * as Bom from "../../src/util/bom"
import { ConfigEncoding } from "../../src/config/encoding"
import { Config } from "../../src/config/config"
import { FSUtil } from "@opencode-ai/core/fs-util"
import { NodeFileSystem } from "@effect/platform-node"
import { testEffect } from "../lib/effect"
import { TestInstance } from "../fixture/fixture"

const it = testEffect(
  Layer.mergeAll(FSUtil.defaultLayer, NodeFileSystem.layer, Config.defaultLayer),
)

describe("ConfigEncoding.getFileEncoding", () => {
  test("returns gbk for .cpp files with default config", () => {
    const result = ConfigEncoding.getFileEncoding("/path/to/test.cpp")
    expect(result).toBe("gbk")
  })

  test("returns gbk for .h files with default config", () => {
    const result = ConfigEncoding.getFileEncoding("/path/to/test.h")
    expect(result).toBe("gbk")
  })

  test("returns gbk for .hpp files", () => {
    const result = ConfigEncoding.getFileEncoding("header.hpp")
    expect(result).toBe("gbk")
  })

  test("returns gbk for .c files", () => {
    const result = ConfigEncoding.getFileEncoding("source.c")
    expect(result).toBe("gbk")
  })

  test("returns gbk for .sln files", () => {
    const result = ConfigEncoding.getFileEncoding("project.sln")
    expect(result).toBe("gbk")
  })

  test("returns gbk for .vcxproj files", () => {
    const result = ConfigEncoding.getFileEncoding("project.vcxproj")
    expect(result).toBe("gbk")
  })

  test("returns gbk for .xml files", () => {
    const result = ConfigEncoding.getFileEncoding("config.xml")
    expect(result).toBe("gbk")
  })

  test("returns gbk for .xaml files", () => {
    const result = ConfigEncoding.getFileEncoding("page.xaml")
    expect(result).toBe("gbk")
  })

  test("returns gbk for .icd files", () => {
    const result = ConfigEncoding.getFileEncoding("file.icd")
    expect(result).toBe("gbk")
  })

  test("returns gbk for .vcxproj.filters files", () => {
    const result = ConfigEncoding.getFileEncoding("project.vcxproj.filters")
    expect(result).toBe("gbk")
  })

  test("returns utf8 for .txt files with default config", () => {
    const result = ConfigEncoding.getFileEncoding("readme.txt")
    expect(result).toBe("utf8")
  })

  test("returns utf8 for .md files with default config", () => {
    const result = ConfigEncoding.getFileEncoding("readme.md")
    expect(result).toBe("utf8")
  })

  test("returns utf8 for .json files with default config", () => {
    const result = ConfigEncoding.getFileEncoding("package.json")
    expect(result).toBe("utf8")
  })

  test("returns utf8 for .ts files with default config", () => {
    const result = ConfigEncoding.getFileEncoding("index.ts")
    expect(result).toBe("utf8")
  })

  test("returns utf8 for files with no extension", () => {
    const result = ConfigEncoding.getFileEncoding("Makefile")
    expect(result).toBe("utf8")
  })

  test("user custom mapping overrides default", () => {
    const result = ConfigEncoding.getFileEncoding("main.go", {
      map: { ".go": "gbk" },
    })
    expect(result).toBe("gbk")
  })

  test("user custom mapping uses utf8 for unspecified extension", () => {
    const result = ConfigEncoding.getFileEncoding("main.go", {
      map: { ".cpp": "gbk" },
    })
    expect(result).toBe("utf8")
  })

  test("user custom default encoding applied to unknown extensions", () => {
    const result = ConfigEncoding.getFileEncoding("custom.xyz", {
      default: "gbk",
    })
    expect(result).toBe("gbk")
  })

  test("user map takes priority over built-in default", () => {
    const result = ConfigEncoding.getFileEncoding("main.cpp", {
      map: { ".cpp": "utf8" },
    })
    expect(result).toBe("utf8")
  })
})

describe("write tool encoding integration", () => {
  it.instance("creates .cpp file with GBK encoding", () =>
    Effect.gen(function* () {
      const afs = yield* FSUtil.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "test.cpp")

      yield* Bom.writeFileWithEncoding(afs, filePath, "// 中文注释", {
        encoding: ConfigEncoding.getFileEncoding(filePath),
      })

      const raw = yield* Effect.promise(() => import("fs/promises").then((m) => m.readFile(filePath)))
      const decoded = iconv.decode(raw, "gbk")
      expect(decoded).toBe("// 中文注释")

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("gbk")
    }),
  )

  it.instance("creates .txt file with UTF-8 encoding", () =>
    Effect.gen(function* () {
      const afs = yield* FSUtil.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "readme.txt")

      yield* Bom.writeFileWithEncoding(afs, filePath, "Hello, 世界", {
        encoding: ConfigEncoding.getFileEncoding(filePath),
      })

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("utf8")
      expect(result.text).toBe("Hello, 世界")
    }),
  )

  it.instance("creates .xml file with GBK encoding by default", () =>
    Effect.gen(function* () {
      const afs = yield* FSUtil.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "config.xml")

      yield* Bom.writeFileWithEncoding(afs, filePath, "<root>中文</root>", {
        encoding: ConfigEncoding.getFileEncoding(filePath),
      })

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("gbk")
      expect(result.text).toBe("<root>中文</root>")
    }),
  )

  it.instance("allows explicit encoding parameter to override default", () =>
    Effect.gen(function* () {
      const afs = yield* FSUtil.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "override.txt")

      yield* Bom.writeFileWithEncoding(afs, filePath, "// 中文注释", {
        encoding: "utf8",
      })

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("utf8")
      expect(result.text).toBe("// 中文注释")
    }),
  )

  it.instance("writes .txt file as GBK when explicitly specified", () =>
    Effect.gen(function* () {
      const afs = yield* FSUtil.Service
      const dir = yield* TestInstance
      const filePath = path.join(dir.directory, "forced-gbk.txt")

      yield* Bom.writeFileWithEncoding(afs, filePath, "中文内容", {
        encoding: "gbk",
      })

      const result = yield* Bom.readFileWithEncoding(afs, filePath)
      expect(result.encoding).toBe("gbk")
      expect(result.text).toBe("中文内容")
    }),
  )
})
