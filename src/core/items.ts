/** What the sites publish (Q-SPEC-003 §3, §4), as far as a queue needs it. */

/** what this app can ask; an item of another kind is left out (§8.3) */
const kinds = ["flashcard", "exercise", "theorem", "definition", "program"] as const
const asks = ["recall", "fill", "solve", "prove", "state", "play"] as const
export const isKnown = ({ kind }: Pick<Item, "kind">): boolean => kinds.includes(kind)

export interface Item {
  id: string
  kind: (typeof kinds)[number]
  ask: (typeof asks)[number]
  title: string
  front: string
  back: string
  hints: string[]
  gaps: number
  hidden: boolean
  hash: string
  needs: string[]
  files: string[]
  offline: boolean
  /** a card that runs (§8) */
  program?: { module: string; parameters: Record<string, unknown> }
}

export interface ItemPage {
  format: 1
  page: string
  title: string
  lang: string
  items: Item[]
}

/** something to ask: an item, or one gap of it */
export interface Question {
  /** the id events have it by, with `~n` for a gap */
  id: string
  hash: string
}

export interface Card extends Question {
  item: Item
  /** which of the item's gaps is asked */
  gap?: number
  /** the page it is on */
  page: { id: string; title: string; lang: string }
}

/** what a page has to ask, in the order of its text; `site` as in the site's list */
export function cardsOf(site: string, { page, title, lang, items }: ItemPage): Card[] {
  const on = { id: `${site}/${page}`, title, lang }
  return items.flatMap((item): Card[] => {
    if (!isKnown(item) || !asks.includes(item.ask)) return []
    if (item.ask === "play" && !item.program) return []
    const card = { id: `${on.id}#${item.id}`, hash: item.hash, item, page: on }
    if (!item.gaps) return [card]
    return Array.from({ length: item.gaps }, (_, i) => ({
      ...card,
      id: `${card.id}~${i + 1}`,
      gap: i + 1,
    }))
  })
}

/** an id without its gap */
export const cardOf = (id: string): string => id.replace(/~\d+$/, "")

/** the id of an item or a page today, by the sites' lists of pages that have moved */
export function currentIds(
  lists: readonly { site: string; moved: Readonly<Record<string, string>> }[],
): (id: string) => string {
  const pages = new Map(
    lists.flatMap(({ site, moved }) =>
      Object.entries(moved).map(([from, to]) => [`${site}/${from}`, `${site}/${to}`]),
    ),
  )
  return (id) => {
    const [page = "", ...rest] = id.split("#")
    return [pages.get(page) ?? page, ...rest].join("#")
  }
}
