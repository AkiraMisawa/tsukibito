---
date: 2026-12-29
governs: [server/ownSandbox.ts, server/webServer.ts, server/browsers.ts, desktop/view.ts, DEV-10, WEB-2, WEB-3, WEB-4]
---

# The app runs the servers of web apps in its own sandbox

## Context

An expert that changes a web app has to see it run. The sandboxes of the SDKs let no page in: on Linux theirs has a network of its own, on macOS nothing in it can listen.

## Decision

- The app starts the server that an expert names, the same way with every SDK. It starts nothing else that a command has left in a copy.
- The server runs in a sandbox of the app, without a network. Where there is none, it is a command outside of the sandbox.
- Experts reach it only through the browser of the desktop app. Its pages get the header `Connection-Allowlist: (response-origin)`, because they run code of a model outside of the sandbox.

## Cost

- An app that needs data from other servers shows none, unless its server runs outside.
- On Windows, the server has all rights of the user.
- The app has two kinds of sandboxes to keep up.
- Without the desktop app, experts can't try web apps.

## Rejected

- **Let commands reach servers on this computer.** On macOS that would include the app itself.
- **Playwright with a browser of the user.** One more program to install, and it can't be shown beside the conversation.

## Reopen when

An SDK offers a sandbox for servers, or Windows has one that lets a page in.
