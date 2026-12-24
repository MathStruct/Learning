/** The history: events, and the file they are exchanged in (Q-SPEC-003 §6). */

export type Answer = "again" | "hard" | "good" | "easy" | "unknown" | "unknown-hidden" | "not-now"

export interface AnyEvent {
  id: string
  type: string
  /** the learner's time with its offset from UTC */
  at: string
  device: string
  [field: string]: unknown
}

export interface AnswerEvent extends AnyEvent {
  type: "answer"
  item: string
  hash: string
  answer: Answer
  revealed: boolean
  hints: number
  ms: number
  /** of a program card: which of its questions was asked (§8.5) */
  seed?: number
}

export interface UndoEvent extends AnyEvent {
  type: "undo"
  event: string
}

const header = { format: "mathstruct-events", version: 1 }

const time = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?)(Z|[+-]\d\d:\d\d)$/

/** `at` as milliseconds since 1970 */
export const moment = (at: string): number => Date.parse(at)

/** the clock's reading in `at`, as if it were UTC */
export const wallClock = (at: string): number => Date.parse(time.exec(at)![1] + "Z")

/** a moment as the learner's clock shows it; `offset` in minutes east of UTC */
export function stamp(date: Date, offset = -date.getTimezoneOffset()): string {
  const wall = new Date(date.getTime() + offset * 60_000).toISOString().slice(0, -1)
  const two = (n: number) => String(Math.trunc(n)).padStart(2, "0")
  const size = Math.abs(offset)
  return `${wall}${offset < 0 ? "-" : "+"}${two(size / 60)}:${two(size % 60)}`
}

/** the order of a history (§6.6) */
export const inOrder = (a: AnyEvent, b: AnyEvent): number =>
  moment(a.at) - moment(b.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** why something is no event; a type, an answer or a field that is not known is none (§6.7) */
export function fault(event: unknown): string | undefined {
  if (typeof event !== "object" || event === null || Array.isArray(event)) return "no object"
  const e = event as Record<string, unknown>
  const texts = ["id", "type", "at", "device"]
  if (e.type === "answer") texts.push("item", "hash", "answer")
  if (e.type === "undo") texts.push("event")
  for (const name of texts)
    if (typeof e[name] !== "string" || e[name] === "") return `no \`${name}\``
  if (!time.test(e.at as string) || Number.isNaN(moment(e.at as string)))
    return "`at` is no time with an offset"
  return undefined
}

/** the same event, whatever the order of its fields */
export function sameEvent(a: unknown, b: unknown): boolean {
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return a === b
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>]
  const names = Object.keys(x)
  return (
    names.length === Object.keys(y).length &&
    names.every((name) => Object.hasOwn(y, name) && sameEvent(x[name], y[name]))
  )
}

export const writeEvents = (events: readonly AnyEvent[]): string =>
  [header, ...events].map((line) => JSON.stringify(line) + "\n").join("")

/** a file's events, and the lines that are none, e.g. the last of a file that was cut off */
export function readEvents(text: string): { events: AnyEvent[]; bad: string[] } {
  const [first = "", ...lines] = text.replace(/^\uFEFF/, "").split(/\r?\n/)
  let head: Partial<typeof header> | undefined
  try {
    head = JSON.parse(first)
  } catch {}
  if (head?.format !== header.format) throw new Error("This is not a file of learning events.")
  if (head.version !== header.version)
    throw new Error(`The file has version ${head.version}, which this program does not know.`)
  const events: AnyEvent[] = []
  const bad: string[] = []
  lines.forEach((line, i) => {
    if (!line.trim()) return
    let event: unknown
    try {
      event = JSON.parse(line)
    } catch {
      return void bad.push(`line ${i + 2}: no JSON`)
    }
    const why = fault(event)
    if (why) bad.push(`line ${i + 2}: ${why}`)
    else events.push(event as AnyEvent)
  })
  return { events, bad }
}
