import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

// GitHub Pages serves index.html from the repository root. Vite always
// starts from the source entry, independent of the last published build.
export default defineConfig(({ mode }) => ({
  plugins: [
    tailwindcss(),
    {
      name: "source-entry",
      transformIndexHtml: {
        order: "pre",
        handler(html, context) {
          if (!context.filename.endsWith("/index.html")) return html;
          const source = readFileSync(
            new URL("./source.html", import.meta.url),
            "utf8",
          );
          if (mode !== "staff") return source;
          return source
            .replace("Tipon · Daily time records", "Tipon · Staff sign in")
            .replace(
              "Review biometric attendance, check schedules and export daily time records on this device.",
              "Private workspace for Tipon timekeeping staff.",
            )
            .replace(
              "<head>",
              `<head>
    <meta name="robots" content="noindex,nofollow" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'self' https://ejgenadtwatuklwwcyev.supabase.co wss://ejgenadtwatuklwwcyev.supabase.co; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'" />`,
            );
        },
      },
    },
  ],
}));
