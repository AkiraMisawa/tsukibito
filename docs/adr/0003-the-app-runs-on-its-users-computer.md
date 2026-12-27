---
date: 2026-12-26
governs: [SAFE-8, server/serve.ts]
---

# The app runs on its user's computer

## Context

The app reads folders of the user's work, uses their sign-ins and spends their tokens. Others may want to use it too.

## Decision

Each person runs a copy of their own. It answers only to the same computer, and knows one user: whoever started it. Settings, conversations and sign-ins stay on that computer. People share experts by sharing their folders, for example in a Git repository.

## Cost

Automatic work runs only while the computer is awake and the app is open. If three people set up the same automatic work, it runs and costs three times.

## Rejected

- **One server for everybody.** It can read a network drive, but not the folders on people's computers, such as the repositories they are working on. It would also have to keep everyone's sign-ins, and need permissions for each person, a record of who did what and a way to divide the cost.

## Reopen when

Work should start by itself for a whole department instead of one person. What that work reads then has to be where a server can reach it, such as a network drive or a Git repository.
