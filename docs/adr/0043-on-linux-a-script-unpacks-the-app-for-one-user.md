---
date: 2026-12-30
governs: [desktop/install.sh, desktop/entries.ts, desktop/pack.ts, APP-1]
---

# On Linux, a script unpacks the app for one user

## Context

On Linux, an administrator installs most programs as packages, and every family of systems has its own kind. The app updates itself. It shows web pages and pages that models write, so it needs the sandbox of Chromium. Ubuntu allows that only to programs that a rule in `/etc/apparmor.d/` names.

## Decision

The script for the Mac also serves Linux. It unpacks an archive into the user's folder and replaces it for updates. Where Ubuntu wants a rule, the script asks for the password of an administrator, once, and installs nothing without it. The rule names the exact path. The app never starts without the sandbox.

## Cost

Installing on Ubuntu isn't possible without an administrator. The user can replace the program that the rule names, so whatever runs as this user can use the rule, too.

## Rejected

- **A package with a repository, as Claude has for Debian and Ubuntu.** Every update would need an administrator, Fedora another package, and somebody would have to run and sign the repository.
- **AppImage.** Ubuntu wants the same rule for it.
- **Flatpak or Snap.** They keep an app away from the programs and folders that experts work with.
- **Starting without the sandbox.** A page could then get at everything the user has.

## Reopen when

A company wants the app on Linux computers whose users may not run programs from their own folders.
