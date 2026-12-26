---
date: 2026-12-26
governs: [server/requests.ts, REQ-1, EXPERT-8, TOKEN-2]
---

# Every request to an expert is its own conversation

## Context

The user sends the same kind of request many times, wants to look back on them, and wants to talk to an expert directly as well as through tsukibito. Each message sends the whole conversation again, so long ones are expensive.

## Decision

tsukibito gives work to an expert by starting a separate conversation, which the user can open and continue like any other. Only the answer returns to tsukibito. Each request has a title, a state and a conclusion of one line.

## Cost

An expert knows nothing about earlier requests unless it looks them up, and tsukibito has to repeat the background each time. The app keeps the state of requests itself, because the SDK doesn't know them.

## Rejected

- **Sub-agents of the SDK (`customAgents`).** They work, but inside the conversation of tsukibito. The user could neither open such a request nor list it (tried with version 1.0.34).
- **One long conversation per expert.** Unrelated requests would mix, and each would pay for all the ones before it.

## Reopen when

The SDK can run a sub-agent in a conversation that can be listed and continued on its own.
