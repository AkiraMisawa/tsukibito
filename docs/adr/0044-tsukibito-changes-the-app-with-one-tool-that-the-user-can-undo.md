---
date: 2026-12-30
governs: [server/appDesk.ts, server/appActions.ts, shared/operations.ts, OP-1, OP-2, OP-3, OP-4, OP-5, OP-8]
---

# tsukibito changes the app with one tool that the user can undo

## Context

The user wants to ask tsukibito for everything that the screens can do, also for what comes later. Every tool costs tokens with every message, and every question costs the user a look.

## Decision

- One tool, `operate_app`, takes a list of steps.
- The common ones have names in `server/appDesk.ts`. What can be taken back happens at once, with a button to undo it. Deleting, rules, reach, models and limits need a yes each time.
- For the rest, tsukibito looks up the routes of the screens. A route needs only the mark `byTalk()`. Each use needs a yes.
- A test fails for a route with neither a mark nor a reason. Permissions, accounts and where data goes have a reason.
- Only a message of the user leads to a change. Experts don't have the tool.

## Cost

About 310 tokens more with every message to tsukibito. Looking up takes one more call of the model, and 1,500 tokens.

## Rejected

- **A tool for each change.** 46 of them took 3,101 tokens.
- **Only steps with names.** Each new button would be out of reach until somebody thinks of it.
- **Only routes.** Every change would need a yes and one more call.
- **Letting the automatic mode decide.** It judges a step, not a rule that lasts.

## Reopen when

Changes are undone so often that a question would have been better.
