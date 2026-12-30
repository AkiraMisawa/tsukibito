# Working on tsukibito

A personal agent app. `README.md` explains what it does and how to run it.

## Language

- Write everything in English: code, comments, tests, prompts and tool descriptions for the model, documentation, commit messages.
- Text in other languages is allowed only as data for multi-language support: `shared/locales/`, and `test/multilingual.ts` for input that tests need in other languages.
- Text that the user sees goes into `shared/locales/`, in every language there. The server sends a code (`shared/problems.ts`), never a sentence.
- `test/language.test.ts` checks this rule. Don't add exceptions to it.

## Private information

This is a personal repository. Keep company code, data, internal URLs and credentials out of code, tests and documentation. Accounts, hosts, models and providers belong in the settings.

## Tokens

Instructions and tool descriptions are sent with every message, so keep them short. Leave out what the model already knows.

## Engines

`server/engine.ts` describes what the app needs from an SDK that runs agents. Keep each SDK inside its own folder, `server/copilot/` or `server/claude/`, and what should work the same with every SDK outside of it.

## ex-grid

tsukibito is also a real-life test of [ex-grid](https://github.com/exgrid/ex-grid), an open source project of the same author. Use it wherever the UI shows data in rows and columns. When something in ex-grid is wrong or awkward, work around it here and report it to the author, with the version and the steps.

## Specification

`SPEC.md` lists what the app promises. When the behavior changes, change the line there first, then the test tagged with its id, then the code. Remove a line that no longer holds together with its tests. Every test has the id of a line as its tag, or `repo` if it checks the code base itself. Keep `README.md` in line too.

## Decisions

`docs/adr/` says why the app is built the way it is.

- Before you change how something works, look in `docs/adr/README.md` for the decisions that govern it, and read them. If the change goes against one, ask the user first.
- When the user decides something that is expensive to undo, write it down as `docs/adr/README.md` describes. Most changes need no decision.

## Checks

Run `npm run typecheck` and `npm test` before you commit. The tests use the real SDKs of Copilot and Claude with fake models, and the real UI in Google Chrome and in the desktop app. Those that depend on the engine run with both. They fetch Electron from GitHub once, and need no network access after that. They fail when a line of `SPEC.md` has no passing test, or when they run too few of the lines in `server/`, `shared/` or `web/` (`test/coverage.ts`). Then add the missing spec line and its test rather than lowering the limit.

`npm run eval` checks the decisions of a real model and spends the user's tokens, so run it only when the user agrees. Suggest it after a change to `server/instructions.ts` or `server/tools.ts`.

On a Mac, a pull request runs only the tests listed in `.github/workflows/mac.yml`, and `main` runs all of them once a day. Add a file to that list when it tests what works differently on macOS.

### Stable tests

A test that fails now and then is a defect, of the test or of the app. Correct the cause. Don't run it again until it passes, and add no retry and no longer timeout.

- After an action, wait for what you check, with `expect.poll()` or `waitFor()`. Reading once is too early on a slow computer: the page before is still there for a moment, and the screen shows a change before it is saved.
- If something has to happen during a reply, hold the reply with `until`. `delayMs` only makes it likely.
- If the day or the time matters, set the clock.
- A test that runs out of time shows what the app and Copilot said to each other last, or the end of Claude Code's log. Look there for the cause.
- Run `npm run test:changed` before you open a pull request. It repeats the tests that your branch changes, also with a slow app, with a quick model and at other times. The checks of a pull request do the same.

## Pull requests

- A pull request that changes what the user sees shows it in its description: a short GIF or screenshots of every new feature in use. Take new ones when a later commit changes the screens again. A pull request that doesn't change the screens needs no pictures.
- Show only invented data, in English.
- Commit the files, remove them in the next commit and push both, so that they don't stay in the code base. Link them as `https://github.com/AkiraMisawa/tsukibito/raw/<first commit>/<path>`. Addresses on raw.githubusercontent.com stop working once the repository is private.
