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

## Checks

Run `npm run typecheck` and `npm test` before you commit. The tests use the real Copilot SDK with a fake Azure OpenAI and need no network access.
