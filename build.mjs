/**
 * Builds the web app into dist/ (or the folder given): files that any host can serve. SITES is
 * where the sites are, for a test that has its own.
 */
import { createHash } from "node:crypto"
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { build } from "esbuild"

const out = process.argv[2] ?? "dist"
const sites = process.env.SITES ?? "https://mathstruct.org"

const bundle = (entryPoints, define) =>
  build({
    ...{ entryPoints, define, outdir: out, bundle: true, minify: true, format: "esm" },
    target: ["es2022", "safari17.5", "chrome123", "firefox128"],
    external: ["*.woff2"],
  })

await rm(out, { recursive: true, force: true })
await mkdir(out)
await bundle(["src/web/main.ts", "src/web/trial.ts", "src/web/main.css"], {
  ORIGIN: JSON.stringify(sites),
})
for (const file of await readdir("src/web"))
  if (!/\.(ts|css)$/.test(file)) await cp(`src/web/${file}`, `${out}/${file}`)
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
  page.replaceAll("%SITES%", sites).replaceAll("%VERSION%", version),
)
await bundle(["src/web/sw.ts"], {
  VERSION: JSON.stringify(version),
  SHELL: JSON.stringify(["./", ...files.filter((file) => !/^(icon-|index)/.test(file))]),
})
