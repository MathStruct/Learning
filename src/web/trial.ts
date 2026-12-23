/** The trial of the storage on phones (Q-ADR-0011 §3.3). Nothing is stored before "Start". */
import { startWorker } from "./client.ts"

const directory = "learning-trial"
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const report = element("report")
const buttons = [...document.querySelectorAll<HTMLButtonElement>("button")]
let call: ReturnType<typeof startWorker>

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

/** whether the trial was started here before; only looks */
async function started(): Promise<boolean> {
  try {
    const root = await navigator.storage.getDirectory()
    await root.getDirectoryHandle(directory)
    return true
  } catch {
    return false
  }
}

const kilobytes = (bytes = 0) => `${Math.round(bytes / 1000).toLocaleString("en")} KB`

async function begin() {
  document.body.dataset.state = "working"
  call = startWorker("worker.js")
  const { version, ms } = await call("open")
  line("SQLite", `${version}, opened in ${ms} ms`)
  const visit = await call("visit")
  line("Visits kept", `${visit.count}, the first on ${visit.first.slice(0, 16).replace("T", " ")}`)
  line("One event written", `${visit.ms} ms`)
  line("Storage is lasting", (await navigator.storage.persisted()) ? "yes" : "not promised")
  line("On the home screen", matchMedia("(display-mode: standalone)").matches ? "yes" : "no")
  const { usage, quota } = await navigator.storage.estimate()
  line("In use", `${kilobytes(usage)} of ${kilobytes(quota)}`)
  document.body.dataset.state = "started"
}

element("start").onclick = guarded(begin)

element("measure").onclick = guarded(async () => {
  const m = await call("measure", 10_000)
  line(
    `${m.count.toLocaleString("en")} events`,
    `written in ${m.write} ms, read in ${m.read} ms, dates in ${m.dates} ms, ` +
      `exported in ${m.exported} ms (${kilobytes(m.bytes)}); one alone ${m.one} ms`,
  )
})

element("persist").onclick = guarded(async () => {
  line("Asked for lasting storage", (await navigator.storage.persist()) ? "granted" : "refused")
})

element("export").onclick = guarded(async () => {
  const url = URL.createObjectURL(new Blob([await call("export")], { type: "application/jsonl" }))
  Object.assign(document.createElement("a"), { href: url, download: "trial.events.jsonl" }).click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
})

const file = element<HTMLInputElement>("file")
element("import").onclick = () => file.click()
file.onchange = guarded(async () => {
  const chosen = file.files?.[0]
  file.value = ""
  if (!chosen) return
  const { added, known, differing, bad } = await call("import", await chosen.text())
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
  await call("delete")
  report.replaceChildren()
  document.body.dataset.state = "deleted"
})

if (await started()) await guarded(begin)()
else document.body.dataset.state = "new"
