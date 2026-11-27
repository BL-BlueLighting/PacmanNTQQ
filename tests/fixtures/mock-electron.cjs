"use strict";

/*
 * Minimal Electron mock used only by integration tests. It exercises the
 * loader's injection paths without launching a real QQ/Electron process.
 */
const { EventEmitter } = require("events");

const app = new EventEmitter();
app.isReady = () => true;
app.whenReady = () => Promise.resolve();
app.exit = (code) => process.exit(code ?? 0);
app.quit = () => process.exit(0);
app.getPath = () => process.cwd();
app.setPath = () => {};
app.commandLine = {
  appendSwitch() {},
  getSwitchValue() {
    return "";
  },
  removeSwitch() {},
  hasSwitch() {
    return false;
  },
};

const schemes = new Set();
const protocol = {
  registerSchemesAsPrivileged(list) {
    for (const item of list) schemes.add(item.scheme);
  },
  isProtocolRegistered(scheme) {
    return schemes.has(scheme);
  },
};

const preloads = [];
const preloadScripts = [];
const sessionObj = new EventEmitter();
sessionObj.protocol = {
  isProtocolRegistered: (scheme) => schemes.has(scheme),
  handle: (scheme, handler) => {
    sessionObj.__handler = handler;
    schemes.add(scheme);
  },
};
sessionObj.setPreloads = (value) => {
  preloads.splice(0, preloads.length, ...value);
};
sessionObj.getPreloads = () => [...preloads];
sessionObj.getPreloadScripts = () => [...preloadScripts];

const session = {
  defaultSession: sessionObj,
  fromPartition: () => sessionObj,
  setPreloads: (value) => sessionObj.setPreloads(value),
  getPreloads: () => sessionObj.getPreloads(),
};

const ipcMain = new EventEmitter();
const handled = new Map();
ipcMain.handle = (channel, fn) => {
  handled.set(channel, fn);
};
ipcMain.handleOnce = ipcMain.handle;
ipcMain.removeHandler = (channel) => handled.delete(channel);

let nextId = 1;
class BrowserWindow extends EventEmitter {
  constructor(options = {}) {
    super();
    this.options = options;
    this.webContents = new EventEmitter();
    this.webContents.id = nextId++;
    this.webContents.session = sessionObj;
    this.webContents.isDestroyed = () => false;
    this.webContents.getURL = () => "";
    this.webContents.send = (channel, ...args) => {
      this.webContents.__lastSend = { channel, args };
    };
    this.webContents.executeJavaScript = (code) => {
      globalThis.__lastExecuteJavaScript = code;
      return Promise.resolve();
    };
    this.webContents.setWindowOpenHandler = () => {};
    this.webContents._getPreloadPaths = () => [];
    this.destroyed = false;
  }
  static getAllWindows() {
    return [];
  }
  static fromWebContents() {
    return null;
  }
  isDestroyed() {
    return this.destroyed;
  }
  loadURL() {
    return Promise.resolve();
  }
  loadFile() {
    return Promise.resolve();
  }
  show() {}
  focus() {}
  close() {
    this.destroy();
  }
  destroy() {
    this.destroyed = true;
    this.emit("closed");
  }
  setTitle() {}
}

const dialog = {
  showErrorBox(title, message) {
    console.log("MOCK_DIALOG_ERROR", title, message);
  },
  showMessageBoxSync(_window, options) {
    console.log("MOCK_DIALOG", options.title, options.message, options.detail);
    return 0;
  },
};
const shell = {
  openExternal: async () => {},
  openPath: async () => "",
  showItemInFolder() {},
};
const net = {
  fetch: async () => {
    throw new Error("net.fetch is not implemented in the mock");
  },
};

module.exports = {
  app,
  protocol,
  session,
  ipcMain,
  BrowserWindow,
  dialog,
  shell,
  net,
  contextBridge: {},
  ipcRenderer: {},
  webFrame: {},
};
