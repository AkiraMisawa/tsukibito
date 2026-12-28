---
date: 2026-12-28
governs: [server/claude/sandbox.ts, server/copilot/sandbox.ts, server/finalCommands.ts, DEV-3, DEV-5, SAFE-27]
---

# Commands run in the sandbox, and a judge decides about leaving it

## Context

In the sandbox of an SDK, commands run without a question and write only to the copies made for the request. Tests that start a server and package registries need more, and Claude has no sandbox on Windows. The user had to answer each time there, and wants fewer questions.

## Decision

- In the automatic mode, the judge decides about commands that leave the sandbox and sites that commands in it want to reach.
- The user is always asked about what can't be undone. The app knows the usual programs for that, and the judge leaves the rest to the user.
- The user is also asked about every command on the code of others, and about all further ones after a refusal.
- With an allowlist, the user is asked each time.

## Cost

- The judge sees the text of a command, not what a script in it does. A test of the project runs outside with all rights of the user.
- The list of programs is never complete, and asks about some harmless commands.

## Rejected

- **Ask about every command outside.** Someone who is asked every time soon says yes without reading.
- **Leave everything to the judge.** A wrong yes couldn't be made good.
- **A container for each request.** Every user would have to install one more program.

## Reopen when

A command that the judge let pass did harm, or Claude gets a sandbox on Windows.
