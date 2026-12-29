// What a page can't do by itself. Used by web/desktop.ts
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktop", {
  /** Shows the window again when it is hidden. */
  show: () => ipcRenderer.send("show"),
  /** Takes the keyboard back from a page that an expert has opened. */
  focus: () => ipcRenderer.send("focus"),
  /** Shows a page that an expert has opened at this place of the window, or nowhere. */
  place: (id, bounds) => ipcRenderer.send("place", id, bounds),
  /** What such a page looks like now, as the address of a picture */
  still: (id) => ipcRenderer.invoke("still", id),
});
