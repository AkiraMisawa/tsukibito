---
date: 2026-12-26
governs: [server/triggers.ts, AUTO-5, AUTO-7, TASK-22]
---

# Automatic work stays out of the expert's folder

## Context

Everything else about an expert is in its folder, so its automatic work would seem to belong there too. But the folder can be shared, for example in a Git repository, and automatic work spends tokens while nobody is watching.

## Decision

Automatic work is saved in the app's own data on the user's computer. Only the user's consent on that computer creates it or switches it on.

## Cost

Someone who takes over a shared expert has to set up its automatic work again.

## Rejected

- **A setting in `EXPERT.md`.** Pulling a colleague's change could then start work on this computer and spend this user's tokens.

## Reopen when

Automatic work runs in one place for several people (see [The app runs on its user's computer](0003-the-app-runs-on-its-users-computer.md)).
