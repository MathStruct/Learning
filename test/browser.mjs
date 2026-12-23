/**
 * The storage in a real browser: what is stored outlives the browser, two tabs share
 * it, and nothing is stored before "Start". Needs a build and Playwright.
 */
import assert from "node:assert/strict"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"

const { chromium } = createRequire(import.meta.url)("playwright")
const types = {
  html: "text/html",
  js: "text/javascript",
  css: "text/css",
  wasm: "application/wasm",
}
const requests = []
const server = createServer(async (request, response) => {
  const name = request.url === "/" ? "index.html" : request.url.slice(1)
  try {
    const body = await readFile(path.join("dist", path.basename(name)))
    // no headers but the type, like GitHub Pages
    response.setHeader("Content-Type", types[name.split(".").at(-1)] ?? "text/plain")
    response.end(body)
  } catch {
    response.writeHead(404).end()
  }
}).listen(0)
const address = `http://localhost:${server.address().port}/`
const profile = await mkdtemp(path.join(tmpdir(), "learning-"))

const open = async () => {
  const browser = await chromium.launchPersistentContext(profile, { acceptDownloads: true })
  browser.on("request", (request) => requests.push(request.url()))
  return browser
}
const visit = async (browser, state) => {
  const page = await browser.newPage()
  await page.goto(address)
  await page.waitForSelector(`body[data-state=${state}]`)
  return page
}
const text = (page) => page.locator("#report").innerText()

try {
  let browser = await open()
  let page = await visit(browser, "new")
  const stored = () =>
    page.evaluate(async () => {
      const names = []
      for await (const name of (await navigator.storage.getDirectory()).keys()) names.push(name)
      for (const { name } of await indexedDB.databases()) names.push(name)
      return [...names, ...Object.keys(localStorage), document.cookie].filter(Boolean)
    })
  assert.deepEqual(await stored(), [])
  // what the first trial left goes
  await page.evaluate(async () => {
    await (
      await navigator.storage.getDirectory()
    ).getDirectoryHandle("learning-trial", { create: true })
  })
  await page.reload()
  await page.waitForSelector("body[data-state=new]")
  assert.deepEqual(await stored(), [])

  await page.click("#start")
  await page.waitForSelector("body[data-state=started]")
  assert.match(await text(page), /Visits kept\s+1,/)
  await browser.close()

  browser = await open()
  page = await visit(browser, "started")
  assert.match(await text(page), /Visits kept\s+2,/)

  // two tabs share the history
  const second = await visit(browser, "started")
  assert.match(await text(second), /Visits kept\s+3,/)

  await page.click("#measure")
  await page.waitForFunction(() => /10,000 events/.test(document.body.innerText))
  await page.waitForSelector("#export:enabled")
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#export")])
  const file = await download.path()
  assert.equal((await readFile(file, "utf8")).trim().split("\n").length, 4)
  await page.setInputFiles("#file", file)
  await page.waitForFunction(() => /0 new, 3 known/.test(document.body.innerText))
  console.log(await text(page))

  await page.click("#delete")
  await page.waitForSelector("body[data-state=deleted]")
  assert.deepEqual(await stored(), [])
  await page.close()
  page = await visit(browser, "new")
  await page.click("#start")
  await page.waitForSelector("body[data-state=started]")
  await page.setInputFiles("#file", file)
  await page.waitForFunction(() => /3 new, 0 known/.test(document.body.innerText))
  await browser.close()
  assert.deepEqual(
    requests.filter((url) => !url.startsWith(address) && !url.startsWith(`blob:${address}`)),
    [],
  )
  console.log("ok")
} finally {
  server.close()
  await rm(profile, { recursive: true, force: true })
}
