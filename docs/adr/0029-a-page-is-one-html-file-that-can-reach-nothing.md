---
date: 2026-12-28
governs: [server/pages.ts, web/PageView.tsx, PROJ-42, SAFE-27]
---

# A page is one HTML file that can reach nothing

## Context

Experts write pages with scripts, such as one to try numbers out. What they write can come from a web page or a mail of somebody else, and the results of a project hold figures that must stay in the company.

## Decision

- A page is a single HTML file, with its data, styles and scripts in it.
- It runs in a frame with an origin of its own, with a `Content-Security-Policy` and an empty `Connection-Allowlist`. There are no exceptions, not for one page either.
- The app takes from it only what is wrong with it and the words that the user has marked, as text that anybody could have written.

## Cost

A page can't load a library, so a model writes more itself. New data needs a new version. Chromium knows `Connection-Allowlist` since version 152. In other browsers, a page could still send what stands in it by WebRTC.

## Rejected

- **Only the `Content-Security-Policy`.** WebRTC, `dns-prefetch` and links to other pages got through, tried with Chrome 159 and Electron 45.
- **Taking WebRTC away by a script.** A frame within the page has it again, and `document.write` in two parts got one past the filter.
- **Libraries from a public server.** The company's network may not reach it, and the address of a request can carry data.

## Reopen when

Experts often fail because a library is missing, or a page has to read a file of the project again.
