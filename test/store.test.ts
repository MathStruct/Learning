/** The store, in a made-up IndexedDB; `browser.mjs` tries a real one. */
import "fake-indexeddb/auto"
import assert from "node:assert/strict"
import { test } from "node:test"
import type { AnyEvent } from "../src/core/events.ts"
import { Store, storeExists } from "../src/web/store.ts"

let stores = 0
const newStore = () => Store.open(`store ${++stores}`)

const answer = (id: string, day: number, more: object = {}): AnyEvent => ({
  id,
  type: "answer",
  at: `2026-01-0${day}T12:00:00.000+01:00`,
  device: "d",
  item: "a",
  hash: "h",
  answer: "good",
  revealed: true,
  hints: 0,
  ms: 1,
  ...more,
})

test("the store unites histories by id and keeps what was there", async () => {
  const [one, two] = [await newStore(), await newStore()]
  const [a, b, c] = [answer("z", 1), answer("y", 3), answer("x", 2, { later: { deep: [1] } })]
  assert.deepEqual(await one.add([b, a]), { added: 2, known: 0, differing: [] })
  const { device, ...rest } = a
  await two.add([c, { ...b, ms: 5 }, { ...rest, device }])
  assert.deepEqual(await one.import(await two.export()), {
    added: 1,
    known: 1,
    differing: ["y"],
    bad: [],
  })
  assert.deepEqual(await one.events(), [a, c, b])
  // and once more nothing changes
  assert.equal((await one.import(await one.export())).known, 3)
  // twice in one file
  assert.deepEqual(await one.add([answer("w", 4), answer("w", 4), answer("w", 5)]), {
    added: 1,
    known: 1,
    differing: ["w"],
  })
})

test("a batch with something that is no event adds nothing", async () => {
  const store = await newStore()
  await assert.rejects(store.add([answer("a", 1), { id: "z" } as AnyEvent]), /no `type`/)
  // one that fails only when it is written
  await assert.rejects(store.add([answer("a", 1), answer("b", 1, { f: () => {} })]))
  assert.deepEqual(await store.events(), [])
})

test("the installation keeps its word", async () => {
  const store = await newStore()
  const words = await Promise.all([store.device(), store.device()])
  assert.match(words[0], /^[0-9a-f]{8}$/)
  assert.equal(words[0], words[1])
})

test("looking makes no database; deleting leaves none, though another tab has it open", async () => {
  assert.equal(await storeExists("s"), false)
  assert.equal(await storeExists("s"), false)
  await (await Store.open("s")).add([answer("a", 1)])
  assert.equal(await storeExists("s"), true)
  await Store.delete("s")
  assert.equal(await storeExists("s"), false)
})

test("a trial's database of version 1 is taken over; content and settings are kept", async () => {
  await new Promise<void>((resolve) => {
    const request = indexedDB.open("old", 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore("event", { keyPath: "id" }).add(answer("a", 1))
      request.result.createObjectStore("setting").add("word", "device")
    }
    request.onsuccess = () => (request.result.close(), resolve())
  })
  const store = await Store.open("old")
  assert.equal((await store.events()).length, 1)
  assert.equal(await store.device(), "word")
  await store.set("chosen", ["x"])
  assert.deepEqual(await store.setting("chosen"), ["x"])
  const page = { hash: "1", file: { page: "P" } as never }
  await store.keep({ sites: new Map(), pages: new Map([["s/P", page]]) })
  await store.keep({ sites: new Map(), pages: new Map([["s/Q", page]]) })
  assert.deepEqual([...(await store.content()).pages.keys()], ["s/Q"])
})
