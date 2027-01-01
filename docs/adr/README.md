# Decisions

Why tsukibito is built the way it is, one decision per file. What it does is in [SPEC.md](../../SPEC.md).

The user makes the decisions, and accepts a new file here by merging it. If a change goes against a decision in force, ask the user before you make it.

## When to write one

Only if all three are true. Most changes need none.

1. It is expensive to undo.
2. Someone who reads the code would ask why, or would "fix" it.
3. There was a real alternative.

Everything else has a better place. A behavior goes into `SPEC.md`, the reason for a few lines of code into a comment, a rule for daily work into `AGENTS.md`.

## How to write one

Name the file `0010-the-title-in-lowercase.md`, with the next number. [Automatic work stays out of the expert's folder](0006-automatic-work-stays-out-of-the-experts-folder.md) is a good model.

```markdown
---
date: 2026-12-26
governs: [server/triggers.ts, AUTO-5]
---

# The decision as a short sentence

## Context

The facts that forced a choice. No history of the discussion.

## Decision

What holds from now on, so exact that one can tell whether a change breaks it.

## Cost

What gets worse or harder because of it. Every decision has a price.

## Rejected

- **The other option.** What spoke against it.

## Reopen when

What would have to happen, so that one can notice it.
```

- `governs` names the few files, folders (`eval/`) and lines of `SPEC.md` where the decision could be broken.
- Stay below 250 words. If that isn't enough, it is two decisions, or it describes how something works.
- Write only what you know. Name options that were really considered, with the reason that really counted. If you don't know the reason, ask the user.
- Give the number, the version or the source instead of "faster", "simpler" or "more robust".
- Read it again as someone who joins in a year. Delete each sentence that they wouldn't miss.

## How to change one

The text of a decision on `main` never changes. Only its header does: keep `governs` up to date when files move or lines of `SPEC.md` go away.

To decide differently, write a new decision that says in its context what has changed. In the old one, replace `governs` by `replacedBy: 0012-the-new-one.md`.

`npm test -- decisions` checks these rules, and `npm test -- decisions -u` also writes the lists below. A full `npm test` ends with the decisions that govern what you changed.

## In force

| Decision | Governs |
| --- | --- |
| [The specification says what, a decision says why](0001-the-specification-says-what-a-decision-says-why.md) | test/specs.ts, test/decisions.ts, test/decisions.test.ts, test/pull-request.ts |
| [An SDK runs the agents, not our own loop](0002-an-sdk-runs-the-agents-not-our-own-loop.md) | server/agent.ts, CONF-1 |
| [The app runs on its user's computer](0003-the-app-runs-on-its-users-computer.md) | SAFE-8, server/serve.ts |
| [An expert is a folder of plain files](0004-an-expert-is-a-folder-of-plain-files.md) | server/experts.ts, EXPERT-1, KNOW-1, KNOW-2, TOKEN-1 |
| [Every request to an expert is its own conversation](0005-every-request-to-an-expert-is-its-own-conversation.md) | server/requests.ts, REQ-1, EXPERT-8, TOKEN-2 |
| [Automatic work stays out of the expert's folder](0006-automatic-work-stays-out-of-the-experts-folder.md) | server/triggers.ts, AUTO-5, AUTO-7, TASK-22 |
| [Charts read their data without the model](0007-charts-read-their-data-without-the-model.md) | server/graphs.ts, server/graphStore.ts, CHART-1, SAFE-10 |
| [Tests fake the model, not the SDK or the browser](0008-tests-fake-the-model-not-the-sdk-or-the-browser.md) | test/harness.ts, test/fake-azure.ts, eval/ |
| [A conversation stays with the SDK it began with](0010-a-conversation-stays-with-the-sdk-it-began-with.md) | server/engine.ts, server/engines.ts, test/boundary.test.ts, CLAUDE-4 |
| [Shared files say what an expert needs, settings say where](0011-shared-files-say-what-an-expert-needs-settings-say-where.md) | server/experts.ts, shared/config.ts, CONF-13, SAFE-6, EXPERT-13, EXPERT-14 |
| [Shared experts are a Git repository that each app copies](0012-shared-experts-are-a-git-repository-that-each-app-copies.md) | server/sharedCopy.ts, SHARE-1, SHARE-2, SHARE-3, SHARE-5 |
| [The app does not trust the copy of a repository](0014-the-app-does-not-trust-the-copy-of-a-repository.md) | server/repositories.ts, DEV-1, DEV-7, DEV-10 |
| [Experts work in the background and answer the user directly](0015-experts-work-in-the-background-and-answer-the-user-directly.md) | server/agent.ts, server/dispatcher.ts, EXPERT-3, EXPERT-16, REQ-6, REQ-7 |
| [The screen lists projects above the experts](0016-the-screen-lists-projects-above-the-experts.md) | web/Roster.tsx, web/place.ts, web/ProjectPage.tsx, REQ-5, PROJ-2, PROJ-10 |
| [A project is a folder that its agents write to without asking](0017-a-project-is-a-folder-that-its-agents-write-to-without-asking.md) | server/projects.ts, server/projectTools.ts, PROJ-5, PROJ-9, SAFE-5, SAFE-7 |
| [The desktop app is Electron, and a script installs it](0018-the-desktop-app-is-electron-and-a-script-installs-it.md) | desktop/, .github/workflows/desktop.yml, APP-1, APP-4 |
| [Each user has a repository that the app writes to](0019-each-user-has-a-repository-that-the-app-writes-to.md) | server/personalCopy.ts, OWN-1, OWN-3, OWN-4 |
| [Tasks live in the app, and the plan needs no model](0020-tasks-live-in-the-app-and-the-plan-needs-no-model.md) | shared/plan.ts, shared/readMessage.ts, server/tasks.ts, server/calendars.ts, TASK-2, TASK-5, TASK-8, TASK-15 |
| [tsukibito gets only a part of a long answer](0021-tsukibito-gets-only-a-part-of-a-long-answer.md) | server/appMessages.ts, server/chatStore.ts, TOKEN-2 |
| [The app takes no review or change that skips a standard](0022-the-app-takes-no-review-or-change-that-skips-a-standard.md) | server/standards.ts, server/answers.ts, REVIEW-11, REVIEW-12, DEV-13 |
| [Secrets are hidden in the requests to the models](0023-secrets-are-hidden-in-the-requests-to-the-models.md) | server/secretGuard.ts, server/claude/door.ts, server/copilot/door.ts, SAFE-13 |
| [A spreadsheet is an Excel file that models write as CSV](0025-a-spreadsheet-is-an-excel-file-that-models-write-as-csv.md) | server/spreadsheets.ts, shared/workbook.ts, web/SheetView.tsx, PROJ-35, PROJ-36 |
| [A question to the user ends the reply](0027-a-question-to-the-user-ends-the-reply.md) | server/inquiries.ts, ASK-2, ASK-3 |
| [What the judge stops goes back to the agent](0028-what-the-judge-stops-goes-back-to-the-agent.md) | server/judge.ts, server/judgedSteps.ts, server/chat.ts, SAFE-19, SAFE-20, SAFE-24, SAFE-25 |
| [Commands run in the sandbox, and a judge decides about leaving it](0029-commands-run-in-the-sandbox-and-a-judge-decides-about-leaving-it.md) | server/claude/sandbox.ts, server/copilot/sandbox.ts, server/finalCommands.ts, DEV-3, DEV-5, SAFE-27 |
| [A page is one HTML file that can reach nothing](0030-a-page-is-one-html-file-that-can-reach-nothing.md) | server/pages.ts, web/PageView.tsx, PROJ-42, SAFE-28 |
| [A report names the files of its tables and charts](0031-a-report-names-the-files-of-its-tables-and-charts.md) | shared/figures.ts, server/figures.ts, web/FigureView.tsx, PROJ-44, PROJ-45 |
| [A thread is a topic, and its expert asks the others](0032-a-thread-is-a-topic-and-its-expert-asks-the-others.md) | server/agent.ts, server/requests.ts, server/instructions.ts, THREAD-1, THREAD-2, THREAD-3, THREAD-4 |
| [The user can have changes to a repository published unasked](0033-the-user-can-have-changes-to-a-repository-published-unasked.md) | server/permissions.ts, server/permissionStore.ts, shared/permissions.ts, SAFE-3, SAFE-16, DEV-17 |
| [Speech becomes text on the user's computer](0034-speech-becomes-text-on-the-users-computer.md) | server/speech.ts, server/speechProcess.ts, server/speechModel.ts, server/sounds.ts, VOICE-3, VOICE-4, VOICE-6, VOICE-14, VOICE-15 |
| [Experts ask for what the sandbox keeps back](0035-experts-ask-for-what-the-sandbox-keeps-back.md) | server/reach.ts, server/chat.ts, server/permissionStore.ts, DEV-22, DEV-23, DEV-24 |
| [Whoever takes over a thread begins a new conversation](0036-whoever-takes-over-a-thread-begins-a-new-conversation.md) | server/requests.ts, THREAD-7 |
| [The app runs the servers of web apps in its own sandbox](0037-the-app-runs-the-servers-of-web-apps-in-its-own-sandbox.md) | server/ownSandbox.ts, server/webServer.ts, server/browsers.ts, desktop/view.ts, DEV-10, WEB-2, WEB-3, WEB-4 |
| [Unfinished input lives outside of the pages](0038-unfinished-input-lives-outside-of-the-pages.md) | web/unfinished.ts, web/useSaveOnLeave.ts, web/useOverview.ts, web/place.ts, SCREEN-14, SCREEN-23, SCREEN-24 |
| [Experts use sites in the browser of the app](0039-experts-use-sites-in-the-browser-of-the-app.md) | server/browsers.ts, server/browserTools.ts, server/webPage.ts, desktop/view.ts, WEB-9, WEB-10, WEB-11 |
| [The app keeps attached files, and conversations share them](0040-the-app-keeps-attached-files-and-conversations-share-them.md) | server/attachments.ts, server/attachmentTool.ts, FILE-3, FILE-4, FILE-5 |
| [A pause also begins a new part of the conversation with tsukibito](0042-a-pause-also-begins-a-new-part-of-the-conversation-with-tsukibito.md) | server/ongoing.ts, CHAT-15, CHAT-16, CHAT-17, CHAT-20 |
| [On Linux, a script unpacks the app for one user](0043-on-linux-a-script-unpacks-the-app-for-one-user.md) | desktop/install.sh, desktop/entries.ts, desktop/pack.ts, APP-1 |
| [A diagram is a text that the app draws](0045-a-diagram-is-a-text-that-the-app-draws.md) | shared/diagram.ts, web/diagramLayout.ts, web/DiagramDrawing.tsx, web/DiagramView.tsx, server/diagrams.ts, PROJ-55, PROJ-57 |
| [Work counts as done only with evidence that the app has kept](0046-work-counts-as-done-only-with-evidence-that-the-app-has-kept.md) | server/conditions.ts, server/evidence.ts, server/conditionTools.ts, DEV-39, DEV-41, DEV-44, DEV-49 |
| [Whoever works on a request can offer a change of the app](0047-whoever-works-on-a-request-can-offer-a-change-of-the-app.md) | server/appDesk.ts, server/appActions.ts, shared/operations.ts, OP-1, OP-2, OP-3, OP-4, OP-5, OP-8, OP-11 |
| [The app writes files for Office itself](0048-the-app-writes-files-for-office-itself.md) | web/office/, PROJ-67 |
| [Slides are a text that the app places](0049-slides-are-a-text-that-the-app-places.md) | shared/slides.ts, shared/slidePlaces.ts, server/slides.ts, PROJ-68 |
| [Results outside of projects share one place](0050-results-outside-of-projects-share-one-place.md) | server/projects.ts, server/projectTools.ts, shared/places.ts, PROJ-73, PROJ-74, PROJ-75 |

## Replaced

- [The screen is a roster of experts](0009-the-screen-is-a-roster-of-experts.md), by [0016-the-screen-lists-projects-above-the-experts.md](0016-the-screen-lists-projects-above-the-experts.md)
- [Commands run in the sandbox of the SDK](0013-commands-run-in-the-sandbox-of-the-sdk.md), by [0029-commands-run-in-the-sandbox-and-a-judge-decides-about-leaving-it.md](0029-commands-run-in-the-sandbox-and-a-judge-decides-about-leaving-it.md)
- [The app decides what needs a question, not the SDKs](0024-the-app-decides-what-needs-a-question-not-the-sdks.md), by [0033-the-user-can-have-changes-to-a-repository-published-unasked.md](0033-the-user-can-have-changes-to-a-repository-published-unasked.md)
- [A model asked by the app judges steps, not the SDKs](0026-a-model-asked-by-the-app-judges-steps-not-the-sdks.md), by [0028-what-the-judge-stops-goes-back-to-the-agent.md](0028-what-the-judge-stops-goes-back-to-the-agent.md)
- [The conversation with tsukibito goes on in parts](0041-the-conversation-with-tsukibito-goes-on-in-parts.md), by [0042-a-pause-also-begins-a-new-part-of-the-conversation-with-tsukibito.md](0042-a-pause-also-begins-a-new-part-of-the-conversation-with-tsukibito.md)
- [tsukibito changes the app with one tool that the user can undo](0044-tsukibito-changes-the-app-with-one-tool-that-the-user-can-undo.md), by [0047-whoever-works-on-a-request-can-offer-a-change-of-the-app.md](0047-whoever-works-on-a-request-can-offer-a-change-of-the-app.md)
