import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import sqlite3InitModule from "@sqlite.org/sqlite-wasm"
import { dayOf, statesOf } from "../src/core/dates.ts"
import { readEvents, stamp, writeEvents, type AnyEvent } from "../src/core/events.ts"
import { currentIds, questionsOf, type ItemPage } from "../src/core/items.ts"
import { queueOf } from "../src/core/queue.ts"
import { Store } from "../src/core/store.ts"

const sqlite3 = await sqlite3InitModule()
const newStore = () => new Store(new sqlite3.oo1.DB(":memory:"))

let ids = 0
/** an answer on a day of January 2026, at noon */
const answer = (item: string, day: number, answer: string, more: object = {}): AnyEvent => ({
  id: `e${String(++ids).padStart(4, "0")}`,
  type: "answer",
  at: `2026-01-${String(day).padStart(2, "0")}T12:00:00.000+01:00`,
  device: "d",
  item,
  hash: "h",
  answer,
  revealed: !/hidden|not-now/.test(answer),
  hints: 0,
  ms: 1,
  ...more,
})
const jan = (day: number) => dayOf(`2026-01-${String(day).padStart(2, "0")}T12:00:00+01:00`)

test("the shared histories give the dates written beside them", () => {
  const { cases } = JSON.parse(
    readFileSync(new URL("histories.json", import.meta.url), "utf8"),
  ) as { cases: { name: string; events: AnyEvent[]; due: Record<string, string | null> }[] }
  assert.ok(cases.length > 10)
  for (const { name, events, due } of cases) {
    const found = [...statesOf(events)].map(([item, state]) => [
      item,
      state.due === undefined
        ? null
        : new Date(state.due * 86_400_000).toISOString().slice(0, 10) + (state.open ? " open" : ""),
    ])
    assert.deepEqual(Object.fromEntries(found), due, name)
  }
})

test("the clock is written with its offset", () => {
  const date = new Date("2026-12-23T15:04:11.123Z")
  assert.equal(stamp(date, 60), "2026-12-23T16:04:11.123+01:00")
  assert.equal(stamp(date, -210), "2026-12-23T11:34:11.123-03:30")
  assert.equal(stamp(date, 0), "2026-12-23T15:04:11.123+00:00")
})

test("a file is read back; other types are kept, broken lines reported, other files refused", () => {
  const events: AnyEvent[] = [
    answer("a", 1, "good", { extra: { deep: [1] } }),
    { id: "x", type: "later", at: "2026-01-01T00:00:00Z", device: "d", what: 1 },
  ]
  const text = writeEvents(events)
  assert.deepEqual(readEvents(text), { events, bad: [] })
  const cut = readEvents(text.slice(0, -9) + '\n[]\n{"id":"y","type":"undo","at":"now"}\n')
  assert.deepEqual(cut.events, events.slice(0, 1))
  assert.deepEqual(cut.bad, ["line 3: no JSON", "line 4: no object", "line 5: no `device`"])
  assert.throws(() => readEvents("a,b\n1,2"), /not a file of learning events/)
  assert.throws(() => readEvents('{"format":"mathstruct-events","version":2}'), /version 2/)
})

test("the store unites histories by id and keeps what was there", () => {
  const [one, two] = [newStore(), newStore()]
  const [a, b, c] = [answer("a", 1, "good"), answer("a", 3, "hard"), answer("b", 2, "easy")]
  assert.deepEqual(one.add([b, a]), { added: 2, known: 0, differing: [] })
  two.add([c, { ...b, ms: 5 }])
  const { device, ...rest } = a
  two.add([{ ...rest, device }])
  const result = one.import(two.export())
  assert.deepEqual(result, { added: 1, known: 1, differing: [b.id], bad: [] })
  assert.deepEqual(one.events(), [a, c, b])
  // and once more nothing changes
  assert.equal(one.import(one.export()).known, 3)
  assert.equal(one.count(), 3)
})

test("a batch with something that is no event adds nothing", () => {
  const store = newStore()
  assert.throws(() => store.add([answer("a", 1, "good"), { id: "z" } as AnyEvent]), /no `type`/)
  assert.equal(store.count(), 0)
})

test("the installation keeps its word", () => {
  const store = newStore()
  assert.match(store.device(), /^[0-9a-f]{8}$/)
  assert.equal(store.device(), store.device())
})

const ask = (events: AnyEvent[], names: string[], today: number, newPerDay = 2) =>
  queueOf(
    names.map((id) => ({ id, hash: "h" })),
    statesOf(events),
    { today: jan(today), newPerDay },
  ).map(({ id, why, changed }) => `${id} ${why}${changed ? " changed" : ""}`)

test("the queue: due, open, then new ones up to the day's number", () => {
  const events = [
    answer("late", 1, "again"),
    answer("stuck", 2, "unknown-hidden"),
    answer("known", 2, "easy"),
    answer("edited", 2, "again", { hash: "old" }),
  ]
  const names = ["n1", "n2", "n3", "edited", "known", "stuck", "late", "n1"]
  assert.deepEqual(ask(events, names, 5), [
    "late due",
    "edited due changed",
    "stuck open",
    "n1 new",
    "n2 new",
  ])
  assert.deepEqual(ask([...events, answer("n1", 5, "good")], names, 5).slice(3), ["n2 new"])
  assert.deepEqual(ask([...events, answer("n1", 5, "good")], names, 5, 0).slice(3), [])
})

test("what is put off goes last for the day and is not begun by it", () => {
  const events = [
    answer("late", 1, "again"),
    answer("late", 5, "not-now"),
    answer("n1", 5, "not-now"),
  ]
  assert.deepEqual(ask(events, ["n1", "n2", "late"], 5), ["n2 new", "late due", "n1 new"])
  assert.deepEqual(ask(events, ["n1", "n2", "late"], 6), ["late due", "n1 new", "n2 new"])
})

test("one gap of a card a day", () => {
  const names = ["c~1", "c~2", "c~3", "x"]
  assert.deepEqual(ask([], names, 5), ["c~1 new", "x new"])
  assert.deepEqual(ask([answer("c~1", 5, "good")], names, 5), ["x new"])
  assert.deepEqual(ask([answer("c~1", 5, "good")], names, 6), ["c~2 new", "x new"])
})

test("questions of a page; a moved page keeps its history", () => {
  const page = {
    page: "f/New",
    items: [
      { id: "a", hash: "1", gaps: 0 },
      { id: "b", hash: "2", gaps: 2 },
    ],
  } as ItemPage
  const questions = questionsOf("example.org/S", page)
  assert.deepEqual(
    questions.map(({ id }) => id),
    ["example.org/S/f/New#a", "example.org/S/f/New#b~1", "example.org/S/f/New#b~2"],
  )
  const current = currentIds([{ site: "example.org/S", moved: { Old: "f/New" } }])
  assert.equal(current("example.org/T/Old#a"), "example.org/T/Old#a")
  const events = [
    answer("example.org/S/Old#a", 1, "good"),
    answer("example.org/S/f/New#a", 5, "good"),
  ]
  assert.deepEqual([...statesOf(events, current).keys()], ["example.org/S/f/New#a"])
  assert.equal(statesOf(events, current).values().next().value!.graded, jan(5))
})
