---
date: 2026-12-29
governs: [server/requests.ts, THREAD-7]
---

# Whoever takes over a thread begins a new conversation

## Context

With 0032, whoever gets a topic is in charge until it is done. If that was the wrong choice, the user wants to put someone else in charge without losing what the thread has reached.

A conversation belongs to one SDK, and has the instructions, tools and rights of one expert.

## Decision

The user can put someone else in charge while nobody is at work. They get a conversation of their own, and the app moves to it what belongs to the thread: title, steps, open question, task and automatic work. The former conversation becomes a part, and the screen shows both as one.

The new one hears with the first message what the user has said, which steps are done and what was answered last. They can ask the former one for more, as in 0032.

## Cost

A thread is no longer one conversation. Every new feature has to move along what belongs to a thread. What the former one has read but not said is known only if someone asks.

## Rejected

- **The same conversation with other instructions.** The new one would pay for everything that the former one has read, and take its words for their own. It couldn't move to a model of the other SDK.
- **A copy of the conversation for the new one.** It costs the same tokens.

## Reopen when

Those who take over ask the former one for the same things again and again.
