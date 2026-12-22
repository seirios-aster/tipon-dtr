import { build } from "vite";
import { readFile, writeFile } from "node:fs/promises";

// Only publish Vite's browser assets. Keep the application at the Pages root.
await build({ base: "./", build: { outDir: "site", emptyOutDir: true } });
const html = await readFile("site/index.html", "utf8");
await writeFile("index.html", html.replace("<head>", '<head>\n    <base href="./site/" />'));
