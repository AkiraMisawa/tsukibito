---
date: 2026-12-26
governs: [server/engine.ts, server/engines.ts, test/boundary.test.ts, CLAUDE-4]
---

# A conversation stays with the SDK it began with

## Context

The user wants to choose between Claude and GitHub Copilot, mainly to develop with the Claude on their own computer. Each comes with an SDK that runs the agent and keeps the history of a conversation in its own form. Until Claude was added, 11 files in `server/` used the Copilot SDK.

## Decision

The model of the first message decides which SDK runs a conversation, and this never changes. Each SDK stays in its own folder behind the interface in `server/engine.ts`. Permissions, our own tools and the experts are outside of these folders and exist once. Their tests run with every SDK.

## Cost

To go on with the other SDK, the user has to start a new conversation. The interface holds only what every SDK can do, and a new feature often has to be written once for each.

## Rejected

- **A change in the middle of a conversation.** We would have to translate messages, calls of tools and their results between the two histories, and the form of Claude's is not documented (Claude Agent SDK 0.3.358).
- **A setting that picks the SDK.** The model already tells which one is meant. With one setting for the whole app, an expert couldn't use another SDK than tsukibito.

## Reopen when

Both SDKs can take over a conversation in a documented form, or one SDK runs the models of both with the plans of the user.
