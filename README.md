# tsukibito

A personal agent app that works like the manager of an entertainer (*tsukibito* in Japanese). It runs on your computer, in a window of its own or in the browser.

What it can do:

- Talk with a model of your choice. Conversations are saved on your computer and can be continued at any time
- Keep any number of experts. tsukibito hands work to them, or you talk to them directly. Each expert collects knowledge and procedures in its own folder, and tsukibito can search the knowledge of all of them
- See on the left who is working and who needs a decision from you. All requests are in one table to sort, filter and search
- Choose the model and how much it thinks for everything, for an expert or for a single message
- Let experts start by themselves, at set times or when a batch has written its results, and tell you when they are done or have a question
- Attach images, PDFs and text files with the button, by dropping them or by pasting. Excel and Word files are not supported yet
- Use internal and external tools through MCP servers. It asks before it runs them
- Open public web pages for current information. It asks before it opens them. Internal pages can't be opened
- Sort, filter and add up tables of numbers in replies, and copy them to Excel. They are shown with [ex-grid](https://github.com/exgrid/ex-grid)
- Draw line charts with ExChart, which is part of ex-grid. The model names an address with CSV or JSON data, such as a year of exchange rates, and the app reads it after asking you. The numbers don't pass through the model, so they cost no tokens and stay as they are. Data read in the last 10 minutes is used again, and the chart shows when it was read
- Show what was spent per expert, conversation, model and day, and how much of it was work that started by itself. Records begin with this version and stay when you delete a conversation
- Switch the UI between English and Japanese

## Getting started

You need Node.js 22.18 or later.

```sh
npm install
npm run setup
```

This opens the app. Go to **Settings**, and sign in to GitHub or set up Azure OpenAI. You can use both and switch between them in any conversation.

- **GitHub Copilot**: offers the models of your plan and uses its quota. You can sign in with several accounts and choose the one to use. The sign-in of the GitHub CLI (`gh`) is not used. If the app says that there is no secure place to keep the sign-in, run `npm run login` in a terminal instead.
- **Azure OpenAI**: needs no GitHub account and doesn't use the Copilot quota. Put the API key in the environment variable `AZURE_OPENAI_API_KEY`, or copy `.env.example` to `.env` and write it there. Then restart with `npm run setup`.

### Icon, updates and removal

`npm run setup` puts an icon into the start menu of Windows or into `~/Applications` on a Mac. It also starts the app in the background, now and each time you log in. The icon shows the app in a window of Edge or Chrome without tabs. You can close the window, and the app goes on.

| Command | What it does |
| --- | --- |
| `npm run setup` | Makes the icon and starts the app. Run it again if you move the folder or Node.js |
| `npm run open` | Does the same as the icon |
| `npm stop` | Ends the app until the next login or click on the icon |
| `npm run update` | Fetches the latest version with Git, builds it and starts the app again. Not the same as `npm update` |
| `npm run remove` | Removes the icon and the start at login. Your data stays |
| `npm start` | Runs the app in the terminal instead, at <http://localhost:4321> |

On Linux there is no icon, but the commands work. Everything that the app is built from comes from npm, including programs such as the runtime of Copilot. If your company has a mirror of npm, set it as the `registry` of npm, and nothing else is needed besides Node.js and Git.

If the icon can't start the app, it shows the reason, which is also in `~/.tsukibito/app.log`. On a Mac, the window belongs to the browser in the Dock, and an app started by the icon or at login knows only the `PATH` of your terminal. Put other variables into `.env`.

## Experts

An expert takes care of one kind of work. It is a folder of plain Markdown files.

```
experts/
  stock/
    EXPERT.md               profile and settings
    knowledge/index.md      index of the knowledge, which the expert always sees
    knowledge/apple.md      confirmed facts, one file per thing
    skills/count/SKILL.md   a procedure: when to use it and how it goes
```

An example of `EXPERT.md`:

```markdown
---
name: Stock keeper
description: The stock of the warehouses, and why counts don't match
folders: [~/work/stock-batch]
mcpServers: [files]
---

There are two warehouses, east and west. The count of a month is final on the 2nd of the next one.
```

| Setting | Meaning | When omitted |
| --- | --- | --- |
| `name` | Name in the UI | Required |
| `description` | The work it takes. tsukibito reads this to choose an expert | Required |
| `folders` | Folders it may read, such as code and result files | Only its own folder |
| `mcpServers` | MCP servers it uses | All of them |
| `model` | Model it uses, such as `azure/gpt-5` | The one of the conversation that asks |
| `effort` | How much the model thinks: `none`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max` | `defaultEffort` in the settings |

There are three ways to **create** an expert:

- Choose "Create an expert" and describe the work. tsukibito shows a draft and saves it if you agree
- Accept tsukibito's offer after it has finished work that no expert covers. It may also suggest an existing expert that is close enough to take the work on
- Write the folder yourself. It appears in the list without a restart

There are two ways to **ask** an expert. Tell tsukibito, and it chooses one that fits. Or open the expert and ask directly. Either way each request is a conversation of its own, listed under the expert with its title, state, date and conclusion.

For small questions tsukibito looks into the knowledge of all experts and past conversations itself, which costs fewer tokens than asking. It only reads the knowledge. Work that no expert covers it does itself, in your conversation with it.

An expert can write only to its own `knowledge/` and `skills/`, and asks before it does.

If experts keep knowledge about your work, set their folder to a place where it is allowed to be, such as a company repository.

## Model and effort

Work differs in how clever a model it takes and how much the model has to think. You can decide it in three places, and the most exact one counts:

1. For everything, on the settings page
2. For an expert, in its tab **Settings** or in `EXPERT.md`
3. For one message, below the text box. The conversation goes on with it

tsukibito can raise or lower the effort when it asks an expert, if a task is unusually hard or simple. Automatic work can have an effort of its own too.

If a model doesn't offer the chosen level, it gets the closest one. GitHub Copilot tells the app which levels a model offers. Azure OpenAI doesn't, so the app offers low, medium and high for reasoning models. Name others in `azure.models`, such as `{ "id": "gpt-5", "efforts": ["low", "high", "xhigh"] }`.

## Automatic work

An expert can start by itself. Tell tsukibito what to do and when, or add it in the tab **Automatic work**. Only what you have agreed to runs, and one button stops all of it.

- **At a set time**, on every day or on some days of the week
- **When a file is complete**. The path can contain `*` for a part that changes, such as `~/batch/*/summary.csv`. Best is a file that is written last or that marks the end. A file counts as complete when it hasn't changed for a minute. Only files that are new or have changed since you switched it on count

Each run is a request of its own in the list of the expert. Reading the folders of the expert needs no answer from you. For everything else, such as web pages, MCP tools and new knowledge, it waits for you as usual. The browser can notify you, as long as a window or tab with the app is open.

A run stops when it has used its number of tokens. It can go slightly over, because the count arrives after each reply of the model. There is also a limit for the runs per day.

Automatic work needs the app to be running and the computer to be awake. If it misses something, it runs once as soon as it can. Checking the time and the files uses no tokens.

## Saving tokens

The app sends short instructions, loads the descriptions of MCP tools and of rarely used tools only when they are needed, summarizes long conversations early and writes long results to files. Each conversation shows how many tokens it has used and which models replied, also when you leave the choice to Copilot with "Auto". You can save more:

- Start a new conversation for a new topic. Everything said before is sent again with every message
- Give simple experts a small model and a low effort, and only the `mcpServers` they need. See "Model and effort"
- Don't switch models in the middle of a long conversation. The new model can't use the discount for text that was sent before

## Settings

Most settings are on the settings page. They are saved in `~/.tsukibito/config.json`, which has a few more. Restart after you edit the file.

| Setting | Meaning | Default |
| --- | --- | --- |
| `language` | Language of the UI: `en` or `ja` | The one of the browser |
| `instructions` | Tone or background for every conversation | None |
| `defaultModel` | Model for new conversations, such as `azure/gpt-5` or `auto` | Azure OpenAI, then GitHub Copilot |
| `defaultEffort` | How much models think, unless an expert or a message says otherwise | The default of the model |
| `expertsDirectory` | Where the folders of the experts are | `~/.tsukibito/experts` |
| `mcpServers` | MCP servers, see below | None |
| `port` | Port of the app | `4321` |
| `browser` | Path of the browser that shows the app. It has to be based on Chromium | Edge or Chrome |
| `copilot.host` | Address of GitHub | `https://github.com` |
| `azure.baseUrl` | Endpoint of Azure OpenAI | None |
| `azure.models` | Name of each model (`id`) and of its deployment (`deployment`) if that differs. `efforts` lists the levels of effort it takes | None |
| `azure.wireApi` | `responses` or `completions` | `responses` |
| `azure.apiVersion` | API version | The v1 API |
| `azure.apiKeyEnv` | Environment variable with the API key | `AZURE_OPENAI_API_KEY` |
| `prices` | US dollars per million tokens of an Azure OpenAI model, by its `id`: `{ "gpt-5": { "input": 0, "cached": 0, "output": 0 } }`. The usage page needs them to show the cost | None |

### MCP servers

Write them in `mcpServers`, in the same form as `servers` in the `mcp.json` of VS Code.

```json
{
  "mcpServers": {
    "files": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/Users/me/Documents"]
    },
    "example": {
      "type": "http",
      "url": "https://mcp.example.com/mcp",
      "headers": { "Authorization": "Bearer ${env:EXAMPLE_TOKEN}" }
    }
  }
}
```

`${env:NAME}` stands for a variable from the environment or `.env`. Use it for tokens. Servers that need a sign-in in the browser (OAuth) are not supported yet. The app keeps `GH_TOKEN`, `GITHUB_TOKEN` and the sign-in of the GitHub CLI away from Copilot, and so from the servers. A server that needs one of them gets it through its `env`, such as `"GH_CONFIG_DIR": "/home/you/.config/gh"`.

### Behind a proxy

Set `NODE_USE_ENV_PROXY=1` in addition to `HTTPS_PROXY`, so that charts can read their data. This needs Node.js 22.21 or later, and `NODE_USE_ENV_PROXY` has no effect in `.env`. On a Mac, start the app from a terminal then.

### Where things are kept

Settings, conversations, requests and part of the sign-in are in `~/.tsukibito`. Set the environment variable `TSUKIBITO_HOME` to another folder to switch all of them at once.

## Development

```sh
npm run dev:server   # The server. Restarts on changes
npm run dev:web      # The UI at http://localhost:5173
npm run typecheck
npm test             # Uses the real SDK, a fake Azure OpenAI and Google Chrome. Needs no network access
npm run eval         # Checks the decisions of a real model. Uses your account and spends tokens
```

[SPEC.md](SPEC.md) lists what the app promises, and every line has a test. [docs/adr/](docs/adr/README.md) explains why it is built this way. If Google Chrome is not installed, set `CHROME_PATH` to another browser based on Chromium. [eval/README.md](eval/README.md) explains when to run `npm run eval`.

- `cli/`: the commands for the icon, the background and updates
- `server/`: runs the Copilot SDK and offers an API to the UI
- `web/`: the UI
- `shared/`: the state of a conversation, and the texts of the UI in `shared/locales/`

To add a language, write a file next to `shared/locales/en.ts` and list it in `index.ts`.
