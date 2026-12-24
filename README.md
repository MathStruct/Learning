# MathStruct Learning

The learning app for the MathStruct sites, at <https://learning.mathstruct.org>: it asks the
exercises, flashcards and theorems that the sites publish, and brings each back when it is due. It
has no server, no account and no analytics. A learner's answers stay in their browser, and can be
saved as a file. It works without a network and can be installed.

Nothing is stored before the learner adds a collection. Then the app keeps the collection, its
styles, fonts and images, and the answers. It asks the sites for changes when it starts. Its only
other request is for the fonts of TikZ drawings, from cdn.jsdelivr.net, if a chosen page has any;
these drawings' labels may look wrong without a network.

## The parts

| where                     | what                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------- |
| `src/core/events.ts`      | the history as events, and the file they are exchanged in                          |
| `src/core/dates.ts`       | when each item is due, by FSRS-6; computed from the events, not stored             |
| `src/core/items.ts`       | what the sites publish                                                             |
| `src/core/queue.ts`       | what to ask today                                                                  |
| `src/core/collections.ts` | what can be chosen: decks and pages                                                |
| `src/core/paths.ts`       | what requires what, and the order that follows                                     |
| `src/web/main.ts`         | the screens                                                                        |
| `src/web/app.ts`          | what was chosen, the history, and what follows                                     |
| `src/web/library.ts`      | gets the sites' files and keeps them; the list of sites is here                    |
| `src/web/store.ts`        | the browser's IndexedDB                                                            |
| `src/web/program.ts`      | program cards: a site's module in a frame of its own; `frame.*` is what runs in it |
| `src/web/sw.ts`           | the service worker, for a life without a network                                   |
| `src/web/trial.*`         | the storage trial of December 2026, at `/trial.html`                               |
| `test/hostile.js`         | a program card that tries to get at the app and out to the network                 |
| `test/histories.json`     | histories and the dates that must follow, for every program that computes dates    |

A program card is code of a site. It cannot reach the app or the history, and what it asks of the
network is refused, but not all browsers refuse everything: it can open a connection
(`preconnect`), and in Chromium have a page prerendered and use WebRTC. It knows its own question and
what the learner does in it, no more. One that hangs stops the app in Firefox and WebKit until the
tab is closed; the answers before it are kept.

The formats are specified with the engine of the sites:
[Q-SPEC-003 Items, Decks and Events](https://github.com/MathStruct/Icosahedrite/blob/main/vault/Project/Specifications/Q-SPEC-003%20Items%2C%20Decks%20and%20Events.md).
The decisions behind them are there too (Q-ADR-0011 to Q-ADR-0013), and the backlog (section F).

## Working on it

Node 22.18 or newer. `npm install`, then

- `npm run check`: types and formatting
- `npm test`: the core
- `npm run build`: the app, into `dist/`; serve that folder with any web server
- `npm run test:browser`: the app and the trial in Chromium, after a build; needs Playwright

A push to `main` deploys `dist/` to GitHub Pages.
