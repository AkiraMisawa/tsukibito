---
date: 2026-12-29
governs: [web/unfinished.ts, web/useSaveOnLeave.ts, web/useOverview.ts, web/place.ts, SCREEN-14, SCREEN-23, SCREEN-24]
---

# Unfinished input lives outside of the pages

## Context

A page that goes away takes its React state along. Four mechanisms kept what the user had typed, each for one form. Nine forms lost it.

## Decision

- The server holds the data, the address what is open, and localStorage how the user likes to see it.
- `web/unfinished.ts` holds what is typed but not sent or saved. What is new lasts over a restart. A change to something that exists lasts until a reload, with what it began from.
- A field without a save button saves when it is left.
- Secrets, searches and fields for one word are not kept.
- The rest is state of its component, without a library.

## Cost

Each form names its place and has to finish it, or old text comes back. A form that changes the type of a value needs a new name, because drafts outlive updates. With two windows, the last one to type counts after a restart.

## Rejected

- **One rule for all fields.** Fields that save by themselves would have drafts, and secrets would lie in localStorage.
- **Redux.** It is for data that many parts of a screen change. Here the server has that.
- **Zustand.** It would replace 80 lines of `web/unfinished.ts`, not the rules above.

## Reopen when

Pages share two or three more states of their own, or typing is measured to be slow because of what renders.
