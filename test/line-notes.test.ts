import { writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { ChatSummary } from "../shared/chat.ts";
import { goOn, type RequestRecord } from "../server/requests.ts";
import { findLines } from "../web/differenceLines.ts";
import { copy, lines, openCopy } from "./changed-copy.ts";
import type { Call } from "./fake-azure.ts";
import { ANSWERS } from "./fake-forge.ts";
import { app, azure, FIRST, get, ORIGIN, post, restartWith, settle, watchUntil } from "./harness.ts";
import { propose, say } from "./published.ts";

const answer = (id: number, changed: boolean, said: string): Call => ({ name: "answer_note", args: { id, changed, said } });
const noteOn = (line: number, note: string) => ({ change: "pricer/price.txt", lines: `${line}`, text: `+new ${line}`, note });
const send = (id: string, parts: object[], text = "") => post(`/api/chats/${id}/messages`, { text, parts, model: FIRST });
async function remove(path: string) {
  const { status } = await app.request(`${ORIGIN}/api/chats/${path}`, { method: "DELETE" });
  expect(status).toBe(204);
}
/** The notes once nobody works on them */
const notes = async (id: string) => (await watchUntil(id, ({ running, queue }) => !running && queue.length === 0)).lineNotes;
const sent = () => azure.requests.map(({ body }) => JSON.stringify(body));
const reminders = () => sent().at(-1)!.split('kind=\\"before-end\\"').length - 1;

async function openChanged(): Promise<string> {
  const id = await openCopy({ "price.txt": lines(9) });
  writeFileSync(copy("price.txt"), lines(9, { 2: "new 2", 5: "new 5" }));
  return id;
}

test("an expert answers each note by itself", { tags: ["DEV-54", "DEV-55"] }, async () => {
  const id = await openChanged();
  const said = "Because the desk wants it";
  await restartWith({ words: ["Done"], calls: [answer(1, true, "It is a constant now"), answer(2, false, said), answer(7, true, "?")] });
  await send(id, [noteOn(2, "Name this number"), noteOn(5, "Why?\nIt was right")], "And run the tests");
  expect(await notes(id)).toEqual([
    { ...noteOn(2, "Name this number"), id: 1, answer: { changed: true, said: "It is a constant now" } },
    { ...noteOn(5, "Why?\nIt was right"), id: 2, answer: { changed: false, said } },
  ]);
  const lineOf = (line: number, note: number, text: string) =>
    `<changed-lines file="pricer/price.txt" lines="${line}">\n+new ${line}\n</changed-lines>\n<note id="${note}">\n${text}\n</note>\n`;
  const message = `${lineOf(2, 1, "Name this number")}${lineOf(5, 2, "Why?\nIt was right")}And run the tests`;
  expect(sent().at(-1)).toContain(JSON.stringify(message).slice(1, -1));
  expect(sent().at(-1)).toContain("The user has put it away");
  expect(reminders()).toBe(0);

  // The conversation shows them as the user wrote them, also after a restart.
  await restartWith({ words: ["ok"] });
  const { messages, lineNotes } = await watchUntil(id, ({ messages }) => messages.length > 0);
  expect(messages.findLast(({ role }) => role === "user")).toMatchObject({
    text: "And run the tests",
    parts: [{ ...noteOn(2, "Name this number"), id: 1 }, { ...noteOn(5, "Why?\nIt was right"), id: 2 }],
  });
  expect(lineNotes).toHaveLength(2);

  await remove(`${id}/line-notes/2`);
  expect((await notes(id)).map(({ id }) => id)).toEqual([1]);
  // The model still knows the other one by its number.
  await send(id, [noteOn(5, "And now?")]);
  expect((await notes(id)).map(({ id }) => id)).toEqual([1, 3]);
});

test("an expert goes on once when it would end without an answer to a note", { tags: ["DEV-55"] }, async () => {
  const id = await openChanged();
  const finish = Promise.withResolvers<void>();
  await restartWith({ words: ["I ", "have done it"], until: finish.promise });
  await send(id, [noteOn(2, "First")]);
  await watchUntil(id, ({ messages }) => messages.at(-1)?.text === "I ");
  // It hasn't got this one yet, so it can't be about to forget it.
  await send(id, [noteOn(5, "Second")]);
  const { queue, lineNotes } = await watchUntil(id, ({ queue }) => queue.length > 0);
  expect(queue).toMatchObject([{ role: "user", text: "", parts: [{ note: "Second", id: 2 }] }]);
  expect(lineNotes).toHaveLength(2);
  const before = sent().length;
  finish.resolve();
  await notes(id);
  const open = sent().slice(before).map((body) => [...body.matchAll(/no answer yet: ([\d, ]+)\. Use answer_note/g)].map(([, ids]) => ids));
  expect(open.at(0)).toEqual(["1"]);
  expect(open.at(-1)).toEqual(["1", "1, 2"]);
  // It has heard of them.
  await say(id);
  expect(reminders()).toBe(2);
});

test("a note that is taken back is gone", { tags: ["DEV-54"] }, async () => {
  const id = await openChanged();
  const finish = Promise.withResolvers<void>();
  await restartWith({ words: ["I ", "have done it"], until: finish.promise });
  await send(id, [], "Go on");
  await watchUntil(id, ({ messages }) => messages.at(-1)?.text === "I ");
  await send(id, [noteOn(5, "Second")]);
  const { queue } = await watchUntil(id, ({ queue }) => queue.length > 0);
  await remove(`${id}/queue/${queue[0]!.id}`);
  finish.resolve();
  expect(await notes(id)).toEqual([]);
});

test("notes on a change that waits for the user decline it", { tags: ["DEV-54", "DEV-7"] }, async () => {
  const id = await openChanged();
  const { args } = propose({ title: "Round", description: "Rounded", branch: "round" });
  await restartWith({ words: ["ok"], calls: [{ name: "propose_change", args: { ...args, ...ANSWERS } }, answer(1, true, "Done")] });
  await post(`/api/chats/${id}/messages`, { text: "Publish it", model: FIRST });
  await watchUntil(id, ({ approvals }) => approvals.length > 0);
  await send(id, [noteOn(5, "Not this one")]);
  await settle();
  const { approvals, lineNotes } = await watchUntil(id, ({ running, queue }) => !running && queue.length === 0);
  expect(approvals).toEqual([]);
  expect(lineNotes).toMatchObject([{ note: "Not this one" }]);
  expect(sent().join()).toContain("The user declined");
  expect(sent().join()).toContain("My notes on its lines come with the next message");
  const { pullRequests = [] } = (await get<ChatSummary[]>("/api/chats")).find((chat) => chat.id === id)!.request ?? {};
  expect(pullRequests).toEqual([]);
});

test("answers go away with the work that they were about", { tags: ["DEV-55"] }, () => {
  const notes = [{ ...noteOn(2, "Open"), id: 1 }, { ...noteOn(5, "Done"), id: 2, answer: { changed: true, said: "Yes" } }];
  const idsAfter = (done: boolean, isOpen: boolean) =>
    goOn({ done, lineNotes: { notes, last: 2 } } as RequestRecord, isOpen).lineNotes!.notes.map(({ id }) => id);
  expect(idsAfter(true, false)).toEqual([1]);
  expect(idsAfter(true, true)).toEqual([1, 2]);
  expect(idsAfter(false, false)).toEqual([1, 2]);
});

test("a note finds its lines again", { tags: ["DEV-56"] }, () => {
  const part = (lines: string, text: string, gone?: true) => ({ lines, text, ...(gone && { gone }) });
  const now = "one\nnew\ntwo\nthree\none\n";
  const find = (part: Parameters<typeof findLines>[0], after: string | null = now) => findLines(part, { before: "gone\none\r\ntwo\n", after });
  expect(find(part("1-2", "-old\n one\n+new"))).toEqual({ side: "additions", start: 1, end: 2 });
  expect(find(part("2-3", "+two\n three"))).toEqual({ side: "additions", start: 3, end: 4 });
  // The closest one of several
  expect(find(part("1", " one"))).toMatchObject({ start: 1 });
  expect(find(part("4", " one"))).toMatchObject({ start: 5 });
  // Without the lines that the pane didn't show, and with only the beginning of a long part
  expect(find(part("1-4", "+one\n+three"))).toMatchObject({ start: 1, end: 4 });
  expect(find(part("3", "+tw…"))).toMatchObject({ start: 3, end: 3 });
  expect(find(part("2", "+other"))).toBeNull();
  // Somebody has written it anew.
  const place = (text: string, after: string, lines = "3") => findLines(part(lines, text), { before: null, after });
  const rate = "a\nb\n\nrate = fee / days\nrate = fee / LONG_YEAR if days else 1\n";
  expect(place("+rate = fee / 366 if days else 1", rate)).toEqual({ side: "additions", start: 5, end: 5, isOther: true });
  expect(place("+rate = fee / 366 if days else 1\n+one more", rate, "2-3")).toMatchObject({ start: 5, end: 5 });
  expect(place("+something else", rate)).toBeNull();
  expect(place("+rate = fee / 366 if days else 1", `${"\n".repeat(30)}${rate}`)).toBeNull();
  expect(find(part("1", "-gone", true))).toEqual({ side: "deletions", start: 1, end: 1 });
  expect(find(part("2", "-one", true))).toEqual({ side: "deletions", start: 2, end: 2 });
  expect(find(part("1", "+one"), null)).toBeNull();
});
