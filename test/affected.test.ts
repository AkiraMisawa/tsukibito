import { expect, test } from "vitest";
import { affectedTests, changedLines } from "./affected.ts";

const SOURCE = `import { a } from "a";
const address = "a";
const open = () => address;
beforeEach(() => {
  prepare();
});

test("opens", { tags: ["X-1"] }, () => {
  open();
});
test.each([
  ["b"],
  ["c"],
])("knows %s (all)", (letter) => {
  letter;
});
function prepare() {}
`;

test("a change repeats the tests that it affects", { tags: ["repo"] }, () => {
  const [opens, knows] = ["(^| )opens$", "(^| )knows .* \\(all\\)$"];
  expect(affectedTests(SOURCE, [9])).toEqual([opens]);
  expect(affectedTests(SOURCE, [12])).toEqual([knows]);
  // What a test uses, also by way of something else
  expect(affectedTests(SOURCE, [3])).toEqual([opens]);
  expect(affectedTests(SOURCE, [2])).toEqual([opens]);
  // What runs around each of them
  expect(affectedTests(SOURCE, [5])).toEqual([opens, knows]);
  expect(affectedTests(SOURCE, [17])).toEqual([opens, knows]);
  expect(affectedTests(SOURCE, [1, 7])).toEqual([]);
  expect(affectedTests('describe("doors", () => {\n  test("open", open);\n});', [2])).toEqual(["(^| )doors "]);
});

test("the lines of a change come from the diff", { tags: ["repo"] }, () => {
  const diff = ["@@ -1 +1 @@ test(", "-a", "+b", "@@ -5,2 +5,0 @@", "-c", "-d", "@@ -9,0 +8,3 @@", "+e"].join("\n");
  expect(changedLines(diff)).toEqual([1, 5, 8, 9, 10]);
});
