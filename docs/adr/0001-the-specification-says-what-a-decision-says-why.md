---
date: 2026-12-26
governs: [test/specs.ts, test/decisions.ts, test/decisions.test.ts, test/pull-request.ts]
---

# The specification says what, a decision says why

## Context

AI tools write most of this code, and each session starts without knowing the last one. They need to learn what must stay true and why, in few tokens. ex-grid, by the same author, keeps both in its decision records and edits them in place. On the day of this decision it had 379 of them, the longest with 11,800 words.

## Decision

- `SPEC.md` alone says what the app does now. Every line has a passing test, and every test names a line.
- A file in `docs/adr/` says why something was built this way. It has at most 250 words, and its text never changes. A new decision replaces it.
- The header of a decision names what it governs, and is kept up to date.

`npm test` checks all of this.

## Cost

Small choices leave no reason behind. A change of mind takes a new file, even if only half of the old one is wrong.

## Rejected

- **Decisions that also specify behavior, as in ex-grid.** Two places would say what the app does, and only one of them can be tied to the tests.
- **Decisions that are edited in place.** Notes about each change pile up until the current state is hard to find.
- **No decisions at all.** A tool that doesn't know the reason for something odd removes it.

## Reopen when

Decisions are often replaced within weeks. They would then be too detailed to be frozen.
