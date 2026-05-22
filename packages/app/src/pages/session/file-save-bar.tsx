import { createSignal, Show } from "solid-js"
import { Button } from "@opencode-ai/ui/button"
import type { FileState } from "@/context/file"

interface FileSaveBarProps {
  state: FileState
  onSubmit: () => void
  onRevert: () => void
}

export function FileSaveBar(props: FileSaveBarProps) {
  const [lastError, setLastError] = createSignal<string | null>(null)

  const handleSubmit = async () => {
    setLastError(null)
    // 调用方的 submitDraft 返回 FileWriteResult
    props.onSubmit()
  }

  const handleRevert = () => {
    setLastError(null)
    props.onRevert()
  }

  return (
    <Show when={props.state.draft !== undefined || props.state.saving}>
      <div class="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-lg border border-border-base bg-background-base px-4 py-2.5 shadow-lg">
        <Show when={props.state.saving}>
          <span class="text-sm text-text-weak">保存中...</span>
        </Show>
        <Show when={!props.state.saving && props.state.draft !== undefined}>
          <span class="text-sm text-text-weak">
            草稿已保存 ✓
          </span>
        </Show>
        <Show when={lastError()}>
          {(err) => (
            <span class="text-sm text-text-error">{err()}</span>
          )}
        </Show>
        <Show when={!props.state.saving && props.state.draft !== undefined}>
          <Button
            variant="ghost"
            size="normal"
            onClick={handleRevert}
          >
            回退
          </Button>
          <Button
            variant="primary"
            size="normal"
            onClick={handleSubmit}
          >
            提交
          </Button>
        </Show>
      </div>
    </Show>
  )
}
