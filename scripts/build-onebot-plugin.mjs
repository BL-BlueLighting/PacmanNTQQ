import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const plugin = path.join(root, "examples", "plugins", "onebotv11");
const dist = path.join(plugin, "dist");
fs.mkdirSync(dist, { recursive: true });

const common = {
  bundle: true,
  logLevel: "info",
  legalComments: "eof",
  sourcemap: false,
  minify: false,
};

await build({
  ...common,
  entryPoints: [path.join(plugin, "src", "main.ts")],
  outfile: path.join(dist, "main.cjs"),
  platform: "node",
  format: "cjs",
  target: "node20",
  external: ["bufferutil", "utf-8-validate"],
});

await build({
  ...common,
  entryPoints: [path.join(plugin, "src", "renderer.ts")],
  outfile: path.join(dist, "renderer.js"),
  platform: "browser",
  format: "esm",
  target: "es2022",
});

for (const file of ["main.cjs", "renderer.js"]) {
  const full = path.join(dist, file);
  console.log(`built onebotv11/${file} (${(fs.statSync(full).size / 1024).toFixed(1)} KiB)`);
}
