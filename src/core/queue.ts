/** What to ask today. The order is this app's own; the dates are Q-SPEC-003's. */
import type { Day, ItemState } from "./dates.ts"
import { cardOf, type Question } from "./items.ts"

export interface Asked extends Question {
  why: "due" | "open" | "new"
  /** its text is not what was graded last (§7.7) */
  changed: boolean
}

export interface QueueOptions {
  today: Day
  /** how many items may be begun in a day */
  newPerDay: number
}

/**
 * First what is due, the longest overdue first, open items among it; then new items in the order of
 * the decks; last what was put off today. Of a card with gaps one is asked a day, since each shows
 * the others.
 */
export function queueOf(
  questions: readonly Question[],
  states: ReadonlyMap<string, ItemState>,
  { today, newPerDay }: QueueOptions,
): Asked[] {
  const unique = [...new Map(questions.map((q) => [q.id, q])).values()]
  const stateOf = ({ id }: Question): ItemState => states.get(id) ?? { open: 0 }

  // begun today, in whatever deck
  const begun = [...states.values()].filter((state) => state.begun === today).length
  const answered = new Set<string>()
  for (const [id, state] of states)
    if (state.graded === today || state.opened === today) answered.add(cardOf(id))

  const due = unique
    .filter((q) => (stateOf(q).due ?? Infinity) <= today)
    .sort((a, b) => stateOf(a).due! - stateOf(b).due!)
  const fresh = unique.filter((q) => stateOf(q).begun === undefined)

  const taken = new Set(answered)
  const oneOfEach = (list: readonly Question[], most = Infinity): Question[] => {
    const found: Question[] = []
    for (const question of list) {
      if (found.length >= most) break
      const card = cardOf(question.id)
      if (taken.has(card)) continue
      taken.add(card)
      found.push(question)
    }
    return found
  }
  const asked = [...oneOfEach(due), ...oneOfEach(fresh, Math.max(0, newPerDay - begun))].map(
    (question): Asked => {
      const { open, begun, hash } = stateOf(question)
      return {
        ...question,
        why: begun === undefined ? "new" : open ? "open" : "due",
        changed: hash !== undefined && hash !== question.hash,
      }
    },
  )
  const putOff = (q: Question) => {
    const { deferred } = stateOf(q)
    return deferred?.day === today ? deferred.order : -1
  }
  return asked.sort((a, b) => putOff(a) - putOff(b))
}
