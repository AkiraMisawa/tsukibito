// The window and the server in one app. Closing the window leaves it in the notification area.
const { app, BrowserWindow, Tray, Menu, nativeImage } = require("electron");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");
if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(async () => {
  const started = Date.now();
  await import(pathToFileURL(join(__dirname, "server/main.ts")).href);
  let window;
  const show = () => {
    window ??= new BrowserWindow({ width: 1280, height: 860, title: "tsukibito", autoHideMenuBar: true });
    window.on("closed", () => (window = undefined));
    window.loadURL("http://localhost:4321").then(() => console.log(`SHOWN ${Date.now() - started} ms, Node ${process.versions.node}, Chromium ${process.versions.chrome}, packaged ${app.isPackaged}`));
  };
  show();
  app.on("second-instance", show);
  app.on("window-all-closed", () => {});
});
