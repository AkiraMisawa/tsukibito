---
date: 2026-12-30
governs: [shared/diagram.ts, web/diagramLayout.ts, web/DiagramDrawing.tsx, web/DiagramView.tsx, server/diagrams.ts, PROJ-55, PROJ-57]
---

# A diagram is a text that the app draws

## Context

The user wants diagrams of systems that they can show to others. How these should look depends on taste, and on whom they are for. A model that writes a page for one spends about 5,000 tokens, and as many again to change its look.

## Decision

- A diagram is a file `.diagram` with stages, parts, arrows and the way that matters most. It never says where something stands or what it looks like.
- The app places and draws everything, so that no text stands on anything else.
- The look belongs to the file, but isn't in it. The user changes it without a model.

## Cost

- The app has a layout of its own, about 780 lines, that nobody else maintains.
- It suits what goes from stage to stage. Loops look worse.
- Every message in a project has 90 tokens more, which explain the format.

## Rejected

- **A page by the model.** Two of them had 4,400 and 5,400 tokens, the same content as a text 236 and 311.
- **Mermaid.** In its diagrams of architectures, parts can cover each other.
- **ELK for the layout.** It takes 1.6 MB and gives no look. The user found a diagram made with it unprofessional.

## Reopen when

Users ask for diagrams of another kind, such as sequences or states, or often want to move parts by hand.
