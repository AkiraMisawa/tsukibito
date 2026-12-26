---
date: 2026-12-27
governs: [desktop/, .github/workflows/desktop.yml, APP-1, APP-4]
---

# The desktop app is Electron, and a script installs it

## Context

Experts work and ask questions while nobody looks at the app. Colleagues should get a finished app from an address, because not all of them can build one. The server needs Node.js. Builds come from GitHub or from a server inside a company, whose build machines may run Linux.

## Decision

Electron runs the server and shows the screens. A script fetches a zip file from any folder on a web server, unpacks it for the user alone, and also does the updates. Nothing outside `desktop/` needs Electron, so the app still works in the browser.

## Cost

The app takes 632 MB on Windows, and an update downloads all 255 MB again. A new major version of Electron comes every 8 weeks, and only the latest three get security fixes. The builds have no signature, so only the script installs them without warnings.

## Rejected

- **A window of Edge or Chrome.** Built and tried first. Everyone had to build it, and it had no icon in the notification area.
- **Tauri.** Building it takes Rust and Microsoft's C++ Build Tools, which need a Visual Studio license in a company. The app would still have to bring Node.js.
- **An installer made by electron-builder, with electron-updater.** Making the installer for Windows on Linux takes Wine. On macOS, the updater needs a certificate from Apple.

## Reopen when

A company blocks programs without a signature, or its proxy blocks scripts from an address.
