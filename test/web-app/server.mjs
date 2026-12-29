// A small web app that the tests try. It says what it can reach, and changes what it can.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const { PORT, HOST = "127.0.0.1" } = process.env;
const [, , port = PORT, host = HOST] = process.argv;

const attempt = (work) => {
  try {
    return work() ?? "done";
  } catch ({ code }) {
    return code;
  }
};

const answers = {
  "/slow": () => new Promise((done) => setTimeout(done, 300, "Loaded late")),
  "/reaches": ({ searchParams }) =>
    fetch(searchParams.get("address")).then(() => "reached", ({ cause }) => cause?.code ?? "failed"),
  "/sees": ({ searchParams }) => attempt(() => readFileSync(searchParams.get("file"), "utf8")),
  "/writes": ({ searchParams }) => attempt(() => writeFileSync(searchParams.get("file"), "written")),
  "/lists": ({ searchParams }) => attempt(() => JSON.stringify(readdirSync(searchParams.get("folder")))),
  "/starts": ({ searchParams }) => String(spawnSync(searchParams.get("program"), searchParams.getAll("with")).status),
  "/ends": () => {
    console.log("Good bye");
    process.exit(3);
  },
  "/variables": () => JSON.stringify(process.env),
};

const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  const answer = answers[url.pathname];
  if (answer) return response.end(await answer(url));
  if (!["/", "/orders"].includes(url.pathname)) return response.writeHead(404).end();
  response.setHeader("content-type", "text/html").end(readFileSync("index.html"));
});
server.listen(Number(port), host, () => console.log(`\u001b[32mReady\u001b[0m on ${server.address().port}`));
