---
date: 2026-12-27
governs: [server/sharedCopy.ts, SHARE-1, SHARE-2, SHARE-3, SHARE-5]
---

# Shared experts are a Git repository that each app copies

## Context

Several people use the same experts and add to what they know. Each runs their own app, without a server in common. Some experts are so personal that they must never get into a commit.

## Decision

- Shared experts are in one Git repository, which the settings name. What its default branch says counts.
- Each app keeps a copy, reads the experts from there, and takes in changes itself.
- The user's own experts are in another folder. Nothing gets from there into the repository unless the user shares it.
- The app runs Git with the sign-in that Git already has. It has no access to GitHub of its own.

## Cost

Everybody needs Git and access to the repository. What an expert notes on one computer reaches the others only after it was sent. Two people can change the same lines.

## Rejected

- **Reading the files from GitHub each time.** The agents search and read folders on the computer. It also wouldn't work offline.
- **A GitHub sign-in of the app.** For private repositories it needs the right to change all of them, and organizations block apps that nobody has approved (GitHub's default, 2026-12).
- **Personal experts in the same folder, left out with `.gitignore`.** One wrong commit would share them for good.

## Reopen when

Git's own sign-in turns out to be too hard for the people who should share, or the app gets a server that they have in common.
