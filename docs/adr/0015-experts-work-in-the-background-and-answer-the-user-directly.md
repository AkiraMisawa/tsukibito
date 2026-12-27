---
date: 2026-12-27
governs: [server/agent.ts, server/dispatcher.ts, EXPERT-3, EXPERT-16, REQ-6, REQ-7]
---

# Experts work in the background and answer the user directly

## Context

An expert can work for many minutes. tsukibito used to wait for it inside a tool call: the conversation was blocked, and closing the app lost the work. Everything runs on the user's computer, and tokens are scarce.

## Decision

Asking an expert returns at once. The app shows the answer in the conversation that asked, without a call of tsukibito's model. tsukibito gets it with the next message. It goes on by itself only if it has set `follow_up`.

The app keeps what is in progress in a file and goes on with it at the next start. It also enforces how many requests are in progress at once.

## Cost

The app has a queue of its own, which has to survive a crash. If tsukibito forgets `follow_up`, the user has to ask for the next step. After a restart, the model may repeat a step that had just ended.

## Rejected

- **tsukibito replies to every answer.** Each reply sends its whole conversation again. In a user's published test of Claude's Projects, the coordinating conversation used 56% of the tokens.
- **Background agents of the SDKs.** They belong to the conversation of tsukibito, so the user could neither open nor list them, as in 0005.
- **Asking the model to limit itself.** Nothing would hold it to that.

## Reopen when

Work can run on a server, or both SDKs go on with background work after a restart.
