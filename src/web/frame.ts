/**
 * What runs in the frame of a program card (Q-ADR-0018), beside the card's own module. The frame
 * has no origin and no network, and the module can do all that this file can: nothing here guards
 * anything. `program.ts` is the other side.
 */
import type { Grade } from "./program.ts"

export interface Begin {
  code: string
  seed: number
  parameters: Readonly<Record<string, unknown>>
  lang: string
}
/** what the app may hear, if the module says nothing else */
export type Said = { grade: Grade } | { height: number } | { failed: string }

const say = (said: Said) => parent.postMessage(said, "*")

/** mulberry32: the same numbers from a seed wherever the card is asked (Q-SPEC-003 §8.4) */
function randomFrom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

async function begin({ code, seed, parameters, lang }: Begin) {
  document.documentElement.lang = lang
  const main = document.querySelector("main")!
  new ResizeObserver(() => say({ height: main.offsetHeight })).observe(main)
  try {
    const module = URL.createObjectURL(new Blob([code], { type: "text/javascript" }))
    const { default: card } = await import(module)
    const element = main.appendChild(document.createElement("div"))
    const answer = (grade: Grade) => say({ grade })
    await card(element, { seed, random: randomFrom(seed), parameters, lang, answer })
  } catch (error) {
    say({ failed: String(error) })
  }
}

addEventListener(
  "message",
  ({ source, data }) => {
    if (source === parent) void begin(data as Begin)
  },
  { once: true },
)
