import { defineConfig } from "vite";
import { versionEAO } from "./scripts/version.mjs";

// base relative : la page fonctionne à la racine de eao.fablab-riviera.ch
// comme sous wyssflorian.github.io/Fablab-Riviera-EAO/ avant la mise en place du domaine.
export default defineConfig({
  base: "./",
  build: { target: "es2022", sourcemap: true },
  define: { __VERSION_EAO__: JSON.stringify(versionEAO()) },
});
