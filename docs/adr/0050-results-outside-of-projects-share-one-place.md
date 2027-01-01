---
date: 2026-12-31
governs: [server/projects.ts, server/projectTools.ts, shared/places.ts, PROJ-73, PROJ-74, PROJ-75]
---

# Results outside of projects share one place

## Context

tsukibito and the experts also make reports, tables and slides for conversations that belong to no project. These conversations are short: that with tsukibito begins anew every day (0042), and a request ends. The next day, the user wants a column more in the table of yesterday.

## Decision

- One folder, `outside`, has the results of all conversations that belong to no project. In code and addresses, `~` stands where a project has its id, so that files work the same in both.
- As in a project (0017), tsukibito and the experts write there without asking, through a tool of the app. It is described to the model only when it looks for it.
- It has no memory, goal or members. What lasts belongs into the knowledge of an expert or a project.
- Conversations in projects can't read it, and the other way round.

## Cost

- Whoever works outside of projects can read the results of all others there, with what came from web pages.
- Two conversations can want the same name. The tool then refuses the second one until the model has read the first.

## Rejected

- **Results that belong to one conversation.** The conversation of the next day couldn't go on with them.
- **A hidden project.** Every place that lists projects, or asks for a goal and members, would need an exception.

## Reopen when

Results of different work often want the same name, or one expert must not see those of another.
