import { expect, test } from "vitest";
import { open, page, send } from "./browser.ts";
import { addExpert, write } from "./folders.ts";
import { get, restartWith, watchUntil } from "./harness.ts";

const proposal = (name: string) => page.getByRole("region", { name });
const SERVER = "Let commands in the sandbox start a server on this computer";
const PROGRAM = "Get npm to work in the sandbox";

test("the user has the app improved, or puts it off", { tags: ["DEV-33", "BRIEF-2"] }, async () => {
  addExpert("dev", "Developer", "repositories: [https://forge.invalid/kim/tsukibito.git]\n");
  const at = new Date().toISOString();
  const seen = ["a", "b", "c"].flatMap((chat) => {
    const one = { chat, place: "forge.invalid/acme/roadrunner", command: "npm run roadrunner", at, program: "npm", code: "EPERM", outside: true };
    return [{ ...one, id: "listen", wanted: "listen" }, { ...one, id: "npm", wanted: null }];
  });
  write("improvements.json", JSON.stringify({ seen, answers: {} }));
  await restartWith({ words: ["I'll look into it"] });
  await open();
  await expect.poll(() => page.getByText("Proposes an improvement").count()).toBe(2);
  await page.getByText("2 things need your decision.").waitFor();

  await proposal(PROGRAM).getByRole("button", { name: "Not now" }).click();
  await proposal(PROGRAM).waitFor({ state: "detached" });
  // It doesn't stand in the way of a conversation, and comes back with the next day or topic.
  await send("Hello");
  await page.getByText("I'll look into it").waitFor();
  await proposal(SERVER).waitFor({ state: "detached" });
  await page.getByText("Nothing needs your decision now.").waitFor();
  await expect.poll(() => page.getByText("Proposes an improvement").count()).toBe(0);
  await page.getByRole("link", { name: "New topic" }).click();
  // Whoever doesn't know what a sandbox is learns what has failed, why, and what would change.
  await proposal(SERVER).getByText(/that wanted to start a server on this computer have failed in 3 requests\.$/).waitFor();
  await proposal(SERVER).getByText(/\(the sandbox\)\. That seems to be too little for this work\. Outside of it, they went well\.$/).waitFor();
  await proposal(SERVER).getByText(/^The code of this app, tsukibito, so that it works/).waitFor();
  const text = (await proposal(SERVER).locator("pre").textContent())!;
  expect(text).toContain("stopped it in 3 requests on ");
  expect(text).toContain("(EPERM), with npm");
  // Some of the walls are there on purpose.
  expect(text).toContain("What has to stay: all that the sandbox protects");
  expect(text).not.toContain("roadrunner");
  await proposal(SERVER).getByRole("button", { name: "Ask for it" }).click();
  await proposal(SERVER).waitFor({ state: "detached" });

  // The expert has it as a request, with the text that the user has seen.
  const link = page.getByRole("main").getByRole("link", { name: SERVER });
  const id = new URL((await link.getAttribute("href"))!, page.url()).hash.slice(1);
  await link.click();
  await page.getByText("What has to stay: all that the sandbox protects").waitFor();
  // The conversation before has the same reply, so the page doesn't tell that this one is there.
  const { messages } = await watchUntil(id, ({ running, messages }) => !running && messages.length > 1);
  expect(messages[0]).toMatchObject({ role: "user", text });
  expect(await get("/api/improvements")).toEqual([]);
});
