---
date: 2026-12-29
replacedBy: 0042-a-pause-also-begins-a-new-part-of-the-conversation-with-tsukibito.md
---

# The conversation with tsukibito goes on in parts

## Context

tsukibito is always there, so the user wants one conversation with it, not a list. But a model gets a conversation from its beginning with every message, and a conversation of the SDK belongs to one provider.

## Decision

Outside of projects, the user has one conversation with tsukibito. The SDK has one for each day, or for each topic if the user begins another one within a day. The app shows them as one and always writes to the last.

With the first message of a day, the model gets a short extract of the last part. It looks up the rest. What experts answer goes to the last part, whichever one has asked. A part gets the [files](0040-the-app-keeps-attached-files-and-conversations-share-them.md) of another one once the model gets or looks up what was said there.

## Cost

tsukibito doesn't know at once what was said two days ago. As with [threads](0036-whoever-takes-over-a-thread-begins-a-new-conversation.md), every new feature that is kept by conversation has to move along to the next part.

## Rejected

- **One conversation of the SDK for good, with its summaries.** Every message would pay for the days before, until a summary replaces them. It couldn't move to a model of the other SDK.
- **A conversation for every topic, as before.** The user has to decide where something belongs before they say it, and tsukibito can speak up nowhere.

## Reopen when

tsukibito looks up the days before so often that it costs more than it saves.
