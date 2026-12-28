---
date: 2026-12-28
governs: [server/speech.ts, server/speechProcess.ts, server/speechModel.ts, server/sounds.ts, VOICE-3, VOICE-4, VOICE-6, VOICE-14, VOICE-15]
---

# Speech becomes text on the user's computer

## Context

The user speaks Japanese full of English terms from finance. A model that doesn't know the terms writes words that read just as well and are wrong. What is said may be confidential.

## Decision

- `transcribe-cpp` runs Cohere Transcribe 2 in a process of its own, and is told which language is spoken.
- The model takes no glossary. The app puts terms right afterwards, by what the user has taught it and by the sound of words in katakana.
- The app accepts one file only, by its checksum. It fetches it when the user agrees.
- A recording without a voice never reaches the model.

## Cost

1.7 GB to fetch, and as much memory until 5 minutes after a recording. Abbreviations read as words, such as SABR, are wrong until the user corrects them once. A new model needs a new app version.

## Rejected

- **The dictation of the system or the browser.** It takes no glossary, and Chromium's doesn't work in Electron.
- **Only a service.** Azure OpenAI stays an option, but the voice leaves the computer.
- **Qwen3-ASR 1.7B.** It takes a glossary, but got twice as many characters wrong: 5.7% instead of 2.6% when people read aloud, 6.5% instead of 3.5% about finance.
- **Whisper large-v3-turbo.** Slow, and wrote "Thank you" for silence.
- **The library in the server.** A crash of native code would end the app.

## Reopen when

A model that is as good takes a glossary, or the systems offer dictation with one.
