---
date: 2026-12-28
governs: [server/judge.ts, server/judgedSteps.ts, server/chat.ts, SAFE-19, SAFE-20, SAFE-24, SAFE-25]
---

# What the judge stops goes back to the agent

## Context

A model asked by the app judges steps, and each no of it was a question so far. The user wants few questions, as with Claude Code, whose automatic mode tells the agent why it was stopped.

## Decision

- As before, the app itself asks the judge, with the same instructions for both SDKs. It gets only what the user wrote, what others passed on, and the step, but no results of tools and no words of the agent.
- After a no, the step doesn't happen, and the agent hears the reason. The user can allow exactly that step afterwards.
- The user is asked instead after repeated stops, and where the judge gives no clear answer.
- The judge doesn't hear that the user has allowed a stopped step. It could take that for another one.

## Cost

- The agent can give up on something that the user would have allowed at once.
- It can look for a detour that the judge lets pass.
- A judgement takes tokens and time, and can be wrong.

## Rejected

- **A question after each no.** Work stands still until the user is back.
- **The automatic modes of the SDKs.** Claude's decides before the app hears of the step, Copilot's is experimental, and updates can change both.

## Reopen when

The user often allows what was stopped, or an agent got it done by a detour.
