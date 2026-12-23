/** Builds the web app into dist/: files that any host can serve. */
import { copyFile, mkdir, rm } from "node:fs/promises"
import { build } from "esbuild"

await rm("dist", { recursive: true, force: true })
await mkdir("dist")
await build({
  entryPoints: ["src/web/trial.ts", "src/web/worker.ts"],
  outdir: "dist",
  bundle: true,
  minify: true,
  format: "esm",
  target: ["es2022", "safari17", "chrome119", "firefox121"],
})
for (const file of ["index.html", "style.css"]) await copyFile(`src/web/${file}`, `dist/${file}`)
await copyFile("node_modules/@sqlite.org/sqlite-wasm/dist/sqlite3.wasm", "dist/sqlite3.wasm")
