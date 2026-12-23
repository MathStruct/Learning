/**
 * SQLite on the device. It needs a worker: only there does a browser give the files that
 * `opfs-sahpool` keeps the database in, the one of SQLite's ways that needs no special headers.
 */
import sqlite3InitModule, { type SAHPoolUtil } from "@sqlite.org/sqlite-wasm"
import { statesOf } from "../core/dates.ts"
import { stamp, type AnyEvent } from "../core/events.ts"
import { Store } from "../core/store.ts"

export const directory = "learning-trial"

let pool: SAHPoolUtil
let store: Store

/** kept as long as the page is open: two of them cannot have the files at once */
const alone = () =>
  new Promise<boolean>((resolve) => {
    void navigator.locks.request(directory, { ifAvailable: true }, (lock) => {
      resolve(lock !== null)
      return lock && new Promise(() => {})
    })
  })

const timed = <T>(work: () => T): [T, number] => {
  const start = performance.now()
  const result = work()
  return [result, Math.round((performance.now() - start) * 10) / 10]
}

const trialEvent = (): AnyEvent => ({
  id: crypto.randomUUID(),
  type: "trial",
  at: stamp(new Date()),
  device: store.device(),
})

/** answers as a year of learning gives them */
function madeUp(count: number): AnyEvent[] {
  const answers = ["again", "hard", "good", "good", "good", "easy"]
  return Array.from({ length: count }, (_, i) => ({
    id: crypto.randomUUID(),
    type: "answer",
    at: stamp(new Date(Date.UTC(2025, 0, 1) + (i * 365 * 86_400_000) / count)),
    device: "trial",
    item: `example.org/a-site/Exercises/Some-Chapter-Exercises#solution-${i % 1000}`,
    hash: "0123456789abcdef",
    answer: answers[(i * 7) % 6],
    revealed: true,
    hints: 0,
    ms: 30_000,
  }))
}

const methods = {
  async open() {
    if (!(await alone())) throw new Error("This page is open in another tab. Close one of them.")
    const start = performance.now()
    const sqlite3 = await sqlite3InitModule()
    pool = await sqlite3.installOpfsSAHPoolVfs({
      name: directory,
      directory,
      // by default a failure deletes what is stored
      preserveOnInitFailure: true,
    })
    store = new Store(new pool.OpfsSAHPoolDb("/history.db"))
    return { version: sqlite3.version.libVersion, ms: Math.round(performance.now() - start) }
  },
  /** one more visit, and all there were */
  visit() {
    const [, ms] = timed(() => store.add([trialEvent()]))
    const visits = store.events().filter(({ type }) => type === "trial")
    return { count: visits.length, first: visits[0]!.at, ms }
  },
  /** in a database of its own, which is deleted again */
  measure(count: number) {
    const events = madeUp(count)
    const name = "/measure.db"
    pool.unlink(name)
    const db = new pool.OpfsSAHPoolDb(name)
    try {
      const other = new Store(db)
      const [, one] = timed(() => other.add(events.slice(0, 1)))
      const [, write] = timed(() => other.add(events))
      const [read, readMs] = timed(() => other.events())
      const [, dates] = timed(() => statesOf(read))
      const [text, exported] = timed(() => other.export())
      return { count: read.length, one, write, read: readMs, dates, exported, bytes: text.length }
    } finally {
      db.close()
      pool.unlink(name)
    }
  },
  export: () => store.export(),
  import: (text: string) => store.import(text),
  async delete() {
    await pool.removeVfs()
  },
}

export type Methods = typeof methods

self.onmessage = async ({ data: [id, name, args] }: MessageEvent) => {
  try {
    const method = methods[name as keyof Methods] as (...args: unknown[]) => unknown
    self.postMessage([id, await method(...args)])
  } catch (error) {
    self.postMessage([id, undefined, error instanceof Error ? error.message : String(error)])
  }
}
