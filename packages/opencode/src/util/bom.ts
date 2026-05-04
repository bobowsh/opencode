import { Effect } from "effect"
import { AppFileSystem } from "@opencode-ai/core/filesystem"
import iconv from "iconv-lite"

const BOM_CODE = 0xfeff
const BOM = String.fromCharCode(BOM_CODE)

export function split(text: string) {
  if (text.charCodeAt(0) !== BOM_CODE) return { bom: false, text }
  return { bom: true, text: text.slice(1) }
}

export function join(text: string, bom: boolean) {
  const stripped = split(text).text
  if (!bom) return stripped
  return BOM + stripped
}

type DetectedEncoding = "utf-8" | "gbk" | "latin1"

export type { DetectedEncoding }

function detectEncoding(buffer: Uint8Array): DetectedEncoding {
  const sample = buffer.subarray(0, Math.min(4096, buffer.length))

  const hasBOM = sample[0] === 0xef && sample[1] === 0xbb && sample[2] === 0xbf
  if (hasBOM) return "utf-8"

  const hasHighBytes = sample.some((b) => b > 127)
  if (!hasHighBytes) return "utf-8"

  let gbkSequences = 0
  let utf8Sequences = 0
  let asciiCount = 0
  let i = 0

  while (i < sample.length) {
    const byte = sample[i]
    if (byte < 0x80) {
      asciiCount++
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

  if (utf8Sequences > 0 && utf8Sequences >= gbkSequences) {
    return "utf-8"
  }

  if (gbkSequences > 0 && gbkSequences >= utf8Sequences) {
    return "gbk"
  }

  if (asciiCount > 0 && gbkSequences > 0 && gbkSequences / (asciiCount + gbkSequences) > 0.2) {
    return "gbk"
  }

  return "utf-8"
}

export interface FileContent {
  bom: boolean
  text: string
  encoding: DetectedEncoding
}

export const readFile = Effect.fn("Bom.readFile")(function* (fs: AppFileSystem.Interface, filePath: string) {
  return split(new TextDecoder("utf-8", { ignoreBOM: true }).decode(yield* fs.readFile(filePath)))
})

export const readFileWithEncoding = Effect.fn("Bom.readFileWithEncoding")(function* (
  fs: AppFileSystem.Interface,
  filePath: string,
) {
  const buffer = yield* fs.readFile(filePath)
  const encoding = detectEncoding(buffer)
  let text: string
  if (encoding === "gbk") {
    text = iconv.decode(buffer, "gbk")
  } else {
    text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(buffer)
  }
  return { ...split(text), encoding }
})

export const writeFileWithEncoding = Effect.fn("Bom.writeFileWithEncoding")(function* (
  fs: AppFileSystem.Interface,
  filePath: string,
  content: { bom: boolean; text: string; encoding: DetectedEncoding },
) {
  let encoded: Uint8Array
  if (content.encoding === "gbk") {
    encoded = iconv.encode(content.text, "gbk")
  } else {
    encoded = new TextEncoder().encode(content.text)
  }
  if (content.bom) {
    const bomBytes = new Uint8Array([0xef, 0xbb, 0xbf])
    const result = new Uint8Array(bomBytes.length + encoded.length)
    result.set(bomBytes, 0)
    result.set(encoded, bomBytes.length)
    yield* fs.writeWithDirs(filePath, result)
  } else {
    yield* fs.writeWithDirs(filePath, encoded)
  }
})

export const syncFile = Effect.fn("Bom.syncFile")(function* (
  fs: AppFileSystem.Interface,
  filePath: string,
  bom: boolean,
) {
  const current = yield* readFileWithEncoding(fs, filePath)
  if (current.bom === bom) return current.text
  yield* writeFileWithEncoding(fs, filePath, { bom, text: current.text, encoding: current.encoding })
  return current.text
})
