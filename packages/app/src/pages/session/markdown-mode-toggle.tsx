import type { MarkdownViewMode } from "@/context/file"
import { Button } from "@opencode-ai/ui/button"

interface MarkdownModeToggleProps {
  mode: MarkdownViewMode
  onModeChange: (mode: MarkdownViewMode) => void
}

export function MarkdownModeToggle(props: MarkdownModeToggleProps) {
  return (
    <div class="flex items-center gap-1 rounded-md border border-border-base p-0.5">
      <Button
        variant={props.mode === "source" ? "secondary" : "ghost"}
        size="normal"
        onClick={() => props.onModeChange("source")}
        class="text-xs"
      >
        源码
      </Button>
      <Button
        variant={props.mode === "preview" ? "secondary" : "ghost"}
        size="normal"
        onClick={() => props.onModeChange("preview")}
        class="text-xs"
      >
        预览
      </Button>
    </div>
  )
}
