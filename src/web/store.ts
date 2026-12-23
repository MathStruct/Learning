/** The history in the browser's IndexedDB. Events are only added (Q-SPEC-003 §6). */
import {
  fault,
  inOrder,
  readEvents,
  sameEvent,
  writeEvents,
  type AnyEvent,
} from "../core/events.ts"

export interface Added {
  added: number
  /** those that were there already */
  known: number
  /** ids of those that were there and are not the same; what was there stays (§6.5) */
  differing: string[]
}

const result = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

/** what is done in a transaction, once it is on the disk; if it fails, nothing of it is kept */
async function inOne<T>(transaction: IDBTransaction, work: () => Promise<T>): Promise<T> {
  const done = finished(transaction)
  const guarded = async () => {
    try {
      return await work()
    } catch (error) {
      try {
        transaction.abort()
      } catch {
        // it has ended by itself
      }
      throw error
    }
  }
  const [value] = await Promise.all([guarded(), done])
  return value
}

const finished = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error("Nothing was stored."))
  })

/** whether there is a database of that name; makes none */
export function storeExists(name: string): Promise<boolean> {
  return new Promise((resolve) => {
    const request = indexedDB.open(name)
    let fresh = false
    request.onupgradeneeded = () => {
      fresh = true
      request.transaction!.abort()
    }
    request.onsuccess = () => {
      request.result.close()
      resolve(true)
    }
    request.onerror = () => resolve(!fresh)
  })
}

export class Store {
  readonly #db: IDBDatabase

  private constructor(db: IDBDatabase) {
    this.#db = db
    // another tab deletes the data
    db.onversionchange = () => db.close()
  }

  static async open(name: string): Promise<Store> {
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore("event", { keyPath: "id" })
      request.result.createObjectStore("setting")
    }
    return new Store(await result(request))
  }

  /** all of them or, after an error, none; they are on the disk when it returns */
  async add(events: readonly AnyEvent[]): Promise<Added> {
    for (const event of events) {
      const why = fault(event)
      if (why) throw new Error(`not an event: ${why}`)
    }
    const transaction = this.#db.transaction("event", "readwrite", { durability: "strict" })
    const store = transaction.objectStore("event")
    const counted: Added = { added: 0, known: 0, differing: [] }
    await inOne(transaction, async () => {
      const ids = new Set(await result(store.getAllKeys()))
      for (const event of events) {
        if (!ids.has(event.id)) {
          ids.add(event.id)
          store.add(event)
          counted.added++
        } else if (sameEvent(await result(store.get(event.id)), event)) counted.known++
        else counted.differing.push(event.id)
      }
    })
    return counted
  }

  /** the history in its order */
  async events(): Promise<AnyEvent[]> {
    const all = this.#db.transaction("event").objectStore("event").getAll()
    return ((await result(all)) as AnyEvent[]).sort(inOrder)
  }

  async export(): Promise<string> {
    return writeEvents(await this.events())
  }

  async import(text: string): Promise<Added & { bad: string[] }> {
    const { events, bad } = readEvents(text)
    return { ...(await this.add(events)), bad }
  }

  /** the random word that stands for this installation, made when it is first needed */
  async device(): Promise<string> {
    const transaction = this.#db.transaction("setting", "readwrite")
    const settings = transaction.objectStore("setting")
    return inOne(transaction, async () => {
      const there = await result(settings.get("device"))
      if (typeof there === "string") return there
      const word = crypto.randomUUID().slice(0, 8)
      settings.add(word, "device")
      return word
    })
  }

  close(): void {
    this.#db.close()
  }

  /** the history and all else of it */
  static async delete(name: string): Promise<void> {
    await result(indexedDB.deleteDatabase(name))
  }
}
