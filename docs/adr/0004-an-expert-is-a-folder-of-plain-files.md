---
date: 2026-12-26
governs: [server/experts.ts, EXPERT-1, KNOW-1, KNOW-2, TOKEN-1]
---

# An expert is a folder of plain files

## Context

What an expert learns about the user's work, such as which file holds which figure, is not in any model and has to last. It belongs to the company, while this repository is personal. People must be able to read, correct and share it.

## Decision

An expert is a folder of Markdown files, at a place that the settings name:

- `EXPERT.md`: its field, and the folders, tools and model it uses
- `knowledge/`: confirmed facts, one file per thing, with an index that is always sent
- `skills/`: procedures, which point to the knowledge for facts

Files other than the index are read only when they are needed.

## Cost

The app can't rely on the files being right, since anyone can edit them. An index that grows makes every request to its expert more expensive.

## Rejected

- **An expert that is only a skill.** A skill is read but can't be talked to. It has no past requests, and no tools or folders of its own.
- **Facts inside the skills.** A skill is loaded whole, so each new fact would make it more expensive, and facts that two skills need would be kept twice.
- **Knowledge in this repository.** Facts about the user's work must not leave the company.

## Reopen when

An index gets so long that experts miss what is in it, or its share of the tokens stands out on the usage page.
