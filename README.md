# MathStruct Learning

The learning app for the MathStruct sites, to run at <https://learning.mathstruct.org>: it will ask
flashcards, exercises and theorems from all of them, and say when to look at each again. It has no
server, no account and no analytics; a learner's history stays on their device, and can be exported.

**So far** there is the core (`src/core/`) and a page that tries whether a browser, a phone's above
all, keeps the history reliably (`src/web/`). There is nothing to learn with it yet.

## The parts

| where                 | what                                                                                   |
| --------------------- | -------------------------------------------------------------------------------------- |
| `src/core/events.ts`  | the history as events, and the file they are exchanged in                              |
| `src/core/dates.ts`   | when each item is due, by FSRS-6; computed from the events, not stored                 |
| `src/core/items.ts`   | what the sites publish                                                                 |
| `src/core/queue.ts`   | what to ask today                                                                      |
| `src/core/store.ts`   | the history in SQLite                                                                  |
| `src/web/`            | the storage trial: SQLite in a worker, in the browser's private files (`opfs-sahpool`) |
| `test/histories.json` | histories and the dates that must follow, for every program that computes dates        |

The formats are specified with the engine of the sites:
[Q-SPEC-003 Items, Decks and Events](https://github.com/MathStruct/Icosahedrite/blob/main/vault/Project/Specifications/Q-SPEC-003%20Items%2C%20Decks%20and%20Events.md).
The decisions behind them are there too (Q-ADR-0011 to Q-ADR-0013), and the backlog (section F).

## Working on it

Node 22.18 or newer. `npm install`, then

- `npm run check`: types and formatting
- `npm test`: the core
- `npm run build`: the page, into `dist/`; serve that folder with any web server
- `npm run test:browser`: the page in Chromium, after a build; needs Playwright

A push to `main` deploys `dist/` to GitHub Pages.
