import { once } from "node:events";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { onTestFinished } from "vitest";

export type Site = {
  /** As the app names it, such as "localhost:5000" */
  site: string;
  address: string;
  /** What was changed there, oldest first */
  done: string[];
  /** What the browsers call themselves that have opened it */
  visitors: Set<string>;
  /** Has pages wait for an answer until `until` is over. */
  hold: (until: Promise<unknown>) => void;
  stop: () => void;
};

/** Starts a site with notes that anybody reads and writes, and with limits for those who have signed in. */
export async function startSite(host: "localhost" | "127.0.0.1" = "localhost"): Promise<Site> {
  const done: string[] = [];
  const visitors = new Set<string>();
  let held: Promise<unknown> | undefined;
  const server = createServer(async (request, response) => {
    const { pathname, searchParams } = new URL(request.url!, "http://localhost");
    visitors.add(request.headers["user-agent"]!);
    response.setHeader("content-type", "text/html");
    await held;
    if (request.method === "POST" && pathname === "/private") {
      return response.writeHead(303, { "set-cookie": "person=kim", location: "/private" }).end();
    }
    if (request.method === "POST") {
      done.push(`${pathname} ${await textOf(request)}`);
      return response.end();
    }
    if (pathname === "/") return response.end(NOTES);
    if (pathname === "/days") return response.end(page("Day counts", "<p>Swaps in yen use Act/365.</p>"));
    if (pathname === "/around") return response.end(page("Around", `<iframe src="${searchParams.get("of")}" height="400"></iframe>`));
    if (pathname === "/quick") return response.end(QUICK);
    if (pathname !== "/private") return response.writeHead(404).end();
    response.end(request.headers.cookie?.includes("person=kim") ? page("Limits", "<p>Tokyo has 30.</p>") : SIGN_IN);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const stop = () => {
    server.close();
    server.closeAllConnections();
  };
  onTestFinished(stop);
  const site = `${host}:${(server.address() as AddressInfo).port}`;
  const hold = (until: Promise<unknown>) => void (held = until);
  return { site, address: `http://${site}`, done, visitors, hold, stop };
}

async function textOf(request: IncomingMessage): Promise<string> {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part);
  return Buffer.concat(parts).toString();
}

const page = (title: string, body: string) =>
  `<!doctype html><html lang="en"><title>${title}</title><h1>${title}</h1>${body}</html>`;

const SIGN_IN = page("Sign in", `<form method="post"><label>Password <input type="password" name="password"></label></form>`);

/** Has gone on by the time that anybody could look what the user has typed there. */
const QUICK = page("Quick", `<input type="password" style="position: fixed; inset: 0" onkeydown="this.remove()">`);

/** `elsewhere` in its address is where one of its links leads to. */
const NOTES = page(
  "Notes",
  `<p><a href="/days">Day counts</a> <a href="/days" target="_blank">Beside this</a> <a id="elsewhere">Elsewhere</a></p>
  <label>Note <input id="note"></label>
  <button id="save">Save</button>
  <button id="delete">Delete all</button>
  <p id="said" role="status"></p>
  <script>
    const at = (id) => document.getElementById(id);
    const post = async (path, body) => {
      await fetch(path, { method: "POST", body });
      at("said").textContent = "Done: " + path;
    };
    at("elsewhere").href = new URLSearchParams(location.search).get("elsewhere") ?? "/days";
    at("save").onclick = () => post("/save", at("note").value);
    at("delete").onclick = () => confirm("Delete all notes?") && post("/delete", "all");
  </script>`,
);
