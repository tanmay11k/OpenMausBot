const { contextBridge, ipcRenderer } = require("electron");

const versionArg = process.argv.find(arg => arg.startsWith("--omb-app-version="));
const appVersion = versionArg ? versionArg.slice("--omb-app-version=".length) : "";

if (location.protocol === "file:") {
  contextBridge.exposeInMainWorld("ombClient", {
    list: () => ipcRenderer.invoke("omb-client:list"),
    probe: (input) => ipcRenderer.invoke("omb-client:probe", input),
    connect: (payload) => ipcRenderer.invoke("omb-client:connect", payload),
    select: (id) => ipcRenderer.invoke("omb-client:select", id),
    remove: (id) => ipcRenderer.invoke("omb-client:remove", id),
    openExternal: (url) => ipcRenderer.invoke("omb-client:open-external", url),
  });
} else {
  contextBridge.exposeInMainWorld("ogb", {
    platform: process.platform,
    app: { version: appVersion },
    openExternal: (url) => ipcRenderer.invoke("omb-client:open-external", url),
    remoteClient: { active: true },
  });
}
