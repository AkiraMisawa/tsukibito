---
date: 2026-12-30
governs: [server/appDesk.ts, server/appActions.ts, shared/operations.ts, OP-1, OP-2, OP-3, OP-4, OP-5, OP-8, OP-11]
---

# Whoever works on a request can offer a change of the app

## Context

Only tsukibito could change the app, when a message of the user said so. An expert that lacked a repository could only write that. The user then had to find out where to add it.

## Decision

- One tool, `operate_app`, takes a list of steps. The common ones have names in `server/appDesk.ts`. The rest uses the routes of the screens that have the mark `byTalk()`.
- When a message of the user to tsukibito says so, what can be undone happens at once. Deleting, rules, reach, models and limits need a yes each time.
- Without such a message, and for whoever works on a request, every change needs a yes on a card. The request then goes on by itself.
- The review agent doesn't have the tool, because it reads what strangers write.
- A test fails for a route with neither a mark nor a reason. Permissions, accounts and where data goes have a reason.

## Cost

An expert that has read something harmful can ask for a harmful change. Only the user's look at the card prevents it.

## Rejected

- **Only links to the settings.** The user does each step, and tells the expert to go on.
- **A tool that only adds repositories.** What is missing next would need another one.
- **Letting the automatic mode decide.** It judges a step, not a change that lasts.

## Reopen when

Users agree without reading the card, or decline most offers.
