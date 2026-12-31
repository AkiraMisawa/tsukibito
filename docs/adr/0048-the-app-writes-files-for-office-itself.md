---
date: 2026-12-31
governs: [web/office/, PROJ-67]
---

# The app writes files for Office itself

## Context

The user wants reports as Word files, and later slides as PowerPoint files, also in templates of their company. Others have to be able to change the texts, tables and charts in them.

## Decision

- `web/office/` writes the XML of these files, and `fflate` zips it. Word and PowerPoint share the package, the theme and the charts.
- It happens in the browser, from the text of the report and the data behind its figures. No model takes part.
- Charts are those of Office, with their data. Only what Office has no form for is a picture.

## Cost

- About 800 lines that need knowledge of the format. Office refuses a file with a small mistake.
- The tests see only what is in the file. After a change, somebody has to open one in Word.

## Rejected

- **`docx` and `pptxgenjs`.** They draw charts in two ways. `docx` only replaces placeholders in a template, and `pptxgenjs` 4.0.1 can't open one. `docx` 9.8.1 alone is 460 KB, the own code 35 KB.
- **`@office-open/docx` and `/pptx`.** They open both kinds of files, but are eight months old and at version 0.15.
- **A model with a script.** It costs tokens each time, and needs Python or Node.js on the computer.

## Reopen when

One library writes both kinds of files from a template, with charts, and has a stable version.
