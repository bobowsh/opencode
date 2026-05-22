import { Effect } from "effect"
import { AppFileSystem } from "@opencode-ai/core/filesystem"
import iconv from "iconv-lite"

const BOM_CODE = 0xfeff
const BOM = String.fromCharCode(BOM_CODE)

const UTF8_BOM = new Uint8Array([0xef, 0xbb, 0xbf])

export function split(text: string) {
  if (text.charCodeAt(0) !== BOM_CODE) return { bom: false, text }
  return { bom: true, text: text.slice(1) }
}

export function join(text: string, bom: boolean) {
  const stripped = split(text).text
  if (!bom) return stripped
  return BOM + stripped
}

export interface EncodingResult {
  text: string
  encoding: string
  bom: boolean
}

function detectBom(buffer: Uint8Array): { encoding: string; bomLength: number } | null {
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return { encoding: "utf8", bomLength: 3 }
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { encoding: "utf16le", bomLength: 2 }
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return { encoding: "utf16be", bomLength: 2 }
  }
  return null
}

function isValidUtf8(buffer: Uint8Array): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buffer)
    return true
  } catch {
    return false
  }
}

/** 检测文件编码：先检查 BOM，再尝试 UTF-8 严格解码，最后尝试 GBK */
export function detectEncoding(buffer: Uint8Array): string {
  const bom = detectBom(buffer)
  if (bom) return bom.encoding
  if (isValidUtf8(buffer)) return "utf8"
  if (iconv.encodingExists("gbk")) return "gbk"
  if (iconv.encodingExists("gb18030")) return "gb18030"
  return "utf8"
}

/** 根据检测到的编码解码字节数据，支持 GBK/latin1 等非 UTF-8 编码 */
export function decodeWithEncoding(buffer: Uint8Array): string {
  const encoding = detectEncoding(buffer)
  if (encoding === "gbk" || encoding === "latin1") {
    return iconv.decode(Buffer.from(buffer), encoding)
  }
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(buffer)
}

export const readFile = Effect.fn("Bom.readFile")(function* (fs: AppFileSystem.Interface, filePath: string) {
  return split(new TextDecoder("utf-8", { ignoreBOM: true }).decode(yield* fs.readFile(filePath)))
})

/** 读取文件并自动检测编码，返回解码后的文本和编码信息 */
export const readFileWithEncoding = Effect.fn("Bom.readFileWithEncoding")(function* (
  fs: AppFileSystem.Interface,
  filePath: string,
) {
  const buffer = yield* fs.readFile(filePath)
  const encoding = detectEncoding(buffer)

  if (encoding === "utf8") {
    const result = split(new TextDecoder("utf-8", { ignoreBOM: true }).decode(buffer))
    return { text: result.text, encoding, bom: result.bom }
  }

  const text = iconv.decode(Buffer.from(buffer), encoding)
  return { text, encoding, bom: false }
})

export const syncFile = Effect.fn("Bom.syncFile")(function* (
  fs: AppFileSystem.Interface,
  filePath: string,
  bom: boolean,
) {
  const current = yield* readFile(fs, filePath)
  if (current.bom === bom) return current.text
  yield* fs.writeWithDirs(filePath, join(current.text, bom))
  return current.text
})

/** 按指定编码将文本编码为字节。UTF-8 用 TextEncoder，其他用 iconv-lite */
function encodeText(text: string, encoding: string): Uint8Array {
  if (encoding === "utf8") return new TextEncoder().encode(text)
  return new Uint8Array(iconv.encode(text, encoding))
}

/** 按指定编码和 BOM 标记将文本编码为字节 */
function encodeTextWithBom(text: string, encoding: string, bom: boolean): Uint8Array {
  const bytes = encodeText(text, encoding)
  if (!bom || encoding !== "utf8") return bytes
  const result = new Uint8Array(UTF8_BOM.length + bytes.length)
  result.set(UTF8_BOM)
  result.set(bytes, UTF8_BOM.length)
  return result
}

/** 按指定编码写入文件，保持原编码不变 */
export const writeFileWithEncoding = Effect.fn("Bom.writeFileWithEncoding")(function* (
  fs: AppFileSystem.Interface,
  filePath: string,
  text: string,
  options: { encoding: string; bom?: boolean },
) {
  const bytes = encodeTextWithBom(text, options.encoding, options.bom ?? false)
  yield* fs.writeWithDirs(filePath, bytes)
})

/** 同步文件编码：检查当前文件编码是否与期望一致，不一致则重写 */
export const syncFileWithEncoding = Effect.fn("Bom.syncFileWithEncoding")(function* (
  fs: AppFileSystem.Interface,
  filePath: string,
  options: { encoding: string; bom: boolean },
) {
  const current = yield* readFileWithEncoding(fs, filePath)
  if (current.encoding === options.encoding && current.bom === options.bom) return current.text
  yield* writeFileWithEncoding(fs, filePath, current.text, {
    encoding: options.encoding,
    bom: options.bom,
  })
  return current.text
})
