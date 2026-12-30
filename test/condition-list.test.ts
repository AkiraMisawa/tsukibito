import { expect, test } from "vitest";
import { listConditions, withConditions } from "../server/conditionList.ts";
import type { Condition, Evidence, Verification } from "../shared/conditions.ts";

const seen: Evidence = { id: "a/1", holds: true, said: "1,204 compared,\nnone differs", at: "2026-01-05T10:00:00Z", files: {} };
const condition = (what: string, evidence?: Partial<Evidence>): Condition => ({
  ...{ id: what, what, from: { user: true } },
  ...(evidence && { evidence: [{ ...seen, ...evidence }] }),
});
const about = (conditions: Condition[], dropped: string[] = []): Verification => ({ needed: true, conditions, dropped });

test("only what is verified gets a tick", { tags: ["DEV-46"] }, () => {
  const all = [
    condition("The prices stay", {}),
    condition("It finishes", { holds: false, said: "It stops after 2 trades" }),
    condition("There is no step", { outdated: true }),
    condition("The page shows it"),
  ];
  expect(listConditions(about(all, ["It doesn't get slower"]))!.split("\n")).toEqual([
    "- [x] The prices stay: 1,204 compared, none differs",
    "- [ ] It finishes: It stops after 2 trades",
    "- [ ] There is no step",
    "- [ ] The page shows it",
    "- ~~It doesn't get slower~~",
  ]);
  expect(listConditions(about([]))).toBeNull();
});

test("the expert says the conditions in the language of the description, but sets no ticks", { tags: ["DEV-46"] }, () => {
  const all = about([condition("The prices stay", {}), condition("The page shows it")], ["It doesn't get slower"]);
  const lines = [
    { condition: "The page  shows it", line: "SEEN" },
    { condition: "The prices stay", line: "NONE\nDIFFERS" },
  ];
  expect(() => listConditions(all, lines)).toThrow("in_its_language has no line for: It doesn't get slower");
  const complete = [...lines, { condition: "It doesn't get slower", line: "SPEED" }];
  expect(listConditions(all, complete)).toBe("- [x] NONE DIFFERS\n- [ ] SEEN\n- ~~SPEED~~");
});

test("a description without a list gets one at its end", { tags: ["DEV-46"] }, () => {
  const [begin, end] = withConditions("", "- [x] A").split("\n- [x] A\n") as [string, string];
  expect(withConditions("Why\n", "- [x] A")).toBe(`Why\n\n${begin}\n- [x] A\n${end}`);
  // Somebody has deleted a part of it. The next one still replaces only the list.
  for (const rest of [`Why\n\n- [x] A\n${end}\n\nMore`, `Why\n\n${begin}\n- [x] A\n\nMore`]) {
    const again = withConditions(rest, "- [x] B");
    expect(again).toBe(`${rest}\n\n${begin}\n- [x] B\n${end}`);
    expect(withConditions(again, "- [x] C")).toBe(`${rest}\n\n${begin}\n- [x] C\n${end}`);
  }
});
