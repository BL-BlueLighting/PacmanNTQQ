"use strict";

const Module = require("node:module");
const electron = require(process.env.MOCK_ELECTRON_PATH);
const originalLoad = Module._load;

Module._load = function patchedLoad(request, parent, isMain) {
  if (request === "electron") return electron;
  return originalLoad.call(this, request, parent, isMain);
};
