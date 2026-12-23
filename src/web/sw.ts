/** The service worker: the app's own files, and those its cards need, without a network. */
declare const VERSION: string
declare const SHELL: string[]

interface Extendable extends Event {
  waitUntil(work: Promise<unknown>): void
}
interface Fetching extends Extendable {
  request: Request
  respondWith(response: Promise<Response>): void
}
const worker = self as unknown as {
  addEventListener(type: "install" | "activate", listen: (event: Extendable) => void): void
  addEventListener(type: "fetch", listen: (event: Fetching) => void): void
  skipWaiting(): Promise<void>
  clients: { claim(): Promise<void> }
}

const own = `app-${VERSION}`

worker.addEventListener("install", (event) => {
  const files = SHELL.map((file) => new Request(file, { cache: "reload" }))
  event.waitUntil(
    caches
      .open(own)
      .then((cache) => cache.addAll(files))
      .then(() => worker.skipWaiting()),
  )
})

worker.addEventListener("activate", (event) => {
  const clean = async () => {
    for (const name of await caches.keys())
      if (name.startsWith("app-") && name !== own) await caches.delete(name)
    await worker.clients.claim()
  }
  event.waitUntil(clean())
})

worker.addEventListener("fetch", (event) => {
  const { request } = event
  if (request.method !== "GET") return
  const ours = new URL(request.url).origin === location.origin
  const answer = async () => {
    const cache = await caches.open(ours ? own : "content")
    return (await cache.match(request.url, { ignoreSearch: ours })) ?? fetch(request)
  }
  event.respondWith(answer())
})
