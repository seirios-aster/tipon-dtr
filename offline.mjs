import tailwindcss from "@tailwindcss/vite";
// Build the same app as a single HTML document that can run directly from disk.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const output = join(root, "dist", "Tipon-DTR.html");
function embedded(name, type) {
  const data = readFileSync(join(root, "public", name));
  return `data:${type};base64,${data.toString("base64")}`;
}
const logo = embedded("logo.webp", "image/webp");
const template = embedded(
  "Tipon-template.xlsx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
);
const skyline = embedded("manila.png", "image/png");

// The normal Vite build and its assets are left intact. Import the entry
// directly so there are no module scripts or preloads that rely on HTTP.
const { output: bundle } = await build({
  root,
  configFile: false,
  publicDir: false,
  logLevel: "error",
  plugins: [
    tailwindcss(),
    {
      name: "embedded-public-assets",
      enforce: "pre",
      transform(source, id) {
        if (id.endsWith("/style.css"))
          return source.replaceAll("url(/manila.png)", "var(--skyline-image)");
        if (!id.endsWith("/app.jsx")) return;
        return source
          .replace(/\bdownload\s*>/, 'download="Tipon-template.xlsx">')
          .replace(
            /import\.meta\.env\.BASE_URL\s*\+\s*["'](logo\.webp|Tipon-template\.xlsx)["']/g,
            (_, name) => JSON.stringify(name === "logo.webp" ? logo : template),
          );
      },
    },
  ],
  build: {
    write: false,
    emptyOutDir: false,
    cssCodeSplit: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    modulePreload: false,
    rollupOptions: {
      input: join(root, "app.jsx"),
      output: { format: "iife", inlineDynamicImports: true },
    },
  },
});
const script = bundle.find((item) => item.type === "chunk" && item.isEntry);
const style = bundle.find((item) => item.fileName.endsWith(".css"));
if (
  bundle.length !== 2 ||
  !script ||
  !style ||
  !script.code.includes(template) ||
  !script.code.includes(logo) ||
  !style.source.includes("var(--skyline-image)") ||
  !style.source.includes("data:font/")
) {
  throw Error(
    "Offline build has unbundled dependencies. Check app and public asset paths.",
  );
}

// Chrome limits the size of an individual CSS variable. Expand the large
// skyline into each responsive rule at launch, but store its bytes only once.
const css = JSON.stringify(style.source).replace(/<\/script/gi, "<\\/script");
const html = readFileSync(join(root, "source.html"), "utf8")
  .replace(
    "<head>",
    `<head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'">`,
  )
  .replace('href="/logo.webp"', () => `href="${logo}"`)
  .replace(
    "</head>",
    () =>
      `<style id="offline-style"></style>
       <script>document.getElementById("offline-style").textContent=${css}.replaceAll("var(--skyline-image)",'url("${skyline}")')</script>
       </head>`,
  )
  .replace(
    /<script type="module" src="\/app\.jsx"><\/script>/,
    () =>
      `<script>${script.code.replace(/<\/script/gi, "<\\/script")}</script>`,
  );
if (/<script[^>]*\bsrc=|<link[^>]*href="(?!data:)/i.test(html)) {
  throw Error("Found an external script or link in the offline HTML.");
}
mkdirSync(join(root, "dist"), { recursive: true });
writeFileSync(output, html);
console.log(`Created ${output} (${Buffer.byteLength(html)} bytes)`);
