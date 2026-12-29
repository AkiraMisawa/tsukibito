---
date: 2026-12-28
governs: [server/reach.ts, server/chat.ts, server/permissionStore.ts, DEV-22, DEV-23, DEV-24]
---

# Experts ask for what the sandbox keeps back

## Context

No list of what programs need is ever complete. Experts that met a wall gave up and handed over untested changes. Copilot's shell tool gives the model no way to ask. Claude's asks for commands and sites, but not for folders.

## Decision

- Experts have one tool of the app, the same with every SDK, to ask for a folder, a site or a command outside, for one of their copies.
- The user sees the reason as the words of the expert. The judge is never told it.
- The user can allow it for good for one repository. Then exactly this goes ahead there, without the judge as well. What can't be undone is still asked each time.
- Nobody is asked about places of keys and sign-ins. Only the settings open them.

## Cost

- A command that is allowed for good, such as `npm test`, runs whatever the expert has written into the tests, with all rights of the user.
- Each expert gets the description of one more tool.

## Rejected

- **Show the whole home folder, as Claude Code does.** Experts would come across private files. The settings offer it to those who want it.
- **Rules with patterns.** One such as `npm *` lets pass what the user has never seen.
- **Allow it for every repository.** The next one could hold code of others.

## Reopen when

Users allow the same thing in many repositories, or a command that was allowed for good did harm.
