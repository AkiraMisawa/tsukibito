const { app, net } = require("electron");
const { createServer } = require("node:http");
const { execFileSync, execFile } = require("node:child_process");
app.whenReady().then(async () => {
  const server = createServer((_, response) => setTimeout(() => response.end("{}"), 6000)).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/latest.json`;
  const ask = async (name) => {
    const began = Date.now();
    const said = await net.fetch(url, { cache: "no-store" }).then(({ status }) => status, (error) => `FAILED ${error}`);
    console.log(`PROBE ${name}: ${said} after ${Date.now() - began} ms`);
  };
  await ask("nothing happens");
  for (const [index, name] of ["Loopback Pseudo-Interface 1", "vEthernet (nat)"].entries()) {
    const asked = ask(`an address is added to ${name}`);
    await new Promise((resolve) => setTimeout(resolve, 500));
    execFile("netsh", ["interface", "ipv4", "add", "address", name, `10.99.${index}.9`, "255.255.255.0"], (error, out) => console.log("PROBE netsh", error?.message ?? "ok", out.trim()));
    await asked;
  }
  app.quit();
});
