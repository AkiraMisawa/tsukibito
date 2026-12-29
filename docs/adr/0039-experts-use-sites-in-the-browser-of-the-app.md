---
date: 2026-12-29
governs: [server/browsers.ts, server/browserTools.ts, server/webPage.ts, desktop/view.ts, WEB-9, WEB-10, WEB-11]
---

# Experts use sites in the browser of the app

## Context

Some pages show nothing without scripts or a sign-in, so fetching their text isn't enough. A model that operates such a page acts in the name of the user, and what the page says could mislead it.

## Decision

- tsukibito and the experts use sites only in the browser beside the conversation, where the user sees every step and can take over.
- To read a site there is a permission of its own, apart from the one for fetching pages. It never covers what may change something on the site: that needs a yes each time.
- Only the user signs in. The model can't write into a field for a password, and the sign-ins stay in the memory of the app.
- Once the user has signed in anywhere, no judge decides whether a site may be read.

## Cost

- The user signs in again after each start of the app.
- A link that changes something counts as reading, because the app can't tell.
- Without the desktop app, there is no such browser.

## Rejected

- **The browser of the user, through an extension or its debugging port.** The model would reach everything that the user is signed in to there.
- **One permission for fetching and for the browser.** What was allowed for public text would then open what a site shows only to the user.

## Reopen when

Signing in after each start turns out to be too much.
