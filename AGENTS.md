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

## ex-grid

tsukibito is also a real-life test of [ex-grid](https://github.com/exgrid/ex-grid), an open source project of the same author. Use it wherever the UI shows data in rows and columns. When something in ex-grid is wrong or awkward, work around it here and report it to the author, with the version and the steps.

## Checks

Run `npm run typecheck` and `npm test` before you commit. The tests use the real Copilot SDK with a fake Azure OpenAI and need no network access.

## Pull requests

- A pull request that changes what the user sees shows it in its description: a short GIF or screenshots of every new feature in use. Take new ones when a later commit changes the screens again. A pull request that doesn't change the screens needs no pictures.
- Show only invented data, in English.
- Commit the files, remove them in the next commit and push both, so that they don't stay in the code base. Link them as `https://github.com/AkiraMisawa/tsukibito/raw/<first commit>/<path>`. Addresses on raw.githubusercontent.com stop working once the repository is private.
