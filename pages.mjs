import { build } from "vite";
import { readFile, writeFile } from "node:fs/promises";

if (!process.argv.includes("--staff-only")) {
  await build({ base: "./", build: { outDir: "demo", emptyOutDir: true } });
}

await build({
  mode: "staff",
  base: "./",
  build: { outDir: "staff", emptyOutDir: true },
});

// Use the same staff bundle for both the Pages root and existing /staff/ links.
// Set the base after the security policy and before any relative asset URLs.
const html = await readFile("staff/index.html", "utf8");
const root = html.replace(
  '<link rel="icon"',
  '<base href="./staff/" />\n    <link rel="icon"',
);
if (root === html) throw Error("Could not locate the staff asset links.");
await writeFile("index.html", root);
