/** Gets what the sites publish, and keeps what the chosen collections need to work offline. */
import { pagesOf, siteOf, type Deck, type ItemList, type Site } from "../core/collections.ts"
import type { ItemPage } from "../core/items.ts"
import type { Content, KeptPage } from "./store.ts"

/** where the sites are; `build.mjs` sets it, a test to a server of its own */
declare const ORIGIN: string

/** the sites that may publish items; one that does turns up by itself */
export const known = [
  "mathstruct.org/CategoryTheory-ML-Wiki",
  "mathstruct.org/Lenticulum.jl",
  "mathstruct.org/LenticulumLM",
  "mathstruct.org/Sophia",
  "mathstruct.org/Moonkale",
  "mathstruct.org/FiniteFields",
  "mathstruct.org",
]

/** the address of a site or a page */
export const addressOf = (id: string): string => ORIGIN + id.replace(/^[^/]+/, "")

/** `undefined` if there is no such file; throws if that cannot be told */
async function get(address: string): Promise<Response | undefined> {
  const response = await fetch(address, { cache: "no-cache", credentials: "omit" })
  if (response.status === 404) return undefined
  if (!response.ok) throw new Error(`${address}: ${response.status}`)
  return response
}

/** a site's lists; `undefined` if it publishes no items */
export async function getSite(site: string): Promise<Site | undefined> {
  const at = `${addressOf(site)}/static`
  const [items, decks] = await Promise.all([get(`${at}/items.json`), get(`${at}/decks.json`)])
  if (!items) return undefined
  const list = (await items.json()) as ItemList
  if (list.format !== 1) throw new Error(`${site} has a newer format than this app knows.`)
  return { list, decks: decks ? ((await decks.json()) as { decks: Deck[] }).decks : [] }
}

async function hashOf(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 16)
}

async function getPage(site: Site, page: string, hash: string): Promise<KeptPage> {
  const path = page.split("/").map(encodeURIComponent).join("/")
  const response = await get(`${addressOf(site.list.site)}/static/items/${path}.json?v=${hash}`)
  if (!response) throw new Error(`${page} is not there.`)
  const text = await response.text()
  // while a site is being published, its list may be newer than its files: got again next time
  return { hash: await hashOf(text), file: JSON.parse(text) as ItemPage }
}

/**
 * What the chosen collections need, as the sites have it now. Pages that did not change are taken
 * from `kept`, and so is what a site no longer lists or cannot be reached for.
 */
export async function getContent(
  chosen: readonly string[],
  sites: ReadonlyMap<string, Site>,
  kept: Content,
): Promise<{ content: Content; missing: string[] }> {
  const lists = [...sites.values()]
  const pages = new Map<string, KeptPage>()
  /** new ones that could not be had just now */
  const missing: string[] = []
  const ids = [...new Set(chosen.flatMap((collection) => pagesOf(collection, lists)))]
  // a few at a time
  const waiting = [...ids]
  const work = async () => {
    for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
      const had = kept.pages.get(id)
      const site = siteOf(id, lists)
      const entry = site?.list.pages.find(({ page }) => `${site.list.site}/${page}` === id)
      try {
        if (site && entry && entry.hash !== had?.hash)
          pages.set(id, await getPage(site, entry.page, entry.hash))
        else if (had) pages.set(id, had)
      } catch {
        if (had) pages.set(id, had)
        else missing.push(id)
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, work))
  const needed = new Set(
    [...chosen, ...pages.keys()].flatMap((id) => siteOf(id, lists)?.list.site ?? []),
  )
  return {
    content: { pages, sites: new Map([...sites].filter(([site]) => needed.has(site))) },
    missing,
  }
}

/** the stylesheets of what is in the pages; the site of each page has its own */
export function stylesOf({ sites, pages }: Content): string[] {
  const lists = [...sites.values()]
  const styles = [...pages].flatMap(([id, { file }]) => {
    const needs = new Set(file.items.flatMap((item) => item.needs))
    const site = siteOf(id, lists)
    return [...needs].flatMap((name) => site?.list.styles[name] ?? [])
  })
  return [...new Set(styles)]
}

/** the cache `sw.ts` answers from, for all that is not the app's own */
export const cacheName = "content"

/** the styles with their fonts, and the images, in the cache and nothing else in it */
export async function keepFiles(content: Content): Promise<void> {
  const cache = await caches.open(cacheName)
  let complete = true
  const add = async (address: string): Promise<Response | undefined> => {
    try {
      const there = await cache.match(address)
      if (there) return there
      const response = await fetch(address, { credentials: "omit" })
      if (!response.ok) throw new Error(String(response.status))
      await cache.put(address, response.clone())
      return response
    } catch {
      complete = false
      return undefined
    }
  }
  const wanted = new Set(
    [...content.pages.values()].flatMap(({ file }) => file.items.flatMap(({ files }) => files)),
  )
  for (const style of stylesOf(content)) {
    wanted.add(style)
    const css = await (await add(style))?.text()
    for (const [, url] of css?.matchAll(/url\(["']?([^"')]+\.woff2)["']?\)/g) ?? [])
      wanted.add(new URL(url!, style).href)
  }
  await Promise.all([...wanted].map(add))
  if (complete)
    for (const { url } of await cache.keys()) if (!wanted.has(url)) await cache.delete(url)
}
