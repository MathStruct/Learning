/** What follows from a history: when each item is due (Q-SPEC-003 §7). Nothing here is stored. */
import { FSRS6Algorithm, FSRS6_DEFAULT_WEIGHTS, FSRS6_MODEL_BOUNDS } from "ts-fsrs/models/fsrs-6"
import { inOrder, wallClock, type AnswerEvent, type AnyEvent } from "./events.ts"

/** the name of what dates are computed with (§7.9) */
export const scheduler = "fsrs-6/default/0.9"

// "false": no learning steps
const model = new FSRS6Algorithm([...FSRS6_DEFAULT_WEIGHTS], false, FSRS6_MODEL_BOUNDS)
const grades: Record<string, number> = { again: 1, hard: 2, good: 3, easy: 4, unknown: 1 }
const pauses = [1, 2, 4, 8, 16, 30]

/** a calendar day of the learner, counted from 1970; it begins at 4 in the morning */
export type Day = number
export const dayOf = (at: string): Day => Math.floor((wallClock(at) - 4 * 3_600_000) / 86_400_000)

export interface ItemState {
  /** the day it is to be asked; none if there was only a "not now" */
  due?: Day
  /** how many "don't know, keep it hidden" in a row; 0 if it is not open */
  open: number
  /** the day of the first of them */
  openSince?: Day
  /** the day of the last of them that counted */
  opened?: Day
  /** as the scheduler has it; none before the first grade */
  memory?: { stability: number; difficulty: number }
  /** the day of the last grade that counted */
  graded?: Day
  /** the day of the first answer other than "not now" */
  begun?: Day
  /** the last "not now": its day, and its place among all */
  deferred?: { day: Day; order: number }
  /** of the item as it was last graded */
  hash?: string
}

export const interval = (stability: number): number =>
  Math.min(3650, Math.max(1, Math.round(stability)))

/** the day an item would be due after each grade given at `at` */
export function dueAfter<Grade extends string>(
  events: readonly AnyEvent[],
  item: string,
  at: string,
  answers: readonly Grade[],
): Record<Grade, Day> {
  const answer = (given: string) => ({
    ...{ id: "\uffff", type: "answer", at, device: "", item, hash: "", answer: given },
  })
  return Object.fromEntries(
    answers.map((given) => [given, statesOf([...events, answer(given)]).get(item)!.due!]),
  ) as Record<Grade, Day>
}

/** the answers that count, in order: those not taken back */
export function answersOf(events: readonly AnyEvent[]): AnswerEvent[] {
  const undone = new Set(events.filter(({ type }) => type === "undo").map(({ event }) => event))
  return (events as AnswerEvent[])
    .filter(({ type, id }) => type === "answer" && !undone.has(id))
    .sort(inOrder)
}

/**
 * The state of each item that was answered. `current` gives the id an item has today, for pages that
 * have moved (`moved` in a site's list).
 */
export function statesOf(
  events: readonly AnyEvent[],
  current: (item: string) => string = (item) => item,
): Map<string, ItemState> {
  const states = new Map<string, ItemState>()
  answersOf(events).forEach(({ item, answer, at, hash }, order) => {
    const id = current(item)
    const grade = Object.hasOwn(grades, answer) ? grades[answer] : undefined
    if (!grade && answer !== "unknown-hidden" && answer !== "not-now") return
    let state = states.get(id)
    if (!state) states.set(id, (state = { open: 0 }))
    const day = dayOf(at)
    if (answer === "not-now") {
      state.deferred = { day, order }
      return
    }
    state.begun ??= day
    if (!grade) {
      // several on a day are one, as with grades
      if (state.open && day <= state.opened!) return
      if (!state.open) state.openSince = day
      state.open++
      state.opened = day
      state.due = day + pauses[Math.min(state.open, pauses.length) - 1]!
      return
    }
    state.open = 0
    state.hash = hash
    // a day that is not after the last one, as after a flight to the west, is still that day
    if (state.graded === undefined || day > state.graded) {
      const since = state.graded === undefined ? 0 : day - state.graded
      state.memory = model.next_state(state.memory ?? null, since, grade)
      state.graded = day
    }
    state.due = state.graded + interval(state.memory!.stability)
  })
  return states
}
