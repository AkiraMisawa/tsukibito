import { once } from "node:events";
import { globSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { launch, prepare } from "@e2e-dev/core";
import { web } from "@e2e-dev/web/engine";
import { chromium } from "playwright-core";

// How long single steps take with each driver, in the same browser and on a page without any app behind it.
// node trial/steps.mjs <steps> <rounds>

const [steps = 200, rounds = 5] = process.argv.slice(2).map(Number);
const browsers = process.env.E2E_BROWSERS_PATH ?? join(homedir(), ".cache", "e2e", "browsers");
const [executablePath] = globSync(join(browsers, "chromium-headless-shell-*", "*", "chrome-headless-shell{,.exe}"));

const rows = Array.from({ length: 300 }, (_, at) => `<li><a href="#${at}">Entry ${at}</a> <span>text ${at}</span></li>`);
const html = `<!doctype html><title>Steps</title><main><h1>Steps</h1>
<label>Name <input id="name"></label><button onclick="document.querySelector('output').textContent = ++count">Add</button>
<output>0</output><ul>${rows.join("")}</ul></main><script>let count = 0</script>`;
const server = createServer((_, response) => response.setHeader("content-type", "text/html").end(html)).listen(0, "127.0.0.1");
await once(server, "listening");
const url = `http://127.0.0.1:${server.address().port}`;

const drivers = {
  playwright: async () => {
    const browser = await chromium.launch({ executablePath });
    return {
      openPage: async () => {
        const page = await browser.newPage();
        await page.goto(url);
        return { page, close: () => page.close() };
      },
      quit: () => browser.close(),
    };
  },
  e2e: async () => {
    const browser = prepare(web({ app: { url } }));
    await (await launch(browser)).dispose();
    return {
      openPage: async () => {
        const context = await launch(browser);
        await context.screen.navigate("/");
        return { page: context.screen, close: () => context.dispose() };
      },
      quit: () => browser.dispose(),
    };
  },
};
const button = (page) => page.getByRole("button", { name: "Add", exact: true });
const field = (page) => page.getByLabel("Name", { exact: true });
const work = {
  click: (page) => button(page).click(),
  fill: (page, at) => field(page).fill(`text ${at}`),
  press: (page) => field(page).press("a"),
  "wait for a text": (page, at) => page.getByText(`text ${at % 300}`, { exact: true }).waitFor(),
  "read a text": (page) => page.locator("output").textContent(),
  "count 300 links": (page) => page.getByRole("link").count(),
  "read 300 links": (page) => page.getByRole("link").allTextContents(),
  evaluate: (page) => page.evaluate(() => document.title),
};

const found = {};
const add = (what, driver, ms) => ((found[what] ??= {})[driver] ??= []).push(ms);
for (let round = 0; round < rounds; round++) {
  const names = round % 2 ? ["e2e", "playwright"] : ["playwright", "e2e"];
  for (const driver of names) {
    let begun = performance.now();
    const { openPage, quit } = await drivers[driver]();
    add("start the browser", driver, performance.now() - begun);
    for (let at = 0; at < 10; at++) {
      begun = performance.now();
      const { close } = await openPage();
      add("open a page", driver, performance.now() - begun);
      begun = performance.now();
      await close();
      add("close a page", driver, performance.now() - begun);
    }
    const { page, close } = await openPage();
    for (const [what, step] of Object.entries(work)) {
      await step(page, 0);
      begun = performance.now();
      for (let at = 0; at < steps; at++) await step(page, at);
      add(what, driver, (performance.now() - begun) / steps);
    }
    await close();
    await quit();
  }
}
server.close();
const median = (numbers) => numbers.toSorted((a, b) => a - b)[numbers.length >> 1];
console.table(
  Object.entries(found).map(([step, { playwright, e2e }]) => ({
    "step (ms)": step,
    playwright: median(playwright).toFixed(2),
    e2e: median(e2e).toFixed(2),
  })),
);
