/** The screens: today, the choice of collections, the review, the settings. */
import { collectionsOf, type Collection, type Site } from "../core/collections.ts"
import { dueAfter, type Day } from "../core/dates.ts"
import type { Answer } from "../core/events.ts"
import { App, type Asked } from "./app.ts"
import { button, h, listed, many, published } from "./dom.ts"
import { addressOf, getSite, known } from "./library.ts"
import { frameFor, grades } from "./program.ts"

const app = await App.start()
const main = document.querySelector("main")!
const status = document.getElementById("status")!

const link = (text: string, href: string, className = "") => h("a", { href, className }, text)
const outside = (text: string, href: string) =>
  h("a", { href, target: "_blank", rel: "noopener noreferrer" }, text)

const inDays = (day: Day, today = app.now().today): string => {
  const days = day - today
  if (days <= 1) return "tomorrow"
  if (days < 60) return `in ${days} days`
  if (days < 730) return `in ${Math.round(days / 30.4)} months`
  return `in ${Math.round(days / 365)} years`
}

const dateOf = (day: Day) =>
  new Date(day * 86_400_000).toLocaleDateString("en", {
    ...{ day: "numeric", month: "long", timeZone: "UTC" },
  })

/** says something, with what can be done about it, until the next thing happens */
function say(text = "", ...more: Node[]) {
  status.replaceChildren(text, ...more)
}

function show(...nodes: (Node | false | undefined)[]) {
  main.replaceChildren(...nodes.filter((node): node is Node => !!node))
  scrollTo(0, 0)
  main.querySelector<HTMLElement>("h1")?.focus()
}
const heading = (text: string, className = "") => h("h1", { tabIndex: -1, className }, text)

/** runs something slow; the button says so, and what goes wrong is said */
async function during(pressed: HTMLButtonElement, text: string, work: () => Promise<void>) {
  const before = pressed.textContent
  Object.assign(pressed, { disabled: true, textContent: text })
  try {
    await work()
  } catch (error) {
    say(error instanceof Error ? error.message : String(error))
  }
  Object.assign(pressed, { disabled: false, textContent: before })
}

// today

function today() {
  if (!app.chosen.length) return void welcome()
  const queue = app.queue()
  const count = (why: Asked["why"]) => queue.filter((card) => card.why === why && !card.putOff)
  const putOff = queue.filter((card) => card.putOff).length
  const parts = [
    count("due").length && `${count("due").length} to review`,
    count("open").length && `${count("open").length} still open`,
    count("new").length && `${count("new").length} new`,
    putOff && `${putOff} put off`,
  ].filter(Boolean)
  show(
    queue.length
      ? h(
          "section",
          { className: "today" },
          heading(many(queue.length, "card") + " today"),
          h("p", {}, parts.join(", ")),
          link("Start", "#review", "primary"),
        )
      : h(
          "section",
          { className: "today" },
          heading("Done for today"),
          h("p", {}, nextDue()),
          moreNew(),
        ),
    openLink(),
    reminder(),
    h("h2", {}, "Your collections"),
    h("ul", { className: "rows" }, ...chosenCollections().map(chosenRow)),
    h("p", {}, link("Add a collection", "#add", "button")),
  )
}

function nextDue(): string {
  const { today } = app.now()
  const days = app.cards
    .map(({ id }) => app.states.get(id)?.due)
    .filter((day): day is Day => day !== undefined && day > today)
  if (!days.length) return "Nothing is waiting."
  return `The next card comes ${inDays(Math.min(...days))}.`
}

const unbegun = () => app.cards.filter(({ id }) => app.states.get(id)?.begun === undefined).length

function moreNew() {
  const count = Math.min(app.newPerDay || 5, unbegun())
  if (!count) return undefined
  return button(`Learn ${many(count, "more new card")}`, async () => {
    const { today } = app.now()
    const before = app.extra.day === today ? app.extra.count : 0
    await app.set("extra", { day: today, count: before + count })
    go("#review")
  })
}

function openLink() {
  const count = app.open().length
  return count ? h("p", {}, link(`${many(count, "card")} still open`, "#open")) : undefined
}

// what is still open

/** the one chosen from the list, asked though it is not due */
let tried: string | undefined

function open() {
  const cards = app.open()
  show(
    heading(cards.length ? "Still open" : "Nothing is open"),
    h(
      "p",
      {},
      cards.length
        ? "You did not know these and kept their solutions hidden. Each comes back by itself; you can also try one now."
        : "What you answer with “Don’t know, keep it hidden” is listed here until you solve it.",
    ),
    h("ul", { className: "rows" }, ...cards.map(openRow)),
    h("p", {}, link("Back", "#", "button")),
  )
}

function openRow({ id, item, page }: Asked) {
  const { open, openSince, due } = app.states.get(id)!
  const { today } = app.now()
  const about = [
    page.title,
    `open since ${dateOf(openSince!)}`,
    open > 1 && `tried ${open} times`,
    due! <= today ? "back today" : `back ${inDays(due!, today)}`,
    item.hints.length > 0 && many(item.hints.length, "hint"),
  ]
  const press = button("Try now", () => {
    tried = id
    go("#review")
  })
  press.ariaLabel = `Try ${item.title} now`
  return h(
    "li",
    {},
    h("div", {}, h("strong", {}, item.title), h("small", {}, about.filter(Boolean).join(" · "))),
    press,
  )
}

/** answers are only on this device: now and then the app says so */
function reminder() {
  const since = app.events.length - app.exported
  if (since < 200) return undefined
  return h(
    "p",
    { className: "note" },
    `${many(since, "answer")} are only on this device. `,
    button("Save a backup", exportEvents, "plain"),
  )
}

const chosenCollections = (): Collection[] => {
  const all = app.sites.flatMap(collectionsOf)
  return app.chosen.map(
    (id) => all.find((c) => c.id === id) ?? { id, title: id.split("/").at(-1)!, count: 0 },
  )
}

function chosenRow({ id, title }: Collection) {
  const cards = app.cardsOf(id)
  const begun = cards.filter((card) => app.states.get(card.id)?.begun !== undefined).length
  const remove = button(
    "Remove",
    () => {
      void during(remove, "Removing…", async () => {
        await app.choose(app.chosen.filter((other) => other !== id))
        today()
        say(`${title} is removed. Your answers are kept.`)
      })
    },
    "plain",
  )
  remove.ariaLabel = `Remove ${title}`
  return h(
    "li",
    {},
    h(
      "div",
      {},
      h("strong", {}, title),
      h("small", {}, `${begun} of ${cards.length} begun`),
      groundwork(id, title),
    ),
    remove,
  )
}

/** what a collection builds on and the learner has not chosen */
function groundwork(id: string, title: string) {
  const missing = app.missingFor(id)
  if (!missing.length) return undefined
  const names = missing.slice(0, 3).map(({ title }) => title)
  if (missing.length > names.length) names.push(`${missing.length - names.length} more`)
  const add = button(
    missing.length > 1 ? "Add them" : "Add it",
    () => {
      void during(add, "Adding…", async () => {
        await app.choose([...app.chosen, ...missing.map(({ id }) => id)])
        today()
        say(`Added what ${title} builds on. New cards from there come first.`)
      })
    },
    "plain",
  )
  add.ariaLabel = `Add what ${title} builds on`
  return h("small", { className: "groundwork" }, `Builds on ${listed(names)}. `, add)
}

// the choice of collections

function welcome() {
  show(
    heading("Remember what you read"),
    h(
      "p",
      { className: "lead" },
      "Work through the exercises and flashcards of the MathStruct sites. Each comes back just before you would forget it.",
    ),
    h(
      "p",
      {},
      "There is no account. When you add something, this app keeps it and your answers in this browser, and sends them nowhere.",
    ),
    h("h2", {}, "Choose where to begin"),
    choice(),
  )
}

const add = () =>
  show(heading("Add a collection"), choice(), h("p", {}, link("Done", "#", "button")))

function choice() {
  const place = h("div", {}, h("p", { role: "status" }, "Looking at the sites…"))
  void (async () => {
    const found = await Promise.allSettled(known.map(getSite))
    const sites = found.flatMap((site) =>
      site.status === "fulfilled" && site.value ? [site.value] : [],
    )
    const failed = found.some(({ status }) => status === "rejected")
    place.replaceChildren(
      ...(failed ? [h("p", { className: "note" }, "Some sites could not be reached.")] : []),
      ...(sites.length || failed ? [] : [h("p", {}, "No site offers anything yet.")]),
      ...sites.map(siteChoice),
    )
  })()
  return place
}

function siteChoice(site: Site) {
  const row = ({ id, title, description, count }: Collection) => {
    const there = () => app.chosen.includes(id)
    const press = button("", () => {
      const adding = !there()
      void during(press, adding ? "Adding…" : "Removing…", async () => {
        const others = app.chosen.filter((other) => other !== id)
        await app.choose(adding ? [...others, id] : others, new Map([[site.list.site, site]]))
        const start = link("Start", "#review")
        if (adding) say(`${title} is added. `, start)
        else say(`${title} is removed. Your answers are kept.`)
      }).then(label)
    })
    const label = () => {
      press.textContent = there() ? "Remove" : "Add"
      press.className = there() ? "plain" : ""
      press.ariaLabel = `${press.textContent} ${title}`
    }
    label()
    const about = [many(count, "item"), description].filter(Boolean).join(" · ")
    return h("li", {}, h("div", {}, h("strong", {}, title), h("small", {}, about)), press)
  }
  return h(
    "section",
    {},
    h("h3", {}, outside(site.list.title, addressOf(site.list.site) + "/")),
    h("ul", { className: "rows" }, ...collectionsOf(site).map(row)),
  )
}

// the review

const names: Record<string, string> = { again: "Again", hard: "Hard", good: "Good", easy: "Easy" }
/** cards put off are asked again once the learner says so */
let askPutOff = false
/** what the keys do now */
let keys: Record<string, () => void> = {}

function review() {
  const chosen = tried && app.open().find(({ id }) => id === tried)
  if (chosen) return ask(chosen)
  tried = undefined
  const queue = app.queue()
  const card = queue[0]
  if (!card) return go("#")
  if (card.putOff && !askPutOff)
    return show(
      heading(`${many(queue.length, "card")} put off`),
      h("p", {}, "That was everything else for today."),
      button(
        "Ask them now",
        () => {
          askPutOff = true
          review()
        },
        "primary",
      ),
      link("Leave them for tomorrow", "#", "button"),
    )
  ask(card, queue.length)
}

/** the time the card was in view */
function stopwatch() {
  let [sum, since] = [0, document.hidden ? 0 : performance.now()]
  const turn = () => {
    if (document.hidden && since) [sum, since] = [sum + performance.now() - since, 0]
    else if (!document.hidden && !since) since = performance.now()
  }
  document.addEventListener("visibilitychange", turn)
  return () => {
    document.removeEventListener("visibilitychange", turn)
    return Math.round(sum + (since ? performance.now() - since : 0))
  }
}

const whyAsked = ({ id, why, changed }: Asked) =>
  [
    why === "new" && "New",
    why === "open" && `Still open, since ${dateOf(app.states.get(id)!.openSince!)}`,
    changed && "Its text has changed since your last answer",
  ]
    .filter(Boolean)
    .join(". ")

/** `left` in the day's queue; none for one from the list of open ones */
function ask(card: Asked, left?: number) {
  const home = left === undefined ? "#open" : "#review"
  const { item, page, gap } = card
  const { lang } = page
  const stop = stopwatch()
  let hints = 0

  /** `seed` of a program card, which stays and shows what was right; the others make way */
  const answer = async (given: Answer, seed?: number) => {
    keys = {}
    for (const button of main.querySelectorAll("button")) button.disabled = true
    const seen = { hints, ms: stop(), ...(seed === undefined ? {} : { seed }) }
    const event = await app.answer(card, given, seen).catch((error: Error) => {
      say(`Your answer could not be stored: ${error.message}`)
      throw error
    })
    const undo = () =>
      void app.undo(event).then(() => {
        say("Taken back.")
        if (home === "#open") tried = undefined
        go(home)
      })
    const due = app.states.get(card.id)?.due
    const said =
      given === "not-now"
        ? "Put off to the end."
        : given === "unknown-hidden"
          ? `Kept hidden. It comes back ${inDays(due!)}.`
          : `${names[given]}: ${inDays(due!)}.`
    const next = () => {
      tried = undefined
      go(home === "#open" || app.queue().length ? home : "#")
    }
    // unless the learner has gone elsewhere meanwhile
    if (location.hash === "#review") {
      if (seed === undefined) next()
      else if (bar.isConnected) {
        const on = button("Next", () => (say(), next()), "primary")
        bar.replaceChildren(on)
        on.focus({ preventScroll: true })
        keys[" "] = () => on.click()
      }
    }
    say(`${said} `, button("Undo", undo, "plain"))
    keys.z = undo
  }

  /** runs a program card, which gives the grade itself */
  const run = async () => {
    const [seed] = crypto.getRandomValues(new Uint32Array(1)) as unknown as [number]
    const failed = (why: string) => {
      console.error(why)
      back.replaceChildren(h("p", { role: "status" }, "This card does not run here."))
    }
    reveal.remove()
    back.hidden = false
    try {
      const answered = (grade: Answer) => void answer(grade, seed)
      const frame = await frameFor(item, { seed, lang }, { answered, failed })
      if (!back.isConnected) return
      back.replaceChildren(frame)
      frame.focus({ preventScroll: true })
    } catch (error) {
      failed(String(error))
    }
  }

  const back = h("div", { className: "back", hidden: true })
  const front = h("div", {}, published(item.front, lang))
  if (gap)
    for (const place of front.querySelectorAll<HTMLElement>("[data-gap]"))
      if (place.dataset.gap === String(gap)) {
        place.classList.add("asked")
        // nor is it read aloud; a formula is read from its MathML, which has no gaps
        for (const read of [place, place.closest(".katex")?.querySelector(".katex-mathml")])
          read?.setAttribute("aria-hidden", "true")
      }

  const hintList = h("div", { className: "hints" })
  const hint = button("Hint", () => {
    hintList.append(h("h2", {}, "Hint"), published(item.hints[hints++]!, lang))
    hint.hidden = hints === item.hints.length
    if (hint.hidden) reveal.focus()
  })
  hint.hidden = !item.hints.length

  const play = item.ask === "play"
  const long = item.ask === "solve" || item.ask === "prove"
  const reveal = button(
    { solve: "Show solution", prove: "Show proof", play: "Start" }[item.ask as string] ??
      "Show answer",
    () => {
      // by the learner's hand, so that a card that hangs does not do so at each start of the app
      if (play) return void run()
      const { at } = app.now()
      const due = dueAfter(app.historyOf(card.id), card.id, at, grades)
      front.classList.add("shown")
      for (const read of front.querySelectorAll(".asked, .katex-mathml"))
        read.removeAttribute("aria-hidden")
      back.append(...(item.back ? [published(item.back, lang)] : []))
      back.hidden = !item.back
      bar.replaceChildren(
        h(
          "div",
          { className: "grades", role: "group", ariaLabel: "How well did you know it?" },
          ...grades.map((grade) =>
            h(
              "button",
              { type: "button", onclick: () => void answer(grade) },
              names[grade]!,
              h("small", {}, inDays(due[grade]).replace(/^in /, "")),
            ),
          ),
        ),
      )
      keys = Object.fromEntries(grades.map((grade, i) => [i + 1, () => void answer(grade)]))
      const first = item.back ? back : front
      first.tabIndex = -1
      first.focus({ preventScroll: true })
    },
    "primary",
  )
  const hide = button("Don’t know, keep it hidden", () => void answer("unknown-hidden"))
  const bar = h(
    "div",
    { className: "bar" },
    reveal,
    hint,
    item.hidden && hide,
    left === undefined
      ? link("Back to the list", "#open", "button plain")
      : button("Not now", () => void answer("not-now"), "plain"),
  )
  // of an open one the hint is offered first (Q-ADR-0011 §2)
  if (card.why === "open" && item.hints.length) {
    hint.className = "primary"
    reveal.className = ""
    bar.prepend(hint)
  }
  const about = whyAsked(card)
  // before the solution of an open one, what it builds on (Q-ADR-0011 §2)
  const needs = card.why === "open" ? app.requiredBy(page.id) : []
  show(
    h(
      "p",
      { className: "where" },
      outside(page.title, addressOf(page.id)),
      left !== undefined && h("span", {}, `${left} left`),
    ),
    // a flashcard's title is its front, and may be long; an exercise's is its number
    heading(long ? item.title : "Card", long ? "" : "unseen"),
    about ? h("p", { className: "about" }, about) : undefined,
    h("article", {}, front, hintList, back),
    needs.length > 0 &&
      h(
        "aside",
        {},
        h("h2", {}, "It builds on"),
        h(
          "ul",
          {},
          ...needs.map(({ id, title, cards, begun }) =>
            h(
              "li",
              {},
              outside(title, addressOf(id)),
              cards > 0 && h("small", {}, ` ${begun} of ${cards} cards begun`),
            ),
          ),
        ),
      ),
    bar,
  )
  keys = {
    " ": () => reveal.click(),
    h: () => hint.hidden || hint.click(),
    n: () => left !== undefined && void answer("not-now"),
  }
}

document.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || location.hash !== "#review") return
  const target = event.target as HTMLElement
  if (target.closest("input") || (event.key === " " && target.closest("button, a, summary"))) return
  const act = keys[event.key]
  if (!act) return
  event.preventDefault()
  act()
})

// the settings

async function exportEvents() {
  if (!app.store) return
  const text = await app.store.export()
  const url = URL.createObjectURL(new Blob([text], { type: "application/jsonl" }))
  const day = new Date().toISOString().slice(0, 10)
  h("a", { href: url, download: `mathstruct-learning-${day}.events.jsonl` }).click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  await app.set("exported", app.events.length)
  say("The backup is in your downloads.")
}

const file = h("input", { type: "file", hidden: true, id: "file" })
file.onchange = async () => {
  const chosen = file.files?.[0]
  if (!chosen) return
  try {
    const { added, known, differing, bad } = await app.import(await chosen.text())
    await settings()
    const problems = [
      bad.length && `${many(bad.length, "line")} could not be read (${bad[0]})`,
      differing.length && `${differing.length} differ from what is here, which was kept`,
    ].filter(Boolean)
    say(`${many(added, "new answer")}, ${known} known already. ${problems.join(". ")}`)
  } catch (error) {
    say((error as Error).message)
  }
  file.value = ""
}

async function settings() {
  const lasting = (await navigator.storage?.persisted?.()) ?? false
  const number = h("input", {
    ...{ type: "number", id: "new", min: "0", max: "100", inputMode: "numeric" },
    value: String(app.newPerDay),
  })
  number.onchange = () => {
    const value = Math.min(100, Math.max(0, Math.trunc(Number(number.value) || 0)))
    number.value = String(value)
    void app.set("newPerDay", value)
  }
  const lost = app.unchosen
  const restore = button("Add them", () => {
    void during(restore, "Adding…", async () => {
      const sites = new Map<string, Site>()
      for (const id of known.filter((site) => lost.some((page) => page.startsWith(`${site}/`)))) {
        const site = await getSite(id)
        if (site) sites.set(site.list.site, site)
      }
      const offered = new Set([...sites.values()].flatMap(collectionsOf).map(({ id }) => id))
      await app.choose([...app.chosen, ...lost.filter((id) => offered.has(id))], sites)
      await settings()
    })
  })
  const question = h(
    "dialog",
    {},
    h("p", {}, "Delete your answers, your collections and your settings from this browser?"),
    button("Delete everything", async () => {
      await app.delete()
      location.hash = ""
      location.reload()
    }),
    button("Keep them", () => question.close(), "plain"),
  )
  show(
    heading("Settings"),
    app.store && h("label", { htmlFor: "new" }, "New cards a day"),
    app.store && number,
    h("h2", {}, "Your answers"),
    h(
      "p",
      {},
      app.events.length
        ? `${many(app.events.length, "answer")} so far, kept only in this browser. `
        : "Nothing is stored yet. ",
      app.events.length > 0 &&
        (lasting
          ? "The browser has promised not to clear them by itself."
          : "The browser may clear them if space runs low or after a long pause, so save a backup now and then."),
    ),
    lost.length > 0 &&
      h(
        "p",
        { className: "note" },
        `Some are from ${many(lost.length, "page")} not in your collections. `,
        restore,
      ),
    h(
      "p",
      { className: "buttons" },
      app.events.length > 0 && button("Save a backup", exportEvents),
      button("Load a backup", () => file.click()),
      app.store && button("Delete everything", () => question.showModal(), "plain"),
    ),
    file,
    question,
    h("h2", {}, "About"),
    h(
      "p",
      {},
      "The cards are from the notes of ",
      outside("mathstruct.org", "https://mathstruct.org/"),
      ". The dates are by FSRS, a model of forgetting. ",
      outside("The code", "https://github.com/MathStruct/Learning"),
      " is open. ",
      link("The storage trial", "trial.html"),
      " has moved to its own page.",
    ),
  )
}

// which screen

/** to a screen, leaving what was said; a link clears it */
function go(hash: string) {
  if ((location.hash || "#") !== hash) history.pushState(null, "", hash)
  route()
}

function route() {
  keys = {}
  const screens: Record<string, () => unknown> = {
    "#review": review,
    "#add": add,
    "#settings": settings,
    "#open": open,
  }
  void (screens[location.hash] ?? today)()
}
addEventListener("hashchange", () => {
  say()
  askPutOff = false
  tried = undefined
  route()
})

/** in the middle of a card nothing is changed under the learner's hands */
const idle = () => location.hash === "" || location.hash === "#"
let day = app.now().today
document.addEventListener("visibilitychange", async () => {
  if (document.hidden) return
  await app.reload()
  const { today } = app.now()
  if (idle() || (today !== day && location.hash === "#review")) route()
  day = today
})

route()
if (app.store) {
  void app.keepOffline()
  void app.refresh().then((changed) => changed && idle() && route())
}
