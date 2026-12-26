/** Every sentence the user can see. Other locales follow this shape. */
export const en = {
  languageName: "English",
  /** The name of the agent that manages the experts, as opposed to the app */
  manager: "tsukibito",

  problems: {
    "attachment-too-large": (name: string) => `${name} is too large. Each file can be up to 10 MB.`,
    "attachment-too-long": (name: string) =>
      `${name} is too long. Text can be up to 200,000 characters.`,
    "attachment-unreadable": (name: string) =>
      `${name} is in a format that can't be read. Attach images, PDFs or text files.`,
    "attachments-too-large": () => "The attachments are too large. Together they can be up to 30 MB.",
    "approval-over": () => "This question has already been closed.",
    "account-unavailable": () => "This account can't be used now. Sign in again.",
    "api-key-missing": (variable: string) =>
      `Set the environment variable ${variable} to your Azure OpenAI API key, then restart.`,
    "azure-incomplete": () => "Azure OpenAI needs an endpoint and at least one model in the settings.",
    "bad-request": () => "The request was not in the expected form.",
    busy: () => "A conversation is still running. Wait for it to finish or stop it, then try again.",
    "chat-not-found": () => "This conversation doesn't exist.",
    "claude-failed": (reason: string) => `Claude can't be used: ${reason}`,
    "claude-key-missing": (variable: string) =>
      `Set the environment variable ${variable} to your Anthropic API key, then restart.`,
    "claude-needs-sign-in": () =>
      "Claude needs a sign-in. Run `npm run login:claude` in a terminal, then reload this page.",
    "claude-off": () => "Claude is switched off in the settings.",
    "config-changed": () =>
      "The file was changed somewhere else in the meantime. Load it again and repeat your changes.",
    "config-invalid": (reason: string) => `The settings are not valid. ${reason}`,
    "copilot-failed": (reason: string) => `GitHub Copilot can't be used: ${reason}`,
    "engine-fixed": () =>
      "A conversation can't change between Claude and other models. Start a new one instead.",
    "expert-exists": (id: string) => `There is already an expert called "${id}".`,
    "expert-not-found": (id: string) => `There is no folder for the expert "${id}".`,
    "expert-profile-invalid": (reason: string) => `EXPERT.md is not valid. ${reason}`,
    "expert-profile-missing": () => "The folder has no EXPERT.md.",
    "expert-settings-missing": () => "EXPERT.md doesn't start with settings between --- lines.",
    "expert-changed": () => "The files of this expert have changed in the meantime. Look at them again.",
    interrupted: () => "The app was closed before this was finished.",
    "mcp-server-unknown": (names: string) => `These MCP servers are not in config.json: ${names}`,
    "mcp-variable-missing": (variable: string) =>
      `An MCP server needs the environment variable ${variable}, which is not set.`,
    "mcp-needs-sign-in": () => "Servers that need a browser sign-in are not supported yet.",
    "note-not-found": (file: string) => `${file} doesn't exist any more.`,
    "no-model": () => "No model is available.",
    "no-connection": () => "The app can't be reached. Check that tsukibito is still running.",
    "no-secure-storage": () =>
      "This computer has no secure place to keep the sign-in. Run `npm run login` in a terminal instead.",
    "token-limit": (limit: string) =>
      `Stopped, because it used more than ${Number(limit).toLocaleString("en")} tokens. Send a message to go on.`,
    "trigger-folder-missing": (folder: string) => `The folder ${folder} can't be read.`,
    "trigger-limit": (limit: string) => `Not started, because it has already run ${limit} times today.`,
    "trigger-not-found": () => "This automatic work doesn't exist any more.",
    "trigger-path-relative": (path: string) => `Write the whole path instead of ${path}.`,
    "trigger-too-many-files": (limit: string) =>
      `More than ${limit} files match the path. Make it more exact.`,
    "wrong-address": () => "The app can't be used from this address.",
    "address-has-password": () =>
      "The address contains a password. Leave it out. Git asks you to sign in, or uses the sign-in that it knows.",
    "git-failed": (message: string) => `Git could not do this:\n${message}`,
    "git-missing": () => "Git was not found. Install it, or enter its path in the settings.",
    "sharing-conflict": (files: string) =>
      `You and others have changed the same lines, so the shared experts stay as they were on this computer: ${files}`,
    "not-sent": (reason: string) =>
      `The repository doesn't take the changes. The app tries again by itself.\n${reason}`,
    "not-proposed": (reason: string) =>
      `The shared repository doesn't take the files, so nothing was shared.\n${reason}`,
    "proposal-merged": () =>
      "The last pull request of this expert was merged. Update the shared experts in the settings first, so that its files are here.",
    "sharing-off": () => "The shared experts are not on this computer yet. Update them in the settings.",
    "repository-address-incomplete": (name: string) =>
      `Enter the whole address of the repository instead of ${name}, such as https://github.com/my-name/${name}`,
    "repository-public": () =>
      "Everybody can read this repository, so nothing was saved there. Make it private first.",
    "settings-have-secret": (place: string) =>
      `The settings were not saved, because there seems to be a password or a key in ${place}. Put it into an environment variable and write \${env:NAME} instead.`,
    unexpected: (message: string) => message,
  },

  activities: {
    web_fetch: "Opening a page",
    view: "Reading files",
    grep: "Searching files",
    glob: "Searching files",
    create: "Writing files",
    edit: "Writing files",
    bash: "Running a command",
    powershell: "Running a command",
    open_repository: "Getting the repository",
    propose_change: "Preparing the pull request",
    skill: "Checking the procedure",
    ask_expert: "Waiting for the expert",
    save_expert: "Creating an expert",
    save_trigger: "Setting up automatic work",
    draw_graph: "Drawing a graph",
    find_knowledge: "Looking through the knowledge of the experts",
    read_knowledge: "Looking through the knowledge of the experts",
    find_requests: "Looking through past requests",
    read_request: "Looking through past requests",
    finish_request: "Summing up",
  } as Record<string, string>,
  running: (tool: string) => `Running ${tool}`,
  working: "Working",

  approval: {
    label: "Question",
    page: "May I open this page?",
    tool: "May I run this tool?",
    write: "May I write this down?",
    expert: (name: string) => `May I create the expert "${name}"?`,
    trigger: (expert: string) => `May I let ${expert} start this by itself?`,
    repository: "May I download this repository and work on a copy?",
    command: "May I run this command?",
    commandRights: "It runs outside of the sandbox, with all your rights.",
    network: "May commands in this conversation connect to this site?",
    change: "May I open a pull request with this change?",
    changeAgain: "May I add this change to the pull request?",
    changeRoute: ({ repository, branch, base }: Record<"repository" | "branch" | "base", string>) =>
      `${repository}: ${branch}, for ${base}`,
    allow: "Allow",
    allowOnce: "Allow once",
    allowPage: (site: string) => `Allow ${site} in this conversation`,
    allowTool: (tool: string) => `Allow ${tool} in this conversation`,
    allowWrite: "Allow writing knowledge and skills in this conversation",
    deny: "Deny",
  },

  change: {
    tooLong: "This difference is too long to show here.",
    see: "See the pull request",
    open: "Open a pull request",
    onlyBranch: "The branch is pushed. Open the pull request where the repository is.",
  },

  triggers: {
    title: "Automatic work",
    intro: "Experts can start by themselves at set times or when files are complete. This works while tsukibito is running and the computer is awake. Waiting uses no tokens.",
    none: "Nothing is set up yet.",
    add: "Add automatic work",
    pause: "Stop all",
    resume: "Resume",
    paused: "All automatic work is stopped. What is missed now is not made up for later.",
    notify: "Turn on notifications",
    notifyDenied: "The browser blocks notifications from this page. Allow them in its settings.",
    ask: "Ask for a new one",
    draft: "When the night batch ends, ",
    enabled: (title: string) => `Start "${title}" automatically`,
    runNow: "Run now",
    running: "Running",
    edit: "Edit",
    trigger: "Starts",
    limit: "Limits",
    next: "Next",
    last: "Last",
    never: "Not run yet",
    notPlanned: "Not planned",
    recent: "Recent automatic runs",
    limits: (tokens: string, runs: number) =>
      `Up to ${tokens} tokens per run and ${runs} runs per day`,
    schedule: (days: string, time: string) => `${days} at ${time}`,
    effort: (level: string) => `Effort: ${level}`,
    everyDay: "Every day",
    files: (path: string) => `When ${path} is complete`,
    expert: "Expert",
    name: "Title",
    message: "What to do",
    when: "When",
    atTime: "At a set time",
    onFiles: "When a file is complete",
    time: "Time",
    days: "Days (every day if none is chosen)",
    path: "File",
    pathHint:
      "The whole path. Use * for a part that changes, such as a date. Best is a file that is written last or that marks the end. A file counts as complete when it hasn't changed for a minute.",
    usualEffort: "Usual one of the expert",
    maxTokens: "Tokens per run, at most",
    maxRunsPerDay: "Runs per day, at most",
    save: "Save",
  },

  states: { working: "Working", waiting: "Needs you", done: "Done" },

  composer: {
    label: "Message",
    attach: "Attach",
    detach: (name: string) => `Remove ${name}`,
    send: "Send",
    stop: "Stop",
    askManager: "Ask tsukibito",
    askExpert: (name: string) => `Ask ${name} directly`,
    model: "Model",
    autoModel: "Auto",
  },

  effort: {
    label: "Effort",
    standard: "Default",
    levels: {
      none: "None",
      minimal: "Minimal",
      low: "Low",
      medium: "Medium",
      high: "High",
      xhigh: "Extra high",
      max: "Maximum",
    },
  },

  sidebar: {
    label: "tsukibito and the experts",
    toggle: "Menu",
    experts: "Experts",
    sharedExperts: "Shared experts",
    newExpert: "Create an expert",
    monthUsage: "Usage this month",
    settings: "Settings",
    waiting: (count: number) =>
      count === 1 ? "1 request needs your decision" : `${count} requests need your decision`,
    nothingWaiting: "Nothing needs you",
  },

  tabs: {
    label: "Views",
    talk: "Conversation",
    allRequests: "All requests",
    requests: "Requests",
    triggers: "Automatic work",
    usage: "Usage",
    knowledge: "What it knows",
    settings: "Settings",
  },

  chats: {
    delete: "Delete",
    deleteWarning: "This can't be undone.",
    confirmDelete: "Delete",
    cancel: "Cancel",

    image: (description: string) => `Image: ${description}`,
    finish: "Mark as done",
    new: "New conversation",
    newRequest: "New request",
    startedByItself: "Started by itself",
  },

  requests: {
    label: "Requests",
    search: "Search requests and conversations",
    notFound: "Nothing found",
    none: "No requests yet",
    columns: {
      state: "State",
      expert: "Expert",
      title: "Request",
      conclusion: "Finding",
      origin: "Asked by",
      updatedAt: "Updated",
      tokens: "Tokens",
    },
    origins: { user: "You", automatic: "Automatic" },
  },

  home: {
    decisions: (count: number) =>
      count === 0
        ? "Nothing needs your decision now."
        : count === 1
          ? "1 thing needs your decision."
          : `${count} things need your decision.`,
    asks: (expert: string, question: string) => `${expert} asks: ${question}`,
    awaitsReply: (expert: string) => `${expert} is waiting for your reply.`,
    working: (expert: string) => `${expert} is working on it.`,
    noExperts: "There are no experts yet. They take care of one kind of work and remember what they learn.",
    earlier: "Earlier conversations",
    earlierRequests: "Recent requests",
    all: "See all requests",
    noModels:
      "No model is available. Sign in to GitHub, set up Azure OpenAI or switch on Claude in the settings.",
    openSettings: "Open settings",
    serverProblem: (server: string, reason: string) =>
      `The MCP server ${server} is not connected: ${reason}`,
  },

  expert: {
    problem: (reason: string) => `This expert can't be used. ${reason}`,
    description: "What it takes care of",
    descriptionHint: (path: string) =>
      `Its name, its description and the names of its folders are in ${path}. They are the same for everybody who uses this expert.`,
    ownChoice: "This is your own choice. If you share the expert, it stays with you.",
    recommended: (choice: string) => `As recommended for this expert (${choice})`,
    folders: "Folders it needs",
    foldersHint: "The expert can read a folder only after you have said here where it is.",
    folderPath: (name: string) => `Where ${name} is`,
    folderPlaceholder: "The whole path",
    folderMissing: "Not allowed yet",
    allowFolder: (path: string) => `Allow reading ${path}`,
    foldersMissing: (names: string) => `This expert can't read these folders yet: ${names}`,
    sameModel: "Same as who asks",
    usualEffort: "As in the settings",
    onlyHere: "Keep it on this computer only",
    onlyHereHint: "Your own repository then no longer has its folder. Its history there stays.",
    newExpertDraft: "I want a new expert. It should take care of ",
  },

  sharing: {
    title: "Sharing",
    same: "The others have everything that is here.",
    some: (count: number) =>
      count === 1
        ? "The others don't have one file as it is here."
        : `The others don't have ${count} files as they are here.`,
    onlyYou: "Only you have this expert.",
    allProposed: "The pull request has everything that the others don't have yet.",
    ownCounts: "On this computer, your own version counts until they have taken all of it.",
    look: "Choose what to share…",
    hint: "The app opens a pull request with these files. Everybody who can read the shared repository sees them right away, and their experts get them once it is merged. What you chose above stays with you.",
    needed: "The others can't use the expert without this file.",
    isProposed: "The pull request already has this.",
    personal: (found: string) => `This looks personal: ${found}`,
    propose: (count: number) =>
      count === 1 ? "Open a pull request with 1 file" : `Open a pull request with ${count} files`,
    add: (count: number) =>
      count === 1 ? "Add 1 file to the pull request" : `Add ${count} files to the pull request`,
    cancel: "Cancel",
    see: "See the pull request",
    open: "Open a pull request there",
    onlyBranch: (branch: string, reason: string) =>
      `The files are in the branch ${branch}, but the app couldn't open a pull request: ${reason}`,
  },

  knowledge: {
    label: "What it knows",
    intro: "Confirmed facts and procedures that the expert has written down. It reads them before it works.",
    none: "Nothing has been written down yet.",
    columns: { title: "Item", kind: "Kind", file: "File", updatedAt: "Updated" },
    kinds: { knowledge: "Knowledge", skills: "Procedure" },
    close: "Close",
  },

  usage: {
    tokens: (count: string) => `${count} tokens`,
    detail: (sent: string, cached: string, received: string) =>
      `${sent} sent (${cached} at the cached rate), ${received} received`,
    credits: (credits: string) => `${credits} AI credits`,
    dollars: (dollars: string) => `${dollars} at API prices`,
  },

  usagePage: {
    month: "Month",
    groupBy: "Show by",
    groups: { expert: "Expert", chat: "Conversation", model: "Model", day: "Day" },
    none: "Nothing was used in this month.",
    tokens: (count: string) => `${count} tokens`,
    costByExpert: "Cost by expert",
    tokensByExpert: "Tokens by expert",
    own: "You",
    automatic: "Automatic",
    others: "Others",
    columns: {
      cost: "Cost",
      yourCost: "Cost (you)",
      automaticCost: "Cost (automatic)",
      tokens: "Tokens",
      yourTokens: "Tokens (you)",
      automaticTokens: "Tokens (automatic)",
    },
    deletedChat: "Deleted conversation",
    noPrice: (models: string) =>
      `The cost doesn't include ${models}, because the price is not known.`,
    addPrice: "Add it to the settings",
    coveredByPlan: (dollars: string) => `Your Claude plan covered more, worth ${dollars} at API prices.`,
    hint: "In US dollars. One AI credit of GitHub Copilot counts as 0.01 dollars, also while your plan covers it. What a Claude plan covers counts as nothing, and other use of Claude is an estimate. Tokens include what is sent again with every message.",
  },

  graph: {
    source: "Data:",
    readAt: (time: string) => `, read on ${time}`,
    marks: { highest: "Highest", lowest: "Lowest" },
    writtenByAi: "The AI wrote these numbers itself. Check them before you rely on them.",
    failed: (title: string, reason: string) => `Could not draw "${title}": ${reason}`,
  },

  /** Words of ex-grid by its label ids. Words that are missing here appear in its built-in English. */
  grid: {
    grid: "Table",
    "sort-ascending": "Sort ascending",
    "sort-descending": "Sort descending",
    "clear-filter": "Clear filter",
    "select-column": "Select column",
    copy: "Copy",
    "copy-with-headers": "Copy with headers",
    "column-menu": "Column menu",
    "column-menu-filtered": "Column menu, filtered",
    "column-filtered": "Filtered",
    find: "Find",
    "find-field": "Find what",
    "find-match-case": "Match case",
    "find-whole-cell": "Match entire cell",
    "find-next": "Next",
    "find-previous": "Previous",
    "find-not-found": "No match",
    "find-found-in-header": "Found in the header {column}",
    "find-all": "Find all",
    "find-all-list": "Matches",
    "find-all-found": "{count} cells found",
    "find-all-found-one": "1 cell found",
    "find-all-none": "No cells found",
    "find-all-in-row": "Row {row}, {column}",
    "find-all-in-labelled-row": "{row}, {column}",
    "find-all-in-header": "Header {column}",
    "filter-ok": "OK",
    "filter-cancel": "Cancel",
    "filter-search": "Search",
    "filter-add-to-current": "Add current selection to filter",
    "filter-select-all": "(Select all)",
    "filter-select-all-search-results": "(Select all search results)",
    "filter-blanks": "(Blanks)",
    "filter-and": "And",
    "filter-or": "Or",
    "filter-none": "(None)",
    "filter-not-readable": "“{text}” is not a value of this column.",
    "filter-operator-equals": "Equals",
    "filter-operator-notEquals": "Does not equal",
    "filter-operator-greaterThan": "Greater than",
    "filter-operator-greaterThanOrEqual": "Greater than or equal to",
    "filter-operator-lessThan": "Less than",
    "filter-operator-lessThanOrEqual": "Less than or equal to",
    "filter-operator-contains": "Contains",
    "filter-operator-doesNotContain": "Does not contain",
    "filter-operator-startsWith": "Begins with",
    "filter-operator-endsWith": "Ends with",
    "filter-operator-in": "Is one of",
    "filter-operator-isBlank": "Is blank",
    "filter-operator-isNotBlank": "Is not blank",
    "refused-copy-misaligned-shape":
      "Nothing was copied. Select ranges that share their rows or their columns.",
    "refused-copy-clipboard-unavailable": "Nothing was copied. The browser refused the clipboard.",
    "selected-outside-view": "{count} cells selected (outside the visible range)",
    "go-to-selection": "Go to selection",
    "selected-cells": "{count} cells selected",
    "summary-average": "Average",
    "summary-count": "Count",
    "summary-numerical-count": "Numerical count",
    "summary-min": "Min",
    "summary-max": "Max",
    "summary-sum": "Sum",
    "summary-pending": "Calculating…",
    "summary-menu": "Figures to show",
  } as Record<string, string>,

  settings: {
    views: { label: "Ways to edit", page: "Page", json: "JSON" },
    search: "Search settings",
    notFound: "No setting matches.",
    parts: "Parts of the settings",
    groups: {
      general: "General",
      models: "Models",
      copilot: "GitHub Copilot",
      azure: "Azure OpenAI",
      claude: "Claude",
      experts: "Experts",
      tools: "Tools",
      app: "App",
    },
    /** The settings of `shared/config.ts`. Editors show these texts too, for config.json. */
    items: {
      language: { title: "Language", help: "The language of the app: `en` or `ja`." },
      instructions: {
        title: "Instructions for every conversation",
        help: "Tone, background or anything else to keep in mind.",
      },
      defaultModel: { title: "Model for new conversations", help: "Experts can have their own." },
      defaultEffort: {
        title: "Effort",
        help: "How much the model thinks. More takes longer and uses more tokens. Experts and messages can have their own.",
      },
      prices: {
        title: "Prices of the models",
        help: 'US dollars per million tokens of the Azure OpenAI models, for the usage page: { "gpt-5": { "input": 0, "cached": 0, "output": 0 } }',
      },
      "copilot.host": {
        title: "Address of GitHub",
        help: "Only if your company has an address of its own.",
      },
      "azure.baseUrl": { title: "Endpoint", help: "Such as https://example.openai.azure.com." },
      "azure.models": {
        title: "Models",
        help: "The `id` is the name of the model. `deployment` is for a deployment with a different name, and `efforts` lists the levels of effort if they are not the usual ones.",
      },
      "azure.apiKeyEnv": {
        title: "Variable with the API key",
        help: "The name of the environment variable. The key itself is never saved in the settings.",
      },
      "azure.wireApi": { title: "API", help: "Chat completions are for older models." },
      "azure.apiVersion": { title: "API version", help: "Only for the API before v1." },
      "claude.enabled": {
        title: "Use Claude",
        help: "Run `npm run login:claude` in a terminal once to use your Claude plan.",
      },
      "claude.apiKeyEnv": {
        title: "Variable with an API key",
        help: "To pay by use instead of using a plan. The name of the environment variable, not the key.",
      },
      "claude.baseUrl": { title: "Address of a gateway", help: "Only if requests go through one." },
      expertsDirectory: {
        title: "Folder for experts",
        help: "Your own experts and what they know about your work. Choose a place where that is allowed to be. Your own repository only saves them in the usual place.",
      },
      personalRepository: {
        title: "Your own repository",
        help: "Keeps these settings and your own experts, with their history, and brings them to your other computers. Enter the address of a private Git repository, such as `https://github.com/my-name/tsukibito-settings`. README.md says how to create one.",
      },
      "sharing.repository": {
        title: "Repository with shared experts",
        help: "The experts that you use together with others. Enter the address of their Git repository, such as `https://github.com/my-company/experts`. README.md says how to create one.",
      },
      "sharing.autoUpdate": {
        title: "Update shared experts automatically",
        help: "Takes in what others have changed every few minutes, but never while a reply is in progress.",
      },
      experts: {
        title: "Your choices for experts",
        help: "The model, the effort and the places of the folders for each expert. They are not shared. The page of an expert changes them, too.",
      },
      mcpServers: {
        title: "MCP servers",
        help: 'Tools of other programs, in the same form as "servers" in the mcp.json of VS Code.',
      },
      gitPath: {
        title: "Path of Git",
        help: "Only if the app doesn't find Git by itself. It needs it for the repositories.",
      },
      port: { title: "Port", help: "Part of the address of the app. Applies after a restart." },
    },

    languageAuto: "Same as the browser",
    defaultModelAuto: "Choose automatically",
    /** For a setting whose default has no name */
    notSet: "Not set",
    azureModelsHint:
      "One per line. If the deployment has a different name, write it after an equals sign: gpt-5 = my-deployment",
    azureKeySet: (variable: string) => `The API key is read from ${variable}.`,
    azureKeyMissing: (variable: string) =>
      `The API key is not set. Put it in the environment variable ${variable} or in .env, then restart.`,
    claudeReady: "Ready",
    repository: {
      never: "Not fetched yet.",
      updating: "Updating…",
      waiting: "There is news. It comes in once no reply is in progress.",
      update: "Update now",
      experts: (count: number) => (count === 1 ? "1 expert" : `${count || "No"} experts`),
      sharedAsOf: (experts: string, time: string) => `${experts}, up to date as of ${time}.`,
      savedAsOf: (time: string) => `Everything is saved as of ${time}.`,
      unmerged: "There are changes that are not on the main branch yet.",
      showUnmerged: "Look at them and merge",
      replaced: (directory: string) =>
        `The repository had other versions of some files. The ones of this computer are now in ${directory}`,
    },
    reset: "Reset",
    editJson: "Edit as JSON",
    waiting: "The changes are saved. They apply once no reply is in progress or waits for your decision.",
    mistake: "Until this is fixed, the app keeps the last settings that worked.",

    openEditor: "Open in VS Code",
    save: "Save",
    saved: "Saved",
    unsaved: "Not saved yet",
    loadAgain: "Load the file again",
    line: (line: number, mistake: string) => `Line ${line}: ${mistake}`,

    accounts: "Accounts",
    noAccount: "You are not signed in.",
    active: "In use",
    use: "Use this account",
    signOut: "Sign out",
    signIn: "Sign in to GitHub",
    addAccount: "Add another account",
    accountProblem: (reason: string) => `Can't be used: ${reason}`,
    continueSignIn: "Continue on GitHub",
    signInWaiting: "Open the page and allow access. This screen updates when you are done.",
  },
};

export type Texts = typeof en;
