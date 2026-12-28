import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { JudgedSteps } from "../server/judgedSteps.ts";
import { Offers } from "../server/offers.ts";
import { PermissionStore } from "../server/permissionStore.ts";
import { placesAbove } from "../server/sites.ts";

let folder: string;
let judged: JudgedSteps;
let permissions: PermissionStore;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "tsukibito-offers-"));
  judged = new JudgedSteps(join(folder, "passed.json"));
  permissions = new PermissionStore(join(folder, "permissions.json"));
});

afterEach(() => rmSync(folder, { recursive: true }));

/** Offers that begin with what is saved, as after a start */
const offers = () => new Offers(join(folder, "offers.json"), judged, permissions);

function read(count: number, ...sites: string[]) {
  for (const site of sites) {
    for (let page = 1; page <= count; page++) {
      judged.add({ chatId: "old", step: { kind: "page", url: `https://${site}/${page}`, site }, reason: "It only reads" });
    }
  }
}

test("only sites of the same owner can be allowed together", { tags: ["SAFE-29"] }, () => {
  expect(placesAbove("wiki.example.com")).toEqual(["*.example.com"]);
  expect(placesAbove("a.b.example.co.jp")).toEqual(["*.b.example.co.jp", "*.example.co.jp"]);
  expect(placesAbove("wiki.bank.internal")).toEqual(["*.bank.internal"]);
  // Others can have the site next to it.
  for (const site of ["example.com", "example.co.jp", "example.github.io", "example.sharepoint.com", "wiki", "10.0.0.1"]) {
    expect(placesAbove(site)).toEqual([]);
  }
});

test("sites are offered together once that saves enough", { tags: ["SAFE-29"] }, () => {
  read(9, "wiki.example.com", "docs.example.com");
  read(1, "git.example.com", "news.example.org");
  expect(offers().list()).toEqual([]);
  read(1, "jira.example.com");
  const sites = ["docs.example.com", "git.example.com", "jira.example.com", "wiki.example.com"];
  expect(offers().list()).toEqual([{ target: "*.example.com", sites, pages: 20 }]);
  permissions.allow({ kind: "site", target: "*.example.com" });
  expect(offers().list()).toEqual([]);
});

test("where something was stopped or refused, nothing is offered", { tags: ["SAFE-29"] }, () => {
  read(10, "a.example.com", "b.example.com", "c.example.com", "a.example.org", "b.example.org", "c.example.org");
  expect(offers().list().map(({ target }) => target)).toEqual(["*.example.org", "*.example.com"]);
  const site = "d.example.com";
  judged.add({ chatId: "old", step: { kind: "page", url: `https://${site}/`, site }, reason: "No", stopped: "open" });
  expect(offers().list().map(({ target }) => target)).toEqual(["*.example.org"]);
  expect(offers().look("chat", "a.example.org")).toBe(true);
  expect(offers().of("chat")).toBeDefined();
  permissions.add("another", "refused:page:d.example.org");
  expect(offers().list()).toEqual([]);
  // Also what a conversation has already suggested
  expect(offers().of("chat")).toBeUndefined();
});

test("no more is offered than the sites need", { tags: ["SAFE-29"] }, () => {
  read(7, "a.risk.example.com", "b.risk.example.com", "c.risk.example.com", "wiki.example.com");
  expect(offers().list().map(({ target }) => target)).toEqual(["*.risk.example.com"]);
  expect(offers().look("chat", "wiki.example.com")).toBe(false);
  expect(offers().look("chat", "a.risk.example.com")).toBe(true);
  expect(offers().answer("chat", "allowed")).toBe(true);
  expect(permissions.always).toMatchObject([{ target: "*.risk.example.com" }]);
  // The rest is too little to ask again.
  expect(offers().list()).toEqual([]);
});

test("a conversation suggests a place once, until the user goes on", { tags: ["SAFE-29"] }, () => {
  read(7, "a.risk.example.com", "b.risk.example.com", "c.risk.example.com");
  expect(offers().look("first", "a.risk.example.com")).toBe(true);
  expect(offers().look("first", "a.risk.example.com")).toBe(false);
  expect(offers().look("second", "a.risk.example.com")).toBe(false);
  expect(offers().of("first")).toMatchObject({ target: "*.risk.example.com", pages: 21 });
  read(1, "d.risk.example.com");
  expect(offers().of("first")).toMatchObject({ target: "*.risk.example.com", pages: 22 });
  expect(offers().answer("first", "declined")).toBe(true);
  expect(offers().answer("first", "allowed")).toBe(false);
  expect(permissions.always).toEqual([]);
  expect(offers().of("first")).toMatchObject({ answer: "declined" });
  expect([offers().leave("first"), offers().leave("first")]).toEqual([true, false]);
  expect(offers().of("first")).toBeUndefined();
  // What the user has declined doesn't come back as a part of more. The settings still offer it.
  permissions.allow({ kind: "site", target: "*.risk.example.com" });
  permissions.takeBack({ kind: "site", target: "*.risk.example.com" });
  read(7, "x.example.com", "y.example.com", "z.example.com");
  expect(offers().look("third", "x.example.com")).toBe(false);
  expect(offers().list()).toHaveLength(1);
});

test("one entry takes the place of the sites that were allowed one by one", { tags: ["SAFE-17", "SAFE-29"] }, () => {
  const day = new Date().toISOString();
  const always = ["a.example.com", "b.example.com", "c.example.com", "a.example.org"].map((target) => ({
    ...{ kind: "site", target, since: day, uses: 8, last: day },
  }));
  writeFileSync(join(folder, "permissions.json"), JSON.stringify({ conversations: {}, always }));
  permissions = new PermissionStore(join(folder, "permissions.json"));
  expect(offers().list()).toMatchObject([{ target: "*.example.com", pages: 24 }]);
  permissions.allow({ kind: "site", target: "*.example.com" });
  expect(permissions.always.map(({ target }) => target)).toEqual(["a.example.org", "*.example.com"]);
});

test("what isn't used for 3 months ends by itself", { tags: ["SAFE-16", "SAFE-17"] }, () => {
  const ago = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const always = [
    { kind: "site", target: "wiki.example.com", since: ago(200), uses: 3, last: ago(89) },
    { kind: "tools", target: "shop", since: ago(200), uses: 3, last: ago(91) },
    { kind: "site", target: "old.example.org", since: ago(91), uses: 0, last: null },
  ];
  writeFileSync(join(folder, "permissions.json"), JSON.stringify({ conversations: {}, always }));
  permissions = new PermissionStore(join(folder, "permissions.json"));
  const names = (list: readonly { target: string }[]) => list.map(({ target }) => target);
  expect(names(permissions.always)).toEqual(["wiki.example.com"]);
  expect(names(permissions.unused)).toEqual(["shop", "old.example.org"]);
  expect(permissions.use({ kind: "tools", target: "shop" })).toBe(false);
  expect(permissions.allows({ kind: "site", target: "old.example.org" })).toBe(false);

  permissions.allow({ kind: "tools", target: "shop" });
  expect(permissions.use({ kind: "tools", target: "shop" })).toBe(true);
  permissions.takeBack({ kind: "site", target: "old.example.org" });
  expect(names(permissions.unused)).toEqual([]);
  expect(names(permissions.always)).toEqual(["wiki.example.com", "shop"]);
});
