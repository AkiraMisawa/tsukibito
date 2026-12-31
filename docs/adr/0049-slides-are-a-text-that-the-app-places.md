---
date: 2026-12-31
governs: [shared/slides.ts, shared/slidePlaces.ts, server/slides.ts, PROJ-68]
---

# Slides are a text that the app places

## Context

Experts write slides that others get as a PowerPoint file. Before that, the user corrects and presents them in the app. A model that says where each box stands writes several times as much, and can't see that two overlap.

## Decision

- Slides are Markdown in a file `.slides`. A heading begins one. Tables, charts and diagrams are named, as in reports (0031).
- The app decides where everything stands, in points on a sheet as wide as that of PowerPoint. The screen and the file for PowerPoint use the same places.
- Nothing is measured for that. The width of a text is estimated, so that the server can tell a model at once what doesn't fit.

## Cost

- Nobody can move a box in the app, only in PowerPoint afterwards.
- An estimate is wrong now and then. It is on the safe side, so some slides have smaller text than they could.

## Rejected

- **HTML that the model writes.** It looks as the model likes, but can't become a PowerPoint file with charts and tables that others can edit.
- **Marp.** It also makes slides of Markdown, but its files for PowerPoint have pictures of the slides. With LibreOffice, others can edit them, but then the notes are lost.

## Reopen when

The user often moves things in PowerPoint that the app has placed.
