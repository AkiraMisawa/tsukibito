---
date: 2026-12-27
governs: [shared/plan.ts, shared/readMessage.ts, server/tasks.ts, server/calendars.ts, TASK-2, TASK-5, TASK-8, TASK-15]
---

# Tasks live in the app, and the plan needs no model

## Context

Requests from others arrive by chat and mail, and the user typed each one into Obsidian. Tokens are kept for development.

## Decision

Tasks are in `tasks.json` in the data folder of the app. Rules read the asker and the due date from a message. What they can't read for certain is left to the user.

The plan is calculated: the earliest deadline first, in pieces between the meetings. If that misses a deadline, every other order misses one too, so the app may say that time is missing.

Calendars are read through their iCal address. Whoever knows it can read the calendar, so it stays with the data of the app and out of the settings, which may be shared.

## Cost

Unusual wording has to be corrected by hand. Each language needs its own rules in `shared/locales/reading.ts`. Other apps don't see the tasks.

## Rejected

- **Files for the Tasks plugin of Obsidian.** They have no place for the message or the time that a task takes.
- **A model that reads and plans.** It costs tokens for each message, can invent a date, and can't prove that time is missing.
- **chrono-node 2.10.3 for dates.** It reads "Tuesday of next week" in Japanese as the coming Tuesday.
- **Signing in to Google.** It needs an app registered at Google.

## Reopen when

What was read has to be corrected more often than not, or tasks are to be shared.
