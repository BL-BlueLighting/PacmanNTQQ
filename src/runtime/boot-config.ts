import path from "node:path";
import type { RuntimeConfig } from "../shared/types.js";
import type { RendererBootConfig, RendererPluginInfo } from "./api-types.js";
import { pluginAssetUrl } from "./protocol.js";

export function buildRendererBootConfig(runtime: RuntimeConfig): RendererBootConfig {
  const plugins: RendererPluginInfo[] = [];
  for (const plugin of runtime.plugins) {
    let entryUrl: string | null = null;
    if (plugin.injects.renderer) {
      const relative = path.relative(plugin.path, plugin.injects.renderer).replace(/\\/g, "/");
      if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) {
        entryUrl = pluginAssetUrl(runtime, plugin.slug, relative);
      }
    }
    plugins.push({
      slug: plugin.slug,
      name: plugin.name,
      version: plugin.version,
      description: plugin.manifest.description ?? "",
      author: typeof plugin.manifest.author === "string" ? plugin.manifest.author : "",
      manifest: plugin.manifest,
      entryUrl,
      baseUrl: `${runtime.scheme}://plugin/${encodeURIComponent(plugin.slug)}/`,
    });
  }
  return {
    apiVersion: runtime.apiVersion,
    version: runtime.loaderVersion,
    plugins,
  };
}
