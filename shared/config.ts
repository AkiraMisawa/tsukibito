import { z } from "zod";
import { fontSizes } from "./appearance.ts";
import { briefParts } from "./brief.ts";
import { TIME_PATTERN } from "./days.ts";
import { colourings, directions, textSizes, usualLooks, type DiagramUse } from "./diagram.ts";
import { efforts } from "./effort.ts";
import { languages, type Language } from "./locales/index.ts";
import { areDifferent, isNeeded, SHORTCUT_PATTERN, usualShortcuts } from "./shortcuts.ts";
import { speechPlaces } from "./speech.ts";

// The definition of all settings. The settings page, the check of config.json and the JSON schema
// for editors are made from it. The texts are in `settings.items` of the locales.

/** The parts of the settings page. They and the settings in them appear in the order below. */
export type SettingGroup =
  | "general"
  | "appearance"
  | "shortcuts"
  | "voice"
  | "models"
  | "copilot"
  | "azure"
  | "claude"
  | "experts"
  | "permissions"
  | "tasks"
  | "diagrams"
  | "tools"
  | "app";

const shownIn = (group: SettingGroup) => ({ group });

const time = (usual: string) => z.string().regex(TIME_PATTERN).default(usual);

const lookOfDiagrams = (use: DiagramUse) => {
  const usual = usualLooks[use];
  return z
    .strictObject({
      notes: z.boolean().default(usual.notes),
      tech: z.boolean().default(usual.tech),
      charts: z.boolean().default(usual.charts),
      colours: z.enum(colourings).default(usual.colours),
      direction: z.enum(directions).default(usual.direction),
      size: z.enum(textSizes).default(usual.size),
    })
    .prefault({})
    .meta(shownIn("diagrams"));
};

const shortcut = (usual: string) =>
  z
    .string()
    .regex(SHORTCUT_PATTERN, "Write it like Mod+B or Mod+Shift+B")
    .refine((keys) => !isNeeded(keys), "The browser or the app needs these keys for something else")
    .default(usual);

/** A whole path. "~" is the home folder of the user */
const place = z.string().regex(/^(~$|~?[\\/]|[A-Za-z]:[\\/])/, "Write the whole path, such as ~/data");

const template = (...endings: string[]) =>
  place.refine((path) => endings.some((ending) => path.toLowerCase().endsWith(`.${ending}`)), `It has to be a .${endings.join(" or .")} file`);

/** The programs whose files can have a template */
export const templatePrograms = ["powerpoint", "word"] as const;
export type TemplateProgram = (typeof templatePrograms)[number];

const mcpServerSchema = z.union([
  z.strictObject({
    type: z.enum(["stdio", "local"]).default("stdio"),
    command: z.string().min(1),
    args: z.array(z.string()).default([]),
    env: z.record(z.string(), z.string()).default({}),
    tools: z.array(z.string()).optional(),
  }),
  z.strictObject({
    type: z.enum(["http", "sse"]).default("http"),
    url: z.string().min(1),
    headers: z.record(z.string(), z.string()).default({}),
    tools: z.array(z.string()).optional(),
  }),
]);

export const configSchema = z.strictObject({
  /** Tells editors where the JSON schema is */
  $schema: z.string().optional(),
  /** Follows the browser when omitted */
  language: z
    .enum(languages as [Language, ...Language[]])
    .optional()
    .meta(shownIn("general")),
  /** Added to the instructions of every conversation */
  instructions: z.string().default("").meta(shownIn("general")),
  /** Holds these settings and the user's own experts: an address, or "owner/name" on github.com */
  personalRepository: z.string().min(1).optional().meta(shownIn("general")),
  appearance: z
    .strictObject({
      /** In pixels */
      fontSize: z.int().min(fontSizes.least).max(fontSizes.most).default(fontSizes.usual),
      /** Names of fonts on this computer. The first one that is there counts, then the app's own */
      fontFamily: z.string().min(1).optional(),
      /** The same for code, paths and the settings file */
      codeFontFamily: z.string().min(1).optional(),
      /** Whether pointing at a reply shows what it has used */
      replyUsage: z.boolean().default(false),
    })
    .prefault({})
    .meta(shownIn("appearance")),
  /** Mod is ⌘ on macOS and Ctrl elsewhere. An empty text leaves it without keys */
  shortcuts: z
    .strictObject({
      /** Closes and opens the list on the left */
      list: shortcut(usualShortcuts.list),
      /** The same for the pane on the right */
      pane: shortcut(usualShortcuts.pane),
      /** Goes to what an expert changes, and back to the message */
      changes: shortcut(usualShortcuts.changes),
    })
    .refine((all) => areDifferent(Object.values(all)), "Two shortcuts can't have the same keys")
    .prefault({})
    .meta(shownIn("shortcuts")),
  voice: z
    .strictObject({
      /** Where speech becomes text. When omitted, the microphone asks */
      transcribe: z.enum(speechPlaces).optional(),
      /** Hugging Face, a mirror of it, or a folder with the model. When omitted, what the build names */
      modelSource: z.string().min(1).optional(),
      /** The name of the microphone. When omitted, the usual one, but no phone if there is another */
      microphone: z.string().min(1).optional(),
      /** What the user speaks. When omitted, the language of the app */
      language: z.enum(languages as [Language, ...Language[]]).optional(),
      /** The name of the deployment for speech */
      azureDeployment: z.string().min(1).default("gpt-transcribe"),
    })
    .prefault({})
    .meta(shownIn("voice")),
  /** When omitted, Azure OpenAI comes before GitHub Copilot, and Claude is last */
  defaultModel: z.string().min(1).optional().meta(shownIn("models")),
  /** Counts unless an expert or a request says otherwise */
  defaultEffort: z.enum(efforts).optional().meta(shownIn("models")),
  /** US dollars per million tokens of the Azure OpenAI models, by their id */
  prices: z
    .record(
      z.string(),
      z.strictObject({ input: z.number().min(0), cached: z.number().min(0), output: z.number().min(0) }),
    )
    .default({})
    .meta(shownIn("models")),
  copilot: z
    .strictObject({ host: z.url({ protocol: /^https$/ }).default("https://github.com") })
    .prefault({})
    .meta(shownIn("copilot")),
  azure: z
    .strictObject({
      baseUrl: z.url().optional(),
      models: z
        .array(
          z.strictObject({
            /** The model name. It tells the SDK about context size, image input and so on */
            id: z.string().min(1),
            /** The deployment name, if it differs from the id */
            deployment: z.string().min(1).optional(),
            /** The levels of effort it takes, if they are not the usual ones */
            efforts: z.array(z.enum(efforts)).optional(),
          }),
        )
        .default([]),
      /** The environment variable that holds the API key. The key must not be in this file */
      apiKeyEnv: z.string().min(1).default("AZURE_OPENAI_API_KEY"),
      wireApi: z.enum(["responses", "completions"]).default("responses"),
      apiVersion: z.string().min(1).optional(),
    })
    .prefault({})
    .meta(shownIn("azure")),
  claude: z
    .strictObject({
      /** Whether its models are offered */
      enabled: z.boolean().default(false),
      /** The environment variable with an API key. Without it, the sign-in in a terminal is used */
      apiKeyEnv: z.string().min(1).optional(),
      baseUrl: z.url().optional(),
    })
    .prefault({})
    .meta(shownIn("claude")),
  /** The user's own experts */
  expertsDirectory: z.string().min(1).optional().meta(shownIn("experts")),
  /** How many requests to experts are in progress at once. The others wait in line */
  parallelRequests: z.int().min(1).max(20).default(3).meta(shownIn("experts")),
  sharing: z
    .strictObject({
      /**
       * Holds the experts that several people use: an address, or "owner/name" on github.com. When
       * omitted, the one that the build names. An empty text stands for none
       */
      repository: z.string().optional(),
      /** Whether changes of others come in without asking */
      autoUpdate: z.boolean().default(true),
    })
    .prefault({})
    .meta(shownIn("experts")),
  /** By id. EXPERT.md can be shared, so what is right for this user only is kept here */
  experts: z
    .record(
      z.string(),
      z.strictObject({
        model: z.string().min(1).optional(),
        effort: z.enum(efforts).optional(),
        /** Whether to keep it out of the personal repository */
        onlyHere: z.boolean().optional(),
        /** Where the folders are that its EXPERT.md names. It can read no others */
        folders: z.record(z.string(), z.string().min(1)).optional(),
      }),
    )
    .default({})
    .meta(shownIn("experts")),
  /** What the review agent may use per day for reviews that it begins by itself */
  reviewTokensPerDay: z.int().min(0).default(500_000).meta(shownIn("experts")),
  /** What experts may use per day because of comments on their pull requests, with which they begin by themselves */
  commentTokensPerDay: z.int().min(0).default(2_000_000).meta(shownIn("experts")),
  permissions: z
    .strictObject({
      /** With "auto", a model lets pass what the user has clearly asked for. Otherwise the user is asked */
      mode: z.enum(["auto", "allowlist"]).default("auto"),
      /** The model that decides. When omitted, Claude Haiku or the one of the conversation */
      model: z.string().min(1).optional(),
    })
    .prefault({})
    .meta(shownIn("permissions")),
  /** What commands of experts can read without a question */
  sandbox: z
    .strictObject({
      /** Only programs, or all but the places of keys and sign-ins */
      homeFolder: z.enum(["programs", "all"]).default("programs"),
      /** Folders and files that they can always read */
      open: z.array(place).default([]),
      /** Those that neither they nor experts read, whatever else opens them */
      closed: z.array(place).default([]),
    })
    .prefault({})
    .meta(shownIn("permissions")),
  /** When the user works. The plan for the tasks fills this time */
  workday: z
    .strictObject({
      start: time("09:00"),
      end: time("18:00"),
      breakStart: time("12:00"),
      breakEnd: time("13:00"),
      /** From 0 (Sunday) to 6 */
      days: z.array(z.int().min(0).max(6)).default([1, 2, 3, 4, 5]),
      /** Minutes of every day that stay free for sudden requests */
      buffer: z.int().min(0).max(480).default(90),
    })
    .refine(({ start, end }) => start < end, "The working day ends before it starts")
    .prefault({})
    .meta(shownIn("tasks")),
  /** What tsukibito tells the user at the beginning of a working day. No model is asked */
  brief: z
    .strictObject({
      /** Whether a notification says that it is there */
      notify: z.boolean().default(true),
      time: time("08:30"),
      parts: z.array(z.enum(briefParts)).default([...briefParts]),
    })
    .prefault({})
    .meta(shownIn("tasks")),
  /** What experts may use per day for tasks that they begin by themselves */
  taskTokensPerDay: z.int().min(0).default(300_000).meta(shownIn("tasks")),
  /** How diagrams look for which the user has chosen nothing else, in their own work and to show them to others */
  diagramsForWork: lookOfDiagrams("work"),
  diagramsToShow: lookOfDiagrams("show"),
  /** Told to whoever writes a diagram, so it is kept short */
  diagramWishes: z.string().max(300).default("").meta(shownIn("diagrams")),
  /** By name, in the same form as "servers" in the mcp.json of VS Code */
  mcpServers: z
    .record(z.string().regex(/^[\w-]+$/), mcpServerSchema)
    .default({})
    .meta(shownIn("tools")),
  /** Where the user puts results for others, such as a shared folder */
  handOverFolder: z.string().min(1).optional().meta(shownIn("app")),
  /** Files of Office whose look the user's results get when others receive them */
  templates: z
    .strictObject({ powerpoint: template("pptx", "potx").optional(), word: template("docx", "dotx").optional() })
    .prefault({})
    .meta(shownIn("app")),
  /** When omitted, the one on the PATH */
  gitPath: z.string().min(1).optional().meta(shownIn("app")),
  port: z.int().min(1).max(65535).default(4321).meta(shownIn("app")),
  /** Only for the desktop app */
  startAtLogin: z.boolean().default(true).meta(shownIn("app")),
  /** Only for the desktop app. Whether the computer stays awake while there is work */
  keepAwake: z.boolean().default(true).meta(shownIn("app")),
});

export type Config = z.infer<typeof configSchema>;
/** What the file says. What it leaves out has its default. */
export type ConfigFile = z.input<typeof configSchema>;

type Keys<Values, Prefix extends string = ""> = {
  [Name in keyof Values & string]: NonNullable<Values[Name]> extends infer Value
    ? Value extends string | number | boolean | readonly unknown[]
      ? `${Prefix}${Name}`
      : string extends keyof Value
        ? `${Prefix}${Name}`
        : Keys<Value, `${Prefix}${Name}.`>
    : never;
}[keyof Values & string];

/** The place of a setting in the file, such as "azure.baseUrl" */
export type SettingKey = Exclude<Keys<Config>, "$schema">;
