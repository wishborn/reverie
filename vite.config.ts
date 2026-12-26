import { defineConfig, type Plugin } from "vite";
import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/** Precache the actual hashed build assets without an extra service-worker toolchain. */
function offlineShell(): Plugin {
  return {
    name: "reverie-offline-shell", apply: "build",
    generateBundle(_options, bundle) {
      const files = ["index.html", "favicon.ico", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", ...Object.keys(bundle).filter(name => /\.(?:js|css|woff2?|png|svg)$/.test(name))];
      const template = readFileSync("sw-template.js", "utf8");
      const fingerprint = JSON.stringify(files) + template + readFileSync("public/manifest.webmanifest", "utf8") + readFileSync("public/favicon.ico").toString("base64") + readFileSync("public/icons/icon-192.png").toString("base64") + readFileSync("public/icons/icon-512.png").toString("base64");
      let hash = 2166136261;
      for (let i = 0; i < fingerprint.length; i++) hash = Math.imul(hash ^ fingerprint.charCodeAt(i), 16777619);
      const source = template.replace("__REVERIE_FILES__", JSON.stringify([...new Set(files)])).replace("__REVERIE_VERSION__", JSON.stringify((hash >>> 0).toString(36)));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}
export default defineConfig({
  plugins: [react(), tailwindcss(), offlineShell()],
  server: { host: "127.0.0.1", strictPort: true, allowedHosts: [".gen"] },
  preview: { host: "127.0.0.1", allowedHosts: [".gen"] },
});
