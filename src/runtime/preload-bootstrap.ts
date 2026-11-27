import path from "node:path";
import { ipcMain } from "electron";
import type { PreloadBootstrapConfig, RuntimeConfig } from "../shared/types.js";
import { IPC_BOOTSTRAP } from "../shared/constants.js";
import { buildRendererBootConfig } from "./boot-config.js";
import { loaderRendererUrl } from "./protocol.js";

export function buildPreloadBootstrap(runtime: RuntimeConfig): PreloadBootstrapConfig {
  const qqRoot = path.resolve(runtime.appDir, "..", "..");
  return {
    apiVersion: runtime.apiVersion,
    loaderVersion: runtime.loaderVersion,
    scheme: runtime.scheme,
    paths: {
      root: runtime.dataRoot,
      loader: runtime.loaderRoot,
      app: runtime.appDir,
      qq: qqRoot,
    },
    rendererConfig: buildRendererBootConfig(runtime),
    rendererUrl: loaderRendererUrl(runtime),
    plugins: runtime.plugins
      .filter((plugin) => Boolean(plugin.injects.preload))
      .map((plugin) => ({
        slug: plugin.slug,
        name: plugin.name,
        version: plugin.version,
        manifest: plugin.manifest,
        path: plugin.path,
        dataPath: plugin.dataPath,
        preload: plugin.injects.preload!,
      })),
    privacyLocked: false,
  };
}

let installed = false;

export function installPreloadBootstrap(config: PreloadBootstrapConfig): void {
  if (installed) return;
  installed = true;
  ipcMain.on(IPC_BOOTSTRAP, (event) => {
    event.returnValue = config;
  });
}
