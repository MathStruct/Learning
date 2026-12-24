/** The app's data: what was chosen, the history, and what follows from them. */
import { cardsFor, type Site } from "../core/collections.ts"
import { dayOf, statesOf, type Day, type ItemState } from "../core/dates.ts"
import { readEvents, stamp, type Answer, type AnswerEvent, type AnyEvent } from "../core/events.ts"
import { currentIds, type Card } from "../core/items.ts"
import { inOrderOfWay, missingFor, requiredBy, type Requirement } from "../core/paths.ts"
import { openOf, queueOf, type Reason } from "../core/queue.ts"
import { getContent, getSite, keepFiles, stylesOf } from "./library.ts"
import { Store, storeExists, type Content } from "./store.ts"

const name = "learning"
const defaultNew = 5

export type Asked = Card & Reason

export class App {
  /** none before the learner has chosen something (Q-ADR-0012 §5) */
  store?: Store
  chosen: string[] = []
  newPerDay = defaultNew
  /** new cards the learner asked for beyond that number */
  extra = { day: 0, count: 0 }
  /** how many events there were at the last export */
  exported = 0
  content: Content = { sites: new Map(), pages: new Map() }
  events: AnyEvent[] = []

  cards: Card[] = []
  states = new Map<string, ItemState>()

  static async start(): Promise<App> {
    const app = new App()
    if (await storeExists(name)) await app.#load()
    return app
  }

  get sites(): Site[] {
    return [...this.content.sites.values()]
  }

  /** what the ids of the history are today */
  get current(): (id: string) => string {
    return currentIds(this.sites.map(({ list }) => list))
  }

  async #load() {
    this.store ??= await Store.open(name)
    const { store } = this
    this.chosen = (await store.setting<string[]>("chosen")) ?? []
    this.newPerDay = (await store.setting<number>("newPerDay")) ?? defaultNew
    this.extra = (await store.setting<App["extra"]>("extra")) ?? this.extra
    this.exported = (await store.setting<number>("exported")) ?? 0
    this.content = await store.content()
    this.events = await store.events()
    this.#compute()
  }

  /** another tab may have been used since */
  async reload() {
    if (this.store) await this.#load()
  }

  #compute() {
    const pages = new Map([...this.content.pages].map(([id, { file }]) => [id, file]))
    this.cards = inOrderOfWay(cardsFor(this.chosen, this.sites, pages), this.sites)
    this.states = statesOf(this.events, this.current)
    for (const href of stylesOf(this.content)) {
      if (document.querySelector(`link[href="${CSS.escape(href)}"]`)) continue
      const link = document.createElement("link")
      // "anonymous": the cached copy may be used
      document.head.append(
        Object.assign(link, { rel: "stylesheet", crossOrigin: "anonymous", href }),
      )
    }
  }

  /** the cards of one collection */
  cardsOf(collection: string): Card[] {
    const pages = new Map([...this.content.pages].map(([id, { file }]) => [id, file]))
    return cardsFor([collection], this.sites, pages)
  }

  /** what a page requires, and how many of the chosen cards there are begun */
  requiredBy(page: string): (Requirement & { cards: number; begun: number })[] {
    return requiredBy(page, this.sites).map((requirement) => {
      const cards = this.cards.filter((card) => card.page.id === requirement.id)
      const begun = cards.filter(({ id }) => this.states.get(id)?.begun !== undefined)
      return { ...requirement, cards: cards.length, begun: begun.length }
    })
  }

  /** what a collection builds on that has cards, none of them chosen */
  missingFor(collection: string): Requirement[] {
    const have = new Set(this.cards.map(({ page }) => page.id))
    const pages = [...new Set(this.cardsOf(collection).map(({ page }) => page.id))]
    return missingFor(pages, this.sites).filter(({ id }) => !have.has(id))
  }

  /** the events of one item, by its id today */
  historyOf(item: string): AnyEvent[] {
    const { current } = this
    return this.events
      .filter(({ type, item: of }) => type === "undo" || (of && current(String(of)) === item))
      .map((event) => (event.item ? { ...event, item } : event))
  }

  now(): { at: string; today: Day } {
    const at = stamp(new Date())
    return { at, today: dayOf(at) }
  }

  queue(): Asked[] {
    const { today } = this.now()
    const extra = this.extra.day === today ? this.extra.count : 0
    return queueOf(this.cards, this.states, { today, newPerDay: this.newPerDay + extra })
  }

  /** what the learner kept hidden and has not solved yet */
  open(): Asked[] {
    return openOf(this.cards, this.states)
  }

  /** the first storage, and the files for a life without a network */
  async #begin(): Promise<Store> {
    if (!this.store) {
      this.store = await Store.open(name)
      // a browser that has no wish to promise it says no; nothing depends on it
      void navigator.storage?.persist?.()
    }
    void this.keepOffline()
    return this.store
  }

  async keepOffline() {
    await navigator.serviceWorker?.register("sw.js").catch(() => undefined)
  }

  /** replaces what was chosen; throws if a new collection could not be had */
  async choose(chosen: string[], sites: ReadonlyMap<string, Site> = this.content.sites) {
    const all = new Map([...this.content.sites, ...sites])
    const { content, missing } = await getContent(chosen, all, this.content)
    if (missing.length) throw new Error("It could not be downloaded. Are you online?")
    const store = await this.#begin()
    await store.keep(content)
    await store.set("chosen", chosen)
    Object.assign(this, { chosen, content })
    this.#compute()
    await keepFiles(content).catch(() => undefined)
  }

  /** what the sites have changed; true if there was anything */
  async refresh(): Promise<boolean> {
    if (!this.store || !this.chosen.length) return false
    const sites = new Map(this.content.sites)
    await Promise.all(
      [...sites.keys()].map(async (id) => {
        const site = await getSite(id).catch(() => undefined)
        if (site) sites.set(id, site)
      }),
    )
    const before = JSON.stringify([...this.content.sites])
    if (before === JSON.stringify([...sites])) {
      await keepFiles(this.content).catch(() => undefined)
      return false
    }
    const { content } = await getContent(this.chosen, sites, this.content)
    await this.store.keep(content)
    this.content = content
    this.#compute()
    await keepFiles(content).catch(() => undefined)
    return true
  }

  async #record(event: Omit<AnyEvent, "id" | "at" | "device">): Promise<string> {
    const store = await this.#begin()
    const id = crypto.randomUUID()
    const full = { id, type: event.type, at: this.now().at, device: await store.device(), ...event }
    await store.add([full as AnyEvent])
    this.events.push(full as AnyEvent)
    this.states = statesOf(this.events, this.current)
    return id
  }

  answer(
    card: Card,
    answer: Answer,
    seen: Pick<AnswerEvent, "hints" | "ms" | "seed">,
  ): Promise<string> {
    const revealed = answer !== "unknown-hidden" && answer !== "not-now"
    const { id: item, hash } = card
    return this.#record({ type: "answer", item, hash, answer, revealed, ...seen })
  }

  async undo(event: string) {
    await this.#record({ type: "undo", event })
  }

  async set(setting: "newPerDay" | "extra" | "exported", value: unknown) {
    Object.assign(this, { [setting]: value })
    await this.store?.set(setting, value)
  }

  async import(text: string) {
    // a file that is none begins nothing
    readEvents(text)
    const store = await this.#begin()
    const result = await store.import(text)
    this.events = await store.events()
    this.states = statesOf(this.events, this.current)
    return result
  }

  /** pages the history has answers from and that no chosen collection has */
  get unchosen(): string[] {
    const have = new Set(this.cards.map(({ page }) => page.id))
    const pages = [...this.states.keys()].map((id) => id.split("#")[0]!)
    return [...new Set(pages)].filter((id) => !have.has(id))
  }

  async delete() {
    this.store?.close()
    await Store.delete(name)
    for (const registration of (await navigator.serviceWorker?.getRegistrations()) ?? [])
      await registration.unregister()
    for (const cache of await caches.keys()) await caches.delete(cache)
  }
}
