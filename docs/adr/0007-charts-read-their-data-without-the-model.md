---
date: 2026-12-26
governs: [server/graphs.ts, server/graphStore.ts, CHART-1, SAFE-10]
---

# Charts read their data without the model

## Context

A year of daily rates is about 260 numbers, and ten years are 2,600. A model that repeats them can get some wrong without anyone noticing, and charges for each.

## Decision

The model names an address with CSV or JSON data and says how to draw it. The app reads the data and draws all of it. The model gets a summary. One chart costs about 4,000 tokens, however long its data is (measured on 2026-12-26).

The model may write the data itself only if there is no address. The chart then says so.

## Cost

The app makes its own requests to the internet, next to those of the SDK. It needs its own permission, limits and handling of redirects for them. The model can't answer questions about values that the summary leaves out.

## Rejected

- **The model writes the numbers into the chart.** Tokens would grow with the data, and a wrong number would look like a right one.

## Reopen when

Questions about single values of a chart become common.
