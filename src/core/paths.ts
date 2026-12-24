/** What requires what (Q-SPEC-003 §9), and the way to a goal that follows from it. */
import { siteOf, type Site } from "./collections.ts"
import { isKnown, type Card } from "./items.ts"

export interface Requirement {
  /** a page, or a card of a site at the page that lists it */
  id: string
  title: string
}

/** what a page names itself */
export function requiredBy(page: string, sites: readonly Site[]): Requirement[] {
  const list = siteOf(page, sites)?.list
  if (!list) return []
  return (list.requires?.[page.slice(list.site.length + 1)] ?? []).map(({ page, title }) => ({
    id: `${list.site}/${page}`,
    title,
  }))
}

/**
 * All that pages require, step by step: each after what it requires itself. A circle is broken where
 * it closes. The pages themselves are not in it.
 */
export function wayTo(pages: readonly string[], sites: readonly Site[]): Requirement[] {
  const way: Requirement[] = []
  const seen = new Set(pages)
  const go = (page: string) => {
    for (const requirement of requiredBy(page, sites)) {
      if (seen.has(requirement.id)) continue
      seen.add(requirement.id)
      go(requirement.id)
      way.push(requirement)
    }
  }
  pages.forEach(go)
  return way
}

/** the cards in their order, but those of a page after those of the pages it requires */
export function inOrderOfWay(cards: readonly Card[], sites: readonly Site[]): Card[] {
  const byPage = Map.groupBy(cards, ({ page }) => page.id)
  const ordered = new Set<Card>()
  const reached = new Set<string>()
  for (const card of cards) {
    const { id: page } = card.page
    if (!reached.has(page))
      for (const { id } of wayTo([page], sites))
        for (const needed of byPage.get(id) ?? []) ordered.add(needed)
    reached.add(page)
    ordered.add(card)
  }
  return [...ordered]
}

/** what the pages require that has something to ask and is not among them */
export function missingFor(pages: readonly string[], sites: readonly Site[]): Requirement[] {
  const asks = new Set(
    sites.flatMap(({ list }) =>
      list.pages
        .filter(({ items }) => items.some(isKnown))
        .map(({ page }) => `${list.site}/${page}`),
    ),
  )
  return wayTo(pages, sites).filter(({ id }) => asks.has(id))
}
