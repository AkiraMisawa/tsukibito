---
date: 2026-12-28
governs: [server/permissions.ts, server/permissionStore.ts, shared/permissions.ts, SAFE-3, SAFE-16, DEV-17]
---

# The user can have changes to a repository published unasked

## Context

Only sites and tools that only read could be allowed for good. Experts could work by themselves, but every change waited for the user, also in personal repositories, where a person merges anyway.

## Decision

- Code of the app still decides what needs a question, with the same rules for both SDKs. Each SDK has to ask the app about every tool that isn't the app's own.
- What the user allows for good is saved in the words of the app and holds for every expert and project: a site, an MCP server whose tools say they only read, or a repository. Whoever changes what an entry means converts the saved ones.
- Pull requests to such a repository need no question if the change is tested. The app still looks for secrets, wants an answer to every standard, and merges only on the user's word.

## Cost

- Others see what an expert gets wrong before the user does.
- Whether a tool only reads is what its server says.
- An allowed site sees every address that a model opens there.

## Rejected

- **Never ask about pull requests.** Others get mail about them.
- **Let the judge decide.** It doesn't see whether a change is good.
- **A permission for one project or expert.** Each new one would ask again.
- **The rules of the SDKs.** They differ, and change with updates.

## Reopen when

Several people use one app, or the user often closes such pull requests.
