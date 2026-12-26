import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { buildScene } from "@ex-grid/chart";
import { afterEach, expect, test } from "vitest";
import { describeGraph, toCsv } from "../server/graphs.ts";
import type { ChatState, Decision } from "../shared/chat.ts";
import { defineGraph } from "../shared/graph.ts";
import {
  azure,
  createChat,
  FIRST,
  host,
  post,
  restartWith,
  start,
  watchUntil,
} from "./harness.ts";

const RATES = [
  { date: "2026-01-06", base: "GBP", quote: "JPY", rate: 212.5 },
  { date: "2026-01-05", base: "GBP", quote: "JPY", rate: 211.25 },
  { date: "2026-01-07", base: "GBP", quote: "JPY", rate: 210 },
];

let site: ReturnType<typeof createServer> | undefined;
afterEach(() => void site?.close());

/** Serves `RATES` at /rates, a page at /page and a redirect to another host at /moved. */
async function startSite() {
  const paths: string[] = [];
  site = createServer((req, res) => {
    paths.push(req.url!);
    const { port } = site!.address() as AddressInfo;
    if (req.url === "/moved") res.writeHead(302, { location: `http://localhost:${port}/rates` }).end();
    else res.end(req.url === "/page" ? "<html></html>" : JSON.stringify(RATES));
  });
  await new Promise<void>((resolve) => site!.listen(0, resolve));
  return { url: `http://127.0.0.1:${(site.address() as AddressInfo).port}`, paths };
}

/** Lets the model call draw_graph with each of `calls`, and answers what the user is asked. */
async function draw(calls: object[], decisions: Decision[] = []) {
  await restartWith({ words: ["Done"], calls: calls.map((args) => ({ name: "draw_graph", args })) });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "Please", model: FIRST });
  const asked: string[] = [];
  for (const decision of decisions) {
    const isNew = (s: ChatState) => s.approvals.some(({ id }) => !asked.includes(id));
    const { approvals } = await watchUntil(id, isNew);
    const { id: approval } = approvals[0]!;
    asked.push(approval);
    await post(`/api/chats/${id}/approvals/${approval}`, { decision });
  }
  const { messages } = await watchUntil(id, (s) => !s.running && s.messages.at(-1)?.text === "Done");
  return { id, graphs: messages.filter(({ role }) => role === "graph") };
}

test("draws data from an address without sending the numbers to the model", { tags: ["CHART-1"] }, async () => {
  const { url, paths } = await startSite();
  const { id, graphs } = await draw([{ title: "GBP/JPY", url: `${url}/rates` }], ["once"]);

  const csv = toCsv(JSON.stringify(RATES));
  expect(graphs).toMatchObject([{ text: "GBP/JPY", graph: { url: `${url}/rates`, csv } }]);
  expect(paths).toEqual(["/rates"]);
  const sent = JSON.stringify(azure.requests.at(-1)!.body.input);
  expect(sent).toContain("lowest 210 (2026-01-07), highest 212.5 (2026-01-06)");
  expect(sent).not.toContain("2026-01-06,GBP");

  await host.stop();
  await start();
  const restored = await watchUntil(id, () => true);
  expect(restored.messages.filter(({ role }) => role === "graph")).toEqual(graphs);
});

test("asks again when an address leads to another site, and stops if the user declines", { tags: ["SAFE-10"] }, async () => {
  const { url, paths } = await startSite();
  const { graphs } = await draw([{ title: "GBP/JPY", url: `${url}/moved` }], ["session", "deny"]);

  expect(graphs).toEqual([]);
  expect(paths).toEqual(["/moved"]);
});

test("tells the model what is wrong and lets it try again without asking the user twice", { tags: ["CHART-3"] }, async () => {
  const { url, paths } = await startSite();
  const { graphs } = await draw(
    [
      { title: "GBP/JPY", url: `${url}/rates`, y: ["price"] },
      { title: "GBP/JPY", url: `${url}/rates`, y: ["rate"] },
    ],
    ["once"],
  );

  expect(graphs).toHaveLength(1);
  expect(paths).toEqual(["/rates"]);
  expect(JSON.stringify(azure.requests[1]!.body.input)).toContain(
    "Columns: date (date), base (text), quote (text), rate (decimal)",
  );
});

test("reads the usual forms of tables in JSON", { tags: ["CHART-2"] }, () => {
  const csv = "key,JPY\n2026-01-05,211.25\n2026-01-06,212.5";
  const rates = { "2026-01-05": { JPY: 211.25 }, "2026-01-06": { JPY: 212.5 } };
  expect(toCsv(JSON.stringify({ base: "GBP", rates }))).toBe(csv);

  const columns = { hourly: { time: ["a", "b"], value: [1, null] }, units: { time: "h", value: "C" } };
  expect(toCsv(JSON.stringify(columns))).toBe("time,value\na,1\nb,");

  const nested = { data: { items: [{ name: 'A "B", C', value: 1, tags: ["x"] }] } };
  expect(toCsv(JSON.stringify(nested))).toBe('name,value\n"A ""B"", C",1');

  expect(toCsv("a,b\n1,2")).toBe("a,b\n1,2");
  expect(() => toCsv("<html></html>")).toThrow("web page");
  expect(() => toCsv('{"error":"none"}')).toThrow("no table");
});

test("places dates and numbers in order, and names one after the other", { tags: ["CHART-2"] }, async () => {
  const dates = await defineGraph({ csv: toCsv(JSON.stringify(RATES)) });
  expect(dates.axis.values).toBe("dates");
  expect(dates.series.map(({ name, points }) => [name, points.map(({ y }) => y)])).toEqual([
    ["rate", [211.25, 212.5, 210]],
  ]);

  const names = await defineGraph({ csv: "month,sales,cost\nJan,3,1\nFeb,2,\n" });
  expect(names.axis.labels).toEqual(["Jan", "Feb"]);
  expect(describeGraph(names)).toContain("sales: 2 values, first 3 (Jan), last 2 (Feb)");
  expect(names.series[1]!.points).toEqual([{ x: 0, y: 1 }, { x: 1, y: null }]);
});

test("marks the points when a line would leave some out", { tags: ["CHART-2"] }, async () => {
  const marked = async (csv: string) => {
    const definition = await defineGraph({ csv });
    const { panels } = buildScene(definition, { width: 800, height: 300 });
    return panels[0]!.series[0]!.markers.length;
  };
  expect(await marked("x,y\n1,5\n2,\n3,6\n4,7\n")).toBe(3);
  expect(await marked("x,y\n1,5\n2,6\n3,\n4,7\n5,8\n")).toBe(0);
});

test("splits rows into lines, and says so when it is needed", { tags: ["CHART-2"] }, async () => {
  const csv = "date,quote,rate\n2026-01-05,JPY,157\n2026-01-05,EUR,0.9\n2026-01-06,JPY,158\n";
  await expect(defineGraph({ csv })).rejects.toThrow();
  const { series } = await defineGraph({ csv, by: "quote" });
  expect(series.map(({ name, points }) => [name, points.length])).toEqual([["JPY", 2], ["EUR", 1]]);
});
