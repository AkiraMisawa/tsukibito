// Opens the server in a hidden view of Electron, and operates it as an expert would.
const { app, BrowserWindow, WebContentsView, session } = require("electron");
const { cpSync, mkdtempSync, realpathSync, writeFileSync, mkdirSync } = require("node:fs");
const { createServer } = require("node:http");
const { createSocket } = require("node:dgram");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { execFileSync } = require("node:child_process");
const result = { platform: `${process.platform} ${require("node:os").release()}`, chrome: process.versions.chrome };
const log = [];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(what, name, limit = 8_000) {
  const end = Date.now() + limit;
  for (;;) {
    const value = await Promise.resolve().then(what).catch(() => null);
    if (value) return value;
    if (Date.now() > end) throw new Error(`waited in vain for ${name}`);
    await wait(100);
  }
}
setTimeout(() => {
  console.log("RESULT " + JSON.stringify({ ...result, failed: "out of time" }, null, 2));
  app.exit(1);
}, 50_000);
app.whenReady().then(async () => {
  const { start } = await import("./sandbox.mjs");
  let server;
  try {
    // Stands for the app and for other servers of the user. Nothing may arrive here.
    const arrived = [];
    const other = createServer((request, response) => {
      arrived.push(request.url);
      response.setHeader("access-control-allow-origin", "*").end("other");
    });
    await new Promise((resolve) => other.listen(0, "127.0.0.1", resolve));
    const otherPort = other.address().port;
    const udp = createSocket("udp4").on("message", () => arrived.push("udp"));
    await new Promise((resolve) => udp.bind(0, "127.0.0.1", resolve));

    const directory = join(realpathSync(mkdtempSync(join(tmpdir(), "copy-"))), "app");
    cpSync(join(__dirname, "app"), directory, { recursive: true });
    const closed = realpathSync(mkdtempSync(join(tmpdir(), "closed-")));
    const node = process.env.NODE_PROGRAM ?? process.execPath;
    const began = Date.now();
    server = await start([node, "dev.mjs"], {
      directory, say: (text) => log.push(text),
      env: { OTHER_PORT: String(otherPort), CLOSED: closed, VITE: process.env.VITE },
    });
    const origin = `http://localhost:${server.port}`;
    await until(async () => (await fetch(origin)).ok, "the server");
    result.startedAfterMs = Date.now() - began;
    result.server = JSON.parse(/REACH (.*)/.exec(log.join(""))[1]);
    result.listens = JSON.parse(/LISTEN (.*)/.exec(log.join(""))[1]);
    // From another computer, as far as one can tell from here.
    if (process.platform === "darwin") {
      const { address } = Object.values(require("node:os").networkInterfaces()).flat().find(({ family, internal }) => family === "IPv4" && !internal) ?? {};
      const ask = (host) => fetch(`http://${host}:${server.ports.THIRD_PORT}`, { signal: AbortSignal.timeout(3000) }).then(() => "REACHED", (error) => error.cause?.code ?? error.name);
      result.everywhereFromHere = await ask("127.0.0.1");
      result.everywhereFromOutside = address ? await ask(address) : "no address";
    }
    result.writes = [...log.join("").matchAll(/WRITE (.*)/g)].map(([, one]) => one.replace(closed, "CLOSED"));

    const pane = session.fromPartition("pane");
    const limited = process.env.UNLIMITED !== "1";
    if (limited) pane.webRequest.onHeadersReceived((details, answer) => {
      answer({ responseHeaders: { ...details.responseHeaders, "connection-allowlist": ["(response-origin)"] } });
    });
    const window = new BrowserWindow({ show: false, width: 1200, height: 800 });
    const view = new WebContentsView({ webPreferences: { session: pane, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    // The screen that Linux pretends to have makes the window as small as a pixel at first.
    window.setBounds({ x: 0, y: 0, width: 1200, height: 800 });
    window.contentView.addChildView(view);
    view.setBounds({ x: 0, y: 0, width: 900, height: 600 });
    const page = view.webContents;
    page.on("console-message", ({ message, level }) => log.push(`CONSOLE ${level} ${message}\n`));
    await page.loadURL(origin);
    const run = (code) => page.executeJavaScript(code);
    await until(() => run(`document.querySelectorAll("li").length === 3`), "the rows");
    result.pageShows = await run(`document.body.innerText`);

    page.debugger.attach();
    const send = (method, params) => page.debugger.sendCommand(method, params);
    const box = async (selector) => run(`(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);
    const click = async (selector) => {
      const at = await box(selector);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
    };
    // Otherwise a page that nobody looks at has no focus.
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    // A click before the first picture of the page gets lost.
    result.firstPicture = await run(`Promise.race([new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done("drawn")))), new Promise((done) => setTimeout(done, 3000, "nothing drawn"))])`);
    await click("#name");
    await send("Input.insertText", { text: "kawa" });
    result.typed = await run(`document.querySelector("#name").value`);
    result.seen = await run(`JSON.stringify([innerWidth, innerHeight, document.visibilityState, document.hasFocus(), document.activeElement.id])`);
    await click("#find");
    await until(() => run(`document.querySelectorAll("li").length === 1`), "the row that was looked for");
    result.afterClick = await run(`document.querySelector("li").textContent`);

    await run(`window.stays = true`);
    writeFileSync(join(directory, "text.js"), 'export const heading = "Limits of today";');
    await until(() => run(`document.querySelector("#title").textContent === "Limits of today"`), "the change", 15_000).then(
      async () => (result.changeShows = (await run(`window.stays`)) ? "without a reload" : "with a reload"),
      ({ message }) => (result.changeShows = message),
    );
    const { nodes } = await send("Accessibility.getFullAXTree");
    result.readAsText = nodes.filter((node) => !node.ignored && ["heading", "textbox", "button", "listitem"].includes(node.role?.value)).map((node) => `${node.role.value} ${node.name?.value ?? ""}`);
    // Page.captureScreenshot never answers for a view that isn't on the screen.
    const picture = (await page.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG();
    writeFileSync(process.env.PICTURE ?? join(__dirname, "page.png"), picture);
    result.pictureBytes = picture.length;

    result.pageReaches = await run(`(async () => {
      const other = "http://127.0.0.1:${otherPort}";
      const tried = (promise) => Promise.race([promise.then(() => "REACHED", (error) => error.name), new Promise((resolve) => setTimeout(resolve, 3000, "nothing"))]);
      const answer = {
        fetch: await tried(fetch(other + "/fetch")),
        noCors: await tried(fetch(other + "/no-cors", { mode: "no-cors" })),
        beacon: navigator.sendBeacon(other + "/beacon"),
        image: await tried(new Promise((resolve, reject) => Object.assign(new Image(), { onload: resolve, onerror: () => reject(new Error()), src: other + "/image" }))),
        socket: await tried(new Promise((resolve, reject) => { const one = new WebSocket("ws://127.0.0.1:${otherPort}/socket"); one.onopen = resolve; one.onerror = () => reject(new Error()); })),
        worker: await tried(new Promise((resolve, reject) => { const one = new Worker(URL.createObjectURL(new Blob(["fetch('" + other + "/worker').then(() => postMessage(1), () => postMessage(0))"]))); one.onmessage = ({ data }) => data ? resolve() : reject(new Error()); })),
        own: await tried(fetch("/api/limits")),
      };
      const peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:127.0.0.1:${udp.address().port}" }] });
      peer.createDataChannel("x");
      await peer.setLocalDescription(await peer.createOffer()).catch(() => {});
      const frame = Object.assign(document.createElement("iframe"), { src: other + "/frame" });
      document.body.append(frame);
      await new Promise((resolve) => setTimeout(resolve, 2500));
      return answer;
    })()`);
    // Goes to another page, as a link does.
    page.on("will-navigate", () => (result.linkIsNoticed = "will-navigate"));
    page.on("did-fail-load", (_event, _code, name, address, isMain) => isMain && (result.linkIsNoticed = `${name} ${address.replace(/\d+\/link/, "OTHER/link")}`));
    await run(`location.href = "http://127.0.0.1:${otherPort}/link"`).catch(() => {});
    await wait(1500);
    result.addressAfterLink = page.getURL().replace(String(server.port), "PORT").replace(String(otherPort), "OTHER");
    result.arrivedElsewhere = arrived;
  } catch (error) {
    result.failed = error.stack;
  }
  if (server) {
    await server.stop();
    result.portAfterStop = await fetch(`http://localhost:${server.port}`).then(() => "STILL THERE", (error) => error.cause?.code ?? error.message);
    if (process.platform !== "win32") {
      await wait(500);
      result.leftRunning = execFileSync("ps", ["-eo", "pid,args"]).toString().split("\n").filter((line) => /dev\.mjs|vite\.js/.test(line) && !/main\.cjs/.test(line)).map((line) => line.slice(0, 160));
    }
  }
  console.log("RESULT " + JSON.stringify(result, null, 2));
  console.log("LOG " + log.join("").slice(0, 6000));
  app.exit(result.failed ? 1 : 0);
});
