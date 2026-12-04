// Construit la version « artefact claude.ai » : une seule page HTML autonome (JS et CSS intégrés).
// Dans claude.ai, l'IA passe par le compte Claude de la personne qui ouvre l'artefact : aucune clé API.
import { build } from "vite";
import { existsSync, readFileSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const sortie = "dist-artefact";
rmSync(sortie, { recursive: true, force: true });
// Pas de relais dans l'artefact : claude.ai bloque les appels réseau de la page.
process.env.VITE_RELAIS_URL = "";
await build({
  logLevel: "warn",
  build: { outDir: sortie, sourcemap: false, assetsInlineLimit: 100_000_000, cssCodeSplit: false, modulePreload: false },
});

const dossier = join(sortie, "assets");
const fichiers = readdirSync(dossier);
// Photos des tiroirs : intégrées en data:image, car l'artefact est une seule page sans fichiers à côté.
const photos = "public/photos";
let nPhotos = 0;
const js = fichiers
  .filter((f) => f.endsWith(".js"))
  .map((f) => readFileSync(join(dossier, f), "utf8"))
  .join("\n")
  .replace(/photos\/(tiroir-[a-z0-9-]+\.(jpe?g|png|webp))/g, (tout, nom, ext) => {
    const chemin = join(photos, nom);
    if (!existsSync(chemin)) return tout;
    nPhotos++;
    return `data:image/${ext === "jpg" ? "jpeg" : ext};base64,${readFileSync(chemin).toString("base64")}`;
  });
const css = fichiers.filter((f) => f.endsWith(".css")).map((f) => readFileSync(join(dossier, f), "utf8")).join("\n");
let html = readFileSync(join(sortie, "index.html"), "utf8");
html = html
  .replace(/<script type="module"[^>]*src="[^"]+"><\/script>/, "")
  .replace(/<link rel="stylesheet"[^>]*href="\.\/assets\/[^"]+">/, "")
  // Remplacements par fonction : le code contient des « $' » que String.replace interpréterait.
  .replace("</head>", () => `<style>\n${css}\n</style>\n</head>`)
  .replace("</body>", () => `<script type="module">\n${js.replace(/<\/script/gi, "<\\/script")}\n</script>\n</body>`);
if (/src="\.\/assets|href="\.\/assets/.test(html)) throw new Error("Une ressource n'a pas été intégrée.");
const nom = join(sortie, "Fablab-Riviera-EAO-artefact.html");
writeFileSync(nom, html);
console.log(`${nom} : ${(html.length / 1024).toFixed(0)} ko, ${nPhotos} photo(s) de tiroir intégrée(s)`);
