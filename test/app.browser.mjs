/**
 * The app in a real browser, with a small site of its own: choosing, reviewing, without a network,
 * after a change of the site, backup and deletion. Needs Playwright; builds into a folder of its own.
 */
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { serve } from "./server.mjs"

const { chromium } = createRequire(import.meta.url)("playwright")
const id = "mathstruct.org/CategoryTheory-ML-Wiki"
const base = "/CategoryTheory-ML-Wiki"

// a site
const item = (more) => ({
  ...{ kind: "exercise", ask: "solve", hints: [], gaps: 0, hidden: true, needs: [], files: [] },
  ...{ offline: true, hash: "1", back: "<p>The solution.</p>" },
  ...more,
})
const files = new Map()
const pages = {
  "Exercises/Two": {
    title: "Chapter 2 Exercises",
    items: [
      item({ id: "a", title: "Exercise 2.1", front: "<p>Do A.</p>", hints: ["<p>Look.</p>"] }),
      item({
        ...{ id: "b", title: "Exercise 2.2", front: "<p>Do B.</p>", needs: ["katex"] },
        hints: ["<p>Think.</p>"],
      }),
      item({ id: "c", title: "Exercise 2.3", front: "<p>Do C.</p>" }),
    ],
  },
  Cards: {
    title: "Chapter 10 Cards",
    items: [
      item({
        ...{ id: "g", kind: "flashcard", ask: "fill", title: "…", hidden: false, back: "" },
        ...{ gaps: 2 },
        front:
          '<p>A <span class="text-highlight" data-gap="1">first</span> and a <span class="text-highlight" data-gap="2">second</span>.</p>',
      }),
      item({
        ...{ id: "x", kind: "flashcard", ask: "recall", title: "Bad", hidden: false },
        front:
          '<p>Bad <img src="none" onerror="window.ran = true"><a href="javascript:window.ran=true">x</a></p>',
      }),
    ],
  },
}
const requires = { "Exercises/Two": [{ page: "Notes/One", title: "Note One" }] }
const publish = () => {
  const list = Object.entries(pages).map(([page, { title, items }]) => {
    const file = JSON.stringify({ format: 1, page, title, lang: "en", items })
    files.set(`${base}/static/items/${page}.json`, file)
    const hash = createHash("sha256").update(file).digest("hex").slice(0, 16)
    return { page, title, hash, bytes: file.length, items }
  })
  const styles = { katex: [`${sites.address}${base}/static/build/k.css`] }
  const all = { format: 1, site: id, title: "A Wiki", styles, moved: {}, requires, pages: list }
  files.set(`${base}/static/items.json`, JSON.stringify(all))
}
let sites = await serve((name) => files.get(name))
files.set(
  `${base}/static/build/k.css`,
  '@font-face{font-family:K;src:url(k.woff2)}article{--k:"loaded"}',
)
files.set(`${base}/static/build/k.woff2`, "font")
files.set(
  `${base}/static/decks.json`,
  JSON.stringify({
    format: 1,
    decks: [
      {
        id: `${id}/decks/d`,
        title: "First steps",
        items: [`${id}/Exercises/Two#c`, `${id}/Cards#g`],
      },
    ],
  }),
)
publish()

// a card that tries to get at the app and out to the network, and a host that hears of it
const outside = []
const elsewhere = await serve((name) => void outside.push(name))
const module = `${sites.address}${base}/static/programs/hostile.1.js`
files.set(
  `${base}/static/programs/hostile.1.js`,
  await readFile(new URL("hostile.js", import.meta.url)),
)

const out = await mkdtemp(path.join(tmpdir(), "learning-app-"))
execFileSync("node", ["build.mjs", out], { env: { ...process.env, SITES: sites.address } })
const server = await serve((name) => readFile(path.join(out, name === "/" ? "index.html" : name)))
const address = `${server.address}/`
const profile = await mkdtemp(path.join(tmpdir(), "learning-"))

const browser = await chromium.launchPersistentContext(profile, {
  ...{ acceptDownloads: true, viewport: { width: 390, height: 800 } },
})
const [requests, errors] = [[], []]
browser.on("request", (request) => requests.push(request.url()))
const newPage = async () => {
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  page.on("pageerror", (error) => errors.push(String(error)))
  await page.goto(address)
  return page
}

try {
  let page = await newPage()
  const stored = () =>
    page.evaluate(async () => {
      const names = (await indexedDB.databases()).map(({ name }) => name)
      const workers = await navigator.serviceWorker.getRegistrations()
      return [
        ...[...names, ...(await caches.keys()), ...Object.keys(localStorage), document.cookie],
        ...workers.map(() => "worker"),
      ].filter(Boolean)
    })
  const press = (name) => page.getByRole("button", { name, exact: true }).click()
  const sees = (text) => page.getByText(text).first().waitFor()
  const counts = () => page.locator(".today p").innerText()

  // looking stores nothing
  await sees("Choose where to begin")
  await sees("Chapter 10 Cards")
  assert.deepEqual(await page.locator(".rows strong").allInnerTexts(), [
    "First steps",
    "Chapter 2 Exercises",
    "Chapter 10 Cards",
  ])
  assert.deepEqual(await stored(), [])

  await press("Add Chapter 2 Exercises")
  await sees("Chapter 2 Exercises is added.")
  await page.getByRole("link", { name: "Start" }).click()

  // an exercise: the solution only when asked for
  await sees("Do A.")
  assert.equal(await page.getByText("The solution.").count(), 0)
  await press("Hint")
  await sees("Look.")
  await press("Show solution")
  await sees("The solution.")
  await page.getByRole("button", { name: /^Good/ }).click()
  await sees("Good: in 2 days.")
  await sees("Do B.")
  await press("Undo")
  await sees("Do A.")
  // by keys
  await page.keyboard.press("Space")
  await sees("The solution.")
  await page.keyboard.press("4")
  await sees("Easy: in 8 days.")
  await sees("Do B.")
  assert.equal(
    await page.locator("article").evaluate((e) => getComputedStyle(e).getPropertyValue("--k")),
    '"loaded"',
  )
  await press("Don’t know, keep it hidden")
  await sees("Kept hidden. It comes back tomorrow.")
  await sees("Do C.")
  await press("Not now")
  await sees("1 card put off")
  await press("Ask them now")
  await sees("Do C.")
  await page.goto(`${address}#`)
  assert.equal(await counts(), "1 put off")

  // the list of what is open; one is tried early, left, tried again and solved, and that undone
  await page.getByRole("link", { name: "1 card still open" }).click()
  await sees(/Chapter 2 Exercises · open since .* · back tomorrow · 1 hint/)
  await press("Try Exercise 2.2 now")
  await sees(/^Still open, since /)
  assert.equal(await page.locator(".bar button").first().innerText(), "Hint")
  assert.equal(await page.getByRole("button", { name: "Not now" }).count(), 0)
  // what it builds on, before the solution
  await sees("It builds on")
  assert.equal(
    await page.getByRole("link", { name: "Note One" }).getAttribute("href"),
    `${sites.address}${base}/Notes/One`,
  )
  await page.getByRole("link", { name: "Back to the list" }).click()
  await press("Try Exercise 2.2 now")
  await press("Show solution")
  await page.getByRole("button", { name: /^Good/ }).click()
  await sees("Nothing is open")
  await press("Undo")
  await sees("Taken back.")
  await sees("Exercise 2.2")
  await page.goto(`${address}#`)

  // without the sites and the app's host; the worker has the files once it is ready
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.waitForFunction(async () => (await (await caches.open("content")).keys()).length === 2)
  const port = Number(new URL(sites.address).port)
  await sites.stop()
  await browser.setOffline(true)
  await page.close()
  page = await newPage()
  assert.equal(await counts(), "1 put off")
  await page.getByRole("link", { name: "Start" }).click()
  await press("Ask them now")
  assert.equal(
    await page.locator("article").evaluate((e) => getComputedStyle(e).getPropertyValue("--k")),
    '"loaded"',
  )
  await press("Show solution")
  await page.getByRole("button", { name: /^Again/ }).click()
  await sees("Done for today")
  await sees("Again: tomorrow.")
  await browser.setOffline(false)

  // the site changes an exercise that was put off, and one not yet had
  pages["Exercises/Two"].items.push(
    item({ id: "d", title: "Exercise 2.4", front: "<p>Do D.</p>", back: "<p>New.</p>" }),
  )
  sites = await serve((name) => files.get(name), port)
  publish()
  await page.reload()
  await sees("1 new")

  // cards with gaps, one a day; what is in a card cannot run
  await page.goto(`${address}#add`)
  await press("Add First steps")
  await sees("First steps is added.")
  await press("Add Chapter 10 Cards")
  await sees("Chapter 10 Cards is added.")
  await page.goto(`${address}#settings`)
  await page.getByLabel("New cards a day").fill("9")
  await page.getByLabel("New cards a day").blur()
  await page.goto(`${address}#review`)
  await sees("Do D.")
  await press("Not now")
  const hidden = page.locator(".asked")
  await hidden.waitFor()
  assert.equal(await hidden.innerText(), "first")
  assert.equal(await hidden.evaluate((e) => getComputedStyle(e).color), "rgba(0, 0, 0, 0)")
  await sees("second")
  await press("Show answer")
  assert.notEqual(await hidden.evaluate((e) => getComputedStyle(e).color), "rgba(0, 0, 0, 0)")
  await page.getByRole("button", { name: /^Hard/ }).click()
  await sees("Bad")
  await page.waitForTimeout(100)
  assert.equal(await page.evaluate(() => window.ran), undefined)
  await press("Show answer")
  await page.getByRole("button", { name: /^Good/ }).click()
  // at once to another screen, which stays

  // backup, deletion, and the backup again
  await page.goto(`${address}#settings`)
  const [download] = await Promise.all([page.waitForEvent("download"), press("Save a backup")])
  const backup = await download.path()
  const events = (await readFile(backup, "utf8")).trim().split("\n").slice(1).map(JSON.parse)
  assert.deepEqual(
    events.map(({ type, answer }) => answer ?? type),
    [
      "good",
      "undo",
      "easy",
      "unknown-hidden",
      "not-now",
      "good",
      "undo",
      "again",
      "not-now",
      "hard",
      "good",
    ],
  )
  assert.equal(events[0].hints, 1)
  assert.equal(events[9].item, `${id}/Cards#g~1`)
  await press("Delete everything")
  await page.locator("dialog").getByRole("button", { name: "Delete everything" }).click()
  await sees("Choose where to begin")
  assert.deepEqual(await stored(), [])
  await page.goto(`${address}#settings`)
  await page.setInputFiles("#file", backup)
  await sees("11 new answers")
  await press("Add them")
  await page.getByText("not in your collections").waitFor({ state: "detached" })
  await page.goto(`${address}#`)
  // five cards were begun today, the number for a day unless one sets another
  assert.equal(await counts(), "The next card comes tomorrow.")

  // what a collection builds on is offered, and comes first
  await press("Remove Chapter 10 Cards")
  await sees("Chapter 10 Cards is removed.")
  assert.equal(await page.getByText(/^Builds on/).count(), 0)
  requires["Notes/One"] = [{ page: "Cards", title: "Chapter 10 Cards" }]
  pages.Cards.items.push(
    item({ id: "y", kind: "flashcard", ask: "recall", title: "New", front: "<p>First.</p>" }),
    item({
      ...{ id: "p", kind: "program", ask: "play", title: "Runs", front: "<p>Runs.</p>" },
      ...{ back: "", hidden: false, files: [module] },
      program: { module, parameters: { outside: elsewhere.address } },
    }),
  )
  pages["Exercises/Two"].items.push(item({ id: "e", title: "Exercise 2.5", front: "<p>Do E.</p>" }))
  publish()
  await page.reload()
  await sees("Builds on Chapter 10 Cards.")
  await press("Add what Chapter 2 Exercises builds on")
  await sees("Added what Chapter 2 Exercises builds on.")
  assert.equal(await page.getByText(/^Builds on/).count(), 0)
  // begun: a (not today's order), b, c, g~1, x; new: y and the program before d and e
  await press(/^Learn \d+ more new cards$/)
  await sees("First.")
  await press("Not now")

  // a program card: started by hand, in a frame without the app's rights; it says its grade
  await sees("Runs.")
  const frame = page.frameLocator("iframe.program")
  assert.equal(await page.locator("iframe").count(), 0)
  await page.keyboard.press("Space")
  await frame.getByText("seed").waitFor()
  assert.equal(await page.locator("iframe").getAttribute("sandbox"), "allow-scripts")
  // it has tried all it can before it shows its button
  const tried = JSON.parse(await frame.locator("output").innerText({ timeout: 20_000 }))
  assert.equal(tried.origin, "null")
  assert.deepEqual(tried.reached, [])
  assert.deepEqual(outside, [])
  // what it says that is no grade, or is said by another window, is not heard; its height is
  await page.evaluate(() => postMessage({ grade: "easy" }, "*"))
  await page.waitForFunction(() => document.querySelector("iframe").offsetHeight === 4000)
  assert.equal(await page.getByRole("button", { name: "Next" }).count(), 0)
  await frame.getByRole("button", { name: "Right" }).click()
  await sees("Good: in 2 days.")
  // the card stays, and what it says next changes nothing
  await frame.getByText("It was right.").waitFor()
  // taken back, it is asked again, with another question, and without a network
  await press("Undo")
  await sees("Taken back.")
  await sites.stop()
  await browser.setOffline(true)
  await press("Start")
  const again = JSON.parse(await frame.locator("output").innerText({ timeout: 20_000 }))
  assert.notEqual(again.seed, tried.seed)
  await frame.getByRole("button", { name: "Right" }).click()
  await press("Next")
  await sees(/^Do [DE]\.$/)
  await browser.setOffline(false)
  await page.goto(`${address}#settings`)
  const [saved] = await Promise.all([page.waitForEvent("download"), press("Save a backup")])
  const lines = (await readFile(await saved.path(), "utf8")).trim().split("\n")
  assert.deepEqual(
    lines
      .map((line) => JSON.parse(line))
      .filter(({ item }) => item?.endsWith("Cards#p"))
      .map(({ answer, revealed, hints, seed }) => ({ answer, revealed, hints, seed })),
    [tried, again].map(({ seed }) => ({ answer: "good", revealed: true, hints: 0, seed })),
  )
  assert.deepEqual(errors.splice(0), [])

  // a request that the policy stopped is in the list too: of the card's, the other host tells
  const own = [address, sites.address, `blob:${address}`, elsewhere.address, "blob:null/"]
  const strange = requests.filter((url) => !own.some((start) => url.startsWith(start)))
  assert.deepEqual(strange, [])
  await fetch(`${elsewhere.address}/heard`)
  assert.deepEqual(outside, ["/heard"])
  assert.deepEqual(errors, [])
  console.log("ok")
} finally {
  await browser.close()
  await Promise.all([server, sites, elsewhere].map(({ stop }) => stop()))
  for (const folder of [profile, out]) await rm(folder, { recursive: true, force: true })
}
