import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { dayOf, dueAfter, statesOf } from "../src/core/dates.ts"
import { readEvents, stamp, writeEvents, type AnyEvent } from "../src/core/events.ts"
import { cardsOf, currentIds, type Card, type ItemPage } from "../src/core/items.ts"
import { cardsFor, collectionsOf, pagesOf, siteOf, type Site } from "../src/core/collections.ts"
import { inOrderOfWay, missingFor, requiredBy, wayTo } from "../src/core/paths.ts"
import { openOf, queueOf } from "../src/core/queue.ts"

const flash = { kind: "flashcard", ask: "recall" } as const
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
      { ...flash, id: "a", hash: "1", gaps: 0 },
      { ...flash, id: "b", hash: "2", gaps: 2 },
      { id: "p", kind: "program", ask: "play", hash: "3", gaps: 0, program: { module: "m" } },
      // no module, and kinds to come
      { id: "q", kind: "program", ask: "play", hash: "4", gaps: 0 },
      { ...flash, id: "r", ask: "sing", hash: "5", gaps: 0 },
    ],
  } as unknown as ItemPage
  const questions = cardsOf("example.org/S", page)
  assert.deepEqual(
    questions.map(({ id }) => id),
    [
      "example.org/S/f/New#a",
      "example.org/S/f/New#b~1",
      "example.org/S/f/New#b~2",
      "example.org/S/f/New#p",
    ],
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

test("the days after each grade are those the history then gives", () => {
  const events = [answer("a", 1, "good")]
  const at = "2026-01-03T12:00:00.000+01:00"
  const due = dueAfter(events, "a", at, ["again", "good"])
  for (const given of ["again", "good"] as const)
    assert.equal(due[given], statesOf([...events, answer("a", 3, given)]).get("a")!.due)
  assert.ok(due.again < due.good)
})

const list = (site: string, pages: string[], moved = {}): Site => ({
  list: {
    ...{ format: 1, site, title: site, styles: {}, moved },
    pages: pages.map((page) => ({
      page,
      title: page,
      hash: "1",
      bytes: 1,
      items: [{ id: "a", title: "a", kind: "flashcard" }],
    })),
  },
  decks: [],
})

test("collections: decks first, pages by number; a deck names items and other sites' pages", () => {
  const one = list("example.org", ["C 10", "C 2"], { Old: "C 2" })
  const two = list("example.org/S", ["P"])
  one.decks = [
    {
      id: "example.org/decks/d",
      title: "D",
      items: ["example.org/C 10#b", "example.org/S/P", "example.org/Old#a", "example.net/X#y"],
    },
  ]
  const sites = [one, two]
  assert.deepEqual(
    collectionsOf(one).map(({ id }) => id),
    ["example.org/decks/d", "example.org/C 2", "example.org/C 10"],
  )
  assert.deepEqual(pagesOf("example.org/decks/d", sites), [
    "example.org/C 10",
    "example.org/S/P",
    "example.org/C 2",
    "example.net/X",
  ])
  assert.deepEqual(pagesOf("example.org/Old", sites), ["example.org/C 2"])
  assert.equal(siteOf("example.org/S/P", sites), two)
  assert.equal(siteOf("example.org/Some", sites), one)
  assert.equal(siteOf("example.net/X", sites), undefined)

  const page = (name: string, ...ids: string[]) =>
    ({
      page: name,
      title: name,
      items: ids.map((id) => ({ ...flash, id, hash: "h", gaps: 0 })),
    }) as ItemPage
  const pages = new Map([
    ["example.org/C 10", page("C 10", "a", "b")],
    ["example.org/C 2", page("C 2", "a", "b")],
    ["example.org/S/P", page("P", "x", "y")],
  ])
  const ids = (chosen: string[]) => cardsFor(chosen, sites, pages).map(({ id }) => id)
  assert.deepEqual(ids(["example.org/decks/d"]), [
    "example.org/C 10#b",
    "example.org/S/P#x",
    "example.org/S/P#y",
    "example.org/C 2#a",
  ])
  // each once, where it is first
  assert.deepEqual(ids(["example.org/C 2", "example.org/decks/d"]).slice(0, 3), [
    "example.org/C 2#a",
    "example.org/C 2#b",
    "example.org/C 10#b",
  ])
})

test("the open ones, longest open first; solving one takes it off the list", () => {
  const events = [
    answer("b", 2, "unknown-hidden"),
    answer("b", 3, "unknown-hidden"),
    answer("a", 1, "unknown-hidden"),
    answer("a", 2, "good"),
    answer("a", 4, "unknown-hidden"),
    answer("c", 1, "unknown-hidden"),
    answer("c", 2, "hard"),
  ]
  const states = statesOf(events)
  const names = ["a", "b", "c", "d"].map((id) => ({ id, hash: "new" }))
  assert.deepEqual(
    openOf(names, states).map(({ id, changed }) => [id, states.get(id)!.openSince, changed]),
    [
      ["b", jan(2), false],
      ["a", jan(4), true],
    ],
  )
})

test("the way to a goal: what it requires first, through pages without items, circles broken", () => {
  const site = list("example.org/S", ["Goal", "Step", "Base", "Apart"])
  const need = (...pages: string[]) => pages.map((page) => ({ page, title: `T ${page}` }))
  site.list.requires = {
    Goal: need("Text", "Base"),
    Text: need("Step"),
    Step: need("Base"),
    Base: need("Goal"),
  }
  const at = (page: string) => `example.org/S/${page}`
  const names = (found: { id: string }[]) =>
    found.map(({ id }) => id.slice("example.org/S/".length))
  assert.deepEqual(requiredBy(at("Goal"), [site])[0], { id: at("Text"), title: "T Text" })
  assert.deepEqual(names(wayTo([at("Goal")], [site])), ["Base", "Step", "Text"])
  assert.deepEqual(names(missingFor([at("Goal")], [site])), ["Base", "Step"])
  assert.deepEqual(wayTo([at("Apart"), "elsewhere.org/X"], [site]), [])

  const cards = ["Goal#1", "Apart#1", "Goal#2", "Base#1", "Step#1"].map((name) => ({
    id: at(name),
    page: { id: at(name.split("#")[0]!) },
  })) as Card[]
  const ordered = inOrderOfWay(cards, [site])
  assert.deepEqual(names(ordered), ["Base#1", "Step#1", "Goal#1", "Apart#1", "Goal#2"])
  delete site.list.requires
  assert.deepEqual(inOrderOfWay(cards, [site]), cards)
})
