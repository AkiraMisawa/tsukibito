// Runs the server in the main process of Electron.
const { app, BrowserWindow, Tray, nativeImage } = require("electron");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const port = process.env.TRIAL_PORT;
const quit = app.quit.bind(app);
app.whenReady().then(async () => {
  console.log("versions", JSON.stringify(process.versions));
  await import(pathToFileURL(path.join(__dirname, "../../server/main.ts")).href);
  const window = new BrowserWindow({ width: 1280, height: 860 });
  window.webContents.on("did-finish-load", () => console.log("SHELL-LOADED"));
  await window.loadURL(`http://localhost:${port}/#requests`);
  const page = require("node:fs").readFileSync(path.join(__dirname, "../page.txt"), "utf8");
  setTimeout(async () => console.log("PAGE", await window.webContents.executeJavaScript(page)), 15000);
});
