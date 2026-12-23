/** The trial of the storage on phones (Q-ADR-0011 §3.3). Nothing is stored before "Start". */
import { statesOf } from "../core/dates.ts"
import { stamp, type AnyEvent } from "../core/events.ts"
import { Store, storeExists } from "./store.ts"

const name = "learning-trial"
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const report = element("report")
const buttons = [...document.querySelectorAll<HTMLButtonElement>("button")]
let store: Store

function line(name: string, value: unknown) {
  const [term, text] = [document.createElement("dt"), document.createElement("dd")]
  term.textContent = name
  text.textContent = String(value)
  report.append(term, text)
}

const problem = (error: unknown) => {
  line("Error", error instanceof Error ? error.message : error)
  document.body.dataset.state = "failed"
}

const guarded = (work: () => Promise<void>) => async () => {
  for (const button of buttons) button.disabled = true
  try {
    await work()
  } catch (error) {
    problem(error)
  }
  for (const button of buttons) button.disabled = false
}

/** the first trial, of 2026-12-23, kept SQLite's files here */
async function removeFirstTrial() {
  try {
    await (await navigator.storage.getDirectory()).removeEntry(name, { recursive: true })
  } catch {
    // there is none
  }
}

async function timed<T>(work: () => T | Promise<T>): Promise<[T, number]> {
  const start = performance.now()
  const result = await work()
  return [result, Math.round((performance.now() - start) * 10) / 10]
}

/** answers as a year of learning gives them */
function madeUp(count: number): AnyEvent[] {
  const answers = ["again", "hard", "good", "good", "good", "easy"]
  return Array.from({ length: count }, (_, i) => ({
    id: crypto.randomUUID(),
    type: "answer",
    at: stamp(new Date(Date.UTC(2025, 0, 1) + (i * 365 * 86_400_000) / count)),
    device: "trial",
    item: `example.org/a-site/Exercises/Some-Chapter-Exercises#solution-${i % 1000}`,
    hash: "0123456789abcdef",
    answer: answers[(i * 7) % 6],
    revealed: true,
    hints: 0,
    ms: 30_000,
  }))
}

const kilobytes = (bytes = 0) => `${Math.round(bytes / 1000).toLocaleString("en")} KB`

async function begin() {
  document.body.dataset.state = "working"
  const [opened, ms] = await timed(() => Store.open(name))
  store = opened
  line("IndexedDB", `opened in ${ms} ms`)
  const device = await store.device()
  const at = stamp(new Date())
  const visit = { id: crypto.randomUUID(), type: "trial", at, device }
  const [, written] = await timed(() => store.add([visit]))
  const visits = (await store.events()).filter(({ type }) => type === "trial")
  line(
    "Visits kept",
    `${visits.length}, the first on ${visits[0]!.at.slice(0, 16).replace("T", " ")}`,
  )
  line("One event written", `${written} ms`)
  line("Storage is lasting", (await navigator.storage.persisted()) ? "yes" : "not promised")
  line("On the home screen", matchMedia("(display-mode: standalone)").matches ? "yes" : "no")
  const { usage, quota } = await navigator.storage.estimate()
  line("In use", `${kilobytes(usage)} of ${kilobytes(quota)}`)
  document.body.dataset.state = "started"
}

element("start").onclick = guarded(begin)

element("measure").onclick = guarded(async () => {
  // in a database of its own, which is deleted again
  const other = `${name}-measure`
  await Store.delete(other)
  const measured = await Store.open(other)
  try {
    const made = madeUp(10_000)
    const [, write] = await timed(() => measured.add(made))
    const [events, read] = await timed(() => measured.events())
    const [, dates] = await timed(() => statesOf(events))
    const [text, exported] = await timed(() => measured.export())
    line(
      `${events.length.toLocaleString("en")} events`,
      `written in ${write} ms, read in ${read} ms, dates in ${dates} ms, ` +
        `exported in ${exported} ms (${kilobytes(text.length)})`,
    )
  } finally {
    measured.close()
    await Store.delete(other)
  }
})

element("persist").onclick = guarded(async () => {
  line("Asked for lasting storage", (await navigator.storage.persist()) ? "granted" : "refused")
})

element("export").onclick = guarded(async () => {
  const url = URL.createObjectURL(new Blob([await store.export()], { type: "application/jsonl" }))
  Object.assign(document.createElement("a"), { href: url, download: "trial.events.jsonl" }).click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
})

const file = element<HTMLInputElement>("file")
element("import").onclick = () => file.click()
file.onchange = guarded(async () => {
  const chosen = file.files?.[0]
  file.value = ""
  if (!chosen) return
  const { added, known, differing, bad } = await store.import(await chosen.text())
  const problems = [...bad, ...differing.map((id) => `${id} differs from what is here`)]
  line("Imported", [`${added} new, ${known} known`, ...problems].join("; "))
})

element("copy").onclick = guarded(async () => {
  const lines = [...report.querySelectorAll("dt")].map(
    (term) => `${term.textContent}: ${term.nextElementSibling!.textContent}`,
  )
  await navigator.clipboard.writeText([navigator.userAgent, ...lines].join("\n"))
  element("copied").textContent = "Copied, with the name of your browser."
})

element("delete").onclick = guarded(async () => {
  store.close()
  await Store.delete(name)
  report.replaceChildren()
  document.body.dataset.state = "deleted"
})

await removeFirstTrial()
if (await storeExists(name)) await guarded(begin)()
else document.body.dataset.state = "new"
