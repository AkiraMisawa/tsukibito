import { expect, test } from "vitest";
import { open, page, send } from "./browser.ts";
import { get, host, restartWith } from "./harness.ts";
import { begin, keep, pane, talk } from "./results.ts";

const diagram = (title: string) => `# ${title}
stage Compute
  loader Loader | Checks the prices | Python
  worker Risk run | Takes the next job | Python
loader -> worker | jobs
`;
const NIGHT = "The nightly run";
const AGAIN = "The recalculation";

const beginWithTwo = () => begin(keep("night.diagram", diagram(NIGHT)), keep("again.diagram", diagram(AGAIN)));
const drawing = (name: string) => pane().getByRole("group", { name });
const openIt = async (name: string) => {
  await talk().getByRole("link", { name: new RegExp(`^${name}`) }).click();
  await drawing(name).getByText("Loader").waitFor();
};
const hasNotes = async (name: string) => (await drawing(name).getByText("Checks the").count()) > 0;
const check = (name: string) => pane().getByRole("checkbox", { name });
const always = () => pane().getByRole("button", { name: "From now on, too" });
const kept = async () => {
  const { diagramsForWork = {}, diagramsToShow = {} } = (await get<{ values: Record<string, object> }>("/api/settings")).values;
  return { work: diagramsForWork, show: diagramsToShow };
};

test("all diagrams look from now on as the user has chosen it for one", { tags: ["PROJ-63"] }, async () => {
  await beginWithTwo();
  await openIt(NIGHT);
  expect(await always().count()).toBe(0);
  await check("Explanations").uncheck();
  await always().waitFor();
  await pane().getByText("Only this diagram looks like that.").waitFor();
  // Nothing is remembered by itself, but the app sees that it is the second time.
  await openIt(AGAIN);
  await expect.poll(() => hasNotes(AGAIN)).toBe(true);
  await check("Explanations").uncheck();
  await pane().getByText(`You have chosen the same for “${NIGHT}”.`).waitFor();
  expect(await kept()).toEqual({ work: {}, show: {} });
  await check("Explanations").check();
  await expect.poll(() => always().count()).toBe(0);

  await openIt(NIGHT);
  await always().click();
  await pane().getByText("“For work” now begins like this for every diagram: without explanations.").waitFor();
  expect(await kept()).toEqual({ work: { notes: false }, show: {} });

  // What the user has chosen for the other one still counts there.
  await openIt(AGAIN);
  await expect.poll(() => hasNotes(AGAIN)).toBe(true);
  await always().click();
  await pane().getByText("with explanations.").waitFor();
  expect(await kept()).toEqual({ work: {}, show: {} });
  await pane().getByRole("button", { name: "Undo" }).click();
  await always().waitFor();
  expect(await kept()).toEqual({ work: { notes: false }, show: {} });

  // A look to show others is another matter.
  await pane().getByRole("button", { name: "To show others" }).click();
  await expect.poll(() => always().count()).toBe(0);
  await expect.poll(() => hasNotes(AGAIN)).toBe(true);
});

test("the user can say in words that they want it from now on", { tags: ["PROJ-63"] }, async () => {
  const project = await beginWithTwo();
  await restartWith({
    words: ["Fine"],
    judge: () => JSON.stringify({ look: { A: { notes: false } }, always: true, said: "There are no explanations now" }),
  });
  await openIt(NIGHT);
  await drawing(NIGHT).getByRole("button", { name: "Loader" }).click();
  await send("Never any explanations");
  const status = page.locator("footer").getByRole("status");
  await status.getByText("There are no explanations now All diagrams are drawn like that from now on.").waitFor();
  expect(await kept()).toEqual({ work: { notes: false }, show: {} });
  await openIt(AGAIN);
  await expect.poll(() => hasNotes(AGAIN)).toBe(false);

  // One click undoes both.
  await status.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => hasNotes(AGAIN)).toBe(true);
  expect(await kept()).toEqual({ work: {}, show: {} });
  const { projects } = await host.agent;
  expect(projects.files(project).every(({ look }) => look === undefined)).toBe(true);
});

test("the settings show how diagrams look, and what the user wants in them", { tags: ["PROJ-64"] }, async () => {
  await open();
  await page.goto(new URL("#settings/diagrams", page.url()).href);
  const look = (name: string) => page.getByRole("region", { name, exact: true });
  const show = look("To show others");
  expect(await look("For work").getByRole("button", { name: "Reset" }).count()).toBe(0);
  await show.getByRole("combobox", { name: "Colours" }).selectOption("stage");
  await show.getByText("Saved").waitFor();
  await show.getByRole("checkbox", { name: "Technology" }).check();
  await expect.poll(kept).toEqual({ work: {}, show: { colours: "stage", tech: true } });
  // The usual one isn't kept.
  await show.getByRole("checkbox", { name: "Technology" }).uncheck();
  await expect.poll(kept).toEqual({ work: {}, show: { colours: "stage" } });
  await show.getByRole("button", { name: "Reset" }).click();
  await expect.poll(kept).toEqual({ work: {}, show: {} });
  await expect.poll(() => show.getByRole("combobox", { name: "Colours" }).inputValue()).toBe("main");

  const wishes = page.getByRole("textbox", { name: "What you want in diagrams" });
  await wishes.fill("At most ten parts");
  await wishes.blur();
  await expect.poll(async () => (await get<{ values: object }>("/api/settings")).values).toMatchObject({ diagramWishes: "At most ten parts" });

  // A search leaves what it finds.
  await page.getByRole("searchbox").fill("Diagrams for work");
  await expect.poll(() => show.count()).toBe(0);
  await look("For work").waitFor();
});
