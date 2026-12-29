---
date: 2026-12-29
governs: [server/attachments.ts, server/attachmentTool.ts, FILE-3, FILE-4, FILE-5]
---

# The app keeps attached files, and conversations share them

## Context

A file that the user attached was part of the message. Both SDKs save a message with its files in the record of the conversation and send it again with every later one: a PDF of 5 MB in two conversations took 13.4 MB. The experts that tsukibito asked never got it, because a request is text. Copilot's SDK 2.0.16 can't read a PDF from the disk.

## Decision

- The app keeps each content once, in a folder named by its checksum. Conversations have a list of files, and passing one on adds an entry to another list.
- Only images and texts of up to 20,000 bytes go into a message. It names the others, and the agent reads the pages it needs with a tool of the app.
- An agent that can open files also gets the path. It may only read there, because others have the same file.

## Cost

- A model that doesn't open a file doesn't know what is in it.
- Reading PDFs takes a library of 73 MB (pdf.js with a canvas).
- Images and short texts are still in the record of each conversation.

## Rejected

- **A copy for each conversation.** It takes the room again that this saves, and NTFS has no copy-on-write.
- **PDFs as the SDKs take them.** Each message sends the whole file again.

## Reopen when

Both SDKs can refer to a file that they have sent before, or agents answer without opening files.
