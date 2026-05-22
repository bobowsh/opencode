import type { FileContent } from "@opencode-ai/sdk/v2"

export type FileSelection = {
  startLine: number
  startChar: number
  endLine: number
  endChar: number
}

export type SelectedLineRange = {
  start: number
  end: number
  side?: "additions" | "deletions"
  endSide?: "additions" | "deletions"
}

export type FileViewState = {
  scrollTop?: number
  scrollLeft?: number
  selectedLines?: SelectedLineRange | null
}

export type FileWriteResult = { ok: true } | { ok: false; error: string }

export type MarkdownViewMode = "source" | "preview"

export type FileState = {
  path: string
  name: string
  loaded?: boolean
  loading?: boolean
  error?: string
  content?: FileContent
  /** 编辑草稿内容（非 null 时表示有未提交的修改） */
  draft?: string
  /** 正在写入磁盘 */
  saving?: boolean
  /** 最后提交时间戳 */
  savedAt?: number
  /** Markdown 当前查看模式 */
  markdownViewMode?: MarkdownViewMode
}

export function selectionFromLines(range: SelectedLineRange): FileSelection {
  const startLine = Math.min(range.start, range.end)
  const endLine = Math.max(range.start, range.end)
  return {
    startLine,
    endLine,
    startChar: 0,
    endChar: 0,
  }
}
