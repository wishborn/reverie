import { createLogger, defineConfig, type Plugin } from "vite";
import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { redactRelayLog } from "./src/agent/redact.ts";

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
const logger = createLogger();
const originalError = logger.error;
// Vite's proxy includes the request URL on connection errors. Relay URLs carry
// a session secret in the query, so redact it before any diagnostic is logged.
logger.error = (message, options) => originalError(redactRelayLog(message), options);
const relayProxy = { "/agent-relay": { target: "http://127.0.0.1:8787", changeOrigin: true, rewrite: (path: string) => path.replace(/^\/agent-relay(?=\/|\?|$)/, "") } };
export default defineConfig({
  customLogger: logger,
  plugins: [react(), tailwindcss(), offlineShell()],
  server: { host: "127.0.0.1", strictPort: true, allowedHosts: [".gen"], proxy: relayProxy },
  preview: { host: "127.0.0.1", allowedHosts: [".gen"], proxy: relayProxy },
});
