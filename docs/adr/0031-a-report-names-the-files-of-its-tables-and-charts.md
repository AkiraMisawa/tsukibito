---
date: 2026-12-28
governs: [shared/figures.ts, server/figures.ts, web/FigureView.tsx, PROJ-44, PROJ-45]
---

# A report names the files of its tables and charts

## Context

A report is made of words around numbers. The numbers are in files already, and change when a batch runs again. A model that copies them pays for each digit and can get one wrong, and the copy grows old.

## Decision

- A report is Markdown. Where it shows a table or a chart, it has a picture whose address is a CSV or Excel file of the project: `![Title](gaps.csv?x=Day&y=HPL)`.
- The app reads the file each time and draws it. The report never holds a second copy of the numbers.
- For an earlier version of a report, the app takes the version of the file from when that was written.
- The app doesn't change the words. It says that they are older than the numbers.

## Cost

- Outside of the app, the Markdown shows broken pictures. Others need the HTML that **Hand over** makes.
- Only the kinds of charts that the address can describe are possible.
- A column that gets another name breaks the reports that draw it.

## Rejected

- **HTML by the model.** One report, written by hand in both forms, had 1,952 tokens as HTML and 358 like this. Its numbers would be copies.
- **Tables in the Markdown.** They still work, for numbers that are in no file.
- **A block of settings for each chart.** Other apps would show it as code, and it is longer.

## Reopen when

Reports need charts with several files, or notes at single points.
