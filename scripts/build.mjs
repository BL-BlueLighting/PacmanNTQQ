import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const runtimeDist = path.join(dist, "runtime");

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(runtimeDist, { recursive: true });

const common = {
  bundle: true,
  logLevel: "info",
  legalComments: "eof",
  sourcemap: false,
  minify: false,
};

await build({
  ...common,
  entryPoints: [path.join(root, "src/cli/index.ts")],
  outfile: path.join(dist, "pacntqq.cjs"),
  platform: "node",
  format: "cjs",
  target: "node20",
});

for (const [entry, output] of [
  ["src/runtime/main.ts", "main.cjs"],
  ["src/runtime/preload.ts", "preload.cjs"],
]) {
  await build({
    ...common,
    entryPoints: [path.join(root, entry)],
    outfile: path.join(runtimeDist, output),
    platform: "node",
    format: "cjs",
    target: "node20",
    external: ["electron"],
  });
}

await build({
  ...common,
  entryPoints: [path.join(root, "src/runtime/renderer.ts")],
  outfile: path.join(runtimeDist, "renderer.mjs"),
  platform: "browser",
  format: "esm",
  target: "es2022",
});

try {
  fs.chmodSync(path.join(root, "bin/pacntqq.js"), 0o755);
} catch {
  // Modes are not meaningful on every filesystem.
}

for (const file of ["dist/pacntqq.cjs", "dist/runtime/main.cjs", "dist/runtime/preload.cjs", "dist/runtime/renderer.mjs"]) {
  const full = path.join(root, file);
  const size = fs.statSync(full).size;
  console.log(`built ${file} (${(size / 1024).toFixed(1)} KiB)`);
}
