import { Effect } from "effect"
import { AppFileSystem } from "@opencode-ai/core/filesystem"
import iconv from "iconv-lite"
import * as Log from "@opencode-ai/core/util/log"

const BOM_CODE = 0xfeff
const BOM = String.fromCharCode(BOM_CODE)

const log = Log.create({ service: "bom" })

/** 支持的文件编码枚举（读取自动检测 + 写入显式指定共用） */
export type SupportedEncoding = "utf8" | "utf16le" | "utf16be" | "gbk" | "gb18030"

/** 编码 → BOM 字节表（写入时用）。null 表示该编码标准不带 BOM */
const ENCODING_BOM: Record<SupportedEncoding, Uint8Array | null> = {
  utf8: new Uint8Array([0xef, 0xbb, 0xbf]),
  utf16le: new Uint8Array([0xff, 0xfe]),
  utf16be: new Uint8Array([0xfe, 0xff]),
  gbk: null,
  gb18030: null,
}

/** 编码别名规范化（iconv-lite 风格："utf-8" / "utf8" / "UTF-8" 都映射到 "utf8"）。未知编码默认 utf8 */
export function normalizeEncoding(encoding: string): SupportedEncoding {
  const lower = encoding.toLowerCase().replace(/-/g, "")
  if (lower === "utf8") return "utf8"
  if (lower === "utf16le") return "utf16le"
  if (lower === "utf16be") return "utf16be"
  if (lower === "gbk") return "gbk"
  if (lower === "gb18030") return "gb18030"
  return "utf8"
}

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
  encoding: SupportedEncoding
  bom: boolean
  /** 仅当实际发生回退时存在。读取失败回退到 UTF-8 */
  fallback?: { reason: "decode-failed"; fromEncoding: SupportedEncoding; message: string }
}

/** 写入文件时 iconv 编码失败的错误（如 GBK 序列中含有非法字符） */
export class WriteEncodingError extends Error {
  readonly _tag = "WriteEncodingError"
  constructor(
    readonly encoding: SupportedEncoding,
    message: string,
  ) {
    super(`Failed to encode file with ${encoding}: ${message}`)
  }
}
function detectBom(buffer: Uint8Array): { encoding: SupportedEncoding; bomLength: number } | null {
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

/** 快速判断一段字节是否可视为"无 BOM 的纯 UTF-8"。read 工具用来决定走 50KB 流式快路径还是全量 + iconv */
export function looksLikeUtf8(buffer: Uint8Array): boolean {
  return detectBom(buffer) === null && isValidUtf8(buffer)
}

/** 检测文件编码：先检查 BOM，再尝试 UTF-8 严格解码，最后尝试 GBK */
export function detectEncoding(buffer: Uint8Array): SupportedEncoding {
  const bom = detectBom(buffer)
  if (bom) return bom.encoding
  if (isValidUtf8(buffer)) return "utf8"
  if (iconv.encodingExists("gbk")) return "gbk"
  if (iconv.encodingExists("gb18030")) return "gb18030"
  return "utf8"
}

/** 根据检测到的编码解码字节数据。utf8 走 TextDecoder（性能好），其他统一走 iconv-lite */
export function decodeWithEncoding(buffer: Uint8Array): string {
  const encoding = detectEncoding(buffer)
  if (encoding === "utf8") {
    return new TextDecoder("utf-8", { ignoreBOM: true }).decode(buffer)
  }
  return iconv.decode(Buffer.from(buffer), encoding, { stripBOM: true })
}


type TryDecodeResult = { ok: true; text: string } | { ok: false; reason: "decode-failed"; message: string }
function tryDecode(buffer: Uint8Array, encoding: SupportedEncoding): TryDecodeResult {
  try {
    if (encoding === "utf8") {
      // TextDecoder fatal: true 会在不合法 UTF-8 字节上拋错
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(buffer)
      return { ok: true, text: split(decoded).text }
    }
    // gbk/gb18030/utf16le/utf16be：iconv 不会拋错，用 round-trip 校验字节是否被静默替换
    const text = iconv.decode(Buffer.from(buffer), encoding, { stripBOM: true })
    const reencoded = Buffer.from(iconv.encode(text, encoding))
    const bomBytes = ENCODING_BOM[encoding]
    const bodyStart = bomBytes && buffer.length >= bomBytes.length && bytesStartWith(buffer, bomBytes)
      ? bomBytes.length
      : 0
    if (Buffer.compare(reencoded, Buffer.from(buffer.subarray(bodyStart))) !== 0) {
      throw new Error(`round-trip mismatch for ${encoding}`)
    }
    return { ok: true, text }
  } catch (e) {
    return { ok: false, reason: "decode-failed", message: e instanceof Error ? e.message : String(e) }
  }
}

function bytesStartWith(buffer: Uint8Array, prefix: Uint8Array): boolean {
  for (let i = 0; i < prefix.length; i++) {
    if (buffer[i] !== prefix[i]) return false
  }
  return true
}

export const readFile = Effect.fn("Bom.readFile")(function* (fs: AppFileSystem.Interface, filePath: string) {
  return split(new TextDecoder("utf-8", { ignoreBOM: true }).decode(yield* fs.readFile(filePath)))
})

/** 读取文件并自动检测编码，返回解码后的文本和编码信息。主路径失败时 fallback 到 UTF-8 + 标记 */
export const readFileWithEncoding = Effect.fn("Bom.readFileWithEncoding")(function* (
  fs: AppFileSystem.Interface,
  filePath: string,
) {
  const buffer = yield* fs.readFile(filePath)
  const encoding = detectEncoding(buffer)
  const hasBom = detectBom(buffer) !== null
  const primary = tryDecode(buffer, encoding)
  if (primary.ok) {
    const result: EncodingResult = { text: primary.text, encoding, bom: hasBom }
    return result
  }

  // 主路径失败 → fallback 到 UTF-8
  const fallbackText = new TextDecoder("utf-8", { ignoreBOM: true }).decode(buffer)
  log.warn("Bom.readFileWithEncoding fallback", { filePath, encoding, reason: primary.reason, message: primary.message })
  const fallback: EncodingResult = {
    text: fallbackText,
    encoding: "utf8",
    bom: hasBom,
    fallback: { reason: "decode-failed", fromEncoding: encoding, message: primary.message },
  }
  return fallback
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

/** 按指定编码将文本编码为字节。utf8 用 TextEncoder，其他用 iconv-lite。Round-trip 校验让 WriteEncodingError 能拋错 */
function encodeText(text: string, encoding: SupportedEncoding): Uint8Array {
  const bytes = encoding === "utf8"
    ? new TextEncoder().encode(text)
    : new Uint8Array(iconv.encode(text, encoding))
  // round-trip 校验：解码字节看是否被 iconv 静默替换了字符
  const redecoded = encoding === "utf8"
    ? new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    : iconv.decode(Buffer.from(bytes), encoding, { stripBOM: true })
  if (redecoded !== text) {
    throw new Error(`text contains characters that cannot be encoded as ${encoding}`)
  }
  return bytes
}

/** 按指定编码和 BOM 标记将文本编码为字节。utf8/utf16le/utf16be 写 BOM，gbk/gb18030 不写 */
function encodeTextWithBom(text: string, encoding: SupportedEncoding, bom: boolean): Uint8Array {
  const bytes = encodeText(text, encoding)
  const bomBytes = ENCODING_BOM[encoding]
  if (!bom || !bomBytes) return bytes
  const result = new Uint8Array(bomBytes.length + bytes.length)
  result.set(bomBytes)
  result.set(bytes, bomBytes.length)
  return result
}

/** 按指定编码写入文件，保持原编码不变。失败时 Effect 失败带 WriteEncodingError */
export const writeFileWithEncoding = Effect.fn("Bom.writeFileWithEncoding")(function* (
  fs: AppFileSystem.Interface,
  filePath: string,
  text: string,
  options: { encoding: SupportedEncoding; bom?: boolean },
) {
  const wantBom = options.bom ?? false
  const bytes = yield* Effect.try({
    try: () => encodeTextWithBom(text, options.encoding, wantBom),
    catch: (e) => new WriteEncodingError(options.encoding, e instanceof Error ? e.message : String(e)),
  })
  yield* fs.writeWithDirs(filePath, bytes)
  return { ok: true as const, encoding: options.encoding, bom: wantBom && ENCODING_BOM[options.encoding] !== null }
})
/** 同步文件编码：检查当前文件编码是否与期望一致，不一致则重写 */
export const syncFileWithEncoding = Effect.fn("Bom.syncFileWithEncoding")(function* (
  fs: AppFileSystem.Interface,
  filePath: string,
  options: { encoding: SupportedEncoding; bom: boolean },
) {
  const current = yield* readFileWithEncoding(fs, filePath)
  if (current.encoding === options.encoding && current.bom === options.bom) return current.text
  yield* writeFileWithEncoding(fs, filePath, current.text, {
    encoding: options.encoding,
    bom: options.bom,
  })
  return current.text
})
