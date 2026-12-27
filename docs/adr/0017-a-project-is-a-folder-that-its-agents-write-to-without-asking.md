---
date: 2026-12-27
governs: [server/projects.ts, server/projectTools.ts, PROJ-5, PROJ-9, SAFE-5, SAFE-7]
---

# A project is a folder that its agents write to without asking

## Context

Experts who work on one goal at the same time need the decisions and results of the others. They work in the background, so a question to the user stops them until the user is back.

## Decision

A project is a folder in the data folder of the app, with `PROJECT.md`, `memory/` and `files/`. tsukibito and its experts write to the last two through one tool of the app, without asking. The tool takes plain file names only and replaces a file only when told to.

Which conversation belongs to which project, and who wrote what, is noted by the app outside of those files.

## Cost

Text from a web page can get into the memory, and from there to every expert of the project. The user sees who wrote each file, but only afterwards. `PROJECT.md` names folders of this computer, so a project can't be shared as it is.

## Rejected

- **Asking, as for the knowledge of an expert.** Knowledge lasts and is shared with others, a project ends. Every request that keeps something would wait.
- **Writing with the file tools of the SDKs.** The app would have to check each path for each SDK, and couldn't note who wrote a file.

## Reopen when

Wrong or planted text in a memory misleads an expert, or projects are to be shared.
