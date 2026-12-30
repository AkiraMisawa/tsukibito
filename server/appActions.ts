import type { Hono, MiddlewareHandler } from "hono";
import { z } from "zod";
import { en } from "../shared/locales/en.ts";
import type { ActionName, AppAction } from "../shared/operations.ts";
import { shortened } from "../shared/plainText.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { find, hasWords, type Named } from "./finding.ts";
import { readBody } from "./jsonBody.ts";

// Everything that the screens do goes through the routes of the app. A route with one of the marks
// here can also be used by tsukibito when the user says so. It then needs nothing else.

const ORIGIN = "http://localhost";
/** Characters of an answer that the model gets */
const MAX_ANSWER = 20_000;
/** Of a name on a card, because a comment can be long */
const MAX_NAME = 120;

type Mark = {
  action?: ActionName;
  says: string;
  body?: z.ZodType;
  /** What has to follow the question mark in the address */
  needs: string[];
};
const marks = new WeakMap<object, Mark>();

/**
 * Marks a route that changes something. The user sees `action` on a card, with what was said about it,
 * and agrees first. `given` is what it is sent, or what has to follow the question mark in its address.
 */
export function byTalk(action: ActionName, given?: string[]): MiddlewareHandler;
export function byTalk<T extends z.ZodType>(action: ActionName, given: T): MiddlewareHandler<{ Variables: { body: z.output<T> } }>;
export function byTalk(action: ActionName, given: z.ZodType | string[] = []): MiddlewareHandler {
  const [body, needs] = Array.isArray(given) ? [undefined, given] : [given, []];
  const handler: MiddlewareHandler = async (c, next) => {
    if (body) c.set("body", await readBody(c, body));
    return next();
  };
  marks.set(handler, { action, says: en.operations.actions[action], body, needs });
  return handler;
}

/** Marks a route that only shows something. `says` tells the model what. */
export function forReading(says: string, needs: string[] = []): MiddlewareHandler {
  const handler: MiddlewareHandler = (_, next) => next();
  marks.set(handler, { says, needs });
  return handler;
}

type Route = Mark & { method: string; path: string; pattern: RegExp };

/** One use of a route */
export type Wanted = Omit<AppAction, "action"> & {
  /** Not set if it only shows something */
  action?: ActionName;
  /** Returns what the app answers. Throws the reason if it refuses. */
  run: () => Promise<string>;
};

/** Where it is wanted: the project of the conversation, which reaches no others, and its model */
type Place = { project: string | undefined; model: string };

export class AppActions {
  readonly #app: Hono;
  readonly #routes: Route[];

  constructor(app: Hono) {
    this.#app = app;
    this.#routes = app.routes.flatMap(({ method, path, handler }) => {
      const mark = marks.get(handler);
      return mark ? [{ ...mark, method, path, pattern: patternOf(path) }] : [];
    });
  }

  /** All that there is, for the model, or what has these words if there is any of that */
  describe(words = ""): string {
    const fitting = this.#lines(words);
    const how = "What else the app can do. Give one to `more` in `to`, with an id or words from the name in place of :id, and its JSON in `value`. Write only what the user has said, in their language";
    if (fitting.length > 0) return [how, ...fitting].join("\n");
    const missing = `Nothing here has "${words}" in it. What isn't below either is up to the user: link the page of the app`;
    return [missing, how, ...this.#lines()].join("\n");
  }

  #lines(words = ""): string[] {
    const lines = this.#routes.map(({ method, path, says, body, needs }) => {
      const address = needs.length > 0 ? `${path}?${needs.map((name) => `${name}=`).join("&")}` : path;
      return `${method} ${address}${body ? ` ${shapeOf(z.toJSONSchema(body, { io: "input", unrepresentable: "any" }) as Shape)}` : ""} | ${says}`;
    });
    return lines.filter((line) => hasWords(line, words));
  }

  /** Reads what the model writes, such as "PUT /api/standards/team". Throws what is wrong with it. */
  async read(given: string, value: string, place: Place): Promise<Wanted> {
    const [, method = "", address = ""] = /^\s*(\w+)\s+(\S.*)$/.exec(given) ?? [];
    const url = URL.parse(address.replaceAll("#", "%23"), ORIGIN);
    const route = url?.origin === ORIGIN && this.#routes.find((route) => route.method === method.toUpperCase() && route.pattern.test(url.pathname));
    if (!url || !route) {
      const near = this.#lines(given);
      const hint = near.length > 0 ? ["Do you mean one of these?", ...near] : [];
      throw new Error([`Nothing was changed. "${given}" isn't among what list_more has`, ...hint].join("\n"));
    }
    const missing = route.needs.filter((name) => !url.searchParams.get(name));
    if (missing.length > 0) throw new Error(`Nothing was changed. The address needs ?${missing.join("=&")}=`);

    const about: string[] = [];
    let path = route.path;
    for (const [part, name] of Object.entries(route.pattern.exec(url.pathname)!.groups ?? {})) {
      const list = LISTS[part] ?? path.slice(0, path.indexOf(`/:${part}`));
      const { id, name: title } = await this.#find(list, decodeURIComponent(name), place);
      path = path.replace(`:${part}`, encodeURIComponent(id));
      about.push(title);
    }
    const body = route.body && readJson(value);
    const shown = { ...Object.fromEntries(url.searchParams), ...body };
    for (const [part, name] of Object.entries(shown)) {
      const list = LISTS[part];
      if (!list || typeof name !== "string") continue;
      const { id, name: title } = await this.#find(list, name, place);
      if (body && part in body) body[part] = id;
      shown[part] = title;
    }
    const sent = route.body && check(body!, route.body, place.model);
    const run = () => this.#send(route.method, `${path}${url.search}`, sent);
    return { action: route.action, about, given: shown, run };
  }

  /** What the model names by its id or by words, as the app lists it. What the app doesn't list has only an id. */
  async #find(list: string, given: string, { project }: Place): Promise<Named> {
    const from = list === "/api/reviews" ? "/api/chats" : list;
    // Comments are listed with their review.
    const all = (await this.#list(from)) ?? (await this.#list(from.replace(/\/[^/]+$/, "")));
    if (!all) return { id: given, name: given };
    const own = all.filter((one) => {
      if (project === undefined) return true;
      return from === "/api/projects" ? one.id === project : from !== "/api/chats" || one.project === project;
    });
    return find(own, given, from.split("/").at(-1)!.replace("chats", "requests").replace(/s$/, ""));
  }

  /** The things that the app answers with. null if it has no such address */
  async #list(address: string): Promise<Listed[] | null> {
    const response = await this.#app.request(ORIGIN + address);
    if (!response.ok) return null;
    const answer = (await response.json()) as object;
    const lists = Array.isArray(answer) ? answer : Object.values(answer).filter(Array.isArray).flat();
    return (lists as Partial<Record<"id" | "name" | "title" | "text" | "command" | "project", string>>[]).flatMap(
      ({ id, name, title, text, command, project }) =>
        id === undefined ? [] : [{ id, name: shortened(name ?? title ?? text ?? command ?? id, MAX_NAME), project }],
    );
  }

  async #send(method: string, address: string, body: unknown): Promise<string> {
    const headers = { "content-type": "application/json" };
    const response = await this.#app.request(ORIGIN + address, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const answer = await response.text();
    if (!response.ok) throw new Error(explain(en, (JSON.parse(answer) as { error: Problem }).error));
    if (answer.length <= MAX_ANSWER) return answer;
    return `${answer.slice(0, MAX_ANSWER).toWellFormed()}\n[${answer.length - MAX_ANSWER} more characters]`;
  }
}

/** Whether what the model writes only shows something */
export const isReading = (given: string) => /^\s*get\s/i.test(given);

/** ":id" stands for one part of a path. */
const patternOf = (path: string) => new RegExp(`^${path.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`);

/** Where the app lists what a part of an address or of what is sent names, if the address before it doesn't say so */
const LISTS: Record<string, string> = {
  project: "/api/projects",
  expert: "/api/experts",
  chat: "/api/chats",
  from: "/api/chats",
};

type Listed = Named & { project?: string };

function readJson(value: string): Record<string, unknown> {
  try {
    return z.record(z.string(), z.unknown()).parse(JSON.parse(value || "{}"));
  } catch {
    throw new Error("Nothing was changed. `value` has to be a JSON object");
  }
}

/** The user hardly ever says which model, and a message can't do without. Then it is the one of the conversation. */
function check(given: Record<string, unknown>, schema: z.ZodType, model: string): Record<string, unknown> {
  const fitting = [given, { model, ...given }].find((attempt) => schema.safeParse(attempt).success);
  if (fitting) return fitting;
  throw new Error(`Nothing was changed. ${z.prettifyError(schema.safeParse(given).error!)}`);
}

type Shape = {
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  anyOf?: Shape[];
  oneOf?: Shape[];
  items?: Shape;
  properties?: Record<string, Shape>;
  required?: string[];
};

/** A JSON schema in a short form that every model reads, such as {title: string, days?: (number)[]} */
function shapeOf({ type, enum: values, const: only, anyOf, oneOf, items, properties, required = [] }: Shape): string {
  const choices = anyOf ?? oneOf;
  if (choices) return choices.map(shapeOf).join(" | ");
  if (values) return values.map((value) => JSON.stringify(value)).join(" | ");
  if (only !== undefined) return JSON.stringify(only);
  if (properties) {
    const fields = Object.entries(properties).map(([name, field]) => `${name}${required.includes(name) ? "" : "?"}: ${shapeOf(field)}`);
    return `{${fields.join(", ")}}`;
  }
  if (type === "array") return `(${shapeOf(items ?? {})})[]`;
  return Array.isArray(type) ? type.join(" | ") : (type ?? "any");
}
