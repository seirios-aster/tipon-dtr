import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

// GitHub Pages serves index.html from the repository root. Vite always
// starts from the source entry, independent of the last published build.
export default defineConfig({
  plugins: [
    tailwindcss(),
    {
      name: "source-entry",
      transformIndexHtml: {
        order: "pre",
        handler(html, context) {
          if (!context.filename.endsWith("/index.html")) return html;
          return readFileSync(
            new URL("./source.html", import.meta.url),
            "utf8",
          );
        },
      },
    },
  ],
});
