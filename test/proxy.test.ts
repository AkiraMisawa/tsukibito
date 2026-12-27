import { once } from "node:events";
import { createServer } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import { getGlobalDispatcher, setGlobalDispatcher } from "undici";
import { expect, onTestFinished, test, vi } from "vitest";
import { useProxyOfEnvironment } from "../server/proxy.ts";

test("goes through the proxy of the environment, except to this computer", { tags: ["CONF-24"] }, async () => {
  const before = getGlobalDispatcher();
  const target = createServer((_, response) => void response.end("reached")).listen(0, "127.0.0.1");
  const asked: string[] = [];
  const proxy = createServer().listen(0, "127.0.0.1");
  proxy.on("connect", ({ url }, socket: Socket) => {
    asked.push(url!);
    const there = connect((target.address() as AddressInfo).port, "127.0.0.1", () => {
      socket.write("HTTP/1.1 200 OK\r\n\r\n");
      socket.pipe(there).pipe(socket);
    });
    for (const end of [socket, there]) end.on("error", () => {});
  });
  await Promise.all([target, proxy].map((server) => once(server, "listening")));
  onTestFinished(async () => {
    await getGlobalDispatcher().destroy();
    setGlobalDispatcher(before);
    for (const server of [target, proxy]) server.close();
  });
  const portOf = (server: typeof target) => (server.address() as AddressInfo).port;
  for (const name of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"]) {
    vi.stubEnv(name, `http://127.0.0.1:${portOf(proxy)}`);
  }
  onTestFinished(() => void vi.unstubAllEnvs());

  useProxyOfEnvironment({ NO_PROXY: "other.example" });
  const load = async (url: string) => (await fetch(url)).text();
  expect(await load("http://model.example/")).toBe("reached");
  expect(await load(`http://127.0.0.1:${portOf(target)}/`)).toBe("reached");
  await expect(load("http://other.example/")).rejects.toThrow();
  // Some models of Copilot are reached this way.
  const socket = new WebSocket("ws://socket.example/");
  await once(socket, "error");
  expect(asked).toEqual(["model.example:80", "socket.example:80"]);
});
