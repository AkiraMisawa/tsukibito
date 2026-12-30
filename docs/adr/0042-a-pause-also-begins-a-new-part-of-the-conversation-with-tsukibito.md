---
date: 2026-12-30
governs: [server/ongoing.ts, CHAT-15, CHAT-16, CHAT-17, CHAT-20]
---

# A pause also begins a new part of the conversation with tsukibito

## Context

The user wants one conversation with tsukibito, not a list. But a model gets a conversation from its beginning with every message. What is still in the cache of the provider costs a tenth or less. Most keep it for 5 to 60 minutes, so after a meeting all of the day is charged in full again.

## Decision

Outside of projects, the user has one conversation with tsukibito. The SDK has one for each day, for each topic within a day, and after a pause of 30 minutes in a long one. The app always writes to the last.

After a day or a pause, the model gets a short extract first, and looks up the rest. The user doesn't notice what a pause begins: allowing, deleting and moving count for the whole day or topic.

## Cost

tsukibito doesn't know at once what was said before. Whatever is kept by conversation has to move along to the next part.

## Rejected

- **One conversation of the SDK for good, with its summaries.** A summary takes the whole conversation once more, at the full price after a pause. It can't move to the other SDK.
- **A conversation for every topic.** The user has to decide first where something belongs.
- **The same for experts.** They would have to read files again.

## Reopen when

tsukibito looks up what was said before so often that it costs more than it saves.
