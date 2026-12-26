---
date: 2026-12-26
governs: [cli/, APP-1, APP-2, APP-4]
---

# The app window is a window of the browser

## Context

The app should feel like a desktop app. At work, its users build it from source and may download only what the company allows. The same server and screens ran in four kinds of windows on Windows and macOS. All used 430 to 530 MB on Windows.

## Decision

Edge or Chrome shows the app in a window without tabs. The server runs in the background as a program of its own. Scripts in the repository make the icon, start the app at login and update it from a clone. Building needs only Git, Node.js and packages from npm.

## Cost

There is no icon in the notification area, and no notification while every window is closed. On a Mac, the window belongs to the browser in the Dock.

## Rejected

- **Electron.** The user wants it only as a last resort. It takes 358 MB on Windows, and its program comes from GitHub instead of npm.
- **Tauri.** Everyone who builds it needs Rust and Microsoft's C++ Build Tools, which need a Visual Studio license in a company. The first build took 3 to 5 minutes.
- **WebviewJS 1.0.0-rc.7.** Not finished yet. On Windows, a server in the same process stopped answering.
- **An installer or a package in the company's registry.** The user prefers a script, because everyone builds the app anyway.

## Reopen when

Users miss notifications because they close the window, or a company blocks windows of this kind.
