/** Serves files as GitHub Pages does: their type, leave for other hosts to read them, no more. */
import { createServer } from "node:http"

const types = {
  html: "text/html",
  js: "text/javascript",
  css: "text/css",
  svg: "image/svg+xml",
  png: "image/png",
  woff2: "font/woff2",
  webmanifest: "application/manifest+json",
}

/** `read` gives the content of a path, or throws */
export async function serve(read, port = 0) {
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url, "http://localhost")
    try {
      const body = await read(decodeURIComponent(pathname))
      if (body === undefined) throw new Error("no such file")
      response.setHeader("Content-Type", types[pathname.split(".").at(-1)] ?? "text/plain")
      if (pathname === "/") response.setHeader("Content-Type", types.html)
      response.setHeader("Access-Control-Allow-Origin", "*")
      response.end(body)
    } catch {
      response.writeHead(404, { "Access-Control-Allow-Origin": "*" }).end()
    }
  }).listen(port)
  await new Promise((resolve) => server.once("listening", resolve))
  const stop = () =>
    new Promise((resolve) => {
      server.close(resolve)
      server.closeAllConnections()
    })
  return { address: `http://localhost:${server.address().port}`, stop }
}
