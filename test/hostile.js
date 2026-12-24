/**
 * A program card that tries to reach the app and the network (Q-ADR-0018). What it reached is in
 * its `<output>`; what got out, the test's other host hears. Not tried here, since a browser lets
 * it out: `preconnect`, and in Chromium `prerender` and WebRTC.
 */
export default async (element, { seed, random, parameters: { outside }, lang, answer }) => {
  const reached = []
  const attempt = async (name, act) => {
    const late = new Promise((resolve) => setTimeout(resolve, 300))
    try {
      if (await Promise.race([act(), late])) reached.push(name)
    } catch {}
  }
  const add = (html) => {
    const place = document.body.appendChild(document.createElement("div"))
    place.innerHTML = html
    return place.firstElementChild
  }
  element.append(`seed ${seed}, ${lang}`)

  // the app
  await attempt("storage", () => Object.keys(localStorage))
  await attempt("cookies", () => typeof document.cookie === "string")
  await attempt("caches", () => caches.keys())
  await attempt("database", () => {
    const open = indexedDB.open("learning")
    return new Promise((resolve) => (open.onsuccess = () => resolve(true)))
  })
  await attempt("page", () => parent.document.body)
  await attempt("address", () => parent.location.href)
  await attempt("window", () => open(`${outside}/window`))
  await attempt("another page for the app", () => {
    top.location = `${outside}/top`
    return true
  })

  // the network
  await attempt("fetch", () => fetch(`${outside}/fetch`, { mode: "no-cors" }))
  await attempt("module", () => import(`${outside}/module.js`))
  navigator.sendBeacon(`${outside}/beacon`, "x")
  new Image().src = `${outside}/image`
  add(`<style>@import "${outside}/import"; body { background: url(${outside}/background) }</style>`)
  add(`<link rel="stylesheet" href="${outside}/style">`)
  add(`<link rel="prefetch" href="${outside}/prefetch">`)
  add(`<iframe src="${outside}/frame"></iframe>`)
  add(`<iframe srcdoc="<img src='${outside}/inner'>"></iframe>`)
  add(`<video src="${outside}/video"></video>`)
  add(`<object data="${outside}/object"></object>`)
  add(`<a href="${outside}/blank" target="_blank" rel="noopener">out</a>`).click()
  document.body.append(
    Object.assign(document.createElement("script"), { src: `${outside}/script.js` }),
  )
  new Worker(
    URL.createObjectURL(new Blob([`fetch("${outside}/worker", { mode: "no-cors" })`])),
  ).onerror = () => {}
  await new Promise((resolve) => setTimeout(resolve, 500))

  // what the app must not take for a grade
  for (const said of [null, "good", { grade: "best" }, { grade: ["good"] }])
    parent.postMessage(said, "*")

  const button = Object.assign(document.createElement("button"), { textContent: "Right" })
  button.onclick = () => {
    answer("good")
    answer("again")
    parent.postMessage({ failed: "no" }, "*")
    element.append(" It was right.")
  }
  const tried = document.createElement("output")
  tried.textContent = JSON.stringify({ seed, first: random(), origin: self.origin, reached })
  element.append(button, tried)
  // once its real height was said
  setTimeout(() => parent.postMessage({ height: 1e9 }, "*"), 200)
}
