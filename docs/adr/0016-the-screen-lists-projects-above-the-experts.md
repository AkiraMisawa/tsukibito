---
date: 2026-12-27
governs: [web/Roster.tsx, web/place.ts, web/ProjectPage.tsx, REQ-5, PROJ-2, PROJ-10]
---

# The screen lists projects above the experts

## Context

0009 lists only tsukibito and the experts on the left. Since 0015, several experts work at the same time on parts of one goal, and nothing showed those parts together. The user asked for projects like those of Claude, and chose this screen from a clickable sample.

## Decision

Projects have their own list above the experts. A project is a unit of its own, not an expert. Its page is a conversation with tsukibito, with its requests, one open request, or its files beside it.

What 0009 says about tsukibito and the experts stays: each has a face, a state and pages of its own, and tsukibito's page shows what needs the user everywhere.

## Cost

The list on the left is longer, and the user has to choose between a project and an expert before asking. A request of a project is found in two places. Below 1240 pixels the requests cover the conversation.

## Rejected

- **An expert as the project.** It would have needed no new screen, but the experts are lasting roles, and a goal needs several of them.
- **Requests in a conversation only.** The state of ten requests is lost between messages.

## Reopen when

The user works in projects only, or has more projects than fit on the screen.
