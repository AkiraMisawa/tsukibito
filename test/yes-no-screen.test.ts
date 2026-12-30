import { expect, test } from "vitest";
import { readYesNo } from "../shared/yesNo.ts";
import { card, message, open, page, posts, readyToSend, reply, send } from "./browser.ts";
import type { Call } from "./fake-azure.ts";
import { addExpert } from "./folders.ts";
import { azure, restartWith } from "./harness.ts";
import { JAPANESE_CONSENT } from "./multilingual.ts";

// The user answers a question for permission in words.

const MANAGER = "Like the manager of an entertainer";
const STOCK = "Instructions for stock";
const REFUSED = /The user declined/g;
const reads = (name: string, by?: string): Call => ({ by, name: "web_fetch", args: { url: `https://${name}.invalid/a` } });
const asksAbout = (name: string) => card().getByText(`https://${name}.invalid/a`).waitFor();
const field = () => message().inputValue();
const written = () => page.getByRole("main").locator(".message.user").allTextContents();
/** How often the model has heard that the user refused */
const refusals = () => JSON.stringify(azure.requests.at(-1)!.body).match(REFUSED)?.length ?? 0;

/** `before` is what still stands there. */
async function write(text: string, before = ""): Promise<void> {
  // What was sent stays there until it has arrived.
  await expect.poll(field).toBe(before);
  await message().fill(text);
  await readyToSend();
  await message().press("Enter");
}

test("short answers are read in every language", { tags: ["SAFE-30"] }, () => {
  const read = (texts: string[]) => texts.map(readYesNo);
  for (const text of ["Yes", "OK!", "ok, go ahead.", "yes please", "Go for it", ...JAPANESE_CONSENT.yes]) {
    expect([text, readYesNo(text)]).toEqual([text, true]);
  }
  for (const text of ["no", "Nope.", "Don’t do it", "no, no", ...JAPANESE_CONSENT.no]) {
    expect([text, readYesNo(text)]).toEqual([text, false]);
  }
  const others = ["", "?", "ok?", "yes and no", "yes, but only this page", "know", "Okayama", "yes ".repeat(11), ...JAPANESE_CONSENT.neither];
  expect(read(others)).toEqual(others.map(() => null));
});

test("a short yes or no answers the question that is open", { tags: ["SAFE-30", "SAFE-4"] }, async () => {
  await restartWith({ words: ["Done"], calls: [reads("first"), reads("second")] });
  await open();
  await send("Look at both");
  await asksAbout("first");
  await expect.poll(() => message().getAttribute("placeholder")).toBe("Yes, no, or something else");
  await write("Go ahead");
  // It holds for this one only.
  await asksAbout("second");
  expect(refusals()).toBe(0);
  await write(JAPANESE_CONSENT.no[0]!);
  await reply().waitFor();
  expect(refusals()).toBe(1);
  expect(await written()).toEqual(["Look at both"]);
});

test("the question of an expert is answered where the user asked for the work", { tags: ["SAFE-30", "REQ-3"] }, async () => {
  addExpert("stock", "Stock");
  const calls = [
    { by: MANAGER, name: "ask_expert", args: { expert: "stock", title: "Pears", message: "Count" } },
    reads("first", STOCK),
    reads("second", STOCK),
  ];
  await restartWith({ words: ["Done"], calls });
  await open();
  await send("Count the pears");
  await asksAbout("first");
  await reply().getByText("Done").waitFor();
  await write("ok");
  await asksAbout("second");
  // This is no answer, so it goes to tsukibito, and the question stays. No model has to read it.
  await write("Yes, but why does it need that?");
  await expect.poll(written).toEqual(["Count the pears", "Yes, but why does it need that?"]);
  expect(azure.judged).toEqual([]);
  await asksAbout("second");
});

test("a yes counts only for the question that the user has seen, and only if nothing else is asked", { tags: ["SAFE-30"] }, async () => {
  addExpert("stock", "Stock");
  const calls = [
    { by: MANAGER, name: "ask_expert", args: { expert: "stock", title: "Pears", message: "Count" } },
    reads("first", STOCK),
    reads("second", STOCK),
  ];
  await restartWith({ words: ["Done"], calls });
  await open();
  await send("Count the pears");
  await asksAbout("first");
  await reply().getByText("Done").waitFor();
  await message().fill("ok");
  await card().getByRole("button", { name: "Allow once" }).click();
  await asksAbout("second");
  await message().press("Enter");
  await expect.poll(written).toEqual(["Count the pears", "ok"]);
  await asksAbout("second");
});

test("a yes to a question of tsukibito isn't one to that of an expert", { tags: ["SAFE-30"] }, async () => {
  addExpert("stock", "Stock");
  const calls = [
    { by: MANAGER, name: "ask_expert", args: { expert: "stock", title: "Pears", message: "Count" } },
    reads("first", STOCK),
  ];
  await restartWith({ words: ["Shall I count ", "the apples, too?"], calls });
  await open();
  await send("Count the pears");
  await asksAbout("first");
  await reply().getByText("the apples, too?").waitFor();
  expect(await message().getAttribute("placeholder")).toBe("Ask tsukibito");
  await write("Yes");
  await expect.poll(written).toEqual(["Count the pears", "Yes"]);
  await asksAbout("first");
});

/** A model that reads answers. It takes each text for what is given here, or else for none. */
const reader = (known: Record<string, { answer: string; more: boolean }>) => (asked: string) => {
  const found = Object.entries(known).find(([text]) => asked.includes(text));
  return JSON.stringify(found?.[1] ?? { answer: "other", more: true });
};

test("a model reads an answer that isn't a plain yes or no", { tags: ["SAFE-30", "SAFE-4"] }, async () => {
  const [yes, no] = ["Well, if it has to be", "Rather not this one"];
  const judge = reader({ [yes]: { answer: "yes", more: false }, [no]: { answer: "no", more: false } });
  await restartWith({ words: ["Done"], calls: [reads("first"), reads("second"), reads("third")], judge });
  await open();
  await send("Look at all of them");
  await asksAbout("first");
  await write(yes);
  await page.getByText(`"${yes}" was taken as a yes.`).waitFor();
  await asksAbout("second");
  expect(refusals()).toBe(0);
  await write(no);
  await page.getByText(`"${no}" was taken as a no.`).waitFor();
  await asksAbout("third");
  expect(refusals()).toBe(1);
  await write("ok");
  await reply().waitFor();
  expect(refusals()).toBe(1);
  expect(await written()).toEqual(["Look at all of them"]);
  // What a page is called can't talk the reader into anything.
  expect(azure.judged).toHaveLength(2);
  for (const known of ["to open a web page", yes]) expect(azure.judged[0]!.text).toContain(known);
  expect(azure.judged[0]!.text).not.toContain("first.invalid");
});

test("what the user says beside a yes goes on as a message", { tags: ["SAFE-30"] }, async () => {
  addExpert("stock", "Stock");
  const calls = [
    { by: MANAGER, name: "ask_expert", args: { expert: "stock", title: "Pears", message: "Count" } },
    reads("first", STOCK),
    reads("second", STOCK),
  ];
  const [both, neither] = ["Open it, and count the plums as well", "Only if it is from this year"];
  await restartWith({ words: ["Done"], calls, judge: reader({ [both]: { answer: "yes", more: true } }) });
  await open();
  await send("Count the pears");
  await asksAbout("first");
  await reply().getByText("Done").waitFor();
  await write(both);
  await asksAbout("second");
  await expect.poll(written).toEqual(["Count the pears", both]);
  await reply().getByText("Done").nth(1).waitFor();
  await write(neither);
  await expect.poll(written).toEqual(["Count the pears", both, neither]);
  await asksAbout("second");
});

test("whoever has asked hears why the user refuses", { tags: ["SAFE-31"] }, async () => {
  addExpert("stock", "Stock");
  const calls = [
    { by: MANAGER, name: "ask_expert", args: { expert: "stock", title: "Pears", message: "Count" } },
    ...["first", "second", "third"].map((name) => reads(name, STOCK)),
  ];
  const [inWords, onCard] = ["Leave that one, the list of today is newer", "Too old"];
  await restartWith({ words: ["Done"], calls, judge: reader({ [inWords]: { answer: "no", more: true } }) });
  await open();
  await send("Count the pears");
  await asksAbout("first");
  await reply().getByText("Done").waitFor();
  await write(inWords);
  await page.getByText(`"${inWords}" was taken as a no, and Stock knows what you said.`).waitFor();
  await asksAbout("second");
  /** What the expert has heard last. The words are escaped twice there. */
  const heard = () => JSON.stringify(azure.requests.findLast(({ body }) => JSON.stringify(body).includes(STOCK))!.body).replaceAll("\\", "");
  expect(heard()).toContain(`With the refusal, they said: "${inWords}"`);

  // The card does the same without a model, and keeps what is written while the user looks at something else.
  const why = card().getByRole("textbox", { name: "Why not, or what to do instead" });
  await card().getByRole("button", { name: "Say why not" }).click();
  await why.fill(onCard);
  await page.getByRole("link", { name: "Tasks" }).click();
  await card().waitFor({ state: "detached" });
  await page.goBack();
  await expect.poll(() => why.inputValue()).toBe(onCard);
  await why.press("Enter");
  await asksAbout("third");
  expect(heard()).toContain(`With the refusal, they said: "${onCard}"`);
  expect(await why.count()).toBe(0);
  await card().getByRole("button", { name: "Deny", exact: true }).click();
  await posts().getByText("Done").waitFor();
  expect(heard().match(/With the refusal/g)).toHaveLength(2);
  expect(azure.judged).toHaveLength(1);
  expect(await written()).toEqual(["Count the pears"]);
});

test("a yes in words can hold for the conversation, but not for good", { tags: ["SAFE-30", "SAFE-3"] }, async () => {
  const [good, all] = ["You never have to ask me about it again", "Sure, anything there today"];
  const judge = reader({ [good]: { answer: "always", more: false }, [all]: { answer: "all", more: false } });
  const again: Call = { name: "web_fetch", args: { url: "https://first.invalid/b" } };
  await restartWith({ words: ["Done"], calls: [reads("first"), again], judge });
  await open();
  await send("Look at both");
  await asksAbout("first");
  await write(good);
  await page.getByRole("alert").getByText("Use the buttons of the question").waitFor();
  await asksAbout("first");
  await write(all, good);
  await page.getByText(`"${all}" was taken as a yes for this conversation.`).waitFor();
  await reply().getByText("Done").waitFor();
  expect(refusals()).toBe(0);
  expect(await written()).toEqual(["Look at both"]);
});

test("without a model that reads it, an answer is a message", { tags: ["SAFE-30"] }, async () => {
  await restartWith({ words: ["Done"], calls: [reads("first")], judge: () => "I think they agree" });
  await open();
  await send("Look at it");
  await asksAbout("first");
  await write("Well, if it has to be");
  await expect.poll(field).toBe("");
  await asksAbout("first");
  await card().getByRole("button", { name: "Allow once" }).click();
  // It waited until then.
  await expect.poll(written).toEqual(["Look at it", "Well, if it has to be"]);
});
