import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { approvalDecisions, type BrowserWish, type ChatEvent } from "../shared/chat.ts";
import { MAX_CONDITION } from "../shared/conditions.ts";
import { templatePrograms } from "../shared/config.ts";
import { isDay } from "../shared/days.ts";
import { isDiagram, type Correction } from "../shared/diagram.ts";
import { efforts } from "../shared/effort.ts";
import { proposalAnswers } from "../shared/improvements.ts";
import { languages } from "../shared/locales/index.ts";
import { allowedKinds, askedKinds } from "../shared/permissions.ts";
import { toFigure, type DiagramData, type FigureData } from "../shared/figures.ts";
import { LONGEST_NAME, MOST_NAMES } from "../shared/namedFiles.ts";
import {
  ATTACHED,
  nameOf,
  projectStates,
  type OriginState,
  type ProjectRoom,
  type ProjectShare,
  type SentFile,
  type ShownFile,
} from "../shared/projects.ts";
import type { Problem } from "../shared/problems.ts";
import { decisions } from "../shared/reviews.ts";
import type { Personal, Sharing } from "../shared/sharing.ts";
import type { Spoken } from "../shared/speech.ts";
import type { TaskView } from "../shared/tasks.ts";
import type { UsageReport } from "../shared/usage.ts";
import { LONGEST_ANSWER } from "../shared/yesNo.ts";
import { AppActions, byTalk, forReading } from "./appActions.ts";
import { appEditSchema } from "./appDesk.ts";
import { binaryType, isImage, isPdf, PDF, toUpload } from "./attachments.ts";
import type { Browsers } from "./browsers.ts";
import { calendarSchema } from "./calendars.ts";
import type { Chat } from "./chat.ts";
import { readConfigText } from "./configFile.ts";
import { undoCorrection } from "./corrections.ts";
import { chosenLookSchema, lookSchema } from "./diagrams.ts";
import { toProblem, UserError } from "./errors.ts";
import { sharedFolders } from "./experts.ts";
import { decodeText, resolvePath } from "./files.ts";
import { pickHints, putRight, termSchema, wordsIn } from "./glossary.ts";
import { handOver, readTemplate } from "./handOver.ts";
import type { Host } from "./host.ts";
import { readBody } from "./jsonBody.ts";
import { notesIn } from "./lineNotes.ts";
import { findNamed, openNamed, show } from "./namedFiles.ts";
import { MAX_TITLE } from "./naming.ts";
import { listNotes, readNote } from "./notes.ts";
import { readDrawn, readFigure } from "./figures.ts";
import { readAgain, rowsOf } from "./origins.ts";
import { MAX_COPY_BYTES, refuseSecret } from "./outside.ts";
import { isPage, PAGE_HEADERS, toCopy, toPage } from "./pages.ts";
import { projectChangeSchema, projectSchema } from "./projects.ts";
import { standardSchema } from "./standards.ts";
import { fileChangeSchema, settingChangeSchema, viewSettings } from "./settings.ts";
import {
  dayOffSchema,
  editSchema,
  helperSchema,
  taskChangeSchema,
  taskModeSchema,
  taskSchema,
} from "./tasks.ts";
import { tableToSpreadsheet } from "./spreadsheets.ts";
import { triggerSchema } from "./triggers.ts";
import { withCost } from "./usageLog.ts";

const HEARTBEAT_MS = 15_000;
const MAX_BODY_BYTES = 40 * 1024 * 1024;
/** Of a file in a project. Nobody reads more on the screen */
const MAX_SHOWN_CHARACTERS = 200_000;
/** Where the user puts copies of files into a project */
const COPIES = /^\/api\/projects\/[^/]+\/files$/;
const MONTH = /^\d{4}-\d{2}$/;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

const namesSchema = z.strictObject({ names: z.array(z.string().max(LONGEST_NAME)).max(MOST_NAMES) });
const chatSchema = z.strictObject({
  model: z.string().min(1),
  /** Id of the expert to talk to directly */
  expert: z.string().min(1).optional(),
  /** Id of the project that the conversation is about */
  project: z.string().min(1).optional(),
  /** Whether the ongoing conversation with tsukibito goes on there. It has neither an expert nor a project */
  ongoing: z.literal(true).optional(),
});
/** `version` is the one that the user has seen. */
const choiceSchema = z.strictObject({ version: z.string(), paths: z.array(z.string()) });
const savedTriggerSchema = triggerSchema.extend({
  enabled: z.boolean(),
  /** Id of the project that it belongs to. tsukibito can't choose it */
  project: z.string().min(1).optional(),
});
const versionSchema = z.strictObject({ file: z.string().min(1), version: z.int().positive() });
const pinSchema = z.strictObject({ file: z.string().min(1), pinned: z.boolean() });
/** `updatedAt` is from what the user has changed. */
const savingSchema = z.strictObject({
  file: z.string().regex(/^files\/[^/\\]+\.xlsx$/i),
  updatedAt: z.iso.datetime(),
  goesOn: z.stringbool().default(false),
});
const readingSchema = z.strictObject({
  file: z.string().min(1),
  origins: z.array(z.strictObject({ sheet: z.string().optional(), path: z.string().trim().min(1) })).min(1),
});
const hash = z.string().regex(/^[0-9a-f]{40,64}$/).nullable();
/** Which texts of a changed file to read */
const hashesSchema = z.strictObject({ before: hash, after: hash });
const answerSchema = z.strictObject({
  decision: z.enum(approvalDecisions),
  /** What the user says with a refusal, for whoever has asked */
  said: z.string().trim().min(1).max(LONGEST_ANSWER).optional(),
});
/** What the user has written about a question for permission */
const wordsSchema = z.strictObject({ text: z.string().trim().min(1).max(LONGEST_ANSWER), offersAll: z.boolean() });
const wishSchema = z.strictObject({
  answer: z.enum(proposalAnswers),
  title: z.string().trim().min(1),
  text: z.string().trim().min(1),
});
const targetSchema = z.strictObject({
  kind: z.enum(allowedKinds),
  target: z.string().min(1),
  repository: z.string().min(1).optional(),
});
const askedSchema = z.strictObject({ kind: z.enum(askedKinds), target: z.string().min(1) });
const saidSchema = z.strictObject({
  text: z.string().trim(),
  quote: z.strictObject({ text: z.string().min(1), from: z.string().min(1).optional() }).optional(),
  parts: z
    .array(
      z.union([
        z.strictObject({ file: z.string().min(1), text: z.string().min(1).optional() }),
        z.strictObject({ page: z.string().min(1), at: z.string().min(1), text: z.string() }),
        z.strictObject({ open: z.string().min(1), title: z.string(), text: z.string().min(1).optional() }),
        z.strictObject({
          change: z.string().min(1),
          lines: z.string().regex(/^\d+(-\d+)?$/),
          gone: z.literal(true).optional(),
          text: z.string().min(1),
          note: z.string().trim().min(1).optional(),
        }),
      ]),
    )
    .optional(),
  files: z.array(z.strictObject({ name: z.string().min(1), data: z.base64() })).default([]),
});
/** What the agent answers with */
const modelSchema = z.strictObject({
  model: z.string().min(1),
  effort: z.enum(efforts).nullable().default(null),
});
const messageSchema = saidSchema.extend(modelSchema.shape).refine(hasContent);
/** What the user has said about diagrams. `model` is that of the conversation, and `chat` its id if there is one yet */
const wishForDiagramsSchema = z.strictObject({
  text: z.string().trim().min(1),
  parts: z.array(z.strictObject({ file: z.string().min(1), text: z.string().min(1).optional() })).min(1),
  model: z.string().min(1),
  chat: z.string().min(1).optional(),
});
const undoSchema = z.strictObject({
  files: z.array(versionSchema),
  looks: z.array(z.strictObject({ file: z.string().min(1), before: chosenLookSchema.nullable(), after: chosenLookSchema })),
});
/** The conversation of tsukibito in which the user has dealt with a request */
const fromSchema = z.strictObject({ from: z.string().min(1) });
/** What the user says to an expert there */
const replySchema = saidSchema.extend(fromSchema.shape).refine(hasContent);
const inquiryAnswerSchema = z.strictObject({
  id: z.string().min(1),
  answers: z.array(z.string().trim().min(1)).min(1),
  way: z.enum(["allow", "drop"]).optional(),
  from: z.string().min(1).optional(),
});
/** `text` is what whoever works on it hears. */
const seenSchema = z.strictObject({
  holds: z.boolean(),
  said: z.string().trim().max(MAX_CONDITION),
  text: z.string().trim().min(1),
});

/** `from` is the conversation of tsukibito in which the user allows it, if it isn't the one of the steps. */
const goAheadSchema = z.strictObject({
  ids: z.array(z.string().min(1)).min(1),
  text: z.string().trim().min(1),
  from: z.string().min(1).optional(),
});

const tab = z.string().min(1);
const browserWishSchema = z.discriminatedUnion("do", [
  z.strictObject({ do: z.literal("give") }),
  z.strictObject({ do: z.enum(["take", "show", "close", "back", "forward", "reload", "start", "stop"]), tab }),
  z.strictObject({ do: z.literal("open"), tab: tab.nullable(), address: z.string() }),
  z.strictObject({ do: z.literal("width"), tab, width: z.number().int().nullable() }),
]) satisfies z.ZodType<BrowserWish>;

/** `updatedAt` is that of the file that the user has corrected. */
const correctionSchema = z.strictObject({
  file: z.string().regex(/^(memory|files)\/[^/\\]+$/),
  text: z.string().regex(/\S/),
  updatedAt: z.string(),
});

/** What to copy into a project: a file on this computer, or one that was attached to a conversation */
const copySchema = z.union([
  z.strictObject({ path: z.string().trim().min(1) }),
  z.strictObject({ chat: z.string().min(1), name: z.string().min(1) }),
]);

/** What has to hold before a request counts as done, in the words of the user */
const conditionSchema = z.strictObject({ what: z.string().trim().min(1).max(MAX_CONDITION) });

const mergeSchema = z.strictObject({
  url: z.string(),
  sha: z.string(),
  decision: z.enum(["merge", "undo", "leave"]),
});

/** A comment that the user writes on a line of a pull request */
const remarkSchema = z.strictObject({
  path: z.string().min(1),
  side: z.enum(["old", "new"]),
  line: z.int().positive(),
  text: z.string().trim().min(1),
});

export function createApp(host: Host, webRoot: string): Hono {
  const app = new Hono();

  const openChat = async (id: string): Promise<Chat> => {
    const chat = await (await host.agent).open(id);
    if (!chat) throw new UserError("chat-not-found", undefined, 404);
    return chat;
  };

  /** Only the desktop app has browsers. */
  const browsersOf = async (): Promise<Browsers> => {
    const { browsers } = await host.agent;
    if (!browsers) throw new UserError("browser-missing", undefined, 409);
    return browsers;
  };

  // Outside of the next one, because a page has limits of its own.
  app.use("/api/projects/:id/page", async (c, next) => {
    await next();
    for (const [name, value] of Object.entries(PAGE_HEADERS)) c.header(name, value);
  });

  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        // The URL of an external image in a reply could leak the conversation.
        imgSrc: ["'self'", "data:", "blob:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        frameAncestors: ["'none'"],
      },
    }),
  );

  // Keeps other websites from using this server through the browser.
  app.use(async (c, next) => {
    const url = new URL(c.req.url);
    const origin = c.req.header("origin");
    if (!LOCAL_HOSTS.has(url.hostname) || (origin && origin !== url.origin)) {
      throw new UserError("wrong-address", undefined, 403);
    }
    return next();
  });

  const limit = (maxSize: number, code: Problem["code"]) =>
    bodyLimit({
      maxSize,
      onError: (c) => {
        throw new UserError(code, c.req.query("name"), 413);
      },
    });
  const usualLimit = limit(MAX_BODY_BYTES, "attachments-too-large");
  const copyLimit = limit(MAX_COPY_BYTES, "copy-too-large");
  app.use((c, next) => (c.req.method === "PUT" && COPIES.test(c.req.path) ? copyLimit : usualLimit)(c, next));

  app.onError((error, c) => {
    if (!(error instanceof UserError)) console.error(error);
    const status = error instanceof UserError ? error.status : 500;
    return c.json({ error: toProblem(error) }, status);
  });

  app.get("/api/settings", (c) => {
    host.refresh();
    return c.json(viewSettings(host));
  });

  app.patch("/api/settings", async (c) => {
    const { path, value } = await readBody(c, settingChangeSchema);
    await host.changeSetting(path, value);
    return c.json(viewSettings(host));
  });

  app.get("/api/settings/file", (c) => c.text(readConfigText(host.home)));

  app.put("/api/settings/file", async (c) => {
    const { text, base } = await readBody(c, fileChangeSchema);
    await host.changeFile(text, base);
    return c.json(viewSettings(host));
  });

  const viewSharing = () =>
    host.sharing.view(({ directory }) => ({ experts: sharedFolders(directory).length }));
  const viewPersonal = () => host.personal.view(({ replaced, unmerged }) => ({ replaced, unmerged }));

  app.get("/api/sharing", forReading("The state of the shared experts"), (c) => c.json<Sharing | null>(viewSharing()));

  app.post("/api/sharing/update", byTalk("update_shared"), async (c) => {
    await host.sharing.update();
    return c.json<Sharing | null>(viewSharing());
  });

  app.get("/api/personal", forReading("The state of the user's own repository"), (c) => c.json<Personal | null>(viewPersonal()));

  app.post("/api/personal/update", byTalk("update_own"), async (c) => {
    await host.personal.update();
    host.refresh();
    return c.json<Personal | null>(viewPersonal());
  });

  app.get("/api/accounts", async (c) => c.json(await host.read((agent) => agent.accounts.view())));

  app.post("/api/accounts/sign-in", async (c) => {
    const { accounts } = await host.agent;
    await accounts.signIn();
    return c.json(await accounts.view());
  });

  app.post("/api/accounts/:id/use", async (c) => {
    await host.useAccount(c.req.param("id"));
    return c.body(null, 204);
  });

  app.delete("/api/accounts/:id", async (c) => {
    await host.signOut(c.req.param("id"));
    return c.body(null, 204);
  });

  app.get("/api/permissions", forReading("What is always allowed"), async (c) => c.json((await host.agent).permissions.always));

  app.get("/api/permissions/unused", forReading("What was allowed and has ended"), async (c) => c.json((await host.agent).permissions.unused));

  app.get("/api/permissions/offers", async (c) => c.json((await host.agent).offers.list()));

  app.get("/api/permissions/judged", forReading("What the automatic mode has checked lately"), async (c) => c.json(await host.read((agent) => agent.judgedSteps())));

  app.get("/api/permissions/asked", forReading("What the app always asks about"), async (c) => c.json((await host.agent).permissions.asked));

  app.post("/api/permissions/asked", async (c) => {
    (await host.agent).permissions.ask(await readBody(c, askedSchema));
    return c.body(null, 204);
  });

  app.delete("/api/permissions/asked", async (c) => {
    (await host.agent).permissions.askNoMore(await readBody(c, askedSchema));
    return c.body(null, 204);
  });

  app.post("/api/permissions", async (c) => {
    const { permissions } = await host.agent;
    for (const target of await readBody(c, z.array(targetSchema))) permissions.allow(target);
    return c.body(null, 204);
  });

  app.delete("/api/permissions", async (c) => {
    (await host.agent).permissions.takeBack(await readBody(c, targetSchema));
    return c.body(null, 204);
  });

  app.get("/api/solutions", forReading("What has helped when the sandbox stopped a command"), async (c) => c.json((await host.agent).solutions.all));

  app.delete("/api/solutions/:id", byTalk("forget_solution"), async (c) => {
    (await host.agent).solutions.forget(c.req.param("id"));
    return c.body(null, 204);
  });

  app.get("/api/known-ways", forReading("How conditions were verified in each repository"), async (c) => c.json((await host.agent).knownWays.all));

  app.delete("/api/known-ways/:id", byTalk("forget_known_way"), async (c) => {
    (await host.agent).knownWays.forget(c.req.param("id"));
    return c.body(null, 204);
  });

  app.get("/api/improvements", async (c) => c.json((await host.agent).improvements));

  /** Answers a proposal to improve the app. */
  app.post("/api/improvements/:id", async (c) => {
    const { answer, ...wish } = await readBody(c, wishSchema);
    await (await host.agent).improve(c.req.param("id"), answer, wish);
    return c.body(null, 204);
  });

  app.get("/api/checkups", async (c) => c.json((await host.agent).checkups));

  /** Answers a proposal to look at the verification of a repository. */
  app.post("/api/checkups/:place", async (c) => {
    const { answer, ...wish } = await readBody(c, wishSchema);
    await (await host.agent).checkUp(c.req.param("place"), answer, wish);
    return c.body(null, 204);
  });

  app.get("/api/secrets", async (c) => c.json(await host.read((agent) => agent.keptSecrets())));

  app.post("/api/secrets/:id", async (c) => {
    const { harmless } = await readBody(c, z.strictObject({ harmless: z.boolean() }));
    const { secrets } = await host.agent;
    if (!secrets.setHarmless(c.req.param("id"), harmless)) throw new UserError("secret-not-found", undefined, 404);
    return c.body(null, 204);
  });

  app.get("/api/speech", forReading("The state of voice input"), (c) => c.json(host.speech.view()));

  app.post("/api/speech/model", byTalk("fetch_speech_model"), (c) => {
    host.speech.fetchModel();
    return c.json(host.speech.view(), 202);
  });

  app.delete("/api/speech/model", byTalk("delete_speech_model"), async (c) => {
    await host.speech.deleteModel();
    return c.json(host.speech.view());
  });

  // The user has begun to speak.
  app.post("/api/speech/begin", (c) => {
    host.speech.prepare();
    return c.body(null, 204);
  });

  app.post("/api/speech", async (c) => {
    const recording = new Uint8Array(await c.req.arrayBuffer());
    const terms = host.glossary.list(await host.read((agent) => agent.termTexts()));
    const { expert, project, language } = c.req.query();
    const shownIn = languages.find((each) => each === language);
    const heard = await host.speech.transcribe(recording, pickHints(terms, { expert, project }), shownIn);
    if (!heard) return c.json(null);
    const { text, fixed } = putRight(heard, terms);
    const written = wordsIn(heard, terms.map(({ write }) => write));
    return c.json({ text, heard, fixed, terms: written } satisfies Spoken);
  });

  app.get("/api/glossary", forReading("The terms for voice input"), async (c) => {
    return c.json(host.glossary.list(await host.read((agent) => agent.termTexts())));
  });

  app.post("/api/glossary", byTalk("add_term", termSchema), async (c) => {
    host.glossary.add(c.var.body);
    return c.body(null, 204);
  });

  app.delete("/api/glossary", byTalk("remove_term", z.strictObject({ write: z.string().min(1) })), async (c) => {
    const { write } = c.var.body;
    host.glossary.remove(write, await host.read((agent) => agent.termTexts()));
    return c.body(null, 204);
  });

  app.get("/api/models", forReading("The models, with their efforts"), async (c) => c.json(await host.read((agent) => agent.models())));

  app.get("/api/experts", forReading("The experts, with what they can use"), async (c) => c.json((await host.agent).experts.list()));

  app.get("/api/experts/:id/notes", forReading("What an expert has written down"), async (c) =>
    c.json(await listNotes((await host.agent).experts, c.req.param("id"))),
  );

  app.get("/api/experts/:id/note", async (c) => {
    const { experts } = await host.agent;
    return c.text(await readNote(experts, c.req.param("id"), c.req.query("file") ?? ""));
  });

  app.get("/api/experts/:id/unshared", forReading("What of an expert the team doesn't have yet, with the version to propose"), async (c) =>
    c.json(await host.compareExpert(c.req.param("id"))),
  );

  app.post("/api/experts/:id/propose", byTalk("propose_expert", choiceSchema), async (c) => {
    const id = c.req.param("id");
    await host.proposeExpert(id, c.var.body);
    return c.json(await host.compareExpert(id));
  });

  app.get("/api/projects", async (c) => c.json((await host.agent).projects.list()));

  app.post("/api/projects", byTalk("create_project", projectSchema), async (c) => {
    const draft = c.var.body;
    return c.json({ id: (await host.agent).projects.add(draft) }, 201);
  });

  app.patch("/api/projects/:id", byTalk("change_project", projectChangeSchema), async (c) => {
    const change = c.var.body;
    (await host.agent).projects.change(c.req.param("id"), change);
    return c.body(null, 204);
  });

  app.put("/api/projects/:id/state", async (c) => {
    const { state } = await readBody(c, z.strictObject({ state: z.enum(projectStates) }));
    await (await host.agent).setProjectState(c.req.param("id"), state);
    return c.body(null, 204);
  });

  app.post("/api/projects/:id/restart", async (c) => {
    await (await host.agent).restart(c.req.param("id"));
    return c.body(null, 204);
  });

  app.delete("/api/projects/:id", async (c) => {
    await (await host.agent).deleteProject(c.req.param("id"));
    return c.body(null, 204);
  });

  app.get("/api/results", async (c) => c.json((await host.agent).projects.results()));

  app.get("/api/projects/:id/files", forReading("The files and notes of a project"), async (c) =>
    c.json((await host.agent).projects.files(c.req.param("id"))),
  );

  app.put("/api/projects/:id/files", async (c) => {
    const { name = "" } = c.req.query();
    refuseSecret(name);
    const content = { bytes: new Uint8Array(await c.req.arrayBuffer()) };
    return c.json((await host.agent).projects.addCopy(c.req.param("id"), { name, content }));
  });

  app.post("/api/projects/:id/files", byTalk("add_file", copySchema), async (c) => {
    const { projects, attachments } = await host.agent;
    const id = c.req.param("id");
    const wanted = c.var.body;
    if ("path" in wanted) return c.json(await host.outside.copy(projects, id, wanted.path));
    const file = attachments.of(wanted.chat).find(({ name }) => name === wanted.name);
    if (!file) throw new UserError("note-not-found", wanted.name, 404);
    refuseSecret(file.name);
    return c.json(projects.addCopy(id, { name: file.name, content: { path: attachments.pathOf(file) } }));
  });

  app.post("/api/projects/:id/take-back", async (c) => {
    (await host.agent).projects.takeBack(c.req.param("id"), await readBody(c, versionSchema));
    return c.body(null, 204);
  });

  app.post("/api/projects/:id/pins", byTalk("pin_file", pinSchema), async (c) => {
    const { file, pinned } = c.var.body;
    (await host.agent).projects.pin(c.req.param("id"), file, pinned);
    return c.body(null, 204);
  });

  app.post("/api/projects/:id/look", byTalk("change_look", lookSchema), async (c) => {
    const { file, ...change } = c.var.body;
    (await host.agent).projects.changeLook(c.req.param("id"), file, change);
    return c.body(null, 204);
  });

  /** Has diagrams changed as the user wants, if that takes no more than what they point at. */
  app.post("/api/projects/:id/corrections", async (c) => {
    const wish = await readBody(c, wishForDiagramsSchema);
    // It stops when the user has gone.
    return c.json((await (await host.agent).correctDiagrams(c.req.param("id"), wish, c.req.raw.signal)) satisfies Correction | null);
  });

  app.post("/api/projects/:id/corrections/undo", async (c) => {
    undoCorrection((await host.agent).projects, c.req.param("id"), await readBody(c, undoSchema));
    return c.body(null, 204);
  });

  app.get("/api/projects/:id/outside", forReading("What is in the folders of a project"), async (c) =>
    c.json(await host.outside.see((await host.agent).projects, c.req.param("id"))),
  );

  app.get("/api/projects/:id/given", async (c) =>
    c.json(await host.outside.open((await host.agent).projects, c.req.param("id"), c.req.query("path") ?? "")),
  );

  /** Finds what was attached to a message in a project. null for what the project keeps itself */
  async function findSent(id: string, file: string) {
    if (!file.startsWith(ATTACHED)) return null;
    const { attachments, projects } = await host.agent;
    const found = attachments.find(projects.chatsOf(id), file);
    if (!found) throw new UserError("note-not-found", nameOf(file), 404);
    return { ...found, bytes: attachments.read(found) };
  }

  app.get("/api/projects/:id/attached", async (c) =>
    c.json((await host.agent).sentTo(c.req.param("id")) satisfies SentFile[]),
  );

  app.get("/api/projects/:id/file", async (c) => {
    const { projects } = await host.agent;
    const file = c.req.query("file") ?? "";
    const sent = await findSent(c.req.param("id"), file);
    // Some PDFs consist of letters only.
    const sentText = sent && !isPdf(sent) ? decodeText(sent.bytes) : null;
    const all = sent ? sentText : projects.read(c.req.param("id"), file, readVersion(c));
    const text = all && all.slice(0, MAX_SHOWN_CHARACTERS);
    return c.json({ text, cut: text !== all } satisfies ShownFile);
  });

  app.put("/api/projects/:id/file", byTalk("correct_file", correctionSchema), async (c) => {
    const { file, text, updatedAt } = c.var.body;
    (await host.agent).projects.correct(c.req.param("id"), file, text, updatedAt);
    return c.body(null, 204);
  });

  app.get("/api/projects/:id/share", async (c) =>
    c.json((await host.agent).shareOf(c.req.param("id")) satisfies ProjectShare),
  );

  app.delete("/api/projects/:id/file", byTalk("delete_file", ["file"]), async (c) => {
    (await host.agent).projects.remove(c.req.param("id"), c.req.query("file") ?? "");
    return c.body(null, 204);
  });

  app.get("/api/projects/:id/versions", forReading("The versions of a file", ["file"]), async (c) => {
    const { projects } = await host.agent;
    return c.json(projects.versions(c.req.param("id"), c.req.query("file") ?? ""));
  });

  app.delete("/api/projects/:id/versions", byTalk("delete_versions"), async (c) => {
    (await host.agent).projects.clean(c.req.param("id"));
    return c.body(null, 204);
  });

  app.get("/api/projects/:id/storage", forReading("How much room a project takes"), async (c) => {
    const { projects, attachments } = await host.agent;
    const id = c.req.param("id");
    return c.json({ files: projects.rooms(id), attached: attachments.sizeOf(projects.chatsOf(id)) } satisfies ProjectRoom);
  });

  app.post("/api/projects/:id/restore", byTalk("restore_version", versionSchema), async (c) => {
    const { file, version } = c.var.body;
    (await host.agent).projects.restore(c.req.param("id"), file, version);
    return c.body(null, 204);
  });

  // A table, the data of a chart or a diagram in a report. `address` is what the report has for it.
  app.get("/api/projects/:id/figure", async (c) => {
    const { from = "", address = "", at } = c.req.query();
    const figure = toFigure(address, from);
    if (!figure) throw new UserError("bad-request");
    const { projects } = await host.agent;
    const id = c.req.param("id");
    if (isDiagram(figure.file)) return c.json(readDrawn(projects, id, figure.file, at) satisfies DiagramData);
    return c.json((await readFigure(projects, id, figure, at)) satisfies FigureData);
  });

  // The spreadsheet as the user has changed it on the screen
  app.put("/api/projects/:id/spreadsheet", async (c) => {
    const { projects } = await host.agent;
    const query = savingSchema.safeParse(c.req.query());
    if (!query.success) throw new UserError("bad-request");
    const { file, updatedAt, goesOn } = query.data;
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const keeping = { kind: "files", name: nameOf(file), content: { bytes }, replace: true } as const;
    const id = c.req.param("id");
    projects.keep(id, { ...keeping, updatedAt, goesOn, origins: projects.sheetOrigins(id, file) });
    return c.json(projects.versions(id, file)[0]!);
  });

  app.get("/api/projects/:id/origins", async (c) => {
    const { projects } = await host.agent;
    const { origins = [] } = projects.versions(c.req.param("id"), c.req.query("file") ?? "")[0]!;
    return c.json((await Promise.all(origins.map((origin) => host.outside.stateOf(origin)))) satisfies OriginState[]);
  });

  app.post("/api/projects/:id/read-again", byTalk("read_again", readingSchema), async (c) => {
    const { file, origins } = c.var.body;
    return c.json({ changed: await readAgain((await host.agent).projects, c.req.param("id"), file, origins) });
  });

  app.get("/api/projects/:id/copy", async (c) => {
    const { projects } = await host.agent;
    const file = c.req.query("file") ?? "";
    const id = c.req.param("id");
    const sent = await findSent(id, file);
    // An image is shown from here. No script can be in one of those that the user can attach.
    const type = sent && isImage(sent) ? sent.mimeType : "application/octet-stream";
    if (sent) return c.body(new Uint8Array(sent.bytes), 200, { "content-type": type });
    const { bytes, updatedAt } = projects.readBytes(id, file, readVersion(c));
    // Who changes the file has to say what it was made from.
    c.header("etag", JSON.stringify(updatedAt));
    // An expert can write any format, and nothing of it must run as a part of the app.
    c.header("content-type", "application/octet-stream");
    c.header("content-disposition", "attachment");
    const page = isPage(file) && projects.read(id, file, readVersion(c));
    return c.body(page ? toCopy(page) : new Uint8Array(bytes));
  });

  // A table for somebody who works with Excel
  app.get("/api/projects/:id/workbook", async (c) => {
    const { projects } = await host.agent;
    const file = c.req.query("file") ?? "";
    const { bytes } = projects.readBytes(c.req.param("id"), file, readVersion(c));
    c.header("content-type", "application/octet-stream");
    return c.body(new Uint8Array(await tableToSpreadsheet(await rowsOf(bytes, nameOf(file)))));
  });

  app.get("/api/hand-over", (c) => c.json({ folder: host.config.handOverFolder ?? null }));

  // What the file gets that the browser makes for others
  app.get("/api/templates/:program", async (c) => {
    const program = templatePrograms.find((program) => program === c.req.param("program"));
    if (!program) throw new UserError("bad-request");
    const path = host.config.templates[program];
    if (!path) return c.body(null, 204);
    c.header("content-type", "application/octet-stream");
    return c.body(await readTemplate(resolvePath(path, host.home)));
  });

  app.put("/api/hand-over", async (c) => {
    const { name = "", replace } = c.req.query();
    const { handOverFolder } = host.config;
    if (!handOverFolder) throw new UserError("bad-request");
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const path = await handOver(resolvePath(handOverFolder, host.home), name, bytes, replace === "true");
    return c.json({ path });
  });

  app.get("/api/projects/:id/page", async (c) => {
    const { projects } = await host.agent;
    const file = c.req.query("file") ?? "";
    const text = projects.read(c.req.param("id"), file, readVersion(c));
    if (!isPage(file) || text === null) throw new UserError("bad-request");
    return c.html(toPage(text));
  });

  app.get("/api/tasks", (c) =>
    c.json({ ...host.tasks.list(), workday: host.config.workday, brief: host.config.brief } satisfies TaskView),
  );

  app.get("/api/tasks/finished", forReading("Tasks that are done"), (c) => c.json(host.tasks.finished()));

  app.post("/api/tasks", async (c) => {
    return c.json({ id: host.tasks.add(await readBody(c, taskSchema)) }, 201);
  });

  app.post("/api/tasks/undo", async (c) => {
    host.tasks.undo(await readBody(c, editSchema));
    return c.body(null, 204);
  });

  app.post("/api/tasks/days-off", async (c) => {
    host.tasks.setDayOff(await readBody(c, dayOffSchema));
    return c.body(null, 204);
  });

  /** Who could do the open tasks that nobody works on, by the id of the task */
  app.get("/api/tasks/helpers", forReading("Who could do the open tasks"), async (c) => {
    const { helpers } = await host.agent;
    const tasks = host.tasks.list().tasks.filter(({ doneAt, help }) => !doneAt && !help);
    const found = helpers.find(tasks);
    return c.json(
      Object.fromEntries(tasks.flatMap(({ id }, at) => (found[at] ? [[id, found[at]]] : []))),
    );
  });

  /** Who could do a task that isn't added yet */
  app.post("/api/tasks/helpers", async (c) => {
    const draft = await readBody(c, taskSchema);
    return c.json((await host.agent).helpers.find([draft])[0]);
  });

  app.put("/api/tasks/modes/:expert", byTalk("set_task_mode", taskModeSchema), async (c) => {
    const { mode } = c.var.body;
    host.tasks.setMode((await host.agent).experts.get(c.req.param("expert")).id, mode);
    return c.body(null, 204);
  });

  app.patch("/api/tasks/:id", async (c) => {
    const id = c.req.param("id");
    const change = await readBody(c, taskChangeSchema);
    if (change.done) await (await host.agent).leaveTask(id);
    host.tasks.change(id, change);
    return c.body(null, 204);
  });

  app.delete("/api/tasks/:id", async (c) => {
    const id = c.req.param("id");
    await (await host.agent).leaveTask(id);
    host.tasks.delete(id);
    return c.body(null, 204);
  });

  /** Has an expert do a task. */
  app.post("/api/tasks/:id/help", byTalk("give_task", helperSchema), async (c) => {
    const { expert, starts } = c.var.body;
    await (await host.agent).doTask(c.req.param("id"), expert, starts);
    return c.body(null, 202);
  });

  app.delete("/api/tasks/:id/help", byTalk("take_task_back"), async (c) => {
    const id = c.req.param("id");
    await (await host.agent).leaveTask(id);
    host.tasks.takeBack(id);
    return c.body(null, 204);
  });

  /** Takes back what tsukibito has changed about the app. */
  app.post("/api/operations/undo", async (c) => {
    await (await host.agent).appDesk.undo(await readBody(c, appEditSchema));
    return c.body(null, 204);
  });

  app.get("/api/calendars", forReading("The calendars, with the meetings"), async (c) => c.json(await host.calendars.view()));

  app.post("/api/calendars", byTalk("add_calendar", calendarSchema), async (c) => {
    await host.calendars.add(c.var.body);
    return c.body(null, 201);
  });

  app.delete("/api/calendars/:id", byTalk("remove_calendar"), (c) => {
    host.calendars.remove(c.req.param("id"));
    return c.body(null, 204);
  });

  app.get("/api/triggers", async (c) => c.json((await host.agent).triggers.list()));

  app.post("/api/triggers", async (c) => {
    const { enabled, ...draft } = await readBody(c, savedTriggerSchema);
    await (await host.agent).triggers.save(draft, enabled);
    return c.body(null, 201);
  });

  app.put("/api/triggers/:id", async (c) => {
    const { enabled, ...draft } = await readBody(c, savedTriggerSchema);
    await (await host.agent).triggers.save(draft, enabled, c.req.param("id"));
    return c.body(null, 204);
  });

  app.delete("/api/triggers/:id", async (c) => {
    (await host.agent).triggers.delete(c.req.param("id"));
    return c.body(null, 204);
  });

  app.post("/api/triggers/:id/run", async (c) => {
    await (await host.agent).triggers.runNow(c.req.param("id"));
    return c.body(null, 202);
  });

  app.post("/api/triggers/pause", async (c) => {
    const { paused } = await readBody(c, z.strictObject({ paused: z.boolean() }));
    await (await host.agent).pauseAutomaticWork(paused);
    return c.body(null, 204);
  });

  app.get("/api/usage", forReading("Tokens and costs of a month, such as 2027-01, by request", ["month"]), async (c) => {
    const { usage } = await host.agent;
    const month = c.req.query("month") ?? "";
    if (!MONTH.test(month)) throw new UserError("bad-request");
    const records = usage.read(month).map((record) => withCost(record, host.config.prices));
    return c.json({ months: usage.months(), records } satisfies UsageReport);
  });

  /** The week that a day is in */
  app.get("/api/week", async (c) => {
    const { day = "" } = c.req.query();
    if (!isDay(day)) throw new UserError("bad-request");
    return c.json(await host.read((agent) => agent.week(day)));
  });

  app.get("/api/chats", async (c) =>
    c.json(await host.read((agent) => agent.chats(c.req.query("q")))),
  );

  app.post("/api/chats", async (c) => {
    const { model, ...belonging } = await readBody(c, chatSchema);
    const chat = await (await host.agent).create(model, belonging);
    return c.json({ id: chat.id }, 201);
  });

  app.get("/api/chats/:id/said", async (c) =>
    c.json(await host.read((agent) => agent.saidIn(c.req.param("id")))),
  );

  app.delete("/api/chats/:id", async (c) => {
    await (await host.agent).delete(c.req.param("id"));
    return c.body(null, 204);
  });

  app.get("/api/chats/:id/replies/:reply/usage", async (c) =>
    c.json((await host.agent).replyUsage.of(c.req.param("id"), Number(c.req.param("reply")))),
  );

  app.get("/api/chats/:id/part", async (c) =>
    c.json(await (await host.agent).readPart(c.req.param("id"))),
  );

  app.put("/api/chats/:id/project", byTalk("move_request", z.strictObject({ project: z.string().min(1).nullable() })), async (c) => {
    const { project } = c.var.body;
    await (await host.agent).move(c.req.param("id"), project);
    return c.body(null, 204);
  });

  app.get("/api/chats/:id/events", async (c) => {
    const chat = await openChat(c.req.param("id"));
    (await host.agent).opened(chat.id);
    return streamSSE(c, async (stream) => {
      const write = (event: ChatEvent) => void stream.writeSSE({ data: JSON.stringify(event) });
      const unsubscribe = chat.subscribe(write);
      const heartbeat = setInterval(() => void stream.write(": ping\n\n"), HEARTBEAT_MS);
      const left = new Promise<void>((resolve) => stream.onAbort(resolve));
      // When the conversation closes, the browser connects again and gets it from the new agent.
      await Promise.race([left, chat.closed]);
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  app.post("/api/chats/:id/messages", async (c) => {
    const { files, ...message } = await readBody(c, messageSchema);
    const uploads = files.map(toUpload);
    const id = await (await host.agent).send(c.req.param("id"), { ...message, uploads });
    return c.json({ id }, 202);
  });

  app.post("/api/chats/:id/retry", byTalk("retry_request"), async (c) => {
    (await host.agent).retry(c.req.param("id"));
    return c.body(null, 204);
  });

  app.post("/api/chats/:id/replies", async (c) => {
    const { files, ...message } = await readBody(c, replySchema);
    const uploads = files.map(toUpload);
    await (await host.agent).reply(c.req.param("id"), { ...message, uploads });
    return c.body(null, 202);
  });

  app.delete("/api/chats/:id/queue/:messageId", async (c) => {
    const agent = await host.agent;
    if (!agent.takeBack(c.req.param("id"), c.req.param("messageId"))) {
      throw new UserError("message-sent", undefined, 409);
    }
    return c.body(null, 204);
  });

  app.post("/api/chats/:id/feedback", byTalk("pass_comments", z.union([modelSchema, fromSchema])), async (c) => {
    const choice = c.var.body;
    await (await host.agent).passFeedback(c.req.param("id"), choice);
    return c.body(null, 202);
  });

  app.put("/api/chats/:id/on-comments", async (c) => {
    const { on } = await readBody(c, z.strictObject({ on: z.boolean() }));
    (await host.agent).beginOnComments(c.req.param("id"), on);
    return c.body(null, 204);
  });

  app.post("/api/reviews", byTalk("start_review", messageSchema), async (c) => {
    const { files, ...message } = c.var.body;
    const uploads = files.map(toUpload);
    const id = await (await host.agent).startReview({ ...message, uploads });
    return c.json({ id }, 201);
  });

  app.get("/api/review-requests", forReading("Pull requests that wait for a review"), async (c) => {
    return c.json(await (await host.agent).reviewRequests.view());
  });

  app.patch("/api/review-requests", byTalk("set_reviews", z.strictObject({ automatic: z.boolean() })), async (c) => {
    const { automatic } = c.var.body;
    (await host.agent).reviewRequests.setAutomatic(automatic);
    return c.body(null, 204);
  });

  app.get("/api/standards", forReading("The standards for reviews"), async (c) => c.json((await host.agent).viewStandards()));

  app.post("/api/standards", byTalk("add_standard", standardSchema), async (c) => {
    return c.json({ id: (await host.agent).standards.add(c.var.body) }, 201);
  });

  app.put("/api/standards/:id", byTalk("change_standard", standardSchema), async (c) => {
    (await host.agent).standards.change(c.req.param("id"), c.var.body);
    return c.body(null, 204);
  });

  app.delete("/api/standards/:id", byTalk("remove_standard"), async (c) => {
    (await host.agent).standards.remove(c.req.param("id"));
    return c.body(null, 204);
  });

  app.get("/api/reviews/:id", forReading("A review, with its comments"), async (c) => {
    return c.json(await (await host.agent).reviews.view(c.req.param("id")));
  });

  app.patch("/api/reviews/:id", byTalk("change_review", z.strictObject({ summary: z.string() })), async (c) => {
    const { summary } = c.var.body;
    await (await host.agent).reviews.draft(c.req.param("id"), { summary });
    return c.body(null, 204);
  });

  app.post("/api/reviews/:id/comments", byTalk("add_comment", remarkSchema), async (c) => {
    const remark = c.var.body;
    await (await host.agent).reviews.draft(c.req.param("id"), { add: [{ ...remark, start: null }] });
    return c.body(null, 201);
  });

  app.patch("/api/reviews/:id/comments/:commentId", byTalk("change_comment", remarkSchema.pick({ text: true })), async (c) => {
    const { text } = c.var.body;
    (await host.agent).reviews.changeComment(c.req.param("id"), c.req.param("commentId"), text);
    return c.body(null, 204);
  });

  app.delete("/api/reviews/:id/comments/:commentId", byTalk("remove_comment"), async (c) => {
    const remove = [c.req.param("commentId")];
    await (await host.agent).reviews.draft(c.req.param("id"), { remove });
    return c.body(null, 204);
  });

  app.post("/api/reviews/:id/send", async (c) => {
    const { decision } = await readBody(c, z.strictObject({ decision: z.enum(decisions) }));
    await (await host.agent).sendReview(c.req.param("id"), decision);
    return c.body(null, 204);
  });

  app.post("/api/chats/:id/finish", async (c) => {
    (await host.agent).finishRequest(c.req.param("id"));
    return c.body(null, 204);
  });

  app.delete("/api/chats/:id/notes/:reply", async (c) => {
    (await host.agent).notes.undo(c.req.param("id"), Number(c.req.param("reply")));
    return c.body(null, 204);
  });

  app.put("/api/chats/:id/lead", byTalk("change_lead", z.strictObject({ expert: z.string().min(1).nullable() })), async (c) => {
    const { expert } = c.var.body;
    return c.json({ id: await (await host.agent).changeLead(c.req.param("id"), expert) });
  });

  app.put("/api/chats/:id/tidied", async (c) => {
    const { tidied } = await readBody(c, z.strictObject({ tidied: z.boolean() }));
    (await host.agent).tidyRequest(c.req.param("id"), tidied);
    return c.body(null, 204);
  });

  app.put("/api/chats/:id/title", async (c) => {
    const { title } = await readBody(c, z.strictObject({ title: z.string().trim().min(1).max(MAX_TITLE) }));
    (await host.agent).renameRequest(c.req.param("id"), title);
    return c.body(null, 204);
  });

  app.post("/api/chats/:id/conditions", async (c) => {
    const { what } = await readBody(c, conditionSchema);
    (await host.agent).conditions.add(c.req.param("id"), what);
    return c.body(null, 204);
  });

  app.put("/api/chats/:id/conditions/:condition", async (c) => {
    const change = await readBody(c, z.union([conditionSchema, z.strictObject({ how: z.string().trim().max(MAX_CONDITION) })]));
    const { conditions } = await host.agent;
    const [id, condition] = [c.req.param("id"), c.req.param("condition")];
    if ("what" in change) conditions.rewrite(id, condition, change.what);
    else conditions.verifyBy(id, condition, change.how);
    return c.body(null, 204);
  });

  app.delete("/api/chats/:id/conditions/:condition", async (c) => {
    (await host.agent).conditions.drop(c.req.param("id"), c.req.param("condition"));
    return c.body(null, 204);
  });

  app.delete("/api/chats/:id/line-notes/:note", async (c) => {
    (await host.agent).lineNotes.putAway(c.req.param("id"), Number(c.req.param("note")));
    return c.body(null, 204);
  });

  app.post("/api/chats/:id/conditions/:condition/evidence", async (c) => {
    const { id, condition } = c.req.param();
    await (await host.agent).noteLook(id, condition, await readBody(c, seenSchema));
    return c.body(null, 202);
  });

  app.post("/api/chats/:id/title-suggestion", async (c) =>
    // It stops when the user has left the field.
    c.json({ title: await (await host.agent).suggestTitle(c.req.param("id"), c.req.raw.signal) }),
  );

  app.post("/api/chats/:id/approvals/:approvalId", async (c) => {
    const { decision, said } = await readBody(c, answerSchema);
    const chat = await openChat(c.req.param("id"));
    if (!chat.answer(c.req.param("approvalId"), decision, said)) {
      throw new UserError("approval-over", undefined, 409);
    }
    return c.body(null, 202);
  });

  app.post("/api/chats/:id/approvals/:approvalId/words", async (c) => {
    const words = await readBody(c, wordsSchema);
    const { id, approvalId } = c.req.param();
    // It stops when the user has gone.
    return c.json(await (await host.agent).answerInWords(id, approvalId, words, c.req.raw.signal));
  });

  app.post("/api/chats/:id/inquiry", async (c) => {
    const answer = await readBody(c, inquiryAnswerSchema);
    await (await host.agent).decide(c.req.param("id"), answer);
    return c.body(null, 202);
  });

  app.delete("/api/chats/:id/inquiry/:inquiryId", async (c) => {
    (await host.agent).dismiss(c.req.param("id"), c.req.param("inquiryId"));
    return c.body(null, 204);
  });

  app.get("/api/chats/:id/judged-steps", forReading("What the automatic mode has checked in a request"), async (c) =>
    c.json((await host.agent).judged.list(c.req.param("id"))),
  );

  // This only reads. There can be too many names for an address.
  app.post("/api/chats/:id/named-files", async (c) => {
    const { names } = await readBody(c, namesSchema);
    return c.json(await findNamed(await host.agent, host.outside, c.req.param("id"), names));
  });

  app.get("/api/chats/:id/named-file", async (c) => {
    const { id } = c.req.param();
    return c.json(show(await openNamed(await host.agent, host.outside, id, c.req.query("name") ?? "")));
  });

  /** The same as it is */
  app.get("/api/chats/:id/named-file/copy", async (c) => {
    const name = c.req.query("name") ?? "";
    const { bytes } = await openNamed(await host.agent, host.outside, c.req.param("id"), name, MAX_COPY_BYTES);
    if (!bytes) throw new UserError("copy-too-large", name, 413);
    const type = binaryType(bytes);
    // Nothing of it must run as a part of the app. No script can be in an image of this kind.
    return c.body(new Uint8Array(bytes), 200, { "content-type": type && type !== PDF ? type : "application/octet-stream" });
  });

  app.get("/api/chats/:id/changes/:repository", async (c) => {
    const texts = hashesSchema.safeParse({ before: c.req.query("before") ?? null, after: c.req.query("after") ?? null });
    if (!texts.success) throw new UserError("bad-request");
    const { id, repository } = c.req.param();
    const withoutSpaces = c.req.query("withoutSpaces") !== undefined;
    return c.json(await (await host.agent).readTexts(id, repository, texts.data, withoutSpaces));
  });

  app.post("/api/chats/:id/merge", async (c) => {
    const { url, sha, decision } = await readBody(c, mergeSchema);
    (await host.agent).decideMerge(c.req.param("id"), url, sha, decision);
    return c.body(null, 204);
  });

  app.post("/api/chats/:id/offer", async (c) => {
    const { answer } = await readBody(c, z.strictObject({ answer: z.enum(["allowed", "declined"]) }));
    (await host.agent).answerOffer(c.req.param("id"), answer);
    return c.body(null, 204);
  });

  app.post("/api/chats/:id/stopped-steps", async (c) => {
    const answer = await readBody(c, goAheadSchema);
    await (await host.agent).allowStopped(c.req.param("id"), answer);
    return c.body(null, 202);
  });

  app.post("/api/chats/:id/stop", async (c) => {
    await (await host.agent).stopReply(c.req.param("id"));
    return c.body(null, 202);
  });

  app.post("/api/chats/:id/browser", async (c) => {
    const wish = await readBody(c, browserWishSchema);
    const { id } = await openChat(c.req.param("id"));
    await (await browsersOf()).wish(id, wish);
    return c.body(null, 204);
  });

  app.get("/api/pictures/:chat/:picture", async (c) => {
    const found = (await host.agent).pictures.read(c.req.param("chat"), c.req.param("picture"));
    if (!found) return c.notFound();
    return c.body(Buffer.from(found.png, "base64"), 200, { "content-type": "image/png" });
  });

  app.get("/api/evidence/:chat/:evidence", async (c) => {
    const found = (await host.agent).evidence.read(c.req.param("chat"), c.req.param("evidence"));
    return found ? c.json(found) : c.notFound();
  });

  // Answers once the user has pressed something there. They leave it by ending the request.
  app.post("/api/chats/:id/browser/pick", async (c) => {
    const wish = await readBody(c, z.strictObject({ tab }));
    return c.json({ part: await (await browsersOf()).pick(c.req.param("id"), wish.tab, c.req.raw.signal) });
  });

  app.get("/api/chats/:id/browser/log", async (c) =>
    c.json({ log: (await browsersOf()).logOf(c.req.param("id")) }),
  );

  host.actions = new AppActions(app);
  app.use(serveStatic({ root: webRoot }));

  return app;
}

/** Of a file in a project. The newest one if the address names none */
function readVersion(c: Context): number | undefined {
  const version = z.coerce.number().int().positive().optional().safeParse(c.req.query("version"));
  if (!version.success) throw new UserError("bad-request");
  return version.data;
}

function hasContent({ text, files, parts }: z.infer<typeof saidSchema>): boolean {
  return text !== "" || files.length > 0 || notesIn(parts).length > 0;
}
