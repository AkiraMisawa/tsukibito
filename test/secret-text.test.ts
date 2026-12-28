import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { expect, test, vi } from "vitest";
import { loadConfig } from "../server/config.ts";
import { readBody } from "../server/requestBody.ts";
import { MARK, SecretGuard } from "../server/secretGuard.ts";
import { findSecrets, isSecretFile } from "../server/secretText.ts";
import type { KeptSecret } from "../shared/secrets.ts";
import { write } from "./folders.ts";
import { home } from "./harness.ts";
import { PASSWORD_IN_JAPANESE } from "./multilingual.ts";

// Put together here, so that nobody who scans the repository takes them for real ones.
const LETTERS = "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8";
const KEY = ["-----BEGIN", "PRIVATE KEY-----\nMIIEvAIBADANBg\n-----END", "PRIVATE KEY-----"].join(" ");

const values = (text: string) => findSecrets(text).map(({ value }) => value);

test.for([
  ["DB_PASSWORD=correcthorse", "correcthorse"],
  ["export API_KEY='abc123def456'", "abc123def456"],
  ['{ "password": "p@ssw0rd!" }', "p@ssw0rd!"],
  ['{\\"clientSecret\\": \\"aB3~xyz.123\\"}', "aB3~xyz.123"],
  ['<add key="dbPassword" value="abc12345" />', "abc12345"],
  ["Server=db;User Id=sa;Password=S3cr3t!x;Encrypt=true", "S3cr3t!x"],
  ["mysql --password abc12345 --user kim", "abc12345"],
  ["postgres://kim:pa55@db.example.net/prices", "pa55"],
  ["Authorization: Bearer abcdefghijklmnop1234", "abcdefghijklmnop1234"],
  ["the password is S3cr3t99.", "S3cr3t99"],
  [PASSWORD_IN_JAPANESE, "S3cr3t99"],
  [`a ghp_${LETTERS} b`, `ghp_${LETTERS}`],
  [`https://example.net/?key=AIza${LETTERS.slice(0, 35)}`, `AIza${LETTERS.slice(0, 35)}`],
  [`eyJ${LETTERS}.eyJ${LETTERS}.${LETTERS}`, `eyJ${LETTERS}.eyJ${LETTERS}.${LETTERS}`],
  [`before\n${KEY}\nafter`, KEY],
] as const)("finds the secret in %s", { tags: ["SAFE-13"] }, ([text, secret]) => {
  expect(values(text)).toEqual([secret]);
});

test.for([
  "password: string",
  "const token = await getToken();",
  "password = config.db.password",
  "readonly password: Uint8Array;",
  "API_TOKEN = os.environ['X1']",
  'nextPageToken: "CAUQAA12"',
  "PublicKeyToken=b77a5c561934e089",
  "MAX_TOKENS=4000",
  "password: ${{ secrets.X1 }}",
  "Password=${env:DB_1}",
  'token: "your-token-123"',
  "token = tokens[0]",
  "curl http://localhost:4321/a@b",
  "The password took about 5 seconds to check.",
  "data:image/png;base64,iVBORw0KGgo",
])("takes nothing in %s for a secret", { tags: ["SAFE-13"] }, (text) => {
  expect(values(text)).toEqual([]);
});

test("knows the files that hold nothing but secrets by their names", { tags: ["SAFE-12"] }, () => {
  const secret = [".env", "a/.env.local", "C:\\Users\\kim\\.ssh\\id_rsa", "server.key", "store.p12", ".netrc", "credentials.json", "secrets.yaml"];
  const others = [".env.example", "id_rsa.pub", "keys.ts", "key", "environment.md", "secrets.ts", ".npmrc"];
  expect([...secret, ...others].filter(isSecretFile)).toEqual(secret);
});

test("hides secrets in every form of request without changing the rest", { tags: ["SAFE-13"] }, async () => {
  vi.stubEnv("SHOP_PASS", "correct horse battery");
  vi.stubEnv("SHOP_USER", "kim.example");
  vi.stubEnv("SHOP_ID", "shop-1234");
  const servers = { shop: { command: "shop", args: ["${env:SHOP_USER}", "${env:SHOP_ID}"] } };
  write("other/config.json", JSON.stringify({ mcpServers: servers }));
  const told: string[] = [];
  const guard = new SecretGuard(join(home, "other"), loadConfig(join(home, "other")), (id) => told.push(id));
  const hide = async (request: unknown) => JSON.parse(await guard.hide("chat", JSON.stringify(request)));
  const pack = (text: string) => Buffer.from(text).toString("base64");
  const file = (media_type: string, text: string) => ({ source: { type: "base64", media_type, data: pack(text) } });

  expect(
    await hide({
      system: "It is correct horse battery, says kim.example of shop-1234",
      messages: [
        { role: "user", content: [file("text/plain", "token=abc123def"), file("image/png", "token=abc123def")] },
        { role: "user", content: `data:text/csv;base64,${pack("token=abc123def")}` },
        { role: "user", content: `data:image/png;base64,${pack("token=abc123def")}` },
        // Only the model can tell whether it has changed.
        { role: "user", content: [{ type: "thinking", thinking: "token=abc123def", signature: "token=abc123def" }] },
      ],
    }),
  ).toEqual({
    system: `It is ${MARK}, says kim.example of ${MARK}`,
    messages: [
      { role: "user", content: [file("text/plain", `token=${MARK}`), file("image/png", "token=abc123def")] },
      { role: "user", content: `data:text/csv;base64,${pack(`token=${MARK}`)}` },
      { role: "user", content: `data:image/png;base64,${pack("token=abc123def")}` },
      { role: "user", content: [{ type: "thinking", thinking: "token=abc123def", signature: "token=abc123def" }] },
    ],
  });
  expect(guard.list().map(({ kind, place }) => [kind, place])).toEqual([
    ["token", "token"],
    ["variable", "SHOP_ID"],
    ["variable", "SHOP_PASS"],
  ]);
  expect(told).toEqual(["chat", "chat", "chat"]);

  // What the model has made up itself is nothing new to it.
  const made = [
    { role: "assistant", content: "I use password=abc12345 for the test" },
    { type: "function_call", arguments: JSON.stringify({ text: "password: xyz98765" }) },
    { role: "user", content: "password=abc12345, password=xyz98765 and password=qrs45678" },
  ];
  expect((await hide({ input: made })).input).toEqual([
    ...made.slice(0, 2),
    { role: "user", content: `password=abc12345, password=xyz98765 and password=${MARK}` },
  ]);

  const untouched = '{ "n": 1.0,  "text": "nothing" }';
  expect(await guard.hide("chat", untouched)).toBe(untouched);
  expect(await guard.hide(null, "not JSON, token=abc123def")).toBe(`not JSON, token=${MARK}`);
});

test("the list says nothing about the secret and stays short", { tags: ["SAFE-15"] }, async () => {
  const folder = join(home, "other");
  write("other/config.json", "{}");
  const open = () => new SecretGuard(folder, loadConfig(folder), () => {});
  const guard = open();
  // A hash that is kept instead never has these letters.
  await guard.hide("first", '"password=xyz12345"');
  await guard.hide("first", '"password=xyz12345"');
  const [first] = guard.list() as [KeptSecret];
  expect(guard.list()).toHaveLength(1);
  expect(guard.setHarmless(first.id, true)).toBe(true);
  expect(guard.setHarmless("unknown", true)).toBe(false);
  await Promise.all(Array.from({ length: 205 }, (_, n) => guard.hide(`chat${n}`, `"password=wxyz${1000 + n}"`)));
  expect(readFileSync(join(folder, "secrets.json"), "utf8")).not.toMatch(/xyz12345|wxyz1\d{3}/);

  const again = open();
  expect(again.list()).toHaveLength(201);
  expect(again.list("chat204")).toHaveLength(1);
  expect(await again.hide("second", '"password=xyz12345"')).toBe('"password=xyz12345"');
  again.forget("chat204");
  again.forget("first");
  expect(again.list("chat204")).toEqual([]);
  expect(again.list("first")).toMatchObject([{ id: first.id, harmless: true }]);
});

test("a request that the app can't read is not sent", { tags: ["SAFE-13"] }, () => {
  expect(readBody(gzipSync("token"), "gzip")).toBe("token");
  expect(readBody(Buffer.from("token"), undefined)).toBe("token");
  expect(() => readBody(Buffer.from("token"), "secret")).toThrow("compressed with secret");
});
