---
date: 2026-12-30
governs: [server/appDesk.ts, shared/operations.ts, OP-1, OP-2, OP-3, OP-4, OP-5]
---

# tsukibito changes the app with one tool that the user can undo

## Context

The user wants tsukibito to do everything by talk that the Claude app does by talk, not a fixed few things. Every tool costs tokens with every message, and every question costs the user a look.

## Decision

- One tool, `operate_app`, takes a list of steps. A table in `server/appDesk.ts` has all of them.
- What can be taken back happens at once, and the conversation offers to undo it. Deleting, rules, what experts can reach, models and limits need a yes each time.
- Permissions, accounts, suppliers and where data goes are out of reach. So is each new setting until somebody puts it into the table.
- Only a message of the user leads to a change. Experts don't have the tool.

## Cost

About 290 tokens more with every message to tsukibito. Each new button also has to go into the table.

## Rejected

- **A tool for each change.** 46 of them took 3,101 tokens.
- **A tool that the model has to search for.** The user waits for one more call of the model.
- **A question before each change.** The user would press twice for what one button does.
- **Letting the automatic mode decide.** It judges a step, not a rule that lasts.

## Reopen when

Changes are undone so often that a question would have been better.
