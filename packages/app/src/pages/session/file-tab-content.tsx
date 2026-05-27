import { createEffect, createMemo, createSignal, Match, on, onCleanup, Switch } from "solid-js"
import { createStore } from "solid-js/store"
import { Dynamic } from "solid-js/web"
import { makeEventListener } from "@solid-primitives/event-listener"
import type { FileSearchHandle } from "@opencode-ai/ui/file"
import { useFileComponent } from "@opencode-ai/ui/context/file"
import { cloneSelectedLineRange, previewSelectedLines } from "@opencode-ai/ui/pierre/selection-bridge"
import { createLineCommentController } from "@opencode-ai/ui/line-comment-annotations"
import { sampledChecksum } from "@opencode-ai/core/util/encode"
import { DropdownMenu } from "@opencode-ai/ui/dropdown-menu"
import { IconButton } from "@opencode-ai/ui/icon-button"
import { Tabs } from "@opencode-ai/ui/tabs"
import { ScrollView } from "@opencode-ai/ui/scroll-view"
import { showToast } from "@opencode-ai/ui/toast"
import { selectionFromLines, useFile, type FileSelection, type SelectedLineRange, type FileState, type MarkdownViewMode, type FileWriteResult } from "@/context/file"
import { useComments } from "@/context/comments"
import { useLanguage } from "@/context/language"
import { usePrompt } from "@/context/prompt"
import { getSessionHandoff } from "@/pages/session/handoff"
import { useSessionLayout } from "@/pages/session/session-layout"
import { createSessionTabs } from "@/pages/session/helpers"
import { createScrollSync } from "@/pages/session/file-scroll-sync"
import { FileSaveBar } from "./file-save-bar"
import { MarkdownModeToggle } from "./markdown-mode-toggle"
import { Button } from "@opencode-ai/ui/button"

function FileCommentMenu(props: {
  moreLabel: string
  editLabel: string
  deleteLabel: string
  onEdit: VoidFunction
  onDelete: VoidFunction
}) {
  return (
    <div onMouseDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
      <DropdownMenu gutter={4} placement="bottom-end">
        <DropdownMenu.Trigger
          as={IconButton}
          icon="dot-grid"
          variant="ghost"
          size="small"
          class="size-6 rounded-md"
          aria-label={props.moreLabel}
        />
        <DropdownMenu.Portal>
          <DropdownMenu.Content>
            <DropdownMenu.Item onSelect={props.onEdit}>
              <DropdownMenu.ItemLabel>{props.editLabel}</DropdownMenu.ItemLabel>
            </DropdownMenu.Item>
            <DropdownMenu.Item onSelect={props.onDelete}>
              <DropdownMenu.ItemLabel>{props.deleteLabel}</DropdownMenu.ItemLabel>
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu>
    </div>
  )
}

export function FileTabContent(props: { tab: string }) {
  const file = useFile()
  const comments = useComments()
  const language = useLanguage()
  const prompt = usePrompt()
  const fileComponent = useFileComponent()
  const { sessionKey, tabs, view } = useSessionLayout()
  const activeFileTab = createSessionTabs({
    tabs,
    pathFromTab: file.pathFromTab,
    normalizeTab: (tab) => (tab.startsWith("file://") ? file.tab(tab) : tab),
  }).activeFileTab

  let find: FileSearchHandle | null = null

  const search = {
    register: (handle: FileSearchHandle | null) => {
      find = handle
    },
  }

  const path = createMemo(() => file.pathFromTab(props.tab))
  const state = createMemo(() => {
    const p = path()
    if (!p) return
    return file.get(p)
  })
  const isMarkdown = createMemo(() => {
    const p = path();
    if (!p) return false;
    return /\.(md|mdx|markdown)$/i.test(p);
  });

const contents = createMemo(() => {
  const s = state();
  if (!s) return "";
  // Prefer draft when available, otherwise use file content
  return s.draft ?? s.content?.content ?? "";
});
  const cacheKey = createMemo(() => sampledChecksum(contents()))
  const selectedLines = createMemo<SelectedLineRange | null>(() => {
    const p = path()
    if (!p) return null
    if (file.ready()) return (file.selectedLines(p) as SelectedLineRange | undefined) ?? null
    return (getSessionHandoff(sessionKey())?.files[p] as SelectedLineRange | undefined) ?? null
  })
  const scrollSync = createScrollSync({
    tab: () => props.tab,
    view,
  })

  const selectionPreview = (source: string, selection: FileSelection) => {
    return previewSelectedLines(source, {
      start: selection.startLine,
      end: selection.endLine,
    })
  }

  const buildPreview = (filePath: string, selection: FileSelection) => {
    const source = filePath === path() ? contents() : file.get(filePath)?.content?.content
    if (!source) return undefined
    return selectionPreview(source, selection)
  }

  const addCommentToContext = (input: {
    file: string
    selection: SelectedLineRange
    comment: string
    preview?: string
    origin?: "review" | "file"
  }) => {
    const selection = selectionFromLines(input.selection)
    const preview = input.preview ?? buildPreview(input.file, selection)

    const saved = comments.add({
      file: input.file,
      selection: input.selection,
      comment: input.comment,
    })
    prompt.context.add({
      type: "file",
      path: input.file,
      selection,
      comment: input.comment,
      commentID: saved.id,
      commentOrigin: input.origin,
      preview,
    })
  }

  const updateCommentInContext = (input: {
    id: string
    file: string
    selection: SelectedLineRange
    comment: string
  }) => {
    comments.update(input.file, input.id, input.comment)
    const preview = input.file === path() ? buildPreview(input.file, selectionFromLines(input.selection)) : undefined
    prompt.context.updateComment(input.file, input.id, {
      comment: input.comment,
      ...(preview ? { preview } : {}),
    })
  }

  const removeCommentFromContext = (input: { id: string; file: string }) => {
    comments.remove(input.file, input.id)
    prompt.context.removeComment(input.file, input.id)
  }

  const fileComments = createMemo(() => {
    const p = path()
    if (!p) return []
    return comments.list(p)
  })

  const commentedLines = createMemo(() => fileComments().map((comment) => comment.selection))

  const [note, setNote] = createStore({
    openedComment: null as string | null,
    commenting: null as SelectedLineRange | null,
    selected: null as SelectedLineRange | null,
  })

  const syncSelected = (range: SelectedLineRange | null) => {
    const p = path()
    if (!p) return
    file.setSelectedLines(p, range ? cloneSelectedLineRange(range) : null)
  }

  const activeSelection = () => note.selected ?? selectedLines()

  const commentsUi = createLineCommentController({
    comments: fileComments,
    label: language.t("ui.lineComment.submit"),
    draftKey: () => path() ?? props.tab,
    mention: {
      items: file.searchFilesAndDirectories,
    },
    state: {
      opened: () => note.openedComment,
      setOpened: (id) => setNote("openedComment", id),
      selected: () => note.selected,
      setSelected: (range) => setNote("selected", range),
      commenting: () => note.commenting,
      setCommenting: (range) => setNote("commenting", range),
      syncSelected,
      hoverSelected: syncSelected,
    },
    getHoverSelectedRange: activeSelection,
    cancelDraftOnCommentToggle: true,
    clearSelectionOnSelectionEndNull: true,
    onSubmit: ({ comment, selection }) => {
      const p = path()
      if (!p) return
      addCommentToContext({ file: p, selection, comment, origin: "file" })
    },
    onUpdate: ({ id, comment, selection }) => {
      const p = path()
      if (!p) return
      updateCommentInContext({ id, file: p, selection, comment })
    },
    onDelete: (comment) => {
      const p = path()
      if (!p) return
      removeCommentFromContext({ id: comment.id, file: p })
    },
    editSubmitLabel: language.t("common.save"),
    renderCommentActions: (_, controls) => (
      <FileCommentMenu
        moreLabel={language.t("common.moreOptions")}
        editLabel={language.t("common.edit")}
        deleteLabel={language.t("common.delete")}
        onEdit={controls.edit}
        onDelete={controls.remove}
      />
    ),
  })

  createEffect(() => {
    if (typeof window === "undefined") return

        const onKeyDown = (event: KeyboardEvent) => {
      if (activeFileTab() !== props.tab) return
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      if (event.key.toLowerCase() === "s") {
        // Ctrl+S 提交草稿
        event.preventDefault()
        event.stopPropagation()
        void file.submitDraft(path() ?? "").then((result) => {
          if (!result.ok) {
            showToast({
              variant: "error",
              title: "保存失败",
              description: result.error,
            })
          }
        })
        return
      }
      if (event.key.toLowerCase() !== "f") return

      event.preventDefault()
      event.stopPropagation()
      find?.focus()
    }

    makeEventListener(window, "keydown", onKeyDown, { capture: true })
  })

  createEffect(
    on(
      path,
      () => {
        commentsUi.note.reset()
      },
      { defer: true },
    ),
  )

  createEffect(() => {
    const focus = comments.focus()
    const p = path()
    if (!focus || !p) return
    if (focus.file !== p) return
    if (activeFileTab() !== props.tab) return

    const target = fileComments().find((comment) => comment.id === focus.id)
    if (!target) return

    commentsUi.note.openComment(target.id, target.selection, { cancelDraft: true })
    requestAnimationFrame(() => comments.clearFocus())
  })

  let prev = {
    loaded: false,
    ready: false,
    active: false,
  }

  createEffect(() => {
    const loaded = !!state()?.loaded
    const ready = file.ready()
    const active = activeFileTab() === props.tab
    const restore = (loaded && !prev.loaded) || (ready && !prev.ready) || (active && loaded && !prev.active)
    prev = { loaded, ready, active }
    if (!restore) return
    scrollSync.queueRestore()
  })

  const renderFile = (source: string) => {
    // For markdown files, show preview by default, textarea for source mode
    if (isMarkdown()) {
      const viewMode = state()?.markdownViewMode ?? "preview";
      
      return (
        <div class="relative overflow-hidden pb-40">
          <div class="flex items-center justify-end space-x-2 p-2">
             <MarkdownModeToggle 
               mode={viewMode} 
               onModeChange={(mode) => {
                 file.setMarkdownViewMode(path() ?? "", mode);
               }}
             />
          </div>
          
          <div class="flex h-full flex-col">
            {viewMode === "source" ? (
           <textarea
             value={source}
             onInput={(e) => {
               file.setDraft(path() ?? "", e.currentTarget.value);
             }}
             class="flex-1 min-h-[200px] p-4 font-mono text-text-base bg-background-base border-none resize-none focus-visible:outline-none"
             spellcheck={false}
             autocomplete="off"
             autocorrect="off"
             autocapitalize="off"
             wrap="off"
             style={{ "tab-size": 4 }}
           />
            ) : (
              <div class="flex-1">
                <Dynamic
                  component={fileComponent}
                  mode="text"
                  file={{
                    name: path() ?? "",
                    contents: source,
                    cacheKey: cacheKey(),
                  }}
                  enableLineSelection
                  enableHoverUtility
                  selectedLines={activeSelection()}
                  commentedLines={commentedLines()}
                  onRendered={() => {
                    scrollSync.queueRestore()
                  }}
                  annotations={commentsUi.annotations()}
                  renderAnnotation={commentsUi.renderAnnotation}
                  renderHoverUtility={commentsUi.renderHoverUtility}
                  onLineSelected={(range: SelectedLineRange | null) => {
                    commentsUi.onLineSelected(range)
                  }}
                  onLineNumberSelectionEnd={commentsUi.onLineNumberSelectionEnd}
                  onLineSelectionEnd={(range: SelectedLineRange | null) => {
                    commentsUi.onLineSelectionEnd(range)
                  }}
                  search={search}
                  class="select-text"
                  media={{
                    mode: "auto",
                    path: path(),
                    current: state()?.content,
                    onLoad: scrollSync.queueRestore,
                    onError: (args: { kind: "image" | "audio" | "svg" }) => {
                      if (args.kind !== "svg") return
                      showToast({
                        variant: "error",
                        title: language.t("toast.file.loadFailed.title"),
                      })
                    },
                  }}
                />
              </div>
            )}
          </div>
          
           <FileSaveBar
             state={state() ?? { path: path() ?? "", name: "", loaded: true }}
             onSubmit={async () => {
               const result = await file.submitDraft(path() ?? "");
               if (!result.ok) {
                 showToast({
                   variant: "error",
                   title: "保存失败",
                   description: result.error,
                 });
               }
             }}
             onRevert={() => {
               file.revertDraft(path() ?? "");
             }}
           />
        </div>
      );
    }
    
    // For non-markdown files, show editable textarea
    return (
      <div class="relative overflow-hidden pb-40">
         <div class="flex h-full flex-col">
           <textarea
             value={source}
             onInput={(e) => {
               file.setDraft(path() ?? "", e.currentTarget.value);
             }}
               class="flex-1 min-h-[200px] p-4 font-mono text-text-base bg-background-base border-none resize-none focus-visible:outline-none"
               spellcheck={false}
               autocomplete="off"
               autocorrect="off"
               autocapitalize="off"
               wrap="off"
             style={{ "tab-size": 4 }}
            />
         </div>
         
             <FileSaveBar
               state={state() ?? { path: path() ?? "", name: "", loaded: true }}
               onSubmit={async () => {
                 const result = await file.submitDraft(path() ?? "");
                 if (!result.ok) {
                   showToast({
                     variant: "error",
                     title: "保存失败",
                     description: result.error,
                   });
                 }
               }}
               onRevert={() => {
                 file.revertDraft(path() ?? "");
               }}
             />
       </div>
     );
  };

  return (
    <Tabs.Content value={props.tab} class="mt-3 relative h-full">
      <ScrollView class="h-full" viewportRef={scrollSync.setViewport} onScroll={scrollSync.handleScroll as any}>
        <Switch>
          <Match when={state()?.loaded}>{renderFile(contents())}</Match>
          <Match when={state()?.loading}>
            <div class="px-6 py-4 text-text-weak">{language.t("common.loading")}...</div>
          </Match>
          <Match when={state()?.error}>{(err) => <div class="px-6 py-4 text-text-weak">{err()}</div>}</Match>
        </Switch>
      </ScrollView>
    </Tabs.Content>
  )
}
