# Flaptap 2: progress note

Branch `feat/flaptap-2`, started from the checkpoint `cad0e71`. Delete this file at release.

| Phase | State |
| --- | --- |
| 0 Checkpoint, isolated test server, `npm test` | done |
| 1 One route list, practice ledger, security | done |
| 2 Shell split, new navigation, features load on demand | done |
| 3 Home (`backend/src/modules/home`, `frontend/home`) | done, needs the browser walkthrough |
| 4 Speaking, Phrases, Progress, Settings | done, needs the browser walkthrough |
| 5 Compact headers in the older tools, unused styles and functions | open |
| 6 Browser suites, full audit, AGENTS.md, README, release | open |

## How to go on

1. `npm run build && npm test`
2. `npm run audit:screens -- --quick`
3. The browser suites in `scripts/*_e2e.js` still expect the old shell in places.

## Decisions worth knowing

- Minutes are measured (`practice_days`), never estimated. Older totals were guesses and are not carried over; finished videos, lessons and words are.
- The browser keeps no session token. The cookie is the only session; the API still accepts a Bearer token.
- A page lives in `frontend/<feature>/page.html` and is assembled by `renderFrontendPage()`. Its styles and scripts are listed once, in the `<template data-feature>` of `index.html`.
- All page names, addresses and old addresses live in `frontend/shell/routes.js`, which the server reads too.
