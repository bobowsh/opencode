import { describe, expect, test, afterEach } from "bun:test"
import { Effect } from "effect"
import {
  set as setContext,
  get as getContext,
  remove as removeContext,
  _reset,
  type CheckpointContext,
} from "../src/session/checkpoint/context"
import { SessionID } from "../src/session/schema"

function tmpSessionID(): SessionID {
  return "s_" + Math.random().toString(36).slice(2, 10) as SessionID
}

afterEach(() => {
  _reset()
})

describe("CheckpointContext", () => {
  test("set + get round-trip", () => {
    const sid = tmpSessionID()
    const aid = "act_1"
    const ctx: CheckpointContext = {
      priorTitles: new Set(["Foo", "Bar"]),
      expectedRevisions: [{ id: "r1", expectedText: "hello" }],
    }
    setContext(sid, aid, ctx)

    const got = getContext(sid, aid)
    expect(got).toBeDefined()
    expect(got!.priorTitles).toEqual(new Set(["Foo", "Bar"]))
    expect(got!.expectedRevisions).toEqual([{ id: "r1", expectedText: "hello" }])
  })

  test("get returns structuredClone, mutation invisible to next get", () => {
    const sid = tmpSessionID()
    const aid = "act_clone"
    setContext(sid, aid, {
      priorTitles: new Set(["Foo"]),
      expectedRevisions: [{ id: "r1", expectedText: "original" }],
    })

    const first = getContext(sid, aid)!
    first.priorTitles.add("Bar")
    first.expectedRevisions.push({ id: "r2", expectedText: "added" })

    const second = getContext(sid, aid)!
    expect(second.priorTitles).toEqual(new Set(["Foo"]))
    expect(second.expectedRevisions).toEqual([{ id: "r1", expectedText: "original" }])
  })

  test("remove deletes entry", () => {
    const sid = tmpSessionID()
    const aid = "act_remove"
    setContext(sid, aid, {
      priorTitles: new Set(["Foo"]),
      expectedRevisions: [],
    })
    expect(getContext(sid, aid)).toBeDefined()

    removeContext(sid, aid)
    expect(getContext(sid, aid)).toBeUndefined()
  })

  test("get on missing entry returns undefined", () => {
    expect(getContext(tmpSessionID(), "act_never_set")).toBeUndefined()
  })

  test("composite key isolation across sessions and actors", () => {
    const sidA = tmpSessionID()
    const sidB = tmpSessionID()
    setContext(sidA, "act_X", {
      priorTitles: new Set(["FromA"]),
      expectedRevisions: [],
    })
    setContext(sidB, "act_X", {
      priorTitles: new Set(["FromB"]),
      expectedRevisions: [],
    })

    expect(getContext(sidA, "act_X")!.priorTitles).toEqual(new Set(["FromA"]))
    expect(getContext(sidB, "act_X")!.priorTitles).toEqual(new Set(["FromB"]))
    expect(getContext(sidA, "act_Y")).toBeUndefined()
  })

  test("_reset clears all entries", () => {
    const sid = tmpSessionID()
    setContext(sid, "act_a", { priorTitles: new Set(), expectedRevisions: [] })
    setContext(sid, "act_b", { priorTitles: new Set(), expectedRevisions: [] })
    expect(getContext(sid, "act_a")).toBeDefined()
    expect(getContext(sid, "act_b")).toBeDefined()

    _reset()

    expect(getContext(sid, "act_a")).toBeUndefined()
    expect(getContext(sid, "act_b")).toBeUndefined()
  })

  test("Effect.ensuring cleanup runs even if surrounding Effect fails", async () => {
    const sid = tmpSessionID()
    const aid = "act_failure_path"
    setContext(sid, aid, {
      priorTitles: new Set(["Foo"]),
      expectedRevisions: [],
    })
    expect(getContext(sid, aid)).toBeDefined()

    await Effect.runPromise(
      Effect.gen(function* () {
        yield* Effect.fail(new Error("simulated settle failure"))
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => removeContext(sid, aid)),
        ),
        Effect.catch(() => Effect.succeed("recovered")),
      ),
    )

    expect(getContext(sid, aid)).toBeUndefined()
  })

  test("Effect.ensuring cleanup runs on interrupt", async () => {
    const sid = tmpSessionID()
    const aid = "act_interrupt_path"
    setContext(sid, aid, {
      priorTitles: new Set(),
      expectedRevisions: [],
    })

    await Effect.runPromise(
      Effect.gen(function* () {
        yield* Effect.interrupt
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => removeContext(sid, aid)),
        ),
        Effect.catch(() => Effect.succeed("recovered")),
        Effect.catchCause(() => Effect.succeed("recovered")),
      ),
    )

    expect(getContext(sid, aid)).toBeUndefined()
  })
})
