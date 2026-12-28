---
date: 2026-12-28
governs: [server/judge.ts, server/chat.ts, SAFE-19, SAFE-20, SAFE-22]
---

# A model asked by the app judges steps, not the SDKs

## Context

The user wants few questions, and a switch to a list of what is allowed. No rule can tell whether somebody has asked for a change. Both SDKs have an automatic mode.

## Decision

- The app asks a model once for each step, apart from the conversation, with the same instructions for both SDKs.
- The model gets what the user has written, what others passed on, and the step. Results of tools and the words of the agent stay out, because they could contain orders of others.
- It can only take the place of a yes. Without a clear answer, the user is asked.
- It judges only pages and tools of MCP servers.

## Cost

- Each judgement takes tokens and time. With Claude, a program starts for it.
- It can be wrong, which the list shows only afterwards.
- It doesn't know the instructions of experts and projects, or what the user wrote long ago.
- What the user pastes counts as their words.
- It can't check a condition of the user, so the agent does.

## Rejected

- **The automatic modes of the SDKs.** Claude's decides before the app hears of the step, Copilot's is experimental, and both can change with an update.
- **Judging sites for commands.** The judge would see the name of the site, but not what the command sends.

## Reopen when

The list shows a step that the user didn't want, or most judgements repeat earlier ones.
