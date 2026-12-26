---
date: 2026-12-26
governs: [test/harness.ts, test/fake-azure.ts, eval/]
---

# Tests fake the model, not the SDK or the browser

## Context

Many surprises come from the SDK. For example, it asks for permission to write without saying that a link leads elsewhere, and it hides from the model why a tool failed. A real model costs the user's tokens and answers differently each time.

## Decision

`npm test` runs the real SDK, the real server and a real browser against a server that plays the model and does what the test tells it to. What only a real model can show, such as which expert it asks, is under *Judgment* in `SPEC.md`. `npm run eval` checks that, and runs only when the user has agreed to spend the tokens.

## Cost

A full run takes about half a minute and needs Chrome. Faults in the instructions to the model stay hidden until someone runs the eval.

## Rejected

- **A real model in every run.** It would spend tokens on each push, need an account in continuous integration, and fail at random.
- **Another model as the judge in the eval.** It costs more tokens, and plain code can check the results.

## Reopen when

A model that is good enough to make these decisions runs for free in continuous integration.
