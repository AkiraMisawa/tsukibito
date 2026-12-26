/** Every sentence the user can see. Other locales follow this shape. */
export const en = {
  languageName: "English",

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
    "bad-request": () => "The request was not in the expected form.",
    busy: () => "A conversation is still running. Wait for it to finish or stop it, then try again.",
    "chat-not-found": () => "This conversation doesn't exist.",
    "config-invalid": (reason: string) => `The settings are not valid. ${reason}`,
    "copilot-failed": (reason: string) => `GitHub Copilot can't be used: ${reason}`,
    "expert-exists": (id: string) => `There is already an expert called "${id}".`,
    "expert-not-found": (id: string) => `There is no folder for the expert "${id}".`,
    "expert-profile-invalid": (reason: string) => `EXPERT.md is not valid. ${reason}`,
    "expert-profile-missing": () => "The folder has no EXPERT.md.",
    "expert-settings-missing": () => "EXPERT.md doesn't start with settings between --- lines.",
    "mcp-server-unknown": (names: string) => `These MCP servers are not in config.json: ${names}`,
    "mcp-variable-missing": (variable: string) =>
      `An MCP server needs the environment variable ${variable}, which is not set.`,
    "mcp-needs-sign-in": () => "Servers that need a browser sign-in are not supported yet.",
    "no-connection": () => "The app can't be reached. Check that tsukibito is still running.",
    "no-secure-storage": () =>
      "This computer has no secure place to keep the sign-in. Run `npm run login` in a terminal instead.",
    "wrong-address": () => "The app can't be used from this address.",
    unexpected: (message: string) => message,
  },

  activities: {
    web_fetch: "Opening a page",
    view: "Reading files",
    grep: "Searching files",
    glob: "Searching files",
    create: "Writing down knowledge",
    edit: "Writing down knowledge",
    skill: "Checking the procedure",
    ask_expert: "Waiting for the expert",
    save_expert: "Creating an expert",
    find_requests: "Looking through past requests",
    read_request: "Looking through past requests",
    finish_request: "Summing up",
  } as Record<string, string>,
  running: (tool: string) => `Running ${tool}`,
  working: "Working",

  approval: {
    label: "Question",
    from: (expert: string, question: string) => `${expert}: ${question}`,
    page: "May I open this page?",
    tool: (tool: string, server: string) => `May I run ${tool} on ${server}?`,
    write: (files: string) => `May I write to ${files}?`,
    expert: (name: string) => `May I create the expert "${name}"?`,
    allow: "Allow",
    allowOnce: "Allow once",
    allowPage: (site: string) => `Allow ${site} in this conversation`,
    allowTool: (tool: string) => `Allow ${tool} in this conversation`,
    allowWrite: "Allow writing knowledge and skills in this conversation",
    deny: "Deny",
  },

  states: { working: "Working", waiting: "Needs you", done: "Done" },

  composer: {
    label: "Message",
    placeholder: "Type a message (Shift+Enter for a new line)",
    attach: "Attach",
    detach: (name: string) => `Remove ${name}`,
    send: "Send",
    stop: "Stop",
    model: "Model",
    autoModel: "Auto",
  },

  sidebar: {
    label: "Conversations and experts",
    toggle: "Menu",
    newChat: "New conversation",
    search: "Search conversations",
    notFound: "Nothing found",
    experts: "Experts",
    newExpert: "Create an expert",
    chats: "Conversations",
    settings: "Settings",
    waiting: (count: number) => `${count} need you`,
  },

  chats: {
    delete: (title: string) => `Delete "${title}"`,
    deleteWarning: "This can't be undone.",
    confirmDelete: "Delete",
    cancel: "Cancel",

    image: (description: string) => `Image: ${description}`,
    finish: "Mark as done",
    request: (title: string) => `Request: ${title}`,
  },

  home: {
    greeting: "What shall we take care of first?",
    openRequests: "Open requests",
    noModels:
      "No model is available. Sign in to GitHub or set up Azure OpenAI in the settings.",
    openSettings: "Open settings",
    serverProblem: (server: string, reason: string) =>
      `The MCP server ${server} is not connected: ${reason}`,
  },

  expert: {
    filter: "Filter by state",
    all: "All",
    noRequests: "No requests yet. You can ask directly below.",
    noMatches: "No requests match.",
    problem: (reason: string) => `This expert can't be used. ${reason}`,
    newExpertDraft: "I want a new expert. It should take care of ",
  },

  usage: {
    summary: (sent: string, cached: string, received: string) =>
      `Tokens in this conversation: ${sent} sent (${cached} at the cached rate), ${received} received`,
    credits: (credits: string) => `${credits} AI credits`,
  },

  settings: {
    title: "Settings",
    language: "Language",
    languageAuto: "Same as the browser",
    accounts: "GitHub Copilot account",
    noAccount: "You are not signed in.",
    active: "In use",
    use: "Use this account",
    signOut: "Sign out",
    signIn: "Sign in to GitHub",
    addAccount: "Add another account",
    accountProblem: (reason: string) => `Can't be used: ${reason}`,
    continueSignIn: "Continue on GitHub",
    signInWaiting: "Open the page and allow access. This screen updates when you are done.",
    instructions: "Instructions for every conversation",
    instructionsHint: "Tone, background or anything else to keep in mind.",
    defaultModel: "Model for new conversations",
    defaultModelAuto: "Choose automatically",
    expertsDirectory: "Folder for experts",
    expertsDirectoryHint:
      "Work knowledge is kept here. Choose a place where it is allowed to be, such as a company repository.",
    azure: "Azure OpenAI",
    azureUrl: "Endpoint",
    azureModels: "Models",
    azureModelsHint:
      "One per line. If the deployment has a different name, write it after an equals sign: gpt-5 = my-deployment",
    azureKeySet: (variable: string) => `The API key is read from ${variable}.`,
    azureKeyMissing: (variable: string) =>
      `The API key is not set. Put it in the environment variable ${variable} or in .env, then restart.`,
    other: (path: string) => `MCP servers and other settings are in ${path}.`,
    save: "Save",
    saved: "Saved",
  },
};

export type Texts = typeof en;
