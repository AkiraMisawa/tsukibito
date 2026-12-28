import { expect, test } from "vitest";
import { open, page } from "./browser.ts";
import { addExpert, write } from "./folders.ts";
import { get, restartWith, watchUntil } from "./harness.ts";

const proposal = (name: string) => page.getByRole("region", { name });
const SERVER = "Let commands in the sandbox start a server on this computer";
const PROGRAM = "Get npm to work in the sandbox";

test("the user has the app improved, or puts it off", { tags: ["DEV-31"] }, async () => {
  addExpert("dev", "Developer", "repositories: [https://forge.invalid/kim/tsukibito.git]\n");
  const at = new Date().toISOString();
  const seen = ["a", "b", "c"].flatMap((chat) => {
    const one = { chat, place: "forge.invalid/acme/secret-plan", command: "npm run secret", at, program: "npm", code: "EPERM", outside: true };
    return [{ ...one, id: "listen", wanted: "listen" }, { ...one, id: "npm", wanted: null }];
  });
  write("improvements.json", JSON.stringify({ seen, answers: {} }));
  await restartWith({ words: ["I'll look into it"] });
  await open();
  await expect.poll(() => page.getByText("Proposes an improvement").count()).toBe(2);
  await page.getByText("2 things need your decision.").waitFor();

  await proposal(PROGRAM).getByRole("button", { name: "Not now" }).click();
  await proposal(PROGRAM).waitFor({ state: "detached" });
  await proposal(SERVER).getByText(/has stopped the same thing in 3 requests\. It went well only outside/).waitFor();
  const text = (await proposal(SERVER).locator("pre").textContent())!;
  expect(text).toContain("stopped it in 3 requests on ");
  expect(text).toContain("(EPERM), with npm");
  expect(text).not.toContain("secret");
  await proposal(SERVER).getByRole("button", { name: "Ask for it" }).click();
  await proposal(SERVER).waitFor({ state: "detached" });

  // The expert has it as a request, with the text that the user has seen.
  await page.getByRole("main").getByRole("link", { name: SERVER }).click();
  await page.getByText("I'll look into it").first().waitFor();
  const id = new URL(page.url()).hash.slice(1);
  const { messages } = await watchUntil(id, ({ running }) => !running);
  expect(messages[0]).toMatchObject({ role: "user", text });
  expect(await get("/api/improvements")).toEqual([]);
});
