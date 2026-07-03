import { readdir, stat } from "fs/promises"
import path from "path"
import { parsePath, type MemoryLocator } from "./paths"

function isEnoent(e: unknown): e is { code: "ENOENT" } {
  return typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "ENOENT"
}

/** Walk a directory recursively, returning all `.md` file paths. */
export async function walkMemoryDir(root: string): Promise<string[]> {
  const out: string[] = []
  async function recurse(dir: string) {
    const entries = await readdir(dir, { withFileTypes: true }).catch((e: unknown) => {
      if (isEnoent(e)) return [] as import("fs").Dirent[]
      throw e
    })
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) await recurse(full)
      else if (entry.isFile() && full.endsWith(".md")) out.push(full)
    }
  }
  await recurse(root)
  return out
}

export interface FileContent {
  body: string
  fingerprint: string
}

/** Read a file and compute its fingerprint (size-mtimeMs). Returns null if file is missing. */
export async function readFileContent(absPath: string): Promise<FileContent | null> {
  const st = await stat(absPath).catch((e: unknown) => {
    if (isEnoent(e)) return null
    throw e
  })
  if (!st) return null
  const body = await Bun.file(absPath).text()
  return { body, fingerprint: `${st.size}-${st.mtimeMs}` }
}

/** Parse a path into a locator, returning null if unrecognised. */
export function parseMemoryPath(absPath: string): MemoryLocator | null {
  return parsePath(absPath)
}
