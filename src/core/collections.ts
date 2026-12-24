/** What a learner can choose: the decks and the pages of the sites (Q-SPEC-003 §3, §5). */
import {
  cardOf,
  cardsOf,
  currentIds,
  isKnown,
  type Card,
  type Item,
  type ItemPage,
} from "./items.ts"

/** `static/items.json` */
export interface ItemList {
  format: number
  site: string
  title: string
  styles: Record<string, string[]>
  moved: Record<string, string>
  /** what pages require (§9); left out if there is nothing */
  requires?: Record<string, { page: string; title: string }[]>
  pages: {
    page: string
    title: string
    hash: string
    bytes: number
    items: Pick<Item, "id" | "kind" | "title">[]
  }[]
}

export interface Deck {
  id: string
  title: string
  description?: string
  /** ids of items; of a page of another site, for all its items */
  items: string[]
}

export interface Site {
  list: ItemList
  decks: Deck[]
}

/** a deck or a page; its id is what a learner's choice is kept as */
export interface Collection {
  id: string
  title: string
  description?: string
  count: number
}

const byTitle = new Intl.Collator("en", { numeric: true })

export const collectionsOf = ({ list, decks }: Site): Collection[] => [
  ...decks.map(({ items, ...deck }) => ({ ...deck, count: items.length })),
  ...list.pages
    .map(({ page, title, items }) => ({
      id: `${list.site}/${page}`,
      title,
      count: items.filter(isKnown).length,
    }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => byTitle.compare(a.title, b.title)),
]

/** the site a page or an item is of: a site may lie within another's address */
export const siteOf = (id: string, sites: readonly Site[]): Site | undefined =>
  sites
    .filter(({ list }) => id.startsWith(`${list.site}/`))
    .sort((a, b) => b.list.site.length - a.list.site.length)[0]

const current = (sites: readonly Site[]) => currentIds(sites.map(({ list }) => list))
const deckOf = (id: string, sites: readonly Site[]) =>
  sites.flatMap(({ decks }) => decks).find((deck) => deck.id === id)

/** the ids of the pages a collection needs */
export function pagesOf(collection: string, sites: readonly Site[]): string[] {
  const entries = deckOf(collection, sites)?.items ?? [collection]
  return [...new Set(entries.map((id) => current(sites)(id).split("#")[0]!))]
}

/** the cards of the chosen collections in their order, each once; `pages` by their ids */
export function cardsFor(
  chosen: readonly string[],
  sites: readonly Site[],
  pages: ReadonlyMap<string, ItemPage>,
): Card[] {
  const today = current(sites)
  const ofPage = new Map<string, Card[]>()
  const cardsOn = (id: string): Card[] => {
    const page = pages.get(id)
    if (!page) return []
    if (!ofPage.has(id)) ofPage.set(id, cardsOf(id.slice(0, -page.page.length - 1), page))
    return ofPage.get(id)!
  }
  const cards = chosen
    .flatMap((collection) => deckOf(collection, sites)?.items ?? [collection])
    .flatMap((entry) => {
      const id = today(entry)
      const [page = "", item] = id.split("#")
      const all = cardsOn(page)
      return item === undefined ? all : all.filter((card) => cardOf(card.id) === id)
    })
  return [...new Map(cards.map((card) => [card.id, card])).values()]
}
