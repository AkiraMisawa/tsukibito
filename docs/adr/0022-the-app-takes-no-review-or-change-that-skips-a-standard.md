---
date: 2026-12-27
governs: [server/standards.ts, server/answers.ts, REVIEW-11, REVIEW-12, DEV-13]
---

# The app takes no review or change that skips a standard

## Context

Each repository has its own rules for reviews. Beyond them, the user wants some things to hold in all code of a kind, such as apps or quant libraries, and the architecture above all. The app shall guarantee that. A model can leave out any instruction without a word.

## Decision

- What must hold is a list of lines in Markdown files, apart from the instructions. Each file names the repositories it is for.
- The app takes the drafts of a review, or a change by an expert, only once every line has an answer with a reason, and the agent has said what becomes of the architecture.
- The answers hold for the code they were given for, and the user sees all of them.
- What a linter can check is left to it, because it misses nothing and uses no tokens.

## Cost

Every line and its answer cost tokens in every review and change. An answer can be wrong. The app only makes sure that there is one.

## Rejected

- **Standards as part of the instructions.** Nobody would notice a line that the model skipped.
- **Only the rules in the repositories.** The user can't change each repository, and would repeat the same rules in all of them.
- **A list in `config.json`.** A team couldn't share it, because settings are personal.

## Reopen when

Users find that the agent answers lines without having looked.
