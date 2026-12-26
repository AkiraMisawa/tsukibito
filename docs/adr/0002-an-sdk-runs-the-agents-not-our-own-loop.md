---
date: 2026-12-26
governs: [server/agent.ts, CONF-1]
---

# An SDK runs the agents, not our own loop

## Context

An agent needs a loop that calls the model, runs tools, asks for permission, keeps the conversation and shortens it when it gets long. The user has GitHub Copilot, Azure OpenAI and Claude, and wants to choose which of them does the work.

## Decision

Every conversation is run by an SDK that a vendor makes for agents, first of all the GitHub Copilot SDK. Azure OpenAI only supplies models to it, and is not a second way to run agents. An SDK starts with its own tools and settings switched off (`mode: "empty"`), and the app adds what it wants.

## Cost

The app has to follow each SDK. The package it uses, `@github/copilot-sdk` 1.0.34, is already deprecated in favor of `@microsoft/copilot-sdk` 2, which has breaking changes. The app works around what an SDK does in unexpected ways.

## Rejected

- **Our own loop on the API of Azure OpenAI.** We would have to write the tools and the control of the agent, and the models of the Copilot plan would be out of reach.
- **An SDK with its standard settings.** It would load tools by itself, among them those that run commands and change files.

## Reopen when

The Copilot SDK no longer takes models from Azure OpenAI, or an SDK can't switch off its own tools any more.
