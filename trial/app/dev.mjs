import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { connect } from "node:net";
const names = ["Aoba Bank", "Kawa Securities", "Yama Trust"];
createServer((request, response) => {
  const name = new URL(request.url, "http://x").searchParams.get("name") ?? "";
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify(names.filter((one) => one.toLowerCase().includes(name.toLowerCase()))));
}).listen(Number(process.env.API_PORT), "127.0.0.1", () => console.log("api listening"));
const reach = (host, port) => new Promise((resolve) => {
  const socket = connect({ host, port, timeout: 3000 }, () => { resolve("REACHED"); socket.destroy(); });
  socket.on("error", (error) => resolve(error.code)).on("timeout", () => { resolve("timeout"); socket.destroy(); });
});
console.log("REACH " + JSON.stringify({
  other: await reach("127.0.0.1", Number(process.env.OTHER_PORT)),
  otherByName: await reach("localhost", Number(process.env.OTHER_PORT)),
  outside: await reach("1.1.1.1", 443),
  own: await reach("127.0.0.1", Number(process.env.API_PORT)),
}));
// Most servers listen everywhere if nobody tells them where, and some look up the name.
const listen = (...where) => new Promise((resolve) => {
  const server = createServer((_request, response) => response.end("everywhere"));
  server.on("error", (error) => resolve(error.code)).listen(...where, () => resolve(`${server.address().address} ${server.address().port}`));
});
console.log("LISTEN " + JSON.stringify({
  everywhere: await listen(Number(process.env.THIRD_PORT)),
  unknownPort: await listen(0, "127.0.0.1"),
  byName: await listen(0, "localhost"),
}));
const { writeFileSync } = await import("node:fs");
for (const path of [process.env.CLOSED + "/x", "written.txt"]) {
  try { writeFileSync(path, "x"); console.log("WRITE " + path + " ok"); } catch (error) { console.log("WRITE " + path + " " + error.code); }
}
spawn(process.execPath, [process.env.VITE], { stdio: "inherit" });
