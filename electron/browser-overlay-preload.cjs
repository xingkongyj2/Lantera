const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("lanteraBrowserOverlay", {
  onState(cb) {
    if (typeof cb !== "function") return () => {};
    const handler = (_event, state) => cb(state);
    ipcRenderer.on("browser-overlay:state", handler);
    return () => ipcRenderer.removeListener("browser-overlay:state", handler);
  },
  stop() {
    return ipcRenderer.invoke("browser-pane-overlay:stop");
  },
});
