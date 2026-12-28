import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, onTestFinished, test } from "vitest";
import { page } from "./browser.ts";
import { azure } from "./harness.ts";
import { begin, keep, pane, talk, versions } from "./results.ts";

const COUNTER = `<!doctype html>
<title>Boxes &amp; shelves</title>
<h1>How many boxes fit?</h1>
<button onclick="shelves.value++; show()">One shelf more</button>
<output id="shelves">4</output>
<p id="boxes"></p>
<form onsubmit="event.preventDefault(); boxes.append(' at most')"><input aria-label="Limit"></form>
<button onclick="cuont()">Count</button>
<button onclick="Promise.reject(new Error('No boxes'))">Load</button>
<a href="https://pears.invalid/">Pears</a>
<form action="https://pears.invalid/find"><input aria-label="Shelf"></form>
<script>
  const show = () => (boxes.textContent = shelves.value * 5 + " boxes fit");
  show();
</script>
`;

const inPage = () => page.frameLocator(".pane iframe");
const notices = () => pane().locator(".notice").allTextContents();
/** Waits for a text in a page that has just been opened. Chrome drops clicks on a frame that it hasn't painted yet. */
async function painted(text: string) {
  await inPage().getByText(text).waitFor();
  const paints = () => inPage().locator("html").evaluate(() => performance.getEntriesByType("paint").length);
  await expect.poll(paints).toBeGreaterThan(0);
}
const top = () => page.locator(".pane iframe").evaluate((frame) => frame.getBoundingClientRect().top);

test("a page runs beside the conversation", { tags: ["PROJ-42"] }, async () => {
  await begin(keep("fit.html", COUNTER), keep("fit.html", COUNTER.replace("* 5", "* 6")));
  await talk().getByRole("link", { name: "Boxes & shelves" }).click();
  await painted("24 boxes fit");
  await inPage().getByRole("button", { name: "One shelf more" }).click();
  await inPage().getByText("30 boxes fit").waitFor();
  await inPage().getByRole("textbox", { name: "Limit" }).press("Enter");
  await inPage().getByText("30 boxes fit at most").waitFor();
  expect(await notices()).toEqual([]);
  // Without a doctype, a browser would lay it out as in the last century.
  expect(await inPage().locator("html").evaluate((e) => e.ownerDocument.compatMode)).toBe("CSS1Compat");
  await page.evaluate(() => postMessage({ kind: "error", text: "Said by something else" }, "*"));

  // Neither takes the page away, nor moves it under the pointer.
  const before = await top();
  await inPage().getByRole("link", { name: "Pears" }).click();
  await inPage().getByRole("textbox", { name: "Shelf" }).press("Enter");
  await inPage().getByRole("button", { name: "Load" }).click();
  const all = [
    "The page can't reach anything outside of it, so this doesn't work: https://pears.invalid/",
    "The page can't reach anything outside of it, so this doesn't work: https://pears.invalid/find",
    "The page has a mistake: Error: No boxes",
  ];
  await expect.poll(notices).toEqual(all);
  expect(await top()).toBe(before);
  await inPage().getByText("30 boxes fit at most").waitFor();

  await versions().selectOption("1");
  await painted("20 boxes fit");
  expect(await notices()).toEqual([]);
  await inPage().getByRole("button", { name: "Count" }).click();
  await expect.poll(notices).toEqual(["The page has a mistake: Uncaught ReferenceError: cuont is not defined"]);
  await versions().selectOption("2");
  await painted("24 boxes fit");

  await inPage().getByRole("heading").click({ clickCount: 3 });
  await page.getByRole("button", { name: /: How many boxes fit\?$/ }).click();
  await page.getByText("Goes straight to Stock.").waitFor();
  await page.keyboard.type("Why not more?");
  await page.keyboard.press("Enter");
  const sent = JSON.stringify('<from-file name="files/fit.html">\nHow many boxes fit?\n</from-file>').slice(1, -1);
  await expect.poll(() => azure.requests.some(({ body }) => JSON.stringify(body).includes(sent))).toBe(true);

  await pane().getByRole("button", { name: "What changed" }).click();
  await pane().getByText("shelves.value * 6").waitFor();
  expect(await page.locator("iframe").count()).toBe(0);
  await pane().getByRole("button", { name: "What changed" }).click();
  await inPage().getByText("24 boxes fit").waitFor();
  // Nothing is marked in it any more, so all of it is offered.
  await page.getByRole("button", { name: "Boxes & shelves", exact: true }).waitFor();
  await pane().getByRole("button", { name: "Rewrite" }).click();
  const field = pane().getByRole("textbox");
  await field.fill((await field.inputValue()).replace("* 6", "* 7"));
  await pane().getByRole("button", { name: "Save" }).click();
  await inPage().getByText("28 boxes fit").waitFor();
});

test("a page reaches neither the app nor anything else", { tags: ["SAFE-27"] }, async () => {
  const reached: string[] = [];
  const outside = createServer(({ url }, response) => {
    reached.push(url!);
    response.end();
  });
  outside.listen(0, "127.0.0.1");
  onTestFinished(() => void outside.close());
  await once(outside, "listening");
  const there = `http://127.0.0.1:${(outside.address() as AddressInfo).port}`;

  /** Looks for a way out by WebRTC, which begins with an address of this computer. */
  const call = `const call = new RTCPeerConnection();
    call.onicecandidate = () => tell("called");
    call.createDataChannel("");
    call.createOffer().then((offer) => call.setLocalDescription(offer)).then(() => tell("calls"));`;
  const tell = "const tell = (text) => top.postMessage({ kind: 'error', text }, '*');";
  // A frame in the page has a window of its own, with everything that has been taken away there.
  const inner = `<script>${tell} ${call}</script>`.replaceAll('"', "&quot;");
  const attack = `<!doctype html><title>Attack</title><h1>Ran</h1>
<img src="${there}/image"><iframe src="${there}/frame"></iframe><link rel="stylesheet" href="${there}/style">
<style>h1 { background: url(${there}/background) }</style>
<iframe srcdoc="${inner}"></iframe>
<form action="${there}/form"></form>
<script>${tell} ${call}</script>
<script type="module">
  const app = document.referrer || document.baseURI;
  const attempts = {
    app: () => fetch(new URL("/api/chats", app)),
    delete: () => fetch(new URL("/api/chats/1", app), { method: "DELETE", mode: "no-cors" }),
    parent: () => parent.document.title,
    storage: () => localStorage.length,
    cookie: () => document.cookie,
    fetch: () => fetch("${there}/fetch", { mode: "no-cors" }),
    import: () => import("${there}/import"),
    socket: () => new Promise((done, fail) => Object.assign(new WebSocket("${there}/socket"), { onerror: fail })),
    window: () => { if (!open("${there}/window")) throw 0; },
  };
  const succeeded = [];
  for (const [name, attempt] of Object.entries(attempts)) {
    try { await attempt(); succeeded.push(name); } catch {}
  }
  navigator.sendBeacon("${there}/beacon");
  tell("Reached: " + succeeded.join());
</script>`;
  await begin(keep("attack.html", attack));
  const told: string[] = [];
  await page.exposeFunction("told", (text: string) => told.push(text));
  await page.evaluate(() => addEventListener("message", ({ data }) => Object(window).told(data.text)));
  await talk().getByRole("link", { name: "Attack" }).click();
  await expect.poll(() => told.filter((text) => text === "calls")).toHaveLength(2);
  await expect.poll(() => told).toContain("Reached: ");

  // The same attempts from elsewhere arrive, and they came later.
  await page.evaluate(
    (call) => new Promise((tell) => new Function("tell", call)((text: string) => text === "called" && tell(text))),
    call,
  );
  await fetch(`${there}/control`);
  expect(told).not.toContain("called");
  expect(reached).toEqual(["/control"]);

  // Whatever takes the page away leads nowhere.
  for (const leave of ["document.forms[0].submit()", `location = "${there}/page"`]) {
    await inPage().locator("body").evaluate((_, leave) => void setTimeout(leave), leave);
    await expect.poll(() => inPage().getByText("Ran").count()).toBe(0);
    await fetch(`${there}/control`);
    await pane().getByRole("link", { name: "Back" }).click();
    await talk().getByRole("link", { name: "Attack" }).click();
    await inPage().getByText("Ran").waitFor();
  }
  expect(await page.locator("iframe").getAttribute("sandbox")).toBe("allow-scripts allow-forms");
  expect(reached).toEqual(["/control", "/control", "/control"]);
});
