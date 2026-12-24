/**
 * Builds the web app into dist/ (or the folder given): files that any host can serve. SITES is
 * where the sites are, for a test that has its own.
 */
import { createHash } from "node:crypto"
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { build } from "esbuild"

const out = process.argv[2] ?? "dist"
const sites = process.env.SITES ?? "https://mathstruct.org"

const target = ["es2022", "safari17.5", "chrome123", "firefox128"]
const bundle = (entryPoints, define) =>
  build({
    ...{ entryPoints, define, outdir: out, bundle: true, minify: true, format: "esm", target },
    external: ["*.woff2"],
  })

// the frame of program cards: a page the app writes, whose only script the policies know by its hash
const script = await build({
  ...{ entryPoints: ["src/web/frame.ts"], bundle: true, minify: true, format: "iife", target },
  write: false,
})
const run = script.outputFiles[0].text.trim()
if (/<\/script|<!--/i.test(run)) throw new Error("frame.ts cannot stand in a page")
const runs = `sha256-${createHash("sha256").update(run).digest("base64")}`
const frame = (await readFile("src/web/frame.html", "utf8"))
  .replace("%HASH%", runs)
  // a function: `$` has a meaning in a text
  .replace("%SCRIPT%", () => `<script>${run}</script>`)

await rm(out, { recursive: true, force: true })
await mkdir(out)
await bundle(["src/web/main.ts", "src/web/trial.ts", "src/web/main.css"], {
  ORIGIN: JSON.stringify(sites),
  FRAME: JSON.stringify(frame),
})
for (const file of await readdir("src/web"))
  if (!/\.(ts|css)$|^frame\./.test(file)) await cp(`src/web/${file}`, `${out}/${file}`)
await cp("src/web/trial.css", `${out}/trial.css`)
await cp(
  "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  `${out}/inter.woff2`,
)

// the service worker keeps these, under a name that changes with any of them
const files = (await readdir(out)).sort()
const hash = createHash("sha256")
for (const file of files) hash.update(file).update(await readFile(`${out}/${file}`))
const version = hash.digest("hex").slice(0, 12)
const page = await readFile(`${out}/index.html`, "utf8")
await writeFile(
  `${out}/index.html`,
  page.replaceAll("%SITES%", sites).replace("%FRAME%", runs).replaceAll("%VERSION%", version),
)
await bundle(["src/web/sw.ts"], {
  VERSION: JSON.stringify(version),
  SHELL: JSON.stringify(["./", ...files.filter((file) => !/^(icon-|index)/.test(file))]),
})
