import type { BrowserStep, Decision } from "../chat.ts";
import type { Reason } from "../checkups.ts";
import type { DiagramLook } from "../diagram.ts";
import type { Improvement } from "../improvements.ts";

/** What the proposal to improve the app is made of. `names` are those of the programs. */
type ImprovementText = Improvement & { title: string; names: string };

function inMinutes(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

/** Seconds, with a decimal if there are few */
export const toShort = (seconds: number) => (seconds < 10 ? seconds.toFixed(1) : String(Math.round(seconds)));

/** What took longer than nothing, in whole minutes and seconds */
export function inWhole(seconds: number): { minutes: number; rest: number } {
  const all = Math.max(1, Math.round(seconds));
  return { minutes: Math.floor(all / 60), rest: all % 60 };
}

/** The settings about one look of diagrams. `K` is its place in the file */
function lookSettings<K extends string>(place: K, name: string) {
  const help = "Counts for every diagram for which you haven't chosen something else.";
  const about = (what: string) => ({ title: `${name}: ${what}`, help });
  return {
    [`${place}.notes`]: about("explanations"),
    [`${place}.tech`]: about("technology"),
    [`${place}.charts`]: about("small charts"),
    [`${place}.colours`]: about("colours"),
    [`${place}.direction`]: about("direction"),
    [`${place}.size`]: about("size of the text"),
  } as Record<`${K}.${keyof DiagramLook}`, { title: string; help: string }>;
}

/** Every sentence the user can see. Other locales follow this shape. */
export const en = {
  languageName: "English",
  /** The name of the agent that manages the experts, as opposed to the app */
  manager: "tsukibito",

  problems: {
    "attachment-too-large": (name: string) => `${name} is too large. Each file can be up to 10 MB.`,
    "attachment-unreadable": (name: string) =>
      `${name} is in a format that can't be read. Attach images, PDFs or text files.`,
    "attachments-too-large": () => "The attachments are too large. Together they can be up to 30 MB.",
    "merge-changed": () => "It wasn't merged, because it has new commits since you agreed.",
    "approval-over": () => "This question has already been closed.",
    "only-on-card": () => "What holds for longer can't be allowed in words. Use the buttons of the question.",
    "browser-missing": () => "Only the desktop app has a browser beside the conversation.",
    "browser-tab-closed": () => "This tab is closed.",
    "browser-no-address": (text: string) => `"${text}" is no address that can be opened here. Write it like example.com.`,
    "web-app-not-started": () => "The web app didn't start. The messages of the server say why.",
    "account-unavailable": () => "This account can't be used now. Sign in again.",
    "api-key-missing": (variable: string) =>
      `Set the environment variable ${variable} to your Azure OpenAI API key, then restart.`,
    "azure-incomplete": () => "Azure OpenAI needs an endpoint and at least one model in the settings.",
    "azure-endpoint-missing": () => "Set the endpoint of Azure OpenAI in the settings first.",
    "bad-request": () => "The request was not in the expected form.",
    busy: () => "A conversation is still running. Wait for it to finish or stop it, then try again.",
    "calendar-address": () => "Enter the whole address of the calendar. It begins with https://.",
    "calendar-invalid": () =>
      "There is no calendar in the iCal format at this address. An address that shows the calendar as a web page doesn't work.",
    "calendar-unreachable": (reason: string) => `The calendar can't be read: ${reason}`,
    "chat-not-found": () => "This conversation doesn't exist.",
    "claude-failed": (reason: string) => `Claude can't be used: ${reason}`,
    "claude-key-missing": (variable: string) =>
      `Set the environment variable ${variable} to your Anthropic API key, then restart.`,
    "claude-needs-sign-in": () =>
      "Claude needs a sign-in. Run `npm run login:claude` in a terminal, then reload this page.",
    "claude-not-included": () =>
      "This build comes without Claude. To use it, get the source of tsukibito and start it with `npm run desktop`.",
    "claude-off": () => "Claude is switched off in the settings.",
    "config-changed": () =>
      "The file was changed somewhere else in the meantime. Load it again and repeat your changes.",
    "condition-gone": () => "This condition doesn't exist any more.",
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
    "glossary-invalid": (reason: string) => `The file glossary.json is not valid. ${reason}`,
    interrupted: () => "The app was closed before this was finished.",
    "mcp-server-unknown": (names: string) => `These MCP servers are not in config.json: ${names}`,
    "mcp-variable-missing": (variable: string) =>
      `An MCP server needs the environment variable ${variable}, which is not set.`,
    "mcp-needs-sign-in": () => "Servers that need a browser sign-in are not supported yet.",
    "project-invalid": (reason: string) => `PROJECT.md is not valid. ${reason}`,
    "project-not-found": () => "This project doesn't exist.",
    "expert-not-in-project": (name: string) => `${name} doesn't work on this project. Add them in its settings.`,
    "note-not-found": (file: string) => `${file} doesn't exist any more.`,
    "notes-changed": (file: string) => `${file} has changed since, so this can't be taken back.`,
    "note-changed": (file: string) =>
      `${file} has changed in the meantime. Look at it again, and then correct it.`,
    "origin-missing": (path: string) => `${path} isn't there now, or can't be opened.`,
    "origin-no-table": (path: string) => `${path} isn't a table in a text file, such as CSV.`,
    "origin-secret": (path: string) => `${path} usually holds secrets, so the app doesn't read it.`,
    "origin-sheet-missing": (sheet: string) =>
      `There is no sheet "${sheet}" any more. Give one this name again to fill it from the file.`,
    "sheet-not-found": (sheet: string) => `There is no sheet "${sheet}".`,
    "copy-too-large": (name: string) => `${name} is too large to copy: up to 100 MB. Use it where it is instead.`,
    "origin-too-large": (path: string) => `${path} is too large. A sheet can take up to 300,000 cells from a file.`,
    "message-sent": () => "This message is on its way already.",
    "no-pull-request": () =>
      "Give the address of a pull request, such as https://github.com/owner/name/pull/12",
    "pull-request-unreadable": (reason: string) => `The pull request can't be read: ${reason}`,
    "review-not-sent": (reason: string) => `Nothing was sent. The drafts are still here. ${reason}`,
    "review-without-summary": () => "Write a summary first. GitHub needs one for this.",
    "review-requests-unreadable": (reason: string) =>
      `Can't find out which reviews others ask you for: ${reason}`,
    "review-limit": (limit: string) =>
      `Stopped, because the reviews that begin by themselves have used today's ${Number(limit).toLocaleString("en")} tokens. Send a message to go on.`,
    "comment-limit": (limit: string) =>
      `Stopped, because what experts begin by themselves on pull requests has used today's ${Number(limit).toLocaleString("en")} tokens. Send a message to go on.`,
    "comment-misplaced": (place: string) =>
      `The pull request has changed, and the comment on ${place} has no line any more. Delete it, or say it in the summary.`,
    "speech-failed": (reason: string) => `This could not be turned into text: ${reason}`,
    "speech-model-missing": (place: string) => `The model isn't there: ${place}`,
    "speech-model-not-fetched": (reason: string) => `The model could not be fetched: ${reason}`,
    "speech-model-wrong": (file: string) =>
      `What came isn't the model ${file}, so it was deleted. Look at where the model comes from in the settings.`,
    "speech-not-ready": () => "The model for voice input isn't there yet.",
    "term-exists": (term: string) => `"${term}" is in the glossary already.`,
    "standard-invalid": (reason: string) => `This standard can't be used. ${reason}`,
    "standard-not-found": () => "This standard doesn't exist any more.",
    "secret-not-found": () => "This entry isn't in the list any more.",
    "site-invalid": (site: string) =>
      `"${site}" is no site. Write it as wiki.example.com, or as *.example.com for all sites below one.`,
    "comment-not-found": () => "This comment is not a draft any more.",
    "no-model": () => "No model is available.",
    "no-title": () => "No title came back. Try again, or write one yourself.",
    "no-connection": () => "The app can't be reached. Check that tsukibito is still running.",
    "no-secure-storage": () =>
      "This computer has no secure place to keep the sign-in. Run `npm run login` in a terminal instead.",
    "task-limit": (limit: string) =>
      `Stopped, because the tasks that experts begin by themselves have used today's ${Number(limit).toLocaleString("en")} tokens. Send a message to go on.`,
    "changed-since": () => "This has changed again since, so it can't be undone here.",
    "task-changed": () => "This task has changed again since, so this can't be undone here.",
    "task-not-begun": () =>
      "The expert hasn't begun by itself, because automatic work is stopped or has used today's tokens. The task is in the plan.",
    "task-not-found": () => "This task doesn't exist any more.",
    "token-limit": (limit: string) =>
      `Stopped at the limit of ${Number(limit).toLocaleString("en")} tokens. Send a message to go on.`,
    "hand-over-folder-missing": (folder: string) =>
      `The folder ${folder} isn't there. Connect it, or name another one in the settings.`,
    "hand-over-failed": (reason: string) => `The file could not be put there: ${reason}`,
    "template-missing": (path: string) =>
      `The template ${path} can't be read, and no file is made without it. Connect its folder, or name another one in the settings.`,
    "template-invalid": (program: string) =>
      `The template for ${program} can't be used, and no file is made without it. It may be encrypted or damaged, or have no place for a title and a text. Name another one in the settings.`,
    "trigger-folder-missing": (folder: string) => `The folder ${folder} can't be read.`,
    "trigger-folder-silent": (folder: string) =>
      `The folder ${folder} doesn't answer. If it is on a network, check the connection.`,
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
    "file-has-secret": (path: string) =>
      `Nothing was shared, because there seems to be a password or a key in ${path}.`,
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

  /** The app in a window of its own. */
  desktop: {
    open: "Open tsukibito",
    quit: "Quit",
    update: (version: string) => `Update to ${version}`,
    updating: "Downloading the update…",
    updateReady: (version: string) => `tsukibito ${version} is available`,
    updateHint: "Click here to install it. The app closes and starts again by itself.",
    updateFailed: "The update failed",
    cut: "Cut",
    copy: "Copy",
    paste: "Paste",
    ok: "OK",
    cancel: "Cancel",
  },

  activities: {
    web_fetch: "Opening a page",
    view: "Reading files",
    grep: "Searching files",
    rg: "Searching files",
    glob: "Searching files",
    create: "Writing files",
    edit: "Writing files",
    apply_patch: "Writing files",
    bash: "Running a command",
    powershell: "Running a command",
    open_repository: "Getting the repository",
    update_copy: "Getting what others have pushed",
    start_web_app: "Starting the web app",
    use_browser: "Using the browser",
    show_trials: "Listing what it has tried",
    verify_condition: "Showing what it has verified",
    answer_note: "Answering your notes",
    ask_about_conditions: "Asking how to verify the rest",
    propose_change: "Preparing the pull request",
    read_feedback: "Reading what others say about the pull request",
    begin_on_comments: "Setting up automatic work",
    read_pull_request: "Reading the pull request",
    draft_review: "Drafting comments",
    keep_standard: "Keeping a standard",
    skill: "Checking the procedure",
    ask_expert: "Asking an expert",
    start_request: "Beginning another request",
    stop_request: "Stopping an expert",
    save_expert: "Creating an expert",
    save_trigger: "Setting up automatic work",
    ask_for_decision: "Preparing a question",
    ask_for_access: "Asking for what the sandbox keeps back",
    draw_graph: "Drawing a graph",
    find_knowledge: "Looking through the knowledge of the experts",
    read_attachment: "Reading an attached file",
    read_knowledge: "Looking through the knowledge of the experts",
    manage_tasks: "Looking at your tasks",
    operate_app: "Changing the app",
    show_beside: "Looking for what to show",
    save_to_project: "Keeping something in the project",
    read_from_project: "Reading what the project keeps",
    save_result: "Keeping a result",
    read_results: "Looking through what was made before",
    find_requests: "Looking through past requests",
    read_request: "Looking through past requests",
    finish_request: "Summing up",
  } as Record<string, string>,
  running: (tool: string) => `Running ${tool}`,
  writing: (file: string) => `Writing ${file}`,
  working: "Working",

  approval: {
    label: "Question",
    page: "May I open this page?",
    /** To read a site in the browser beside the conversation */
    browser: "May I use this site in the browser?",
    browserReads: "I open and read pages there, and follow links.",
    browserSignedIn: "I open and read pages there, and follow links. The site may show me what it shows only to you, because you have signed in in this browser.",
    browserDoes: "May I do this on the site?",
    /** What may change something on a site. `on` names the field, the button or the key */
    deeds: {
      press: (on: string, _text: string) => (on ? `Press “${on}”` : "Press a button without a name"),
      type: (on: string, text: string) => `Write into ${on ? `“${on}”` : "a field without a name"}: ${text}`,
      key: (on: string, _text: string) => `Press the key ${on}`,
    },
    browserEachTime: "You are asked each time about what may change something on the site, unless it is checked automatically and can be undone.",
    signIn: (site: string) => `Please sign in to ${site}`,
    signInHint: "Do that in the browser beside this conversation. I don't see what you write there. After that, I read the site with your sign-in.",
    signedIn: "I have signed in",
    notSignedIn: "Go on without it",
    tool: "May I run this tool?",
    write: "May I write this down?",
    expert: (name: string) => `May I create the expert "${name}"?`,
    trigger: (expert: string) => `May I let ${expert} start this by itself?`,
    replaces: (title: string) => `It takes the place of "${title}".`,
    operation: "May I change this in the app?",
    comments: (expert: string) => `May I let ${expert} begin by itself with what is new on its pull requests?`,
    commentsLimits: (tokens: number, asksBefore: boolean) =>
      `That is failed checks, conflicts, and what you and others who work on the repository write. All such work together uses up to ${tokens.toLocaleString("en")} tokens per day. ${asksBefore ? "You are still asked before a change is published." : "Changes that are verified are published without asking you, as you have allowed for the repository."}`,
    repository: "May I download this repository and work on a copy?",
    command: "May I run this command?",
    /** Above the reason that an expert gives */
    said: "Reason in the words of the expert",
    commandOutside: "May I run this command outside of the sandbox?",
    commandInCopy: (repository: string) =>
      `It runs in the copy of ${repository}, outside of the sandbox and with all your rights.`,
    commandRights: "It runs outside of the sandbox, with all your rights.",
    folder: "May the expert read this folder?",
    file: "May the expert read this file?",
    onlyReads: "Only for reading. The expert can't change or delete anything there.",
    network: "May commands in this conversation connect to this site?",
    latestCommands: "One of the latest commands wants to connect:",
    standard: "May I have reviews check this from now on?",
    linter: (rule: string) => `A linter can check this in the repository: ${rule}. It misses nothing and uses no tokens. If you decline, I'll suggest how to turn the rule on.`,
    change: "May I open a pull request with this change?",
    changeAgain: "May I add this change to the pull request?",
    changeRoute: ({ repository, branch, base }: Record<"repository" | "branch" | "base", string>) =>
      `${repository}: ${branch}, for ${base}`,
    allow: "Allow",
    allowOnce: "Allow once",
    allowForRequest: "Allow for this request",
    allowPage: (site: string) => `Allow ${site} in this conversation`,
    allowTool: (tool: string) => `Allow ${tool} in this conversation`,
    allowWrite: "Allow writing knowledge and skills in this conversation",
    always: "Always allow",
    range: "What to always allow",
    onlySite: (site: string) => `Only ${site}`,
    allSites: (below: string) => `All of ${below}`,
    alwaysHere: "Always allow in this repository",
    alwaysReach: (place: string) =>
      `"Always" holds only for work on ${place}, until you take it back in the settings.`,
    alwaysCommand: (place: string) =>
      `"Always" holds only for exactly this command in ${place}, which then runs without a question, also in the automatic mode. You can take it back in the settings.`,
    neverHere: "You are asked about this each time, because it may do something that can't be undone or send something.",
    alwaysPage: (site: string) =>
      `"Always" holds for all of ${site} and for every expert and project, until you take it back in the settings.`,
    alwaysTool: (server: string) =>
      `"Always" holds for all tools of ${server} that only read and for every expert and project, until you take it back in the settings.`,
    alwaysChange: (place: string) =>
      `"Always" holds for all pull requests of experts to ${place}, new ones and additions, until you take it back in the settings. You are still asked about changes that aren't verified and before anything is merged. Secrets are kept back.`,
    neverUnverified: "You are asked about a change that isn't verified each time, also where you always allow changes.",
    neverTool: (server: string) =>
      `${server} doesn't say that this tool only reads, so it can't be allowed for good.`,
    doubt: (reason: string) => `Why it didn't go ahead by itself: ${reason}`,
    noJudgement: "It couldn't be checked automatically, so this is up to you.",
    eachTime: "You want to be asked about this each time. The settings change that.",
    deny: "Deny",
    /** Opens a field for what goes to whoever has asked, together with the refusal */
    explain: "Say why not",
    why: "Why not, or what to do instead",
    denyWith: "Refuse with these words",
    /** What the user can write instead of pressing a button. Leave out what can also mean something else */
    answers: {
      yes: "yes, yep, yeah, yes please, sure, ok, okay, go ahead, go for it, allow, allow it, do it, please do",
      no: "no, nope, no thanks, don't, do not, don't do it, do not do it, deny, refuse",
    },
  },

  /** What the automatic mode has checked in a conversation */
  conditions: {
    /** Above what has to hold before the work of an expert counts as done */
    title: "Done when",
    add: "Add a condition",
    /** Names the field */
    added: "Condition",
    example: "Such as: prices for 10 years stay the same",
    addThis: "Add",
    rewrite: "Rewrite",
    /** Lets the user say how the condition has to be verified */
    changeWay: "Say how to verify it",
    /** Names the field for that */
    way: "How to verify it",
    wayStays: "Once it has worked for a change, experts verify like this in later requests in the same repository, too, wherever it fits.",
    drop: "Drop this condition",
    close: "Close",
    verified: (count: number, all: number) => `Verified ${count}/${all}`,
    /** In its place while an expert asks how to go on */
    notDone: (count: number, all: number) => `Not done ${count}/${all}`,
    standings: { open: "Not verified yet", outdated: "To verify again", failed: "Doesn't hold", verified: "Verified" },
    changedSince: "Something has changed since, so it has to be verified again",
    /** In place of how a condition is verified */
    howLater: (name: string) => `${name} decides how to verify it`,
    yourWay: (how: string) => `Your way: ${how}`,
    toldLater: (name: string) => `${name} hears of your changes with your next message.`,
    /** Who wants it */
    fromUser: "your request",
    fromExpert: (name: string) => `idea of ${name}`,
    /** What shows whether a condition holds */
    evidence: {
      title: "Evidence",
      later: "The evidence appears here once it is verified.",
      none: "There is no evidence.",
      result: "Result",
      holds: "Holds",
      fails: "Doesn't hold",
      outdated: (result: string) => `${result}. It doesn't count any more, because something has changed since`,
      at: "Verified at",
      said: (name: string) => `In the words of ${name}`,
      ended: (exitCode: number, seconds?: number) =>
        [exitCode === 0 ? "Ended well" : `Failed with exit code ${exitCode}`, ...(seconds === undefined ? [] : [`${toShort(seconds)} s`])].join(" · "),
      cut: "only the end of the output",
      noOutput: "It wrote nothing.",
      picture: "The page at that moment",
      earlier: (time: string) => `Before, at ${time}`,
      keptByApp: "The app has kept the commands, their outputs and the pictures itself as they ran.",
      gone: "The details are no longer there.",
      /** Before what the user has said about it, or in its place */
      byUser: "You",
      looked: "You have looked yourself",
    },
    /** Beside the conversation, for the user to look themselves */
    look: {
      title: "Look yourself",
      what: "What you saw, if you like",
      holds: "It holds",
      fails: "It doesn't hold",
      /** What the user says with it */
      answer: (holds: boolean, said: string): string =>
        `I have looked myself. ${holds ? "It holds" : "It doesn't hold"}${said ? `: ${said}` : "."}`,
    },
  },
  /** When an expert can't verify whether a condition holds */
  blocked: {
    title: "How should this be verified?",
    /** The same in a list, with the condition */
    asks: (what: string) => `Not done, because this can't be verified: ${what}`,
    notDone: "Not done yet",
    noEvidence: "There is no evidence for:",
    tried: "What was tried",
    allow: {
      site: (site: string) => `Allow access to ${site} and go on verifying`,
      folder: (path: string) => `Allow reading ${path} and go on verifying`,
    },
    allowEffect: "Only for the commands in the sandbox, and only for this request.",
    look: "Look yourself",
    lookEffect: "What to look at opens beside the conversation. What you find counts as evidence, marked as yours.",
    lookThere: "What to look at stands in the conversation of this request.",
    drop: (count: number) => (count === 1 ? "Drop this condition" : `Drop these ${count} conditions`),
    dropEffect: "The work then counts as done without it. The description of the pull request says that you have dropped it.",
  },
  checks: {
    /** Below the conversation */
    open: (skipped: number) => (skipped > 0 ? `Automatic mode, ${skipped} skipped` : "Automatic mode"),
    title: "Checked automatically",
    close: "Close",
    skipped: (count: number) => `Skipped: ${count}`,
    passed: (count: number) => `Went ahead: ${count}`,
    count: (count: number) => `${count}`,
    commands: "Commands outside of the sandbox",
    connections: (site: string) => `Commands that connect to ${site}`,
    allowedLater: "Skipped, then allowed by you",
    settings: "Permission settings",
    /** Below a reply that needs something that was skipped */
    notDone: "Not done yet",
    allow: "Allow once and go on",
    allowAll: (count: number) => `Allow all ${count} once and go on`,
    /** What the user says with it */
    goAhead: (count: number): string =>
      count === 1 ? "I allow this. Do exactly that, and go on." : "I allow these. Do exactly that, and go on.",
  },

  /** What an expert changes in its copies of repositories, while it works */
  changes: {
    title: "Changes",
    files: (count: number) => (count === 1 ? "1 changed file" : `${count} changed files`),
    added: (lines: number) => (lines === 1 ? "1 line added" : `${lines} lines added`),
    removed: (lines: number) => (lines === 1 ? "1 line removed" : `${lines} lines removed`),
    states: { added: "New", changed: "Changed", deleted: "Deleted", moved: "Moved" },
    writing: "is being written",
    follow: "Follow the work",
    split: "Side by side",
    ignoreSpaces: "Ignore spaces",
    seen: "Seen",
    seenOf: (path: string) => `I have seen ${path}`,
    seenCount: (count: number, all: number) => `Seen ${count}/${all}`,
    changedSince: "Changed since you saw it",
    /** Above a file that has changed again after the user has seen it */
    sinceShown: "Only what has changed since you saw it.",
    allShown: "The whole change, also what you have seen.",
    showAllOfIt: "Show the whole change",
    showSince: "Show only what is new",
    openAll: "Open all",
    closeAll: "Close all",
    close: "Close",
    none: "Nothing is different from what was published last.",
    noText: "This file is too long to show here, or it isn't text.",
    /** About a file that has only moved, or that can now be run as a program */
    sameText: "What the file says is the same.",
    onlySpaces: "Only spaces, tabs or line ends are different.",
    /** `names` are such as "U+200B, U+202E" */
    unseen: (names: string) => `Characters that nobody sees have come into this file: ${names}`,
    /** In the differences. The first one gets a number */
    unchanged: "{count, plural, one {# unchanged line} other {# unchanged lines}}",
    showAll: "Show all",
    showLine: "Show the whole line",
    noNewline: "No line break at the end of the file",
    differences: "Differences",
    /** Before the number of the one that the user is at, and after it */
    change: "Change",
    of: (count: number) => `of ${count}`,
    goTo: "Number of a change to go to",
    /** What the keys do in the differences */
    keys: { move: "Line", take: "Several", note: "Write a note", next: "Next change", number: "Number", seen: "Seen", back: "Back" },
  },

  /** What the user says about lines of a change */
  notes: {
    /** `lines` is such as "price.py 8–13" */
    on: (lines: string) => `Note on ${lines}`,
    /** On the button of a line */
    begin: "Write about this line",
    placeholder: "What to change there, or what you want to know",
    keep: "Keep",
    cancel: "Cancel",
    hint: (keys: string) => `Enter keeps it, ${keys} sends it`,
    more: "Anything else? You can also send only the notes",
    unsent: "Not sent yet",
    edit: "Edit",
    delete: "Delete",
    working: "Being looked at",
    open: "No answer yet",
    yours: "Your note",
    changed: "Changed.",
    unchanged: "Not changed.",
    reply: "Write again",
    putAway: "Put away",
    lost: "It was about these lines:",
    count: (count: number) => (count === 1 ? "1 note" : `${count} notes`),
  },

  /** Questions with choices */
  inquiry: {
    label: "Decision",
    recommended: "Recommended",
    reason: "Why",
    own: "Write another answer here",
    ownFor: (question: string) => `Another answer to "${question}"`,
    answer: "Answer this question",
    decideAll: (count: number) => `Decide all ${count} like this`,
    takeRows: (count: number) => (count === 0 ? "Take none" : `Take ${count}`),
    none: "None of them",
    sendOwn: "Send this answer",
    askFirst: "Ask before deciding",
    close: "Close without an answer",
  },

  replies: {
    reply: "Reply",
    replyTo: (name: string) => `Reply to ${name}`,
    quote: "Quote and reply",
    direct: (name: string) => `Goes straight to ${name}.`,
    /** `name` is null for tsukibito */
    corrects: (name: string | null) => `The app corrects the diagram itself. What needs more than that goes to ${name ?? "tsukibito"}.`,
    toManager: "Goes to tsukibito, who asks the experts if necessary.",
    sendToManager: "Send it to tsukibito",
    sendDirectly: (name: string) => `Send it to ${name}`,
    cancel: "Cancel",
  },

  parts: {
    add: "Add to message",
    remove: (name: string) => `Take ${name} out of the message`,
    /** Of what stands beside the conversation */
    pointed: 'It is open, so "this" means it',
    /** What is called the same in other diagrams */
    alike: (names: string[], diagrams: number) =>
      `${names.join(", ")} in ${diagrams === 1 ? "another diagram" : `${diagrams} other diagrams`}`,
    count: (count: number) => `${count} in the message`,
    write: "Say what to change",
  },

  /** What a small model does with words about diagrams */
  corrected: {
    working: "Correcting the diagram…",
    tokens: (count: string) => `${count} tokens`,
    undo: "Undo",
    undone: "Undone.",
    always: "All diagrams are drawn like that from now on.",
    pass: (name: string) => `Have ${name} do it`,
  },

  /** Of a change, before the user allows it */
  /** How conditions were verified in earlier requests */
  knownWays: {
    title: "How changes were verified",
    hint: "When you let a change through, the app notes how each of its conditions was verified. Experts who work on the same repository get that with their next copy: first what you have said yourself, and the rest as a hint.",
    yours: "Said by you",
    shows: (what: string) => `Last for "${what}"`,
  },

  /** What was verified of a change that is proposed */
  verification: {
    label: "What was verified",
    unverified: "Not verified",
    partly: "Not everything is verified",
    none: "The expert hasn't named what has to hold for this change.",
    unneeded: "It changes only texts and pictures, so there is nothing to verify.",
    /** Below a condition */
    open: "Nobody has verified this",
    changedSince: "The files have changed since it was verified",
    took: (seconds: number) => {
      const { minutes, rest } = inWhole(seconds);
      return `It took ${minutes > 0 ? `${minutes} min ` : ""}${rest} s`;
    },
    dropped: (whats: string[]) => `You have dropped: ${whats.join(", ")}`,
    left: "Not verified, in the words of the expert",
    allow: "Allow without evidence",
  },
  change: {
    tooLong: "This difference is too long to show here.",
    see: "See the pull request",
    open: "Open a pull request",
    onlyBranch: "The branch is pushed. Open the pull request where the repository is.",
    unasked: "Published without asking you, as you have allowed for this repository",
    listed: "What was verified also goes into the description of the pull request",
    takesIn: (base: string) =>
      `It also takes in what others have merged into ${base}. Below is all that the pull request will change.`,
    conflicts: (files: string[]) =>
      `Both sides had changed the same place in ${files.join(", ")}. Check how that is resolved.`,
  },

  pullRequest: {
    name: (number: number) => `Pull request ${number}`,
    open: "is open",
    merged: "is merged",
    closed: "is closed",
    running: "Checks are running",
    passed: "Checks have passed",
    failed: (names: string[]) =>
      `${names.length === 1 ? "1 check has" : `${names.length} checks have`} failed: ${names.join(", ")}`,
    comments: (count: number) => (count === 1 ? "1 new comment" : `${count} new comments`),
    approved: "Approved",
    conflicts: "Has conflicts",
    fix: (expert: string) => `Have ${expert} look at it`,
    problem: (reason: string) => `Could not look at it: ${reason}`,
    feedback: "What is new on the pull request",
    began: "Began by itself with what is new on the pull request",
    onComments: {
      label: "Go on with the pull request by itself",
      begins: "With failed checks, conflicts and comments of the team. It asks before it publishes.",
      publishes: "With failed checks, conflicts and comments of the team. Verified changes go out unasked.",
      paused: "Begins once automatic work is no longer stopped.",
      "used-up": "Today's tokens for this are used up. It goes on tomorrow.",
      stuck: "Checks still fail after several attempts, so it waits for you.",
    },
  },

  fix: {
    label: "Needs work",
    ask: (names: string[]) => `What should happen with ${names.join(" and ")}?`,
    conflicts: "Takes in what others have merged, resolves the conflicts and verifies the result.",
    failed: "Gets the logs of the failed checks.",
    comments: "Gets the new comments.",
    result: "What it changes goes into the same pull request.",
    leave: "Close, I take care of it myself",
  },

  merge: {
    label: "Merge",
    ask: (name: string) => `Merge ${name}?`,
    now: "Merge by squash",
    later: "Merge by squash once the checks have passed",
    passed: "All checks have passed. Its commits become one.",
    unchecked: "Its commits become one. The app sees no checks for it.",
    byItself: "You don't have to come back. If something changes until then, I ask again.",
    look: "Look at it on GitHub first",
    lookEffect: "The question stays here meanwhile.",
    leave: "Close, I merge it myself",
    undo: "Don't merge it",
    planned: "will be merged",
    done: (name: string) => `The app has merged ${name}.`,
    waitsFor: {
      checks: (name: string) => `${name} will be merged as soon as its checks have passed.`,
      approval: (name: string) => {
        return `${name} will be merged as soon as GitHub allows it, for example once someone has approved it.`;
      },
    },
  },

  review: {
    agent: "Review agent",
    detail: "Reads pull requests for you. Only you send comments to GitHub",
    intro: "Give the review agent the address of a pull request. It reads the code and drafts comments on lines. You check them, and send them to GitHub.",
    none: "No reviews yet",
    waiting: "Waiting for your review",
    begin: "Have it reviewed",
    again: "Have it looked at again",
    automatic: "Begin by itself when someone asks me personally for a review",
    automaticHint: (tokens: number) =>
      `Until ${tokens.toLocaleString("en")} tokens a day are used up, on this computer only. Nothing goes to GitHub by itself.`,
    address: "Address of a pull request, and what to look at",
    name: (repository: string, number: number) => `${repository} #${number}`,
    by: (author: string) => `by ${author}`,
    loading: "The review agent is getting the code.",
    comments: (count: number) => (count === 1 ? "1 comment" : `${count} comments`),
    commentOn: (line: number) => `Comment on line ${line}`,
    lines: (first: number, last: number) => `Lines ${first} to ${last}`,
    lost: "These comments have no line any more, because the pull request has changed",
    draft: "Draft",
    onGitHub: "On GitHub",
    edit: "Edit",
    remove: "Delete",
    write: "Write a summary",
    editSummary: "Edit the summary",
    ask: "Ask the review agent",
    save: "Save",
    cancel: "Cancel",
    summary: "Summary",
    structure: "Architecture",
    standards: "Standards",
    standardsHint: "It also answers, one by one, what you want to hold everywhere.",
    changeStandards: "Change the standards",
    verdicts: {
      broken: (count: number) => `${count} broken`,
      open: (count: number) => `${count} not answered yet`,
      kept: (count: number) => `${count} kept`,
      unrelated: (count: number) => `${count} not concerned`,
    },
    rules: "Rules of the repository that the agent got:",
    decision: "Decision",
    decisions: {
      comment: "Only comments",
      approve: "Approve",
      "request-changes": "Request changes",
    },
    send: (count: number) =>
      count === 0
        ? "Send to GitHub"
        : count === 1
          ? "Send 1 comment to GitHub"
          : `Send ${count} comments to GitHub`,
    hint: "Everybody who can see the pull request reads it, under your name.",
    needsSummary: "GitHub needs a summary for this.",
    own: "This pull request is yours, so GitHub takes only comments.",
    sent: {
      comment: "Your comments are on GitHub.",
      approve: "You have approved it on GitHub.",
      "request-changes": "You have requested changes on GitHub.",
    },
    see: "See the review",
    ready: (drafts: number) =>
      drafts === 0
        ? "The review is ready for you."
        : drafts === 1
          ? "1 comment is ready for you to check."
          : `${drafts} comments are ready for you to check.`,
  },

  /** What must hold in code. Each review answers it */
  standards: {
    title: "Standards",
    intro:
      "What must hold in the code that you review, and in what your experts change. They have to answer every line with a reason before the app takes a review or a change. The answers can be wrong, but no line is skipped.",
    everywhere: "Every repository",
    nowhere: "No repository yet",
    from: { own: "Yours", shared: "From the team", app: "Comes with the app" },
    count: (items: number) => (items === 1 ? "1 line" : `${items} lines`),
    add: "New standard",
    edit: "Edit",
    editing: (name: string) => `Edit "${name}"`,
    choose: "Choose repositories",
    remove: "Delete",
    restore: "Back to the original",
    confirmRemove: "Delete my version",
    name: "Name",
    items: "What must hold, one per line",
    itemsHint: "Write what one can answer only by reading the code. What a linter can check is better left to it: it misses nothing and uses no tokens. Every line here uses some in every review and change.",
    scope: "Used for",
    all: "Every repository",
    chosen: "Only these:",
    others: "Other repositories, one address per line",
    ownCopy: "This makes a version of your own. What the team changes later doesn't reach it.",
    save: "Save",
    cancel: "Cancel",
    /** The model gets these in English. A translation has the same lines in the same order */
    builtIn: {
      architecture: {
        name: "Architecture",
        items: [
          "Each part has one job, and the change is in the part whose job it is.",
          "Dependencies point where the design wants them. There are no cycles, and nothing reaches past the interface of another part.",
          "Only what others need is public. What was public before still works, or its users are told what to change.",
          "Nothing is built that the code base has already.",
          "The change keeps to the documented decisions, or changes them and says why.",
          "A new dependency, service or format is worth its upkeep.",
        ],
      },
      code: {
        name: "Code",
        items: [
          "Names say what a thing is or does, in the words of the field, so nobody has to read the code behind them.",
          "Each rule and each value is written down in one place, so a change of it can't be forgotten in another.",
          "A function does what its name says and nothing else. One that answers a question changes nothing.",
          "Every part, parameter and option is needed now. Nothing is prepared for later, and nothing only passes calls on.",
          "Types rule out what makes no sense: no plain text for an amount or a state, no flags that contradict each other.",
          "Restructuring keeps the behavior and is apart from new behavior. Tests held the behavior before it began.",
        ],
      },
      app: {
        name: "Apps",
        items: [
          "Errors reach whoever can act on them. None is swallowed or replaced by a made-up value.",
          "Input from outside is checked where it comes in. Secrets stay out of the code and the logs.",
          "New behavior has a test that fails without it.",
          "The user sees something sensible while it loads, when there is nothing and when it fails.",
          "Data that users have already can still be read.",
          "Nothing is lost or done twice when things happen at the same time or are tried again.",
        ],
      },
      "quant-library": {
        name: "Quant libraries",
        items: [
          "Every change of a result is intended, and shown with numbers from before and after.",
          "Tests compare with values that don't come from this code, such as a closed formula, a paper or another system, and their tolerance has a reason.",
          "Units and conventions are explicit: day count, calendar, compounding, currency, sign.",
          "Missing or invalid market data stops with an error. No default stands in for it.",
          "Extreme cases are covered: expiry, zero and negative rates, volatility of zero, very large and very small inputs.",
          "The same input gives the same result, whatever the order, the time and the number of threads. Random numbers have a fixed seed.",
          "Numerical limits are considered: differences of close numbers, step sizes, convergence.",
          "Where loops over paths, trades or scenarios change, their time and memory are measured.",
        ],
      },
    },
  },

  triggers: {
    title: "Automatic work",
    intro: "Experts can start by themselves at set times or when files are complete. This works while tsukibito is running and the computer is awake. Waiting uses no tokens.",
    none: "Nothing is set up yet.",
    add: "Add automatic work",
    pause: "Stop all",
    resume: "Resume",
    paused: "All automatic work is stopped. What was in progress goes on when you resume. What is missed now is not made up for later.",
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
    weekdays: "Weekdays",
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

  /** Below what the user has written, if the original has changed since they began */
  outdated: {
    replaced: "This has changed since you began. If you save, what you have changed replaces it.",
    refused: "This has changed since you began, so it can't be saved. Copy what you need, then cancel to see the new version.",
  },

  memoryPart: {
    share: "Sent each time",
    shareHint:
      "What this project adds to every conversation and request, in tokens. Of the memory that is only a list. A note itself is read when it is needed.",
    total: "Together",
    about: (count: string) => `about ${count}`,
    goal: "Goal",
    instructions: "Rules",
    list: "List of notes and results",
    rest: "How a project works",
    listed: (memory: number, files: number) =>
      `The list has the newest ${memory} notes and ${files} results. tsukibito looks for older ones when it needs them.`,
    hint: "What everybody who works on this project should know. tsukibito and the experts write it down by themselves. A wrong note misleads all of them, so correct it here.",
    long: "This note is too long to correct here. Read it",
    rewrite: "Rewrite",
    versions: "Earlier versions",
    save: "Save",
    tell: "What tsukibito should correct",
    tellExample: 'Such as "The tolerance is 2 bp now" or "Forget the order of merging"',
    tellHint: "tsukibito uses tokens for this. What you rewrite yourself uses none.",
    send: "Send",
    order: (text: string) => `Correct the memory of this project: ${text}`,
    telling: "tsukibito is correcting it…",
    open: "Open the conversation",
  },

  notifications: {
    allow: "Turn on notifications",
    denied: "The browser blocks notifications from this page. Allow them in its settings.",
    wentOn: "tsukibito has gone on with the answers",
    hint: "They appear on this computer while you look at something else. The list on the left shows what is new in any case.",
    all: "Notifications of this project",
    manager: "tsukibito",
    managerHint: "Questions, and replies with which it goes on by itself",
    requests: "Requests and automatic work",
    requestsHint: "They need you when they ask something, end early, or have a pull request with a problem.",
    choices: { all: "All that end or ask", needed: "Only when they need you", none: "None" },
    preview: "With these settings",
    count: (count: number, all: number) => `${count} of the latest ${all} would notify you.`,
    sent: "Notifies you",
    held: "Only in the list",
  },

  projectUsage: {
    /** What its own conversations have cost in this month, and all of the project */
    manager: (own: string, all: string) => `Its conversations took ${own} of ${all} in this month.`,
    made: "What came out of this month",
    requests: "Requests done",
    pullRequests: "Pull requests",
    results: "Results",
    kinds: "Tokens",
    cached: "From the cache",
    fresh: "Not from the cache",
    answers: "Written by the model",
    kindsHint: "With each message, the conversation is sent again. What comes from the cache is much cheaper.",
    conversations: "By conversation",
  },

  states: { queued: "In line", working: "Working", waiting: "Needs you", done: "Done" },

  composer: {
    label: "Message",
    attach: "Attach",
    detach: (name: string) => `Remove ${name}`,
    send: "Send",
    stop: "Stop",
    askManager: "Ask tsukibito",
    yesOrNo: "Yes, no, or something else",
    /** After a model has read an answer to a question for permission. `asker` has been told the words */
    understood: (said: string, decision: Decision, asker?: string) =>
      `"${said}" was taken as a ${decision === "deny" ? "no" : decision === "session" ? "yes for this conversation" : "yes"}${asker ? `, and ${asker} knows what you said` : ""}.`,
    askExpert: (name: string) => `Ask ${name} directly`,
    model: "Model",
    autoModel: "Auto",
  },

  voice: {
    speak: "Speak",
    ask: "Switch on voice input?",
    askForModel: "Fetch the model for voice input?",
    askHint: (size: string, source: string) =>
      `Speech becomes text on this computer. That takes a model (${size}), which is fetched once from ${source}.`,
    enable: "Switch on",
    fetch: "Fetch",
    later: "Later",
    never: "No microphone",
    otherPlaces: "Choose another place or source",
    fetching: "Fetching the model",
    /** In gigabytes */
    fetched: (loaded: string, size: string) => `${loaded} of ${size} GB`,
    stopFetching: "Stop",
    ready: "Voice input is ready. Press the microphone and speak.",
    hidden: "There is no microphone any more. The settings can bring it back.",
    showSettings: "Settings",
    recording: "Recording",
    discard: "Discard",
    finish: "Make text",
    working: "Turning it into text…",
    microphone: "Microphone",
    going: { here: "Becomes text on this computer", azure: "Becomes text at Azure OpenAI" },
    silent: "No voice was heard, so there is no text. Check the microphone and speak again.",
    refused: "The app may not use the microphone. Allow it in the settings of the browser or of the computer.",
    noMicrophone: (reason: string) => `The microphone can't be used: ${reason}`,
    fixed: "Put right:",
    takeBack: "Take back",
    written: "Written as in the glossary:",
    offer: (heard: string, write: string) => `Write "${write}" instead of "${heard}" from now on?`,
    learn: "Remember",
    dontLearn: "Don't remember",
    learned: (write: string) => `The glossary will write "${write}" from now on.`,
    showGlossary: "Show the glossary",
    places: {
      ask: { name: "Ask when I press the microphone", about: "Nothing is fetched until then." },
      here: {
        name: "On this computer",
        about: "The voice never leaves the computer. This takes a model, which is fetched once, and no tokens.",
      },
      azure: {
        name: "Azure OpenAI",
        about: "The voice goes to the resource in the settings below. The provider charges for each minute.",
      },
      off: { name: "Not at all", about: "There is no microphone in the message field." },
    },
    promise: "A recording is never saved. The text only gets into the message field, and you send it yourself.",
    modelIsThere: (size: string) => `The model is on this computer (${size}).`,
    fetchModel: (size: string) => `Fetch the model (${size})`,
    deleteModel: "Delete the model",
    glossary: "Glossary",
    glossaryHint:
      "The app writes these terms as they stand here, also when one comes out in katakana and sounds the same. It finds those that are frequent in the knowledge of the experts and the memory of the projects. That needs no model and no tokens.",
    glossaryLimit:
      "Azure OpenAI also gets at most 100 of them as hints: first your own, then those of the expert or project you talk to, then the most frequent ones.",
    noTerms: "There are no terms yet.",
    columns: { write: "Term", heard: "Mistakes to put right", origin: "Origin", remove: "Remove" },
    origins: { own: "Added by you", learned: "From a correction" },
    foundIn: (names: string[]) => names.join(", "),
    remove: "Remove",
    removeOf: (term: string) => `Remove ${term}`,
    removed: (term: string) => `"${term}" is gone.`,
    staysAway: "It also stays away if it is in the knowledge.",
    undo: "Undo",
    write: "Term",
    writeExample: "Swaption",
    heard: "Mistake to put right",
    heardExample: "Swap shun (optional)",
    addTerm: "Add",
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
    togglePane: "Side pane",
    listWidth: "Width of the list",
    paneWidth: "Width of the side pane",
    widthHint: "Drag to change the width, double-click for the usual one",
    projects: "Projects",
    newProject: "Create a project",
    experts: "Experts",
    sharedExperts: "Shared experts",
    archive: (count: number) => `Archive (${count})`,
    newExpert: "Create an expert",
    monthUsage: "Usage this month",
    settings: "Settings",
    waiting: (count: number) =>
      count === 1 ? "1 request needs your decision" : `${count} requests need your decision`,
    nothingWaiting: "Nothing needs you",
    proposes: "Proposes an improvement",
  },

  tabs: {
    label: "Views",
    talk: "Conversation",
    tasks: "Tasks",
    allRequests: "All requests",
    results: "Results",
    week: "Look back",
    reviews: "Reviews",
    requests: "Requests",
    triggers: "Automatic work",
    usage: "Usage",
    knowledge: "What it knows",
    settings: "Settings",
  },

  /** What the conversations have made, in all projects and outside of them */
  results: {
    search: "Search by name, conversation or expert",
    place: "Place",
    everywhere: "Everywhere",
    outside: "Outside of projects",
    kind: "Kind",
    kinds: {
      all: "All",
      report: "Reports",
      table: "Tables",
      slides: "Slides",
      diagram: "Diagrams",
      page: "Pages",
      other: "Others",
    },
    none: "There are no results yet. What tsukibito and the experts make, such as reports, tables and slides, comes here.",
    notFound: "Nothing found",
  },

  /** What tsukibito shows of the app beside a conversation */
  shown: {
    others: "Or one of these:",
    close: "Close",
    ownPage: "Open its own page",
    isOpen: "Open beside the conversation",
    /** Below the name of a page */
    hint: "Opens beside the conversation",
    kinds: { file: "File", request: "Request", task: "Task", note: "What an expert knows", talk: "Conversation" },
    /** `name` is a day, such as "today" */
    day: (name: string) => `Meetings and plan: ${name}`,
    gone: "This is no longer there.",
  },

  /** What tsukibito changes about the app */
  operations: {
    /** In a question, what would happen, and afterwards what has happened */
    acts: {
      put_away: ["Put away", "Put away"],
      brought_back: ["Open again", "Open again"],
      done: ["Mark as done", "Marked as done"],
      deleted: ["Delete", "Deleted"],
      on: ["Switch on", "Switched on"],
      off: ["Switch off", "Switched off"],
      started: ["Start now", "Started"],
      paused: ["Pause", "Paused"],
      resumed: ["Resume", "Resumed"],
      archived: ["Archive", "Archived"],
      day_off: ["Take off", "Day off"],
      working_day: ["Work as usual", "Working day again"],
    },
    /** What has another value */
    fields: {
      title: "Name",
      name: "Name",
      when: "Start",
      goal: "Goal",
      instructions: "Rules",
      experts: "Experts",
      repositories: "Repositories",
      folders: "Folders",
      model: "Model",
      effort: "Effort",
      value: "Setting",
    },
    /** What else the screens can do. The model reads the English ones */
    actions: {
      update_shared: "Update the shared experts",
      update_own: "Update your own repository",
      fetch_speech_model: "Fetch the model for voice input",
      delete_speech_model: "Delete the model for voice input",
      add_term: "Add a term for voice input",
      remove_term: "Remove a term for voice input",
      propose_expert: "Propose an expert to the team",
      create_project: "Create a project",
      change_project: "Change a project",
      add_file: "Add a file to a project",
      pin_file: "Pin a file of a project, or no longer",
      change_look: "Change how a diagram looks",
      delete_file: "Delete a file of a project",
      delete_versions: "Delete the earlier versions of the files of a project",
      restore_version: "Go back to an earlier version of a file",
      read_again: "Read the data of a spreadsheet again",
      set_task_mode: "Choose whether an expert begins with tasks",
      give_task: "Give a task to an expert",
      take_task_back: "Take a task back from an expert",
      add_calendar: "Add a calendar",
      remove_calendar: "Remove a calendar",
      move_request: "Move a request to another project",
      change_lead: "Put someone else in charge of a request",
      start_review: "Begin a review",
      set_reviews: "Choose whether reviews begin by themselves",
      add_standard: "Add a standard for reviews",
      change_standard: "Change a standard for reviews",
      remove_standard: "Remove a standard for reviews",
      forget_solution: "Forget what has helped with a stopped command",
      forget_known_way: "Forget how a condition was verified",
      correct_file: "Correct a file or a note of a project",
      retry_request: "Go on with a request without waiting for the limit to end",
      pass_comments: "Have an expert begin with new comments and checks",
      change_review: "Change the summary of a review",
      add_comment: "Add a comment to a review",
      change_comment: "Change a comment of a review",
      remove_comment: "Remove a comment of a review",
    },
    /** What was said about one of them */
    given: {
      address: "Address",
      automatic: "By themselves",
      charts: "Small charts",
      chat: "Conversation",
      colours: "Colours",
      direction: "Direction",
      effort: "Effort",
      expert: "Expert",
      experts: "Experts",
      file: "File",
      files: "Files",
      folders: "Folders",
      from: "Told in",
      goal: "Goal",
      heard: "Heard as",
      instructions: "Rules",
      items: "What must hold",
      line: "Line",
      managerEffort: "Effort of tsukibito",
      managerModel: "Model of tsukibito",
      mode: "Begins",
      model: "Model",
      name: "Name",
      notes: "Explanations",
      notify: "Notifications of experts",
      notifyManager: "Notifications of tsukibito",
      notifyRequests: "Notifications of requests",
      origin: "Where it comes from",
      origins: "Read from",
      parts: "Attached",
      path: "Path",
      paths: "Files",
      pinned: "Pinned",
      project: "Project",
      quote: "Reply to",
      repositories: "Repositories",
      resumeAfterLimit: "Goes on after a limit",
      side: "Side",
      size: "Size of the text",
      starts: "Begins at once",
      summary: "Summary",
      tech: "Technology",
      text: "Text",
      use: "Look",
      version: "Version",
      write: "Term",
    },
    /** What the model writes for some of them */
    values: {
      all: "all",
      ask: "asks first",
      auto: "by itself",
      down: "from top to bottom",
      fit: "as it fits",
      found: "found in files",
      large: "large",
      learned: "learned",
      main: "the main way",
      medium: "medium",
      needed: "only if I am needed",
      never: "never",
      new: "after the change",
      none: "none",
      old: "before the change",
      own: "you",
      right: "from left to right",
      show: "to show others",
      small: "small",
      stage: "one for each stage",
      work: "for work",
    },
    /** What it means if one of them is missing. For the others, it is the usual one */
    missing: { expert: "tsukibito", project: "none", repositories: "all" },
    finished: "Done",
    undone: "Undone",
    undo: "Undo",
    allWork: "All automatic work",
    allExperts: "all experts",
    usual: "the usual one",
    none: "none",
    on: "on",
    off: "off",
  },

  tasks: {
    intake: 'Paste a message, or write "Send Kim the report by Thursday"',
    add: "Add",
    discard: "Discard",
    today: "today",
    tomorrow: "tomorrow",
    /** The day of the week is part of `day` */
    until: (day: string, time: string | null) => (time ? `by ${day}, ${time}` : `by ${day}`),
    overdue: (day: string) => `was due ${day}`,
    noDue: "No due date",
    self: "Yourself",
    duration: (hours: number, minutes: number) =>
      [hours > 0 && `${hours} h`, (minutes > 0 || hours === 0) && `${minutes} min`]
        .filter(Boolean)
        .join(" "),

    views: { label: "Ways to see the tasks", list: "List", calendar: "Calendar", finished: "Finished" },
    fields: {
      title: "What to do",
      asker: "Who asked",
      due: "Due",
      dueTime: "Time",
      minutes: "Time it still takes",
      day: "Day to do it",
      start: "Not before",
      project: "Project",
    },
    noProject: "None",
    dayHint: "Without a day, the plan finds one between your meetings.",
    source: "Message",
    pane: "Task",
    delete: "Delete",
    close: "Close",

    helper: {
      title: "Give it to an expert",
      fits: (name: string) => `This fits the field of ${name}.`,
      hint: (asker: string) =>
        asker
          ? `You get the result to check, with a message to ${asker}. Nothing is sent.`
          : "You get the result to check.",
      expert: "Expert",
      choose: "Choose an expert",
      give: "Let the expert do it",
      canDo: (name: string) => `${name} can do this.`,
      letDo: (name: string) => `Let ${name} do it`,
      begins: (name: string) => `${name} begins as soon as you add it.`,
      notNow: "I'll do it myself",
      begun: (name: string) => `${name} begins with it.`,
      open: "See the conversation",
      see: "See the task",
      takeBack: "I'll do it myself",
      takenBack: (title: string) => `"${title}" is yours again.`,
      reply: (asker: string) => (asker ? `Message to ${asker}` : "Message"),
      copyAndFinish: "Copy and finish",
      copiedAndFinished: (title: string) => `Copied, you can paste it now. "${title}" is done.`,
      toCheck: "To check",
      atWork: "Experts are at work",
    },

    draft: "New task",
    noDueFound: "The message doesn't say clearly when this is due.",
    inTimeFor: (meeting: string) => `In time for "${meeting}" in your calendar.`,
    changeOrNew: "This is",
    isNew: "a new task",
    isChange: (title: string) => `a new due date for "${title}"`,
    applyChange: "Change the due date",
    wouldMiss: (time: string, until: string) => `With this, ${time} would be missing ${until}.`,

    missing: (time: string, until: string) => `${time} is missing ${until}.`,
    shortage: (time: string, until: string) => `In any order, ${time} is missing ${until}.`,
    shortageByChoice: (time: string, until: string) =>
      `With the days that you have chosen, ${time} is missing ${until}.`,
    letPlanChoose: "Let the plan choose the days",
    daysForgotten: "The plan chooses the days again.",
    askForTime: (asker: string) => `Copy a message to ask ${asker} for more time`,
    askForTimeText: (asker: string, title: string, day: string) =>
      `Hi ${asker},\n\nI won't be able to finish "${title}" in time. Would ${day} be all right?`,
    useBuffer: "It would fit into the time that is kept free for sudden requests.",

    finish: (title: string) => `Finish "${title}"`,
    reopen: (title: string) => `Open "${title}" again`,
    markDone: "Mark as done",
    openAgain: "Open again",
    finished: (title: string) => `"${title}" is done.`,
    tell: (asker: string) => `Copy a message to ${asker}`,
    tellText: (asker: string, title: string) => `Hi ${asker},\n\n"${title}" is done. Please have a look.`,
    copied: "Copied. You can paste it now.",
    /** `until` says so if there is no due date */
    added: (title: string, until: string) => `"${title}" is in the plan: ${until}.`,
    deleted: (title: string) => `"${title}" is deleted.`,
    moved: (title: string, day: string) => `"${title}" is planned for ${day}.`,
    dueChanged: (title: string, until: string) => `"${title}" has to be done ${until} now.`,
    undo: "Undo",

    /** What tsukibito has changed */
    edits: {
      added: "New task",
      changed: "Changed",
      finished: "Done",
      reopened: "Open again",
      deleted: "Deleted",
      undone: "Undone",
      planned: (day: string, time: string) => `planned for ${day}, ${time}`,
    },

    forToday: "Today",
    nothingToday: "Nothing is left for today.",
    room: (used: string, room: string) => `${used} of ${room}`,
    goesOn: (day: string) => `goes on until ${day}`,
    chosenDay: "day chosen by you",
    tooLate: (until: string) => `can't be done ${until}`,
    waiting: "Not yet",
    waitsUntil: (day: string) => `from ${day}`,
    undated: "Without a due date",
    unplanned: "No time found",
    recent: (count: number) => `Finished lately (${count})`,
    none: "There are no tasks yet. Paste what somebody has asked you for, and it gets a place in your day.",
    noneFinished: "Nothing has been finished yet.",
    finishedAt: "Finished",

    week: (first: string, last: string) => `${first} to ${last}`,
    thisWeek: "This week",
    earlier: "Week before",
    later: "Week after",
    now: "Now",
    break: "Break",
    busy: "Busy",
    dueOn: (day: string) => `Due on ${day}`,
    dueMark: (title: string) => `Due: ${title}`,
    moreDue: (count: number) => `${count} more`,
    work: (time: string) => `Tasks: ${time}`,
    dayOff: "Take off",
    noDayOff: "Work after all",
    isOff: "Day off",
    legend: { work: "Tasks", meeting: "Meetings", free: "Marked as free" },
    calendarHint:
      "Your tasks fill the time between the meetings, the ones that are due first at first. Drag one to another day, or open it and choose the day.",
    hours: "Working hours and the time for sudden requests are in the settings.",

    calendars: "Calendars",
    noCalendars: "Without a calendar, the plan doesn't know your meetings.",
    calendarName: "Name",
    calendarNamePlaceholder: "Work",
    calendarAddress: "Address in the iCal format",
    calendarHelp:
      "In Google Calendar on a computer: Settings, then your calendar, then Integrate calendar, then Secret address in iCal format. Whoever has this address can read the calendar, so it stays on this computer.",
    addCalendar: "Add a calendar",
    reading: "Reading…",
    readFrom: (site: string, time: string) => `${site}, read ${time}`,
    neverRead: "not read yet",
    removeCalendar: (name: string) => `Remove ${name}`,

    brief: (count: number) =>
      count === 0
        ? "No task is planned for today."
        : count === 1
          ? "1 task is planned for today."
          : `${count} tasks are planned for today.`,
    seePlan: "See the plan",
    ofProject: "No tasks yet. A task belongs here once you choose this project for it.",
  },

  chats: {
    asked: (name: string) => `Asked ${name}`,
    partOf: "Helps with",
    delete: "Delete",
    deleteWarning: "This can't be undone.",
    /** A day or a topic of the ongoing conversation */
    deletePart: "This deletes only this day or topic, and can't be undone.",
    confirmDelete: "Delete",
    cancel: "Cancel",

    image: (description: string) => `Image: ${description}`,
    openFile: (name: string) => `Open ${name}`,
    copyCode: "Copy the code",
    copied: "Copied",
    finish: "Mark as done",
    move: "Move…",
    moveTo: "Move to a project",
    new: "New conversation",
    newRequest: "New request",
    /** The ongoing conversation with tsukibito */
    newTopic: "New topic",
    newTopicHint: "tsukibito no longer reads what is above, which saves tokens. It can still look it up.",
    earlier: "Show earlier",
    formerPart: "The conversation has gone on since.",
    ongoing: "Go to where it is now",
    startedByItself: "Started by itself",
    /** How the work of an expert has ended, if it isn't done */
    results: { waiting: "Needs a reply.", failed: "Could not be finished." },
    handover: (from: string, to: string) =>
      `${to} is in charge now instead of ${from}. The steps and everything so far stay.`,
    resumed: "This was interrupted in the middle. The work goes on from there.",
    goesOn: "You agreed to the change, so the work goes on with it.",
    afterReply: "Goes out after this reply",
    takeBack: "Take back",
    steps: (number: number, count: number) => `Step ${number}/${count}`,
    stepAhead: "Not begun",
  },

  requests: {
    label: "Requests",
    search: "Search requests and conversations",
    notFound: "Nothing found",
    none: "No requests yet",
    columns: {
      state: "State",
      expert: "Expert",
      project: "Project",
      title: "Request",
      pullRequest: "Pull request",
      conclusion: "Finding",
      origin: "Asked by",
      updatedAt: "Updated",
      tokens: "Tokens",
    },
    origins: { user: "You", automatic: "Automatic", expert: "Another expert" },
  },

  /** What tsukibito tells at the beginning of a day */
  brief: {
    greetings: { morning: "Good morning.", afternoon: "Good afternoon.", evening: "Good evening." },
    withoutModel: "Put together without a model",
    parts: {
      decisions: "For you to decide",
      week: "Last week",
      time: "Time that is missing",
      ended: "Done while you were away",
      today: "Today",
    },
    overdue: "Overdue",
    proposals: "What I propose",
    inTime: "Everything can be done in time.",
    canWait: (title: string, time: string, day: string) =>
      `If "${title}" (${time}) waits until ${day}, everything else can be done in time.`,
    putOff: (day: string) => `Put it off until ${day}`,
    /** `end` is when the plan ends the last one */
    tasks: (count: number, end: string) => `${count === 1 ? "1 task" : `${count} tasks`}, done by ${end} if all goes to plan.`,
    meetings: (count: number, time: string, title: string) =>
      count === 1 ? `1 meeting, at ${time}: ${title}.` : `${count} meetings, the first at ${time}: ${title}.`,
    plan: "Plan",
    nothingPlanned: "Nothing is planned.",
    settings: "Customize",
    lookBack: "Look back on last week",
  },

  /** What has come of the work in a week */
  week: {
    lastWeek: "Last week",
    project: "Project",
    everyProject: "All projects",
    noProject: "Without a project",
    copy: "Copy for a report",
    copied: "Copied. You can paste it now.",
    close: "Close",
    /** `isCurrent` is whether the week isn't over yet */
    sum: (ended: number, left: number, isCurrent: boolean) => {
      const what = ended === 0 ? "Nothing" : ended === 1 ? "1 thing" : `${ended} things`;
      const begin = `${what}${isCurrent ? (ended > 1 ? " have" : " has") : ""} ended`;
      if (left === 0) return `${begin}, and nothing ${isCurrent ? "is" : "was"} left.`;
      return `${begin}, and ${left} ${isCurrent ? (left === 1 ? "is left" : "are left") : left === 1 ? "was left at the end" : "were left at the end"}.`;
    },
    runs: (count: number, stopped: number) =>
      `Automatic work ran ${count === 1 ? "once" : `${count} times`}${stopped === 0 ? "" : `, and ${stopped} ${stopped === 1 ? "run" : "runs"} didn't get to the end`}.`,
    left: "Left",
    leftThen: "Left at the end of the week",
    nothingLeft: "Nothing is left.",
    ended: "Done",
    nothingEnded: "Nothing has ended.",
    automatic: "Automatic work",
    work: "Work",
    when: "When",
    groupBy: "Show by",
    groups: { day: "Day", project: "Project" },
    askedBy: (name: string) => `Asked by ${name}`,
    /** For what is left */
    toSee: "To look at",
    toLook: "There is a result that you haven't looked at yet.",
    toCheck: "There is a result for you to check.",
    toMerge: "A pull request isn't merged yet.",
    wasDue: (day: string) => `It was due on ${day}.`,
    late: "Overdue",
    sinceToday: "since today",
    since: (day: string) => `since ${day}`,
    /** What has become of what was left in an earlier week */
    endedLater: (day: string) => `It ended on ${day}.`,
    stillLeft: "It is still open.",
    stopped: "Didn't get to the end",
    onDay: (day: string, title: string) => `${day}: ${title}`,
    /** In the text for others. They don't have to know what is up to the user alone */
    forOthers: {
      waiting: "being clarified",
      late: (day: string) => `was due ${day}`,
      look: "result being checked",
      pull: "in review",
      working: "in progress",
    },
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
    workingAt: (expert: string, step: string, number: number, count: number) =>
      `${expert} is at step ${number} of ${count}: ${step}.`,
    queued: (expert: string) => `${expert} begins as soon as another request has ended.`,
    paused: (expert: string) => `${expert} goes on when the project does.`,
    limited: (expert: string) => `${expert} waits for the end of a usage limit, and then goes on.`,
    resumesAt: (time: string) => `A usage limit is reached. The next try is at ${time}.`,
    retry: "Try now",
    giveUp: "Give up",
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
    tasks: "Your tasks in this field",
    taskModes: {
      ask: "Asks before it begins",
      auto: "Begins as soon as you add one",
      never: "Gets none",
    },
    tasksHint:
      "Holds on this computer only. What experts begin by themselves has a limit of tokens per day, which is in the settings under Tasks.",
    ownChoice: "This is your own choice. If you share the expert, it stays with you.",
    recommended: (choice: string) => `As recommended for this expert (${choice})`,
    folders: "Folders it needs",
    foldersHint: "The expert can read a folder only after you have said here where it is.",
    folderPath: (name: string) => `Where ${name} is`,
    folderPlaceholder: "The whole path",
    folderMissing: "Not allowed yet",
    allowFolder: (path: string) => `Allow reading ${path}`,
    uses: "What it uses",
    usesHint:
      "Its file names these. What you allow here goes ahead without a question or a check, for the other experts, too. That doesn't include tools that can change something.",
    useAllowed: "Allowed",
    allowUses: (count: number) => (count === 1 ? "Allow the chosen one" : `Allow the chosen ${count}`),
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
    hasSecret: "There seems to be a password or a key in it, so it can't be shared.",
    noSecret: "Not a secret?",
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

  project: {
    problem: (reason: string) => `This project can't be used. ${reason}`,
    noGoal: "There is no goal yet",
    /** What a project has to say on the left */
    news: {
      fresh: (count: number) => (count === 1 ? "1 new report" : `${count} new reports`),
      busy: (working: number, queued: number) =>
        [working > 0 && `${working} in progress`, queued > 0 && `${queued} in line`]
          .filter(Boolean)
          .join(", "),
      idle: "Nothing is in progress",
      none: "No threads yet",
      paused: "Paused",
    },
    load: {
      working: (count: number, limit: number) => `${count} of up to ${limit} requests in progress`,
      queued: (count: number) => `${count} in line`,
      spent: (amount: string) => `${amount} this month`,
    },
    greeting: (goal: string) => `What comes first for "${goal}"? You can ask for several things, one after the other.`,
    ask: (name: string) => `Ask about ${name}`,

    pane: "Threads, tasks and files",
    views: {
      requests: "Threads",
      tasks: "Tasks",
      files: "Files",
      triggers: "Automatic work",
      settings: "Settings",
    },
    back: "Back",
    backToTalk: "Back to the conversation",
    noRequests: "No threads yet. Each topic that you ask about in the conversation appears here.",
    /** Who works on a thread */
    crew: {
      lead: "In charge",
      helps: "Helps",
      later: "Someone else can take over once nobody is at work",
    },
    /** The window beside a link to a thread */
    peek: {
      earlier: (count: number) => (count === 1 ? "1 earlier step" : `${count} earlier steps`),
      later: (count: number) => `${count} more`,
      review: "See the pull request",
      answer: "Answer in the thread",
      open: "Open the thread",
    },
    /** The list of threads */
    list: {
      find: "Search the threads",
      worker: "Whose threads to show",
      everybody: "All experts",
      nothing: "No thread fits.",
      look: "To look at",
      tidied: "Put away",
      hints: { waiting: "They go on once you answer", look: "There is something for you" },
      more: (count: number) => `Show ${count} more`,
      begun: (time: string) => `began ${time}`,
      step: (name: string, number: number, count: number) => `${name} (${number}/${count})`,
      awaitsReply: "Waits for your reply",
      stopped: "Stopped. It goes on when you write to it.",
      queued: "Begins as soon as another thread has ended",
      limited: "Goes on once a usage limit is over",
      paused: "Goes on when the project does",
      tidy: (title: string) => `Put "${title}" away`,
      reopen: (title: string) => `Get "${title}" back`,
      unopened: "Not opened yet",
      menu: (title: string) => `More for "${title}"`,
      rename: "Rename",
      putAway: "Put away",
      getBack: "Get back",
      newest: "New results",
      allFiles: "See all",
    },
    /** Another title for a thread */
    naming: {
      rename: (title: string) => `Rename "${title}"`,
      field: "Title",
      suggest: "Suggest a title",
      suggesting: "Looking for a title…",
    },
    /** What a request has made */
    made: {
      pullRequests: (count: number) => `${count} pull requests`,
      open: (count: number) => (count === 0 ? "none open" : `${count} open`),
      merged: (count: number) => `${count} merged`,
    },
    talks: (count: number) => `Earlier conversations (${count})`,
    outside: "Without a project",

    storage: {
      title: "Storage",
      open: "Details",
      close: "Close",
      now: "The files as they are now",
      former: (count: number) => (count === 1 ? "1 earlier version" : `${count} earlier versions`),
      attached: "Attached to messages",
      clean: "Clean up",
      warning: (count: number) =>
        `This deletes ${count === 1 ? "1 earlier version" : `${count} earlier versions`}. The files stay as they are now, but nobody can bring back what they held before.`,
      confirm: (size: string) => `Delete ${size}`,
      hint: "What is used in place doesn't count. What is attached to messages goes with their conversation.",
    },
    adding: {
      changeRules: "Change",
      rulesChanged: "The rules are changed. Everybody gets them with the next message.",
      cleaned: "The earlier versions are deleted.",
      pins: "Pinned",
      pinsHint: "Everybody always knows what is here, however old it is.",
      noPins: "Drag a file here, or press its pin.",
      pin: "Pin",
      unpin: "Unpin",
      pinOf: (name: string) => `Pin "${name}"`,
      until: (count: number) =>
        `Everybody knows of the ${count} newest above from the beginning. They look for what is below when they need it.`,
      all: "Files",
      find: "Find a file",
      nothing: "No file matches.",
      order: "Order",
      orders: { newest: "Newest first", name: "By name", largest: "Largest first" },
      add: "Add",
      none: "Nothing yet. Drop files or folders here.",
      place: "Use it where it is",
      placeHint: "Nothing is copied. What you change there counts here.",
      placeUnknown: 'The browser doesn\'t say where it is. Write the path after a click on "Add".',
      use: "Use",
      copy: "Put in a copy",
      copyHint: "It stays when the original is gone. The same content is kept once.",
      onlyInPlace: "Folders are always used where they are.",
      choose: "Choose files",
      dropHint: "You can also drop files and folders on this tab.",
      inPlace: (path: string) => `In place · ${path}`,
      you: "You",
      away: "Can't be opened now. It works again once it is there.",
      changed: "The original has changed",
      readAgain: "Read the original again",
      stop: "Stop using it",
      menu: (name: string) => `Menu of "${name}"`,
      undo: "Undo",
      copied: (name: string) => `A copy of "${name}" is in the project now.`,
      renewed: (name: string, version: number) => `"${name}" has a version ${version} now. The one before is still there.`,
      known: (name: string) => `The project has the same content already, as "${name}".`,
      copiedMany: (count: number, known: number) =>
        [
          count === 1 ? "1 file was copied." : count > 1 ? `${count} files were copied.` : "",
          known > 0 ? `The project had ${known} of them already.` : "",
        ]
          .filter(Boolean)
          .join(" "),
      placed: (names: string) => `Used where it is: ${names}`,
      placedAlready: (name: string) => `"${name}" is used already.`,
      stopped: (name: string) => `"${name}" is no longer used. It stays where it is.`,
      undone: "Undone.",
      busy: "One moment…",
      same: (name: string) => `"${name}" holds the same as its original.`,
      notShown: "The app can't show this kind of file here. A copy of an Excel file opens as a spreadsheet.",
      askPath: (name: string) => `The browser doesn't say where "${name}" is. Write its path.`,
      parent: "The folder above",
      emptyFolder: "This folder is empty.",
      more: (count: number) => (count === 1 ? "1 more is not shown." : `${count} more are not shown.`),
      keep: "Keep in the project",
      kept: "Kept in the project",
      keepFile: (name: string) => `Keep "${name}" in the project`,
      sent: (count: number) => `From your messages (${count})`,
      sentHint:
        "What you have attached to messages. All conversations of this project can read it. It goes away with its conversation unless you keep it in the project.",
    },
    given: "Your folders and files",
    givenHint: "Requests read them where they are, and never change them. Nothing is copied.",
    givenPlaceholder: "The whole path",
    addGiven: "Add",
    removeGiven: (path: string) => `Stop reading ${path}`,
    memory: "Memory",
    memoryHint:
      "What everybody who works on this project should know. tsukibito and the experts write it down by themselves. Tell tsukibito what else to remember.",
    noMemory: "Nothing yet.",
    writtenBy: (name: string, time: string) => `${name}, ${time}`,
    broughtBack: (version: number) => `Version ${version} again`,
    gone: (name: string) => `"${name}" is no longer here.`,
    versions: "Versions",
    version: (version: number) => `Version ${version}`,
    newest: (version: number) => `now at version ${version}`,
    compare: "What changed",
    notComparable: "One of the two versions can't be read, so they can't be compared.",
    diagram: {
      use: "What it is for",
      uses: { work: "For work", show: "To show others" },
      /** What the parts have beside their names */
      kinds: { notes: "Explanations", tech: "Technology", charts: "Small charts" },
      colours: "Colours",
      colourings: { none: "Lines only", main: "Main way in colour", stage: "A colour for each stage" },
      direction: "Direction",
      directions: { fit: "As it fits", right: "Left to right", down: "Top to bottom" },
      size: "Size of the text",
      sizes: { small: "Small text", medium: "Medium text", large: "Large text" },
      /** Whether one of `kinds` is there */
      shown: (kind: string, isShown: boolean) => `${isShown ? "with" : "without"} ${kind.toLowerCase()}`,
      and: ", ",
      onlyHere: "Only this diagram looks like that.",
      always: "From now on, too",
      same: (title: string) => `You have chosen the same for “${title}”.`,
      remembered: (use: string, what: string) => `“${use}” now begins like this for every diagram: ${what}.`,
      press: "Press a part, an arrow or the name of a stage to say what should change.",
      /** For those who can't see that it is no part */
      stage: (name: string) => `Stage ${name}`,
      /** Only with a mouse */
      pull: "Or pull a frame around several parts.",
      empty: "There is nothing to draw in this file.",
      leftOut: (line: number, reason: string, text: string) => `Line ${line} is left out: ${reason}. “${text}”`,
      reasons: {
        unclear: (_part: string) => "it is neither a part, an arrow nor a stage",
        "unknown-part": (part: string) => `there is no part “${part}”`,
        "same-part": (part: string) => `there is a part “${part}” already`,
        "no-stage": (_part: string) => "no stage comes before it",
        "own-arrow": (part: string) => `it leads from “${part}” to itself`,
      },
      noTable: "This is no CSV or Excel file of the project.",
      more: (count: number) => (count === 1 ? "And 1 more." : `And ${count} more.`),
    },
    slides: {
      count: (count: number) => (count === 1 ? "1 slide" : `${count} slides`),
      slide: (number: number) => `Slide ${number}`,
      present: "Present",
      presentation: "Presentation",
      /** What the speaker says */
      notes: "Notes",
      noNotes: "There are no notes for this slide.",
      place: (number: number, count: number) => `${number} of ${count}`,
      before: "Back",
      next: "Next",
      end: "End",
      tooMuch: "This slide holds more than fits on it. Shorten it, or make two of it.",
      empty: "There is no slide in this file. Each one begins with a heading.",
      leftOut: (line: number, reason: string) => `What begins in line ${line} is on no slide: ${reason}.`,
      reasons: {
        "before-first": "it stands before the first heading",
        "no-place": "a slide has no place for it",
      },
      more: (count: number) => (count === 1 ? "And 1 more." : `And ${count} more.`),
      noFigure: "This is no CSV or Excel file and no diagram of the project.",
    },
    page: {
      error: (text: string) => `The page has a mistake: ${text}`,
      blocked: (address: string) => `The page can't reach anything outside of it, so this doesn't work: ${address}`,
    },
    sheet: {
      conflict:
        "Somebody else has saved this file meanwhile. Your last changes are not saved until you choose. What is saved stays in the list of versions either way.",
      keepMine: "Save mine as the newest version",
      takeTheirs: "Drop my last changes and show what is saved",
      saveAgain: "Save again",
      lost: (parts: string, editable: boolean) =>
        `This can't be shown here: ${parts}.${editable ? " If you change something, the new version is without it. The one before keeps it." : ""}`,
      parts: {
        charts: "charts and pictures",
        pivots: "pivot tables",
        names: "some names and tables that formulas use",
        links: "links to other places",
        rules: "some filters, rules or protections",
        comments: "some comments",
        macros: "macros",
        formulas: "the calculation of some formulas, whose cells keep their last result",
        look: "details of the look",
      },
      same: "Only the look has changed, not what is in the cells.",
      columns: { sheet: "Sheet", place: "Place", before: "Before", after: "Now" },
      places: {
        cell: (place: string) => place,
        row: (place: string) => `Row ${place}`,
        column: (place: string) => `Column ${place}`,
        sheet: () => "Whole sheet",
      },
      none: "(nothing)",
    },
    /** Where a file or a sheet of it was taken from. The path stands between the first two */
    origin: {
      sheet: (sheet: string) => `The sheet "${sheet}" comes from`,
      copy: "This is a copy of",
      asOf: (time: string) => `as of ${time}.`,
      changed: (time: string) => `That file has changed since, at ${time}.`,
      gone: "That file isn't there now, or can't be opened.",
      readAgain: "Read again",
      reading: "Reading…",
      same: "That file holds the same as before.",
      another: "Read another file",
      anotherFor: (sheet: string) => `Read another file for "${sheet}"`,
      read: "Read",
      cancel: "Cancel",
      again: "Read again from its file",
      mayMiss: (places: string) =>
        `These formulas begin or end beside a new row. Check whether they miss it: ${places}`,
      andMore: (places: string, more: number) => `${places} and ${more} more`,
    },
    earlier: (version: number, newest: number) =>
      `This is version ${version}. The newest one is version ${newest}.`,
    bringBack: "Bring this version back",
    widen: "Use the whole width",
    showTalk: "Show the conversation",
    seeSource: "See where it comes from",
    save: "Save a copy",
    copyShown: "Copy as shown",
    handOver: {
      title: "Hand over",
      save: (name: string) => `Save ${name}`,
      asDocument: "For Word. Texts, tables and charts can be changed there",
      asSlides: "For PowerPoint. Texts, tables, charts and diagrams can be changed there",
      asPaper: "Looks as it does here, with a slide on each page",
      print: "Print, or save as PDF",
      printHint: "In the window of the browser that opens then",
      asPage: "Opens in every browser, with its tables",
      asWorkbook: "For Excel, with the exact numbers",
      asPicture: "Looks as it does here, on a light ground",
      put: (name: string) => `Put ${name} into the shared folder`,
      chooseFolder: "Choose a shared folder",
      chooseFolderHint: "In the settings, to put results where your colleagues can read them",
      exists: (name: string) => `There is already a ${name}.`,
      replace: "Replace it",
      isThere: (path: string) => `It is in ${path}.`,
    },
    delete: "Delete",
    notText: "This file can't be shown here. Save a copy to open it.",
    cut: "This is only the beginning. Save a copy to see everything.",

    triggersHint:
      "Requests of this project that start at set times or when files are complete. You can also ask for one in the conversation.",
    paused: "This project is paused. Work that was interrupted goes on when you resume it.",
    archived: "This project is archived. Work that was interrupted goes on when you restore it.",
    pause: "Pause",
    resume: "Resume",
    archive: "Archive",
    restore: "Restore",
    restoreOne: (name: string) => `Restore ${name}`,
    pauseHint:
      "Nothing goes on or starts by itself. When you resume it, requests in progress go on from there.",
    restart: "Restart tsukibito",
    restartHint:
      "For a conversation that gets no reply. Conversations and requests stay, and a reply in progress goes on from there.",
    restartNow: "Restart",
    restarting: "Restarting…",
    restarted: "tsukibito has started again.",
    archiveHint:
      "The project is paused and leaves the list on the left. It keeps everything, and you can restore it at any time.",
    archiveTitle: "Archive",
    archiveDetail: "Projects that are out of the way. They keep everything.",
    archiveEmpty: "No project is archived.",

    name: "Name",
    namePlaceholder: "Move the stock to the new warehouse",
    goal: "Goal",
    goalHint: "Say how you will know that it is done. This helps tsukibito decide what to do next.",
    instructions: "Rules",
    instructionsHint: "Everybody who works on this project gets them.",
    experts: "Experts",
    expertsHint: "They bring what they know. If you choose none, tsukibito can ask all of them. What fits none of them, it does itself.",
    repositories: "Repositories",
    repositoriesHint:
      "Requests can change their code, each in a copy of its own. Your working folders stay as they are.",
    onePerLine: "Write one address per line.",
    repositoryAddress: "Address of a repository",
    removeRepository: (address: string) => `Remove ${address}`,
    model: "Model and effort",
    managerModel: {
      name: "tsukibito",
      hint: "Splits up what you ask for and sums up the results. New conversations use it. In an open one, choose the model below the conversation.",
      modelLabel: "Model of tsukibito",
      effortLabel: "Effort of tsukibito",
    },
    resumeAfterLimit: {
      name: "Go on when a usage limit is over",
      hint: "A reply that a limit breaks off then goes on by itself. Your Claude plan says when that is. Otherwise the app tries again after a minute, and then less and less often.",
    },
    requestModel: {
      name: "Requests",
      hint: "For experts and automatic work. An expert with a model or an effort of its own keeps it.",
      modelLabel: "Model of requests",
      effortLabel: "Effort of requests",
    },
    settingsParts: "Parts of the settings",
    parts: {
      general: "General",
      notifications: "Notifications",
      memory: "Memory",
      places: "Code and folders",
      usage: "Usage",
      state: "Pause and delete",
    },
    create: "Create",
    from: (title: string) => `The conversation "${title}" moves into it, with its requests.`,
    newDetail: "Experts, repositories and files for one goal",
    remove: "Delete the project",
    removeHint:
      "Its conversations, memory and results are deleted. Your folders, repositories and pull requests stay.",
    confirmRemove: "Delete everything",
    folder: "Folder",
    folderHint:
      "All files of this project are here. You can change them by hand, too, the settings in PROJECT.md.",
  },

  knowledge: {
    label: "What it knows",
    intro: "Confirmed facts and procedures that the expert has written down. It reads them before it works.",
    none: "Nothing has been written down yet.",
    columns: { title: "Item", kind: "Kind", file: "File", updatedAt: "Updated" },
    kinds: { knowledge: "Knowledge", skills: "Procedure" },
    close: "Close",
    /** Below a reply. The files that were read for it */
    used: "Knowledge read",
    learnt: (name: string) => `${name} learnt`,
    forget: "Undo",
    forgotten: "Undone",
    of: (name: string) => `What ${name} knows`,
    /** Followed by the title of a thread */
    from: "Learnt in",
  },

  usage: {
    tokens: (count: string) => `${count} tokens`,
    detail: (sent: string, cached: string, received: string) =>
      `${sent} sent (${cached} at the cached rate), ${received} received`,
    credits: (credits: string) => `${credits} AI credits`,
    creditsAtLeast: (credits: string) => `${credits}+ AI credits`,
    creditsUnknown: "AI credits unknown",
    dollars: (dollars: string) => `${dollars} at API prices`,
  },

  usagePage: {
    month: "Month",
    groupBy: "Show by",
    groups: { expert: "Expert", project: "Project", chat: "Conversation", model: "Model", day: "Day" },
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
      unreported: "Replies of unknown cost",
      cached: "Cached",
    },
    atLeast: (cost: string) => `${cost}+`,
    deletedChat: "Deleted conversation",
    noPrice: (models: string) =>
      `The cost doesn't include ${models}, because the price is not known.`,
    addPrice: "Add it to the settings",
    unreported: (count: string) =>
      `Replies and summaries whose cost GitHub Copilot has not reported: ${count}. The real cost can be higher.`,
    coveredByPlan: (dollars: string) => `Your Claude plan covered more, worth ${dollars} at API prices.`,
    hint: "In US dollars. One AI credit of GitHub Copilot counts as 0.01 dollars, also while your plan covers it. What a Claude plan covers counts as nothing, and other use of Claude is an estimate. Tokens include what is sent again with every message.",
  },

  figure: {
    failed: (title: string, reason: string) => `Could not show "${title}": ${reason}`,
    savedAt: (time: string) => `, ${time}`,
    firstRows: (shown: number, all: number) => `. The first ${shown} of ${all} rows`,
    newer: (files: string) => `The text is older than what it shows from ${files}.`,
    renew: "Have the text updated",
    request: (files: string) => `The numbers in ${files} have changed. Bring the text of the report in line with them.`,
  },

  graph: {
    source: "Data:",
    readAt: (time: string) => `, read on ${time}`,
    writtenByAi: "The AI wrote these numbers itself. Check them before you rely on them.",
    failed: (title: string, reason: string) => `Could not draw "${title}": ${reason}`,
  },

  table: "Table",

  offer: {
    label: "Suggestion",
    title: (place: string) => `Allow the sites of ${place} together?`,
    about: (sites: number, pages: number) =>
      `The experts have opened ${pages} pages of ${sites} sites there lately, and nothing was skipped. If you allow them, pages there open without a check each time, which is faster.`,
    sites: (count: number) => `The ${count} sites`,
    allow: "Always allow",
    decline: "No",
    hint: "Tools that change something and commands outside of the sandbox are checked as before, and secrets are still kept back. If you say no, you aren't asked about this place again.",
    allowed: (target: string) => `${target} is allowed. You can take it back at any time:`,
    settings: "Permission settings",
    declined: "Each page is checked automatically, as before. You aren't asked about this place again.",
  },
  /** What was opened for commands, each followed by its name and by who has allowed it */
  access: {
    programs: "Commands can read what these programs need:",
    folder: "Commands can read",
    site: "Commands can reach",
    command: "Can run outside of the sandbox:",
    byUser: "(allowed by you)",
  },
  /** The browser beside a conversation */
  browser: {
    /** What an expert has tried in its web app */
    trials: {
      label: "Tried on the page",
      works: "Works",
      fails: "Doesn't work",
      corrected: "Corrected, and tried again",
      show: "Show the page at that moment",
      /** Below the picture */
      seen: (what: string) => `The page when this was tried: ${what}`,
      seenWrong: (problem: string) => `The page when this was wrong: ${problem}`,
      back: "Back to the page",
      close: "Close the picture",
    },
    label: "Browser",
    /** In the conversation, before the name of the repository or the site */
    webApp: "Web app",
    site: "In the browser:",
    starting: "is starting",
    running: "is running",
    stopped: "has stopped",
    open: "Open beside",
    close: "Close the browser",
    tabs: "Tabs",
    newTab: "New tab",
    closeTab: (name: string) => `Close ${name}`,
    /** Name of a tab in which nothing is open yet */
    empty: "New tab",
    emptyHint: (name: string) =>
      `Write an address above. You can open any page. ${name} uses it only if you ask for that and allow the site.`,
    failed: "The page didn't open",
    openOutside: "Open in the usual browser",
    back: "Back",
    forward: "Forward",
    reload: "Reload",
    address: "Address",
    addressHint: "example.com",
    width: "Width of the page",
    full: "As wide as here",
    tablet: "768 Tablet",
    phone: "390 Phone",
    /** The user presses a part of the page to say what their message is about. */
    pick: "Point at a part",
    stopPicking: "Stop",
    picking: "Press the part of the page that your message is about.",
    more: "More",
    log: "Messages of the server",
    closeLog: "Close the messages",
    noLog: "The server has said nothing yet.",
    stop: "Stop the server",
    start: "Start",
    /** In place of the page */
    isStarting: (name: string) => `${name} is starting`,
    hasStopped: (name: string) => `${name} has stopped`,
    endedHint: "Start it again to see the page. The expert can do that, too.",
    take: "Take over",
    giveBack: (name: string) => `Give back to ${name}`,
    signIn: (name: string) => `Sign in here. ${name} doesn't see what you write.`,
    taken: (name: string) => `You have the page. ${name} waits.`,
    free: (name: string) => `Try it yourself. ${name} sees the page as you leave it.`,
    /** What the agent does, after its name */
    does: (name: string, step: string) => `${name}: ${step}`,
    working: "at work",
    asking: "waits for your answer",
    steps: {
      start: () => "starts the server",
      look: () => "looks at the page",
      open: (on: string) => `opens ${on || "/"}`,
      press: (on: string) => (on ? `presses “${on}”` : "presses a button"),
      type: (on: string) => (on ? `types “${on}”` : "empties a field"),
      key: (on: string) => `presses the key ${on}`,
      wait: (on: string) => `waits for “${on}”`,
      width: () => "changes the width",
      signin: () => "waits for you to sign in",
    } satisfies Record<BrowserStep["kind"], (on: string) => string>,
  },
  permissions: {
    title: "Permissions",
    intro:
      "The app decides what tsukibito and the experts have to ask you before they do it. That stays the same when the app or a model is updated.",
    modes: {
      auto: {
        name: "Automatic",
        about:
          "A model checks each page, tool and command outside of the sandbox, and only what your request needs goes ahead. The list below can stay empty. A tool that can change something goes ahead only if you have clearly asked for that. If the work can't do without something that was skipped, you can allow it below the reply.",
      },
      allowlist: {
        name: "Only what I allow",
        about: "Only what is in the list below goes ahead, and you are asked about everything else. No model checks it.",
      },
    },
    homeFolder: {
      programs: {
        name: "Only programs",
        about: "Commands see the programs in your home folder and what these need to start. Everything else stays hidden.",
      },
      all: {
        name: "Everything but keys and sign-ins",
        about:
          "Commands can read your whole home folder. Only places such as `.ssh`, `.aws` and `.npmrc`, browser profiles, mail and the data of this app stay hidden. Fewer commands fail, but what an expert reads by mistake can be private.",
      },
    },
    list: "Always allowed",
    listHint: "When you are asked and choose \"Always allow\", it comes here. What isn't used for 3 months ends by itself.",
    everywhere: "Everywhere",
    byRepository: "By repository",
    reach: { folder: "Can be read", connection: "Can be reached by commands", command: "Runs outside of the sandbox" },
    browser: (site: string) => `${site} in the browser, to read it`,
    learned: {
      title: "Learned on this computer",
      hint: "What has helped when the sandbox stopped a command. Experts who work on the same repository get it as a hint, and a better way takes its place. The app opens only the own folders of programs without asking you.",
      ways: {
        program: "Its own folder is opened before the work begins",
        instead: (command: string) => `Can run instead of ${command}`,
        outside: () => "Experts ask at once to run it outside of the sandbox",
        folder: (command: string) => `Experts ask at once to read it, for ${command}`,
        site: (command: string) => `Experts ask at once to reach it, for ${command}`,
      },
      helped: (count: number, last: string) => (count === 1 ? `Helped once, ${last}` : `Helped ${count} times, last ${last}`),
      foundBy: (model: string) => `Found by ${model}`,
      forget: "Forget",
      forgetOf: (name: string) => `Forget ${name}`,
    },
    tools: (server: string) => `Tools of ${server} that only read`,
    repository: () => "Opening pull requests and adding to them",
    used: (since: string, count: number, last: string) =>
      `Since ${since}, used ${count === 1 ? "once" : `${count} times`}, last ${last}`,
    unused: (since: string) => `Since ${since}, not used yet`,
    offer: (target: string) => `You could allow all of ${target}`,
    offerAbout: (sites: number, pages: number) => `Lately ${pages} pages of ${sites} sites, and nothing was skipped`,
    allowAlways: "Always allow",
    allowAlwaysOf: (target: string) => `Always allow ${target}`,
    ended: "Ended, because it wasn't used",
    endedAbout: (day: string, last: string | null) => `Ended ${day}, ${last ? `last used ${last}` : "never used"}`,
    remove: "Take back",
    removeOf: (target: string) => `Take back ${target}`,
    removed: "Taken back",
    undo: "Undo",
    undoOf: (target: string) => `Allow ${target} again`,
    ahead: "Add a site",
    placeholder: "wiki.example.com or *.example.com",
    allow: "Allow",
    ask: "Always ask",
    askHint: "In both modes, you are asked about changes that aren't verified, pull requests to repositories that aren't allowed above, commands that delete, send or publish something outside of the sandbox, new experts and automatic work, and about what experts write down. The tools that you add here are asked about each time, too, whatever else is allowed.",
    askedSince: (since: string) => `Since ${since}`,
    askAbout: "Ask about",
    changes: (server: string) => `${server}: all tools that don't say they only read`,
    choose: "Choose a tool",
    addAsk: "Always ask",
    removeAsk: "Take back",
    removeAskOf: (tool: string) => `No longer always ask about ${tool}`,
    noServer: "The settings have no such MCP server any more.",
    record: "Record",
    recordHint: "Open it only if you want to know. There is nothing to look after.",
    judged: "What the automatic mode checked",
    skipped: "Skipped",
    judgedHint: "The model reads what you have written and the step, but no results. It checks a tool that only reads once in a conversation. What it uses is on the usage page.",
  },
  /** What the app proposes by itself */
  proposal: { content: "What I ask for", ask: "Ask for it", later: "Not now" },

  /** The proposal to look at how a repository is verified */
  checkup: {
    question: (name: string) => `Shall I ask for a better verification of ${name}?`,
    title: (name: string) => `Look at the verification of ${name} again`,
    happened: (name: string) =>
      `Before an expert is done with a change, it has to verify that the change is right, for example with tests. For ${name}, that could work better.`,
    noticed: "What I have noticed",
    /** What each reason means for the user */
    meaning: {
      missed: "So the verification misses some mistakes.",
      unsteady: "So a test that passes doesn't prove much.",
      untested: "So nobody has verified that they are right.",
      grown: "It may not be verified yet.",
      slow: "Each change has to wait for that.",
    },
    what: "What changes",
    change: (name: string) => `How changes to ${name} are verified, such as its tests. What is verified today stays so.`,
    reason: (reason: Reason): string => {
      switch (reason.kind) {
        case "missed":
          return `In ${reason.requests} requests, checks on GitHub failed although the change had been verified here`;
        case "unsteady":
          return `With the same files, it once went well and once failed: ${reason.commands.join(", ")}`;
        case "untested":
          return `Nothing of the changes in the last ${reason.requests} requests was verified`;
        case "grown":
          return `New in the repository: ${reason.files.join(", ")}`;
        case "slow": {
          const { seconds, before } = reason;
          const now = `Verifying one change takes about ${inMinutes(seconds)}`;
          return before === undefined ? now : `${now}. Before, it was ${inMinutes(before)}`;
        }
      }
    },
    text: (name: string, reasons: string[]) =>
      [
        `Look at how changes to ${name} are verified, and improve it.`,
        "",
        "What the app has noticed:",
        ...reasons.map((reason) => `- ${reason}`),
        "",
        "Find the cause of each first. If there is an expert for verification, ask it. What is verified today has to stay so, and a verification that says that all is well has to be true.",
      ].join("\n"),
    never: "Never for this repository",
    hint: 'It becomes a request to the expert who has changed the repository last, with exactly this text. "Not now" proposes it again if it goes on.',
  },

  /** The proposal to have the app improved */
  improvement: {
    question: "Shall I ask for a change to tsukibito?",
    tried: {
      listen: "wanted to start a server on this computer",
      connect: "wanted to reach a server on this computer",
      write: "wanted to write a file outside of their copy",
      start: "wanted to start another program",
    },
    broken: (programs: string) => `used ${programs}`,
    happened: ({ requests, repositories }: Improvement, since: string, tried: string) =>
      `Since ${since}, commands of experts that ${tried} have failed in ${requests} requests${repositories === 1 ? "" : ` in ${repositories} repositories`}.`,
    why: "Why they failed",
    reason: ({ outside }: Improvement) =>
      `So that a mistake does no harm, commands can touch only a small part of this computer (the sandbox). That seems to be too little for this work.${outside ? " Outside of it, they went well." : ""}`,
    what: "What changes",
    change: "The code of this app, tsukibito, so that it works in the sandbox, too. The repositories that the experts worked on stay as they are.",
    wishes: {
      listen: "Let commands in the sandbox start a server on this computer",
      connect: "Let commands in the sandbox reach a server on this computer",
      write: "Give programs in the sandbox a place for what they write outside of the copy",
      start: "Let commands in the sandbox start the programs that they need",
    },
    works: (programs: string) => `Get ${programs} to work in the sandbox`,
    text: ({ title, names, codes, requests, outside, system }: ImprovementText) =>
      [
        `${title}.`,
        "",
        `What happened: the sandbox stopped it in ${requests} requests on ${system}${codes.length > 0 ? ` (${codes.join(", ")})` : ""}${names && `, with ${names}`}`,
        `What helps for now: ${outside ? "to run it outside of the sandbox" : "nothing that the app knows of"}`,
        "What has to stay: all that the sandbox protects. Commands still can't reach tsukibito itself, change files outside of their copy or read secrets",
        "How to check: a test stops at the same thing first, and then goes well without a question to the user",
      ].join("\n"),
    never: "Never propose this",
    hint: 'It becomes a request to the expert who works on the code of tsukibito, with exactly this text. "Not now" proposes it again if it goes on.',
  },

  secrets: {
    /** What people call them, for finding them in a message */
    words: "password|passcode|passphrase",
    title: "Secrets",
    intro: "The app keeps passwords, keys and tokens back by itself, always and for every model.",
    rules: [
      ["Not opened", "Files such as `.env` and private keys stay closed, also in the folders of experts."],
      [
        "Hidden",
        "In your messages, in files and in the results of tools and commands, the model gets `[hidden secret]` in their place. A password that looks like any other word can slip through.",
      ],
      [
        "Not sent",
        "Addresses of pages, the input of tools, pull requests, shared experts, knowledge and automatic work can't contain them. You aren't asked.",
      ],
      [
        "Used by name",
        "Write `${env:NAME}` where an MCP server needs one. The app hands it over, and the model never sees it.",
      ],
    ] as [title: string, text: string][],
    list: "Kept back so far",
    none: "Nothing yet.",
    kinds: {
      password: "Password",
      key: "Key",
      token: "Token",
      variable: "Value of a variable",
      file: "File",
    },
    how: { hidden: "hidden", unread: "not opened", stopped: "not sent" },
    describe: (kind: string, how: string) => `${kind} ${how}`,
    harmless: "No secret, so it passes now",
    mark: "Not a secret",
    undo: "Undo",
    all: (count: number) => `Show all ${count}`,
    hint: "The list never holds the secret itself. Only you can say that something is none, and only here.",
    /** Below a conversation */
    kept: (count: number) => (count === 1 ? "1 secret kept back" : `${count} secrets kept back`),
  },
  settings: {
    /** Leads to the page from which the user has come. `title` is that of the conversation, if it was one */
    back: "Back",
    backTo: (title: string) => `Back to ${title}`,
    views: { label: "Ways to edit", page: "Page", json: "JSON" },
    search: "Search settings",
    notFound: "No setting matches.",
    parts: "Parts of the settings",
    groups: {
      general: "General",
      appearance: "Appearance",
      shortcuts: "Shortcuts",
      voice: "Voice input",
      models: "Models",
      copilot: "GitHub Copilot",
      azure: "Azure OpenAI",
      claude: "Claude",
      experts: "Experts",
      permissions: "Permissions",
      tasks: "Tasks",
      diagrams: "Diagrams",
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
      "appearance.fontSize": {
        title: "Size of the text",
        help: "In pixels. Tables, buttons and fields grow with it.",
      },
      "appearance.fontFamily": {
        title: "Font",
        help: "The name of a font on this computer. After a comma, you can name another one in case it isn't there.",
      },
      "appearance.codeFontFamily": {
        title: "Font for code",
        help: "Also for paths, changes to files and `config.json`.",
      },
      "appearance.replyUsage": {
        title: "Usage of each reply",
        help: "Pointing at a reply shows its tokens, AI credits and model below it. Replies from before the app had this setting show nothing.",
      },
      "shortcuts.list": {
        title: "List on the left",
        help: "Closes it and opens it again.",
      },
      "shortcuts.pane": {
        title: "Pane on the right",
        help: "Closes it and opens it again.",
      },
      "shortcuts.changes": {
        title: "Changes of an expert",
        help: "Goes from the message to the changed files beside the conversation, and back.",
      },
      "voice.transcribe": {
        title: "Where speech becomes text",
        help: "`here` for this computer, `azure` for Azure OpenAI, or `off` for no microphone. Without this setting, the microphone asks.",
      },
      "voice.modelSource": {
        title: "Source of the model for speech",
        help: "The address of Hugging Face or a mirror of it, or a folder with the file. The variable `HF_TOKEN` can hold a token for the address.",
      },
      "voice.microphone": {
        title: "Microphone",
        help: "Its name. You can also choose it while you record. Without this setting, it is the usual one of the computer, but no iPhone nearby if there is another.",
      },
      "voice.language": {
        title: "Language that you speak",
        help: "`en` or `ja`. English words may be in it. Without this setting, it is the language of the app.",
      },
      "voice.azureDeployment": {
        title: "Deployment for speech at Azure OpenAI",
        help: "The name of a deployment of `gpt-transcribe`. The endpoint and the key are the ones for the other models.",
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
        help: "Keeps these settings, your own experts and your standards, with their history, and brings them to your other computers. Enter the address of a private Git repository, such as `https://github.com/my-name/tsukibito-settings`. README.md says how to create one.",
      },
      parallelRequests: {
        title: "Requests at the same time",
        help: "How many requests to experts are in progress at once. The others wait in line. More need more memory, and use up the tokens faster.",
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
      "workday.start": {
        title: "Start of the working day",
        help: "The plan puts your tasks between this time and the end of the day.",
      },
      "workday.end": { title: "End of the working day", help: "A task without a time is due then." },
      "workday.breakStart": { title: "Start of the break", help: "No task is planned in the break." },
      "workday.breakEnd": {
        title: "End of the break",
        help: "The same time as the start means that there is none.",
      },
      reviewTokensPerDay: {
        title: "Tokens for reviews per day",
        help: "What the review agent may use per day for reviews that it begins by itself. The next ones have their turn on the next day. Whether it does that is on the page with the reviews.",
      },
      commentTokensPerDay: {
        title: "Tokens for pull requests per day",
        help: "What experts may use per day for failed checks, conflicts and comments on their pull requests with which they begin by themselves. They go on with the next ones on the next day. Whether they do that is set above the input of each request.",
      },
      "permissions.mode": { title: "When you are asked", help: "How the app decides about pages, tools and commands." },
      "permissions.model": {
        title: "Model for the automatic mode",
        help: "It checks each step. A small one is fast and takes few tokens, but the smallest ones can let a wrong step pass.",
      },
      "sandbox.homeFolder": {
        title: "What commands can read",
        help: "Commands of experts run in a sandbox. This is about your home folder, and applies without a question. The review agent sees only programs, whatever you choose.",
      },
      "sandbox.open": {
        title: "Always open",
        help: "Folders and files that commands can always read, one per line. A place of sign-ins, such as `~/.npmrc` for a private registry, opens only if you name it here.",
      },
      "sandbox.closed": {
        title: "Always closed",
        help: "Folders and files that neither commands nor experts read, one per line. This counts more than everything that opens them.",
      },
      taskTokensPerDay: {
        title: "Tokens for tasks per day",
        help: "What experts may use per day for tasks that they begin by themselves. After that, they ask first. Which experts may do that is in their own settings.",
      },
      ...lookSettings("diagramsForWork", "Diagrams for work"),
      ...lookSettings("diagramsToShow", "Diagrams to show others"),
      diagramWishes: {
        title: "What you want in diagrams",
        help: "Such as: at most ten parts, and say on every arrow what goes along. Whoever writes a diagram reads it, so a short text costs fewer tokens.",
      },
      "brief.notify": {
        title: "Notify you when the day begins",
        help: "Says that tsukibito's message for the day is there, on working days, as long as the app runs and may notify you. The message itself is always there.",
      },
      "brief.time": { title: "Time of the message for the day", help: "When the app notifies you." },
      "brief.parts": {
        title: "What the message for the day is about",
        help: "The app puts it together from what it knows. No model is asked, so it costs no tokens.",
      },
      "workday.days": { title: "Working days", help: "Single days off are set in the calendar." },
      "workday.buffer": {
        title: "Free time for sudden requests",
        help: "Minutes of every day that the plan leaves free.",
      },
      mcpServers: {
        title: "MCP servers",
        help: 'Tools of other programs, in the same form as "servers" in the mcp.json of VS Code.',
      },
      handOverFolder: {
        title: "Shared folder for results",
        help: "Where `Hand over` puts the result of a project, such as a folder in the network that your colleagues can read. The experts don't write there.",
      },
      "templates.powerpoint": {
        title: "Template for PowerPoint",
        help: "A `.pptx` or `.potx`, such as the one of your company. Slides that you hand over get its layouts, colours and fonts. Without one, they look as they do in the app.",
      },
      "templates.word": {
        title: "Template for Word",
        help: "A `.docx` or `.dotx`. Reports that you hand over get its styles, header and footer.",
      },
      gitPath: {
        title: "Path of Git",
        help: "Only if the app doesn't find Git by itself. It needs it for the repositories.",
      },
      port: { title: "Port", help: "Part of the address of the app. Applies after a restart." },
      startAtLogin: {
        title: "Start at login",
        help: "Whether the desktop app starts without its window when you log in. Applies after a restart.",
      },
    },

    languageAuto: "Same as the browser",
    spokenLanguageAuto: "Same as the app",
    defaultModelAuto: "Choose automatically",
    judgeModelAuto: "Claude Haiku, or else the one of the conversation",
    /** For a setting whose default has no name */
    notSet: "Not set",
    /** For the path of a file, in the desktop app */
    chooseFile: "Choose",
    templateWorks: "This template can be used.",
    missingFonts: (names: string) => `Not on this computer: ${names}. The app shows the next font instead.`,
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
      showPullRequest: "Merge them in the pull request",
      notOpened: (reason: string) => `The app couldn't open a pull request for them: ${reason}`,
      replaced: (directory: string) =>
        `The repository had other versions of some files. The ones of this computer are now in ${directory}`,
    },
    shortcut: {
      none: "No keys",
      change: (name: string) => `Choose the keys for "${name}"`,
      remove: (name: string) => `Take the keys of "${name}" away`,
      removeIt: "Take the keys away",
      press: "Press the keys",
      pressHint: "Escape leaves it as it is. If nothing happens, another app has taken these keys.",
      incomplete: (held: string) => `Hold ${held}, and Shift if you like, and press one more key.`,
      needed: (keys: string) => `${keys} already does something else in the browser or the app. Choose other keys.`,
      taken: (keys: string, name: string) => `${keys} belongs to "${name}". Choose other keys.`,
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
