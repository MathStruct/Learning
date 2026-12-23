# AGENTS.md

Instructions for coding agents; [README.md](README.md) says what is where.

- **The contract** is Q-SPEC-003 in `MathStruct/Icosahedrite` (`vault/Project/Specifications/`).
  Moonkale is to read the same files. A change to a format or a date is a change to the
  specification first, and to `test/histories.json`.
- **A learner's history is never lost or sent.** Events are only added. Nothing is stored before the
  learner starts something; no request goes anywhere but to the app's own files and the sites' items.
- **`src/core/` knows no browser**: no DOM, no storage of its own, no clock but what it is given.
- **What the sites publish cannot run here**: the content policy in `src/web/index.html` allows no
  script but the app's own. Do not loosen it.
- **Before a commit**: `npm run check`, `npm test`, `npm run build`, `npm run test:browser`.
- Work happens on a branch and reaches `main`, which is deployed, by pull request.
- A commit message ends with what was not checked.
