---
date: 2026-12-27
governs: [server/inquiries.ts, ASK-2, ASK-3]
---

# A question to the user ends the reply

## Context

The user wants to decide on cards with choices and a recommendation, in any order, while other work goes on. An answer can take days, and the app can be closed meanwhile. Permissions are different: a command waits for one in the middle of a reply.

## Decision

- A question with choices is kept by the app, and the reply that asks it ends. The answer goes out as the next message.
- A conversation has one open card. A new one replaces it.
- Only what the user picks or writes on the card answers it. The app never takes a message for an answer.

## Cost

The model must follow the instruction to end its reply. Nothing stops it from going on without the answer. Each answer begins a new reply, which sends the conversation again.

## Rejected

- **The tools of the SDKs.** `AskUserQuestion` of Claude and `ask_user` of Copilot hold the reply until there is an answer. Each has a form of its own, and neither has a table to pick rows from.
- **A tool of our own that waits.** The question would be lost when the app closes, and the user couldn't write to that conversation meanwhile.
- **Questions in the text only.** An answer in the next message can't be told from another subject, and a model may take one for the other.

## Reopen when

Models often go on without the answer, or both SDKs can end a reply with a question.
