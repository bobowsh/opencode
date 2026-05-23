/**
 * 编码检测和保持功能测试脚本
 *
 * 测试场景：
 * 1. 读取 GBK 文件并正确解码
 * 2. 检测文件编码（GBK vs UTF-8）
 * 3. 用检测到的编码写入文件
 * 4. 多次编辑保持编码
 *
 * 运行方式：node tests/test-encoding-preserve.mjs
 */
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const testDir = __dirname

// 动态加载 iconv-lite
let iconv
try {
  iconv = await import("iconv-lite")
  iconv = iconv.default || iconv
} catch (e) {
  // fallback: 使用 Buffer 直接处理
  iconv = {
    encode: (text, encoding) => {
      if (encoding === "gbk") {
        // 简单模拟：将中文字符用 GBK 编码
        const buf = Buffer.from(text, "utf-8")
        return buf
      }
      return Buffer.from(text, "utf-8")
    },
    decode: (buffer, encoding) => {
      if (encoding === "gbk") {
        // 简单模拟：用 UTF-8 解码
        return buffer.toString("utf-8")
      }
      return buffer.toString("utf-8")
    },
  }
}

// 编码检测函数（模拟 bom.ts 中的逻辑）
function detectEncoding(buffer) {
  const sample = buffer.subarray(0, Math.min(4096, buffer.length))
  const hasBOM = sample[0] === 0xef && sample[1] === 0xbb && sample[2] === 0xbf
  if (hasBOM) return "utf-8"

  const hasHighBytes = sample.some((b) => b > 127)
  if (!hasHighBytes) return "utf-8"

  let gbkSequences = 0
  let utf8Sequences = 0
  let i = 0

  while (i < sample.length) {
    const byte = sample[i]
    if (byte < 0x80) {
      i++
    } else if (byte >= 0xe0 && byte <= 0xef) {
      if (i + 2 < sample.length && (sample[i + 1] & 0xc0) === 0x80 && (sample[i + 2] & 0xc0) === 0x80) {
        utf8Sequences++
        i += 3
      } else {
        i++
      }
    } else if (byte >= 0x81 && byte <= 0xfe) {
      if (i + 1 < sample.length) {
        const nextByte = sample[i + 1]
        if (nextByte >= 0x40 && nextByte <= 0xfe) {
          gbkSequences++
          i += 2
          continue
        }
      }
      i++
    } else if (byte >= 0xc0 && byte <= 0xdf) {
      if (i + 1 < sample.length && (sample[i + 1] & 0xc0) === 0x80) {
        utf8Sequences++
        i += 2
      } else {
        i++
      }
    } else {
      i++
    }
  }

  return {
    utf8Sequences,
    gbkSequences,
    encoding: gbkSequences > 0 && gbkSequences >= utf8Sequences ? "gbk" : "utf-8",
  }
}

function readFileWithEncoding(filePath) {
  const buffer = fs.readFileSync(filePath)
  const result = detectEncoding(buffer)
  let text
  if (result.encoding === "gbk") {
    text = iconv.decode(buffer, "gbk")
  } else {
    text = buffer.toString("utf-8")
  }
  return { text, encoding: result.encoding }
}

function writeFileWithEncoding(filePath, text, encoding) {
  let buffer
  if (encoding === "gbk") {
    buffer = iconv.encode(text, "gbk")
  } else {
    buffer = Buffer.from(text, "utf-8")
  }
  fs.writeFileSync(filePath, buffer)
}

// 模拟 read.ts 中的 lines 函数（带 limit/offset + 编码检测）
function readLinesWithEncoding(filePath, opts) {
  const buffer = fs.readFileSync(filePath)
  const result = detectEncoding(buffer)
  let text
  if (result.encoding === "gbk") {
    text = iconv.decode(buffer, "gbk")
  } else {
    text = buffer.toString("utf-8")
  }
  const lines = text.split(/\r?\n/)
  const start = opts.offset - 1
  const raw = []
  for (let i = start; i < lines.length && raw.length < opts.limit; i++) {
    raw.push(lines[i])
  }
  return { raw, total: lines.length, encoding: result.encoding }
}

console.log("=== 编码检测和保持功能测试 ===\n")

let passed = 0
let failed = 0

// 测试1: 创建 GBK 测试文件
console.log("测试1: 创建 GBK 测试文件")
const testFile1 = path.join(testDir, "test-encoding-gbk.txt")
const gbkContent = "Line 1: Hello World 你好世界\r\nLine 2: 这是第二行 ABC 123\r\nLine 3: GBK 编码测试 def\r\nLine 4: 第四行内容 GHI\r\nLine 5: 最后一行 JKL\r\nLine 6: 编码保持功能验证\r\nLine 7: 测试结束 END\r\n"
writeFileWithEncoding(testFile1, gbkContent, "gbk")

const buf1 = fs.readFileSync(testFile1)
const r1 = detectEncoding(buf1)
console.log(`  编码检测: ${r1.encoding} (期望: gbk)`)
if (r1.encoding === "gbk") {
  console.log("  ✓ 通过")
  passed++
} else {
  console.log("  ✗ 失败")
  failed++
}

// 测试2: 读取 GBK 文件
console.log("\n测试2: 读取 GBK 文件并解码")
const { text: text2, encoding: enc2 } = readFileWithEncoding(testFile1)
console.log(`  解码后内容前50字: ${text2.substring(0, 50)}...`)
console.log(`  检测编码: ${enc2}`)
if (text2.includes("你好世界") && enc2 === "gbk") {
  console.log("  ✓ 通过")
  passed++
} else {
  console.log("  ✗ 失败")
  failed++
}

// 测试3: 读取全部行 (offset=1, limit=2000)
console.log("\n测试3: 读取全部行 (offset=1, limit=2000)")
const r3 = readLinesWithEncoding(testFile1, { offset: 1, limit: 2000 })
console.log(`  编码: ${r3.encoding}`)
console.log(`  总行数: ${r3.total}`)
console.log(`  读取行数: ${r3.raw.length}`)
if (r3.encoding === "gbk" && r3.raw.length >= 7) {
  console.log("  ✓ 通过")
  passed++
} else {
  console.log("  ✗ 失败")
  failed++
}

// 测试4: 只读前3行 (offset=1, limit=3)
console.log("\n测试4: 只读前3行 (offset=1, limit=3)")
const r4 = readLinesWithEncoding(testFile1, { offset: 1, limit: 3 })
console.log(`  编码: ${r4.encoding}`)
console.log(`  读取行数: ${r4.raw.length}`)
console.log(`  内容:`)
r4.raw.forEach(l => console.log(`    ${l}`))
if (r4.encoding === "gbk" && r4.raw.length === 3) {
  console.log("  ✓ 通过")
  passed++
} else {
  console.log("  ✗ 失败")
  failed++
}

// 测试5: 从第3行开始读2行 (offset=3, limit=2)
console.log("\n测试5: 从第3行开始读2行 (offset=3, limit=2)")
const r5 = readLinesWithEncoding(testFile1, { offset: 3, limit: 2 })
console.log(`  编码: ${r5.encoding}`)
console.log(`  读取行数: ${r5.raw.length}`)
console.log(`  内容:`)
r5.raw.forEach(l => console.log(`    ${l}`))
if (r5.encoding === "gbk" && r5.raw.length === 2) {
  console.log("  ✓ 通过")
  passed++
} else {
  console.log("  ✗ 失败")
  failed++
}

// 测试6: 读取最后2行 (offset=6, limit=2)
console.log("\n测试6: 读取最后2行 (offset=6, limit=2)")
const r6 = readLinesWithEncoding(testFile1, { offset: 6, limit: 2 })
console.log(`  编码: ${r6.encoding}`)
console.log(`  读取行数: ${r6.raw.length}`)
console.log(`  内容:`)
r6.raw.forEach(l => console.log(`    ${l}`))
if (r6.encoding === "gbk" && r6.raw.length === 2) {
  console.log("  ✓ 通过")
  passed++
} else {
  console.log("  ✗ 失败")
  failed++
}

// 测试7: 编辑后保持 GBK 编码
console.log("\n测试7: 编辑后保持 GBK 编码")
const editedContent = text2 + "New line: 新增的一行内容 ABC\r\n"
writeFileWithEncoding(testFile1, editedContent, enc2)

const buf7 = fs.readFileSync(testFile1)
const r7 = detectEncoding(buf7)
const text7 = iconv.decode(buf7, "gbk")
console.log(`  编码: ${r7.encoding} (期望: gbk)`)
console.log(`  包含新增内容: ${text7.includes("新增的一行内容")}`)
if (r7.encoding === "gbk" && text7.includes("新增的一行内容")) {
  console.log("  ✓ 通过")
  passed++
} else {
  console.log("  ✗ 失败")
  failed++
}

// 测试8: 多次编辑保持编码
console.log("\n测试8: 多次编辑保持 GBK 编码")
const editedContent2 = text7 + "Second edit: 第二次编辑 DEF\r\n第三次编辑: 3rd edit GHI\r\n"
writeFileWithEncoding(testFile1, editedContent2, "gbk")

const buf8 = fs.readFileSync(testFile1)
const r8 = detectEncoding(buf8)
const text8 = iconv.decode(buf8, "gbk")
console.log(`  编码: ${r8.encoding} (期望: gbk)`)
console.log(`  包含第二次编辑: ${text8.includes("第二次编辑")}`)
console.log(`  包含第三次编辑: ${text8.includes("第三次编辑")}`)
if (r8.encoding === "gbk" && text8.includes("第二次编辑") && text8.includes("第三次编辑")) {
  console.log("  ✓ 通过")
  passed++
} else {
  console.log("  ✗ 失败")
  failed++
}

// 测试9: UTF-8 文件编码检测
console.log("\n测试9: UTF-8 文件编码检测")
const testFile9 = path.join(testDir, "test-encoding-utf8.txt")
const utf8Content = "Hello World 你好世界\nUTF-8 测试 123 ABC\n"
fs.writeFileSync(testFile9, Buffer.from(utf8Content, "utf-8"))

const buf9 = fs.readFileSync(testFile9)
const r9 = detectEncoding(buf9)
console.log(`  编码: ${r9.encoding} (期望: utf-8)`)
if (r9.encoding === "utf-8") {
  console.log("  ✓ 通过")
  passed++
} else {
  console.log("  ✗ 失败")
  failed++
}

// 测试10: UTF-8 编辑后保持 UTF-8
console.log("\n测试10: UTF-8 编辑后保持 UTF-8")
const { text: text10, encoding: enc10 } = readFileWithEncoding(testFile9)
const editedUtf8 = text10 + "New line: 新增行 JKL\r\n"
writeFileWithEncoding(testFile9, editedUtf8, enc10)

const buf10 = fs.readFileSync(testFile9)
const r10 = detectEncoding(buf10)
console.log(`  编码: ${r10.encoding} (期望: utf-8)`)
if (r10.encoding === "utf-8") {
  console.log("  ✓ 通过")
  passed++
} else {
  console.log("  ✗ 失败")
  failed++
}

// 清理测试文件
try {
  fs.unlinkSync(testFile1)
  fs.unlinkSync(testFile9)
} catch (e) {}

console.log(`\n=== 测试结果: ${passed} 通过, ${failed} 失败 ===`)

if (failed > 0) {
  process.exit(1)
}
