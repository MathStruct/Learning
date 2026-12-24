/**
 * Program cards (Q-ADR-0018, Q-SPEC-003 §8): a module of a site, run in a frame without access to
 * the app and without the network, as far as browsers allow: a card can still open a connection
 * (`preconnect`), and in Chromium prerender a page and use WebRTC. It knows its question, no more.
 */
import type { Item } from "../core/items.ts"
import type { Begin } from "./frame.ts"

/** the frame's page, made by `build.mjs` from `frame.ts`; the app's policy has its script's hash */
declare const FRAME: string

export const grades = ["again", "hard", "good", "easy"] as const
export type Grade = (typeof grades)[number]

/** what a card wants to be high, in pixels, within reason */
const highest = 4000

export interface Listener {
  /** once */
  answered(grade: Grade): void
  failed(why: string): void
}

/** a frame that asks the card once it is in the page; throws if the module cannot be had */
export async function frameFor(
  { title, program }: Item,
  { seed, lang }: Pick<Begin, "seed" | "lang">,
  { answered, failed }: Listener,
): Promise<HTMLIFrameElement> {
  const { module, parameters } = program!
  // the copy kept for a life without a network, if there is one (`sw.ts`)
  const response = await fetch(module, { credentials: "omit" })
  if (!response.ok) throw new Error(`${module}: ${response.status}`)
  const code = await response.text()

  const frame = document.createElement("iframe")
  // nothing more: with `allow-same-origin` the card would have the app's rights
  frame.setAttribute("sandbox", "allow-scripts")
  Object.assign(frame, { className: "program", title, srcdoc: FRAME })
  const start: Begin = { code, seed, parameters, lang }
  frame.addEventListener("load", () => frame.contentWindow!.postMessage(start, "*"), { once: true })

  let done = false
  const listen = ({ source, data }: MessageEvent<Record<string, unknown> | null>) => {
    if (!frame.isConnected) return removeEventListener("message", listen)
    // a frame has no origin to check, but a window of its own
    if (source !== frame.contentWindow || typeof data !== "object" || !data) return
    const { grade, height, failed: why } = data
    if (typeof height === "number" && height >= 0)
      frame.style.height = `${Math.min(Math.ceil(height), highest)}px`
    if (done) return
    if (grades.includes(grade as Grade)) {
      done = true
      answered(grade as Grade)
    } else if (typeof why === "string") {
      done = true
      failed(why.slice(0, 200))
    }
  }
  addEventListener("message", listen)
  return frame
}
