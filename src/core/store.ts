/** The history in SQLite (Q-SPEC-003 §6.9). Rows are only added. */
import type { Database } from "@sqlite.org/sqlite-wasm"
import { fault, moment, readEvents, sameEvent, writeEvents, type AnyEvent } from "./events.ts"

const schema = `
  create table if not exists event (
    id text primary key, type text not null, at text not null,
    ms_utc integer not null,
    device text not null, item text, answer text,
    json text not null
  ) strict;
  create index if not exists event_item on event (item, ms_utc, id);
  create table if not exists setting (name text primary key, value text not null) strict;
`

export interface Added {
  added: number
  /** those that were there already */
  known: number
  /** ids of those that were there and are not the same; what was there stays (§6.5) */
  differing: string[]
}

export class Store {
  readonly #db: Database

  constructor(db: Database) {
    this.#db = db
    db.exec(schema)
  }

  /** all of them or, after an error, none */
  add(events: readonly AnyEvent[]): Added {
    const result: Added = { added: 0, known: 0, differing: [] }
    this.#db.transaction(() => {
      const insert = this.#db.prepare(
        "insert into event values (?, ?, ?, ?, ?, ?, ?, ?) on conflict (id) do nothing",
      )
      try {
        for (const event of events) {
          const why = fault(event)
          if (why) throw new Error(`not an event: ${why}`)
          const { id, type, at, device, item, answer } = event
          const text = (value: unknown) => (typeof value === "string" ? value : null)
          insert
            .bind([
              ...[id, type, at, moment(at), device],
              ...[text(item), text(answer), JSON.stringify(event)],
            ])
            .stepReset()
          if (this.#db.changes()) result.added++
          else {
            const there = this.#db.selectValue("select json from event where id = ?", [id])
            if (sameEvent(JSON.parse(String(there)), event)) result.known++
            else result.differing.push(id)
          }
        }
      } finally {
        insert.finalize()
      }
    })
    return result
  }

  /** the history in its order */
  events(): AnyEvent[] {
    return this.#db
      .selectValues("select json from event order by ms_utc, id")
      .map((json) => JSON.parse(String(json)))
  }

  count(): number {
    return Number(this.#db.selectValue("select count(*) from event"))
  }

  export(): string {
    return writeEvents(this.events())
  }

  import(text: string): Added & { bad: string[] } {
    const { events, bad } = readEvents(text)
    return { ...this.add(events), bad }
  }

  /** the random word that stands for this installation, made when it is first needed */
  device(): string {
    const name = "device"
    const there = this.#db.selectValue("select value from setting where name = ?", [name])
    if (there !== undefined) return String(there)
    const value = crypto.randomUUID().slice(0, 8)
    this.#db.exec("insert into setting values (?, ?)", { bind: [name, value] })
    return value
  }
}
