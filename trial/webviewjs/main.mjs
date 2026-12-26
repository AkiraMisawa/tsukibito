// Runs the server in the same Node process that owns the window.
import { Application, Notification } from "@webviewjs/webview";
import * as all from "@webviewjs/webview";
const port = process.env.TRIAL_PORT;
console.log("exports", Object.keys(all).join(" "));
if (!process.env.TRIAL_APART) await import("../../server/main.ts");
const app = new Application();
const window = app.createBrowserWindow({ title: "tsukibito", width: 1280, height: 860 });
const webview = window.createWebview({ url: `http://localhost:${port}/#requests` });
globalThis.keep = [app, window, webview, Notification];
app.run();
console.log("SHELL-STARTED", all.VERSION, all.getWebviewVersion());
// Results of a promise don't come back, so the page leaves its answer in the title of a variable first.
const page = (await import("node:fs")).readFileSync(new URL("../page.txt", import.meta.url), "utf8").trim().replace(/;$/, "");
setTimeout(() => webview.evaluateScript(`${page}.then((v) => (window.trial = v))`), 27000);
setTimeout(() => webview.evaluateScriptWithCallback("window.trial", (error, value) => console.log("PAGE", error ?? value)), 28000);
