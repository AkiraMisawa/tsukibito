---
date: 2026-12-27
governs: [server/personalCopy.ts, OWN-1, OWN-3, OWN-4]
---

# Each user has a repository that the app writes to

## Context

Settings and own experts were on one computer only, without a history. They are personal, so the repository with the shared experts can't take them. The user knows another way from keyboard apps: each user names a repository of their own, and the app keeps it up to date.

## Decision

- The settings and own experts of a user are in one Git repository of theirs.
- The app commits and pushes by itself, to the branch `tsukibito` only. All computers of the user meet there.
- Only the user changes the main branch, by merging.
- Git's own files are elsewhere, and only paths that the app names are saved.

## Cost

Until the user merges, the main branch is behind. Two computers with different paths share one `config.json`. Where both change the same lines, one version only stays in the history.

## Rejected

- **One repository for personal and shared things.** Others would see what is personal.
- **Saving to the main branch.** Nobody would have looked at what the agents wrote there.
- **Other computers get only what was merged.** The user would have to merge each small change, as the only reviewer.
- **A normal clone as the folder of the app.** Agents take it for a project, and one `git add --all` would save conversations.

## Reopen when

Users keep one `config.json` per computer by hand, or never merge the branch.
