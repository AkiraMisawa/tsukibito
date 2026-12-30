---
date: 2026-12-30
governs: [server/conditions.ts, server/evidence.ts, server/conditionTools.ts, DEV-39, DEV-41, DEV-44, DEV-49]
---

# Work counts as done only with evidence that the app has kept

## Context

Experts say that work is done when it isn't: the tests ran before the last edit, or don't touch what the user has asked for. What has to be verified differs with every request, also within one repository.

## Decision

- Whoever changes code first names the conditions of this request. Only the user drops one.
- A condition holds only by what the app has recorded itself, such as the output of a command, or by what the user has seen. What a model says is shown as its words and decides nothing.
- Evidence counts only for the files as they were, by the id that Git has for all of them together.
- Until every condition is verified, no expert can mark the work as done. It verifies, or asks the user.

## Cost

About 2,900 characters more for every message to an expert with repositories. The app can't tell whether a command shows what the condition says, or whether the conditions are the right ones.

## Rejected

- **A small model that judges whether the goal is reached.** `/goal` of Claude Code does that. It reads the conversation, so it believes the same words, and costs tokens after every answer.
- **A fixed list of commands for each repository.** It says nothing about what this request is for, and goes out of date.

## Reopen when

Users often drop conditions because the app doesn't accept good evidence.
