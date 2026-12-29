import { expect, onTestFinished, test, vi } from "vitest";
import { Browsers } from "../server/browsers.ts";
import type { BrowserView, Question } from "../shared/chat.ts";
import { openView, pointAsUser, pressAsUser, signInAsUser } from "./view.ts";
import { startSite } from "./web-site.ts";

const OWN = "http://localhost:5990";

/** The browser of the conversation "one". `answer` is what the user says to a question. */
function openBrowser(answer: (question: Question) => boolean | Promise<boolean> = () => true) {
  const seen: (BrowserView | null)[] = [];
  const questions: Question[] = [];
  const agent = { isAtWork: true };
  const browsers = new Browsers({
    openView,
    own: () => OWN,
    onChange: (chat, browser) => chat === "one" && void seen.push(browser),
    isAtWork: () => agent.isAtWork,
  });
  onTestFinished(() => browsers.stop());
  const confirm = async (question: Question) => {
    questions.push(question);
    return answer(question);
  };
  return {
    browsers,
    agent,
    questions,
    /** What the agent gets */
    use: async (...steps: string[]) => (await browsers.use("one", { steps, confirm })).text,
    useIn: async (chat: string, ...steps: string[]) => (await browsers.use(chat, { steps, confirm })).text,
    /** What the user sees now */
    now: () => seen.at(-1)!,
    urls: () => seen.at(-1)?.tabs.map(({ url }) => url) ?? [],
    openAsUser: (address: string, tab: string | null = null) => browsers.wish("one", { do: "open", tab, address }),
  };
}

/** The number that a page has for a field or a button */
const numberOf = (text: string, name: string) => /\[(\d+)\]/.exec(text.split("\n").find((line) => line.includes(`"${name}"`))!)![1]!;

test("an agent reads a site that is allowed, and follows its links", { tags: ["WEB-10"] }, async () => {
  const { site, address } = await startSite();
  const { use, questions } = openBrowser();
  const text = await use(`open ${address}`);
  expect(text).toMatch(new RegExp(`^${address}/ "Notes"\n# Notes\n`));
  expect(questions).toEqual([{ kind: "browser", site, url: `${address}/`, signedIn: false }]);
  expect(await use("press Day counts")).toContain("Swaps in yen use Act/365.");
  expect(await use("key PageDown", "width 390", "wait Act/365")).toContain("/days");
  expect(questions).toHaveLength(1);
});

test("without a yes, an agent sees nothing of a site", { tags: ["WEB-10"] }, async () => {
  const { site, address } = await startSite();
  const other = await startSite("127.0.0.1");
  const { use, questions, urls } = openBrowser((question) => question.kind === "browser" && question.site === site);
  await expect(use(`open ${other.address}`)).rejects.toThrow(`The user doesn't want you to use ${other.site}`);
  await expect(use()).rejects.toThrow("Nothing is open");
  expect(urls()).toEqual([]);
  // A link can lead to another site.
  await use(`open ${address}/?elsewhere=${other.address}/days`);
  const followed = await use("press Elsewhere").catch(({ message }: Error) => message);
  expect(followed).toBe(`The page is at ${other.site}, and the user doesn't want you to use that`);
  expect(questions.map((question) => "url" in question && question.url)).toEqual([
    `${other.address}/`,
    `${address}/?elsewhere=${other.address}/days`,
    `${other.address}/days`,
  ]);
  expect(await use(`open ${address}/days`)).toContain("Swaps in yen");
});

test("what may change something on a site needs a yes for all steps there", { tags: ["WEB-10"] }, async () => {
  const { site, address, done } = await startSite();
  const allowed = { changes: false };
  const { use, questions } = openBrowser((question) => question.kind === "browser" && (!question.does || allowed.changes));
  const steps = [`type ${numberOf(await use(`open ${address}`), "Note")} Act/365`, "press Save", "wait Done"];
  expect(await use(...steps)).toMatch(/^Failed at "type \d+ Act\/365": The user declined\. The steps after it were not taken\n/);
  expect(done).toEqual([]);
  allowed.changes = true;
  expect(await use(...steps)).toContain("Done: /save");
  expect(done).toEqual(["/save Act/365"]);
  const does = [
    { kind: "type", on: "Note", text: "Act/365" },
    { kind: "press", on: "Save" },
  ];
  expect(questions.slice(1)).toEqual([{ kind: "browser", site, url: `${address}/`, does }, { kind: "browser", site, url: `${address}/`, does }]);
  // The next call is another question, also about a key.
  await use("key Enter");
  expect(questions.at(-1)).toMatchObject({ does: [{ kind: "key", on: "Enter" }] });
});

test("steps that only look around come before the question about the others", { tags: ["WEB-10"] }, async () => {
  const { address, done } = await startSite();
  const { use, questions } = openBrowser();
  await use(`open ${address}`, "press Save", `open ${address}/days`, "key ArrowDown");
  expect(done).toEqual(["/save "]);
  expect(questions.map((question) => question.kind === "browser" && question.does?.map(({ on }) => on))).toEqual([
    undefined,
    ["Save"],
    undefined,
    ["ArrowDown"],
  ]);
});

test("a page that asks for a confirmation gets a no from the agent", { tags: ["WEB-10"] }, async () => {
  const { address, done } = await startSite();
  const { use } = openBrowser();
  await use(`open ${address}`);
  expect(await use("press Delete all")).toContain('The page asked "Delete all notes?" and got Cancel');
  expect(done).toEqual([]);
});

test("only the user signs in", { tags: ["WEB-11"] }, async () => {
  const { site, address } = await startSite();
  const signIn = { by: () => Promise.resolve(false) };
  const { use, useIn, questions, now } = openBrowser((question) => question.kind !== "signIn" || signIn.by());
  const text = await use(`open ${address}/private`);
  expect(await use(`type ${numberOf(text, "Password")} guess`)).toContain("Only the user types passwords");
  expect(await use("signin")).toMatch(/^Failed at "signin": The user doesn't sign in there/);
  signIn.by = async () => {
    expect(now().step).toEqual({ kind: "signin", on: site });
    await signInAsUser(now().tabs[0]!.page!);
    // The agent waits anyway, so nobody has to give the page back.
    expect(now().taken).toBe(false);
    return true;
  };
  expect(await use("signin")).toContain("Tokyo has 30.");
  expect(questions.filter(({ kind }) => kind === "signIn")).toEqual([{ kind: "signIn", site }, { kind: "signIn", site }]);
  // It holds everywhere, and the user is told so in the next question.
  expect(await useIn("two", `open ${address}/private`)).toContain("Tokyo has 30.");
  expect(questions.at(-1)).toMatchObject({ kind: "browser", site, signedIn: true });
});

test("the user opens pages without an agent, but not those of the app", { tags: ["WEB-9"] }, async () => {
  const { site, address } = await startSite();
  const { browsers, agent, use, questions, now, urls, openAsUser } = openBrowser();
  agent.isAtWork = false;
  await openAsUser(site);
  expect(now()).toMatchObject({ tabs: [{ url: `${address}/`, webApp: null, problem: null }], at: null, taken: false });
  const [first] = now().tabs;
  await openAsUser(`${site}/days`, first!.id);
  await expect.poll(urls).toEqual([`${address}/days`]);
  for (const wrong of ["localhost:5990", "127.0.0.1:5990/api", "http://[::1]:5990", "file:///etc/hosts", "what is this", "word", "/days"]) {
    await expect(openAsUser(wrong), wrong).rejects.toThrow("no address that can be opened here");
  }
  expect(questions).toEqual([]);

  // The agent looks at what is in front, but opens other pages beside it.
  expect(await use()).toContain("The user has used the page");
  expect(await use(`open ${address}`)).toContain(`Tabs: 1 ${site}, 2 ${site} (this one)`);
  expect(urls()).toEqual([`${address}/days`, `${address}/`]);
  expect(await use("tab 1")).toContain("Swaps in yen");
  expect(await use("tab 3")).toContain("There is no such tab");
  await browsers.wish("one", { do: "close", tab: first!.id });
  expect(urls()).toEqual([`${address}/`]);
  await expect(browsers.wish("one", { do: "show", tab: first!.id })).rejects.toThrow("This tab is closed");
});

test("a page that opens another one gets a tab for it", { tags: ["WEB-9"] }, async () => {
  const { address } = await startSite();
  const { use, now, urls, questions } = openBrowser();
  await use(`open ${address}`);
  expect(await use("press Beside this")).toContain("Swaps in yen");
  expect(urls()).toEqual([`${address}/`, `${address}/days`]);
  expect(now().front).toBe(now().tabs[1]!.id);
  expect(questions).toHaveLength(1);
});

test("the user looks at another tab than the agent", { tags: ["WEB-9", "WEB-7"] }, async () => {
  const { address } = await startSite();
  const { browsers, use, now, openAsUser } = openBrowser();
  await use(`open ${address}`);
  // Whoever opens something else takes nothing over.
  await openAsUser(`${address}/days`);
  const [agents, users] = now().tabs;
  expect(now()).toMatchObject({ front: users!.id, at: agents!.id, taken: false });
  expect(await use("width 390")).toContain("# Notes");
  expect(now().front).toBe(users!.id);
  await pressAsUser(agents!.page!, "Notes");
  expect(now().taken).toBe(true);
  await browsers.wish("one", { do: "close", tab: agents!.id });
  expect(now()).toMatchObject({ front: users!.id, at: null, taken: false });
});

test("a page that doesn't open says why", { tags: ["WEB-9"] }, async () => {
  const { address } = await startSite();
  const { use, now, openAsUser } = openBrowser();
  const gone = await startSite();
  gone.stop();
  await openAsUser(gone.address);
  await expect.poll(() => now().tabs[0]!.problem).toBe("ERR_CONNECTION_REFUSED");
  expect(now().tabs[0]!.url).toBe(`${gone.address}/`);
  expect(await use(`open ${gone.address}`)).toMatch(/^Failed at "open .*": .* didn't open: net::ERR_CONNECTION_REFUSED/);
  await openAsUser(address, now().tabs[0]!.id);
  await expect.poll(() => now().tabs[0]!.problem).toBeNull();
});

test("what only an agent has used closes after some time", { tags: ["WEB-9"] }, async () => {
  const { address } = await startSite();
  const later = vi.spyOn(globalThis, "setTimeout");
  const endAll = () => {
    for (const [end, ms] of later.mock.calls) if (ms === 15 * 60_000) end();
  };
  const { use, urls, openAsUser } = openBrowser();
  await openAsUser(address);
  await use(`open ${address}/days`);
  expect(urls()).toHaveLength(2);
  endAll();
  await expect.poll(urls).toEqual([`${address}/`]);
  later.mockRestore();
});


test("the user names a part of a page by pressing it", { tags: ["WEB-12"] }, async () => {
  const { address, done } = await startSite();
  const { browsers, use, now } = openBrowser();
  await use(`open ${address}`);
  const { id, page } = now().tabs[0]!;
  const pick = (signal = new AbortController().signal) => browsers.pick("one", id, signal);

  let picked = pick();
  await pointAsUser(page!, "Save");
  expect(await picked).toEqual({ page: `${address}/`, at: "button#save", text: "Save" });
  picked = pick();
  await pointAsUser(page!, "Day counts");
  expect(await picked).toEqual({ page: `${address}/`, at: "body > p:nth-of-type(1) > a:nth-of-type(1)", text: "Day counts" });
  // It has done nothing on the page, which stays that of the agent.
  expect([done, now().tabs[0]!.url, now().taken]).toEqual([[], `${address}/`, false]);

  const leaving = new AbortController();
  picked = pick(leaving.signal);
  leaving.abort();
  expect(await picked).toBeNull();
  picked = pick();
  expect(await use("press Day counts")).toContain("Swaps in yen use Act/365.");
  expect(await picked).toBeNull();
  picked = pick();
  await browsers.wish("one", { do: "close", tab: id });
  expect(await picked).toBeNull();
  await expect(pick()).rejects.toThrow("This tab is closed");
});
