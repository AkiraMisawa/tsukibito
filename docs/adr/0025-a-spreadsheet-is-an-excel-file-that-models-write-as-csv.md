---
date: 2026-12-28
governs: [server/spreadsheets.ts, shared/workbook.ts, web/SheetView.tsx, PROJ-35, PROJ-36]
---

# A spreadsheet is an Excel file that models write as CSV

## Context

Experts make tables that the user goes on working with, here and in Excel. An Excel file is a zip, which a model can neither read nor write. ExSheet calculates and reads such files in the browser and in Node.js.

## Decision

- The project keeps the `.xlsx` and nothing beside it.
- Models read and write CSV with formulas, in the form of the United States whatever the language of the user. The app changes only the cells that differ, so colours, widths and what the user has typed stay.
- ExSheet's engine is the only thing that calculates.
- What ExSheet doesn't know is lost once the file is changed. The app says so to the user and to the model, and the version before keeps it.

## Cost

- A file from Excel loses its pivot tables, charts and macros with the first change.
- Models can't choose colours or widths.

## Rejected

- **CSV as the file.** It has one sheet and no formats, and Excel makes dates and numbers of its texts.
- **Cells as JSON.** It would be a second file to keep in step with the one for Excel, and names every cell where CSV has a comma.

## Reopen when

Users bring files whose pivot tables or charts they need, or ExSheet keeps those.
