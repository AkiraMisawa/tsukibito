---
date: 2026-12-28
governs: [server/secretGuard.ts, server/claude/door.ts, server/copilot/door.ts, SAFE-13]
---

# Secrets are hidden in the requests to the models

## Context

A password in a log, in the answer of a tool or in a message goes to a model like any other text. The user wants to be sure that it doesn't.

## Decision

- Code of the app looks through each request just before it leaves for a model, and replaces what looks like a secret. No model decides about it.
- For Copilot, the app is the `requestHandler` of the SDK. Claude Code gets the address of a small server inside the app.
- What the app can't read, such as an unknown compression, is not sent.
- Only the user can say that something is no secret. No setting turns the search off.

## Cost

- The app stands between Claude Code and its API, and the handler of Copilot is experimental. An update of either SDK can break it.
- A password that looks like an ordinary word gets through. Files that are there for secrets are therefore not opened at all.
- The SDKs keep the original in their own files on this computer.

## Rejected

- **The hooks of the SDKs for the results of tools.** In both SDKs they miss results that report a mistake (tried in 2026-12), and messages of the user.
- **An instruction to the model.** It has the secret by then.
- **A question to the user.** It would come for every log, and one wrong click is enough.

## Reopen when

Both SDKs offer a stable hook that sees every part of a request.
