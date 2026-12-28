---
date: 2026-12-28
governs: [server/permissions.ts, server/permissionStore.ts, shared/permissions.ts, SAFE-3, SAFE-16]
---

# The app decides what needs a question, not the SDKs

## Context

The user had to allow the same things again after updates of another tool. Both SDKs have rules of their own for what runs without a question. They differ and change: the one of Copilot ran tools without telling the app if their MCP server says that they only read (seen in 2026-12).

## Decision

- Code of the app decides, with the same rules for both SDKs. Each SDK has to ask the app about every tool that isn't the app's own.
- What the user allows is saved in the words of the app: a site, or the name of an MCP server. Whoever changes what an entry means converts the saved ones.
- Allowed for good are only sites and tools that say they only read, and then for every expert and project.

## Cost

- Whether a tool only reads is what its server says. The app can't check it.
- An allowed site sees every address that a model opens there. Only secrets are stopped.
- Every update of an SDK can bring another way around the app, so each kind of tool needs a test with both.

## Rejected

- **The rules of the SDKs.** The user would allow everything twice, and again after some updates.
- **Permissions for one expert or project.** Each new project would ask again.

## Reopen when

Several people use one app, or a tool that says it only reads has changed something.
