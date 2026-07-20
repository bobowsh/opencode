import iconv from "iconv-lite"

// Currently supported text encodings for the read/write/edit tools.
// UTF-8 is the default; GBK covers the most common non-UTF8 case on Chinese Windows.
export type Encoding = "utf-8" | "gbk"

const SAMPLE_LIMIT = 8192

export function normalize(input?: string): Encoding | undefined {
  if (!input) return undefined
  const key = input.trim().toLowerCase().replace(/_/g, "-")
  if (key === "utf-8" || key === "utf8") return "utf-8"
  if (key === "gbk" || key === "gb2312") return "gbk"
  throw new Error(`Unsupported encoding "${input}". Supported encodings: utf-8, gbk.`)
}

function toBuffer(bytes: Uint8Array): Buffer {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

// Auto-detect utf-8 vs gbk from a byte sample. A UTF-8/UTF-16 BOM or a clean
// strict UTF-8 decode wins; otherwise a clean strict GBK decode marks gbk.
// When both fail we fall back to utf-8 so decoding never throws.
export function detect(bytes: Uint8Array): Encoding {
  const sample = toBuffer(bytes.subarray(0, SAMPLE_LIMIT))

  if (sample.length >= 3 && sample[0] === 0xef && sample[1] === 0xbb && sample[2] === 0xbf) return "utf-8"
  if (sample.length >= 2 && sample[0] === 0xff && sample[1] === 0xfe) return "utf-8"
  if (sample.length >= 2 && sample[0] === 0xfe && sample[1] === 0xff) return "utf-8"

  try {
    new TextDecoder("utf-8", { fatal: true }).decode(sample)
    return "utf-8"
  } catch {
    try {
      new TextDecoder("gbk", { fatal: true }).decode(sample)
      return "gbk"
    } catch {
      return "utf-8"
    }
  }
}

// Resolve the effective encoding for a read/write: an explicit request wins,
// otherwise detect from the provided bytes (falling back to utf-8 for new files).
export function resolve(requested: string | undefined, bytes?: Uint8Array): Encoding {
  return normalize(requested) ?? (bytes ? detect(bytes) : "utf-8")
}

export function decode(bytes: Uint8Array, encoding: Encoding): string {
  if (encoding === "gbk") return iconv.decode(toBuffer(bytes), "gbk")
  // ignoreBOM keeps a leading BOM in the string so callers can preserve it.
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
}

export function encode(text: string, encoding: Encoding): Uint8Array {
  if (encoding === "gbk") return iconv.encode(text, "gbk")
  return Buffer.from(text, "utf8")
}
