---
date: 2026-12-26
governs: [server/experts.ts, shared/config.ts, CONF-13, SAFE-6, EXPERT-13, EXPERT-14]
---

# Shared files say what an expert needs, settings say where

## Context

Several people can use an expert from one Git repository. Where their folders are, and which model they use, differs from person to person.

## Decision

What is right on another person's computer without a change belongs in the folder of the expert, everything else in each user's settings.

- `EXPERT.md` names the folders that the expert needs, and recommends a model and an effort.
- The settings say, for each expert, where these folders are. The user's own model and effort are there, too, and count more.
- An expert reads only folders with a place in the settings, even if `EXPERT.md` has a path.

## Cost

Whoever starts to use a shared expert has to allow its folders first, and a folder that three experts need three times.

## Rejected

- **Paths in `EXPERT.md`.** They are wrong for others. Whoever edits the shared file could also make the expert read any folder on their computers.
- **One list of places for all experts.** Two experts can mean different folders by one name, and a shared expert could reach what was allowed only for another.
- **A second, private file in the folder of the expert.** It would be one `git add` away from being shared.

## Reopen when

People share experts without a repository, or a company wants to set the places for everybody.
