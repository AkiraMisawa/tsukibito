---
date: 2026-12-26
governs: [server/repositories.ts, DEV-1, DEV-7, DEV-10]
---

# The app does not trust the copy of a repository

## Context

An expert works in a copy of a repository, where its commands can write everywhere, also to `.git`. Git starts programs that are named there, such as hooks and filters. If the app ran `git commit` or `git push` in the copy, a command in the sandbox could start a program outside of it.

## Decision

The app keeps a repository of its own for each address, which commands can't write to. It compares the files of the copy with that one, and makes the commit and pushes it from there. It runs Git with the `.git` of a copy only before the first command.

## Cost

Commits that the model makes in the copy are not used: each published change becomes one commit. The app has to list the changed files by itself, because `git add` runs Git inside of repositories within the copy.

## Rejected

- **A worktree of the user's own repository.** It shares hooks and settings with it, so a command could change what the user runs later. It also needs the user to have a clone.
- **Let the model push.** Its commands would need the user's sign-in, and could publish something else than what the user has seen.

## Reopen when

Git can be told to start nothing that a repository names.
