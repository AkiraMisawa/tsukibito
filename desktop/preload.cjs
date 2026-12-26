// A page can't show its window again when it is hidden, so the app offers it. Used by web/useNotifications.ts
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktop", { show: () => ipcRenderer.send("show") });
