---
date: 2026-12-26
replacedBy: 0029-commands-run-in-the-sandbox-and-a-judge-decides-about-leaving-it.md
---

# Commands run in the sandbox of the SDK

## Context

To change code, an expert has to run tests and builds, often dozens of times in one request. Someone who is asked every time soon says yes without reading. A command can also do more than it says, because it runs code that the model has just written.

## Decision

Both SDKs bring a sandbox. In it, commands run without a question, and can write only to the copies made for the request. The user is asked each time a command has to run outside, and before anything is published. Where the SDK has no sandbox, the user is asked about every command.

## Cost

Claude has no sandbox on Windows (Claude Agent SDK 0.3.358), so there the user answers for every command. The two sandboxes differ: Claude's asks for single sites, while Copilot's lets a command only leave the sandbox as a whole. On macOS, tests that start a server have to run outside, because an open port would also reach the app itself.

## Rejected

- **Ask about every command.** It would interrupt the user all the time.
- **Never ask.** A command has all the rights of the user, including their sign-ins.
- **A container for each request.** Every user would have to install one more program, and each repository would need an image with its tools.

## Reopen when

Claude gets a sandbox on Windows, or an SDK drops its own.
