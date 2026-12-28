import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { readSpreadsheet } from "../server/spreadsheets.ts";
import { page } from "./browser.ts";
import { app, changeSetting, home, ORIGIN } from "./harness.ts";
import { begin, keep, pane, talk, versions } from "./results.ts";

const REPORT = "# Pears & plums\n\nSee [the table](files/count.csv).\n\n| Shelf | Boxes |\n|---|---|\n| West | 4 |\n";

const press = (name: string | RegExp) => pane().getByRole("button", { name }).click();
/** What the menu says about the file that was put into the folder */
const status = () => pane().getByRole("group", { name: "Hand over" }).getByRole("status").innerText();

function addShared(): string {
  const folder = join(home, "shared folder");
  mkdirSync(folder);
  return folder;
}

test("the user hands results over", { tags: ["PROJ-43"] }, async () => {
  await begin(
    keep("report.md", REPORT),
    keep("report.md", REPORT.replace("4", "5")),
    keep("count.csv", "Shelf,Boxes,Sum\n007,4,=1+1\n"),
    keep("notes.txt", "Four"),
    keep("notes.txt", "Five"),
  );
  await talk().getByRole("link", { name: "Pears & plums" }).click();
  await press("Hand over");
  await pane().getByRole("link", { name: "Choose a shared folder" }).waitFor();
  const saved = page.waitForEvent("download");
  await press(/^Save report\.html/);
  const download = await saved;
  expect(download.suggestedFilename()).toBe("report.html");
  const html = readFileSync(await download.path(), "utf8");
  expect(html).toContain("<title>Pears &#38; plums</title>");
  expect(html).toMatch(/<td [^>]*>5<\/td>/);
  // It would lead nowhere.
  expect(html).not.toContain("<a ");
  await page.keyboard.press("Escape");

  const folder = addShared();
  await changeSetting("handOverFolder", folder);
  writeFileSync(join(folder, "report.html"), "Of somebody else");
  await versions().selectOption("1");
  await press("Hand over");
  await press(/^Put report\.html/);
  await expect.poll(status).toBe("There is already a report.html. Replace it");
  expect(readdirSync(folder)).toEqual(["report.html"]);
  expect(readFileSync(join(folder, "report.html"), "utf8")).toBe("Of somebody else");
  await press("Replace it");
  await expect.poll(status).toBe(`It is in ${join(folder, "report.html")}.`);
  expect(readFileSync(join(folder, "report.html"), "utf8")).toMatch(/<td [^>]*>4<\/td>/);
  await page.keyboard.press("Escape");
  await press("Hand over");
  await expect.poll(() => pane().getByText("It is in").count()).toBe(0);
  await page.keyboard.press("Escape");
  // A comparison is nothing to hand over.
  await versions().selectOption("2");
  await press("What changed");
  await expect.poll(() => pane().getByRole("button", { name: "Hand over" }).count()).toBe(0);

  const put = async (name: string, as: string) => {
    await page.keyboard.press("Escape");
    await talk().getByRole("link", { name }).click();
    await pane().getByRole("heading", { name }).waitFor();
    await press("Hand over");
    await press(`Put ${as} into the shared folder`);
    await expect.poll(status).toBe(`It is in ${join(folder, as)}.`);
    return readFileSync(join(folder, as));
  };
  // Neither a number nor a formula has come out of a text.
  const sheet = await put("count.csv", "count.xlsx");
  expect(await readSpreadsheet(sheet, true)).toBe("Shelf,Boxes,Sum\n007,4,'=1+1");
  expect((await put("notes.txt", "notes.txt")).toString()).toBe("Five");
  expect(await pane().getByRole("button", { name: /^Save notes/ }).count()).toBe(0);
});

test("nothing goes elsewhere, and a failure leaves what is there", { tags: ["PROJ-43"] }, async () => {
  const put = async (name: string, replace = false) => {
    const query = new URLSearchParams({ name, replace: String(replace) });
    const response = await app.request(`${ORIGIN}/api/hand-over?${query}`, { method: "PUT", body: "Four" });
    return response.json();
  };
  expect(await put("a.txt")).toEqual({ error: { code: "bad-request" } });
  const folder = addShared();
  await changeSetting("handOverFolder", folder);
  for (const name of ["", "..", "../a.txt", "b/a.txt", "b\\a.txt", ".hidden", "a:b"]) {
    expect(await put(name)).toEqual({ error: { code: "bad-request" } });
  }
  mkdirSync(join(folder, "a.txt"));
  expect(await put("a.txt", true)).toEqual({
    error: { code: "hand-over-failed", detail: expect.stringContaining("a.txt") },
  });
  expect(readdirSync(folder)).toEqual(["a.txt"]);
  await changeSetting("handOverFolder", join(folder, "gone"));
  expect(await put("a.txt")).toEqual({
    error: { code: "hand-over-folder-missing", detail: join(folder, "gone") },
  });
});
