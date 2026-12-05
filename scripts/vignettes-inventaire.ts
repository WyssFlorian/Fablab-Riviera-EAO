// Génère les vignettes (code couleur, marquage, boîtier) de chaque fiche d'un inventaire,
// pour la base d'inventaire partagée (projet Inventaire). Ne modifie pas l'inventaire.
// Usage : node scripts/vignettes-inventaire.ts <inventaire.json> <sortie.json>
import { readFileSync, writeFileSync } from "node:fs";
import { vignetteFiche } from "../src/lib/vignettes.ts";
import type { FicheInventaire } from "../src/lib/pieces.ts";

const [entree, sortie] = process.argv.slice(2);
if (!entree || !sortie) {
  console.error("Usage : node scripts/vignettes-inventaire.ts <inventaire.json> <sortie.json>");
  process.exit(1);
}
const brut = JSON.parse(readFileSync(entree, "utf8"));
const fiches: FicheInventaire[] = Array.isArray(brut) ? brut : (brut.composants ?? brut.fiches ?? []);
const vignettes: Record<string, { svg: string; texte: string; code?: string }> = {};
for (const f of fiches) {
  const v = vignetteFiche(f);
  if (v) vignettes[f.id] = v.code ? { svg: v.svg, texte: v.texte, code: v.code } : { svg: v.svg, texte: v.texte };
}
writeFileSync(sortie, JSON.stringify({ version: 1, source: "Fablab-Riviera EAO src/lib/vignettes.ts", vignettes }, null, 1) + "\n");
console.log(`${Object.keys(vignettes).length} vignette(s) sur ${fiches.length} fiche(s) → ${sortie}`);
