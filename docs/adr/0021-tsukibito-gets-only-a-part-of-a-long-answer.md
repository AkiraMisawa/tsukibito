---
date: 2026-12-27
governs: [server/appMessages.ts, server/chatStore.ts, TOKEN-2]
---

# tsukibito gets only a part of a long answer

## Context

tsukibito gets the answers of experts with its next message, and every later message sends them again. Three answers of 8,000 characters made one message of 24,600 characters. The screen rebuilt the answers from that message, so nothing could be left out of it.

## Decision

The app cuts long answers when it gives them to tsukibito. All of them together take at most 4,000 characters beside a message of the user, and 12,000 where tsukibito goes on because of them. The beginning and the end stay, and short answers stay whole.

Before it sends the part, the app saves the whole answer in a file of its own, which the message names. The user always sees the whole answer. tsukibito reads the rest with `read_request`.

## Cost

tsukibito can miss what stands in the middle of a long answer. The screen depends on a file beside the history of the SDK, or shows only the part.

## Rejected

- **A summary by a model.** It takes one more call for each answer, and can change a figure.
- **Only the conclusion that the expert leaves.** It can be older than the answer, and a question to the user isn't in it.
- **Showing the answer from the conversation of the expert.** That goes on or is deleted, so the screen would show another answer.

## Reopen when

tsukibito overlooks something in a long answer, or reads the rest most of the time.
