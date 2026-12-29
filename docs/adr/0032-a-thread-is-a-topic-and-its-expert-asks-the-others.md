---
date: 2026-12-28
governs: [server/agent.ts, server/requests.ts, server/instructions.ts, THREAD-1, THREAD-2, THREAD-3, THREAD-4]
---

# A thread is a topic, and its expert asks the others

## Context

A question that needed three experts was three requests, and only tsukibito could carry a finding from one expert to the next. The user defined the terms: an expert has lasting knowledge and solves problems with it, a project bundles experts for a larger problem, and a thread is one topic.

## Decision

In a project, tsukibito makes one request per topic. Whoever gets it is in charge until it is done: they ask other experts for parts, and only they ask the user to decide something.

Each part is a conversation of its own, as in 0005. Whoever helps can't ask others, and the app limits how often help is asked for.

## Cost

Each round of answers sends the whole conversation of whoever is in charge again. A wrong choice of who that is costs a detour.

## Rejected

- **tsukibito passes everything on.** Its conversation holds every topic, so each step would send all of them again.
- **All experts in one conversation.** Each would pay for what the others read, and a conversation has one set of instructions and rights.
- **Experts who help ask others in turn.** Nobody would see what a question costs.

## Reopen when

Topics often need a second level of help, or the limit is often reached.
