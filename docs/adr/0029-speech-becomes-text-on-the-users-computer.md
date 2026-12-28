---
date: 2026-12-28
governs: [server/speech.ts, server/speechProcess.ts, server/speechModel.ts, VOICE-3, VOICE-4, VOICE-6]
---

# Speech becomes text on the user's computer

## Context

The user speaks Japanese full of English terms from finance. A model that doesn't know the terms writes words that read just as well and are wrong. What is said may be confidential.

## Decision

- `transcribe-cpp` runs Qwen3-ASR 1.7B in a process of its own, and gets the glossary as hints with each recording.
- The app accepts one file only, by its checksum. It fetches it when the user agrees. The installer doesn't have it.
- A recording without a voice never reaches the model.

## Cost

1.3 GB to fetch, and as much memory until 5 minutes after a recording. Without a graphics card, the text takes about as long as the recording. A new model needs a new version of the app.

## Rejected

- **The dictation of the system or the browser.** It takes no glossary, and Chromium's doesn't work in Electron.
- **Only a service.** Azure OpenAI stays an option, but the voice leaves the computer.
- **Whisper large-v3-turbo.** It took four times as long, and wrote "Thank you" for silence.
- **Qwen3-ASR 0.6B.** Twice as fast, but it got PLA and FRTB wrong.
- **The library in the server.** A crash of native code would end the app.

## Reopen when

A model of half the size gets the terms right, or the systems offer dictation with a glossary.
