import fs from "fs/promises"
import path from "path"
import { Context, Effect, Layer, Scope } from "effect"
import { Global } from "@opencode-ai/core/global"
import { Config } from "@/config/config"
import { Memory } from "@/memory"
import type { SessionID, MessageID } from "@/session/schema"
import type { ID as ProjectID } from "@opencode-ai/core/project"
import {
  metaDir,
  checkpointPath,
  memoryPath,
  notesPath,
  globalMemoryPath,
  migrateProjectMemory,
} from "./checkpoint/paths"
import { CHECKPOINT_TEMPLATE, MEMORY_TEMPLATE, NOTES_TEMPLATE } from "./checkpoint/templates"
import {
  runValidatorsForCkpt,
  loadPriorDiscoveredTitles,
  runTaskProgressValidators,
} from "./checkpoint/retry"
import { type Violation, type ValidationRule } from "./checkpoint/validator"
import { alignToNonToolResultUser } from "./checkpoint/align"

async function ensureCheckpointTemplate(file: string): Promise<void> {
  if (!(await Bun.file(file).exists())) {
    await fs.mkdir(path.dirname(file), { recursive: true })
    await Bun.write(file, CHECKPOINT_TEMPLATE)
  }
}

async function ensureMemoryTemplate(file: string): Promise<void> {
  if (!(await Bun.file(file).exists())) {
    await fs.mkdir(path.dirname(file), { recursive: true })
    await Bun.write(file, MEMORY_TEMPLATE)
  }
}

async function ensureNotesTemplate(file: string): Promise<void> {
  if (!(await Bun.file(file).exists())) {
    await fs.mkdir(path.dirname(file), { recursive: true })
    await Bun.write(file, NOTES_TEMPLATE)
  }
}

export interface TryStartCheckpointWriterInput {
  sessionID: SessionID
  projectID: ProjectID
  reason: "token-threshold" | "manual" | "session-end"
}

export type TryStartCheckpointWriterResult = "started" | "skipped"

export interface Interface {
  readonly tryStartCheckpointWriter: (
    input: TryStartCheckpointWriterInput,
  ) => Effect.Effect<TryStartCheckpointWriterResult>

  readonly hasCheckpoint: (sessionID: SessionID) => Effect.Effect<boolean>

  readonly loadLatest: (sessionID: SessionID) => Effect.Effect<string | undefined>

  readonly write: (input: { sessionID: SessionID; content: string }) => Effect.Effect<Violation[]>

  readonly validate: (input: {
    sessionID: SessionID
    projectID: ProjectID
  }) => Effect.Effect<Violation[]>

  readonly renderRebuildContext: (sessionID: SessionID, projectID: ProjectID) => Effect.Effect<string>

  readonly isWriterRunning: (sessionID: SessionID) => Effect.Effect<boolean>

  readonly lastBoundary: (sessionID: SessionID) => Effect.Effect<MessageID | undefined>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/SessionCheckpoint") {}

interface WriterState {
  scope: Scope.Scope
  startedAt: number
}

export const layer: Layer.Layer<Service, never, Config.Service | Memory.Service> = Layer.effect(
  Service,
  Effect.gen(function* () {
    const memory = yield* Memory.Service
    const config = yield* Config.Service
    const scope = yield* Scope.Scope

    const writers = new Map<SessionID, WriterState>()

    const tryStartCheckpointWriter = Effect.fn("SessionCheckpoint.tryStartCheckpointWriter")(function* (
      input: TryStartCheckpointWriterInput,
    ) {
      if (writers.has(input.sessionID)) {
        return "skipped" as const
      }

      const sessMemDir = metaDir(input.sessionID)
      const projectMemDir = path.join(Global.Path.data, "memory", "projects", input.projectID)
      const ckptFile = checkpointPath(input.sessionID)
      const memFile = memoryPath(input.projectID)
      const notesFile = notesPath(input.sessionID)

      yield* Effect.promise(() => fs.mkdir(sessMemDir, { recursive: true }))
      yield* Effect.promise(() => fs.mkdir(projectMemDir, { recursive: true }))
      yield* Effect.promise(() => migrateProjectMemory(input.projectID))
      yield* Effect.promise(() =>
        Promise.all([ensureCheckpointTemplate(ckptFile), ensureMemoryTemplate(memFile), ensureNotesTemplate(notesFile)]),
      )

      writers.set(input.sessionID, { scope, startedAt: Date.now() })

      return "started" as const
    })

    const hasCheckpoint = Effect.fn("SessionCheckpoint.hasCheckpoint")(function* (sessionID: SessionID) {
      return yield* Effect.promise(() => Bun.file(checkpointPath(sessionID)).exists())
    })

    const loadLatest = Effect.fn("SessionCheckpoint.loadLatest")(function* (sessionID: SessionID) {
      const content = yield* Effect.promise(() => Bun.file(checkpointPath(sessionID)).text().catch(() => ""))
      return content || undefined
    })

    const write = Effect.fn("SessionCheckpoint.write")(function* (input: {
      sessionID: SessionID
      content: string
    }) {
      const file = checkpointPath(input.sessionID)
      yield* Effect.promise(() => fs.mkdir(path.dirname(file), { recursive: true }))
      yield* Effect.promise(() => Bun.write(file, input.content))

      const priorTitles = yield* Effect.promise(() => loadPriorDiscoveredTitles(input.sessionID))
      const projectID = input.sessionID as unknown as ProjectID
      const violations = yield* Effect.promise(() =>
        runValidatorsForCkpt(input.sessionID, {
          priorTitles,
          expectedRevisions: [],
          projectID,
        }),
      )
      return violations
    })

    const validate = Effect.fn("SessionCheckpoint.validate")(function* (input: {
      sessionID: SessionID
      projectID: ProjectID
    }) {
      const priorTitles = yield* Effect.promise(() => loadPriorDiscoveredTitles(input.sessionID))
      const violations = yield* Effect.promise(() =>
        runValidatorsForCkpt(input.sessionID, {
          priorTitles,
          expectedRevisions: [],
          projectID: input.projectID,
        }),
      )
      const taskViolations = yield* Effect.promise(() => runTaskProgressValidators(input.sessionID))
      return [...violations, ...taskViolations]
    })

    const renderRebuildContext = Effect.fn("SessionCheckpoint.renderRebuildContext")(function* (
      sessionID: SessionID,
      projectID: ProjectID,
    ) {
      const cfg = yield* config.get()
      const memoryRoot = yield* memory.root()
      const caps = cfg.checkpoint?.push_caps ?? {}

      const checkpointText =
        (yield* Effect.promise(() => Bun.file(checkpointPath(sessionID)).text().catch(() => ""))) || ""

      yield* Effect.promise(() => migrateProjectMemory(projectID))
      const memoryText =
        (yield* Effect.promise(() => Bun.file(memoryPath(projectID)).text().catch(() => ""))) || ""

      const notesText =
        (yield* Effect.promise(() => Bun.file(notesPath(sessionID)).text().catch(() => ""))) || ""

      const globalText =
        (yield* Effect.promise(() => Bun.file(globalMemoryPath()).text().catch(() => ""))) || ""

      const sections: string[] = []
      if (checkpointText.trim() || memoryText.trim() || notesText.trim() || globalText.trim()) {
        sections.push(
          "The following blocks are auto-loaded from your session memory. They are already in your context — do not Read them as whole files. Use Grep for specific facts instead.",
        )
        sections.push("")
        if (checkpointText.trim()) {
          sections.push("## Session checkpoint")
          sections.push(checkpointText.trim())
          sections.push("")
        }
        if (memoryText.trim()) {
          sections.push("## Project memory")
          sections.push(memoryText.trim())
          sections.push("")
        }
        if (globalText.trim()) {
          sections.push("## Global memory")
          sections.push(globalText.trim())
          sections.push("")
        }
        if (notesText.trim()) {
          sections.push("## Session notes")
          sections.push(notesText.trim())
          sections.push("")
        }
        sections.push(
          "This session is being continued from a previous conversation that hit a checkpoint. The session checkpoint and project memory above cover the earlier portion of the conversation.",
        )
        sections.push("")
        sections.push(
          "Resume directly. Do not acknowledge this memory dump, do not recap, do not preface with \"I'll continue\" or similar.",
        )
      }

      const capTotal =
        (caps.checkpoint ?? 11_000) + (caps.memory ?? 10_000) + (caps.notes ?? 6000) + (caps.global ?? 6000)
      const text = sections.join("\n")
      if (text.length > capTotal) {
        return text.slice(0, capTotal) + "\n... (truncated for context budget)"
      }
      return text
    })

    const isWriterRunning = Effect.fn("SessionCheckpoint.isWriterRunning")(function* (sessionID: SessionID) {
      return writers.has(sessionID)
    })

    const lastBoundary = Effect.fn("SessionCheckpoint.lastBoundary")(function* (_sessionID: SessionID) {
      return undefined
    })

    return Service.of({
      tryStartCheckpointWriter,
      hasCheckpoint,
      loadLatest,
      write,
      validate,
      renderRebuildContext,
      isWriterRunning,
      lastBoundary,
    })
  }),
)

export const defaultLayer = Layer.suspend(() => layer.pipe(Layer.provide(Memory.defaultLayer)))

export type { Violation, ValidationRule }

export * as SessionCheckpoint from "./checkpoint"
