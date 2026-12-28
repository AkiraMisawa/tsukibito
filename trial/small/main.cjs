const { app, BrowserWindow, WebContentsView } = require("electron");
const limit = (promise, ms = 3000) => Promise.race([promise, new Promise((r) => setTimeout(r, ms, "TIMEOUT"))]);
app.on("window-all-closed", () => {});
app.whenReady().then(async () => {
  for (const [name, options] of Object.entries({
    hidden: { show: false }, hiddenUnthrottled: { show: false, throttle: false }, shown: { show: true }, coveredView: { show: true, visible: false }, detached: { show: true, detached: true }, offscreen: { show: false, offscreen: true },
  })) {
    const window = new BrowserWindow({ show: options.show, width: 1200, height: 800 });
    window.setBounds({ x: 0, y: 0, width: 1200, height: 800 });
    const view = new WebContentsView({ webPreferences: { backgroundThrottling: options.throttle ?? true, offscreen: options.offscreen ?? false } });
    if (!options.detached) window.contentView.addChildView(view);
    view.setBounds({ x: 0, y: 0, width: 900, height: 600 });
    if (options.visible === false) view.setVisible(false);
    const page = view.webContents;
    await page.loadURL("data:text/html,<input id=name><button id=b onclick=\"this.textContent='clicked ' + document.querySelector('input').value\">b</button>");
    page.debugger.attach();
    const send = (m, p) => limit(page.debugger.sendCommand(m, p));
    const run = (code) => limit(page.executeJavaScript(code));
    const out = {};
    if (process.env.METRICS) out.metrics = await send("Emulation.setDeviceMetricsOverride", { width: 900, height: 600, deviceScaleFactor: 1, mobile: false });
    out.focus = await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    const click = async (id) => {
      const at = await run(`(({x,y,width,height}) => ({x:x+width/2,y:y+height/2}))(document.querySelector('${id}').getBoundingClientRect())`);
      const answers = [];
      for (const type of ["mousePressed", "mouseReleased"]) answers.push(await send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 }));
      return JSON.stringify(answers);
    };
    out.click1 = await click("#name");
    out.insert = await send("Input.insertText", { text: "kawa" });
    out.click2 = await click("#b");
    out.state = await run("JSON.stringify([innerWidth, innerHeight, document.visibilityState, document.hasFocus(), document.body.innerText])");
    const shot = await send("Page.captureScreenshot", { format: "png" });
    out.shot = shot === "TIMEOUT" ? shot : shot.data.length;
    const image = await limit(page.capturePage(undefined, { stayHidden: true, stayAwake: true }).catch((e) => e.message));
    out.capture = typeof image === "string" ? image : image.getSize();
    console.log("SMALL", name, JSON.stringify(out));
    window.destroy();
  }
  app.exit(0);
});
