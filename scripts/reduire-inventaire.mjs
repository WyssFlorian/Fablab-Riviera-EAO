// Prépare la copie publique de l'inventaire du Fablab : seulement nom, valeur, famille, tiroir, case,
// quantité, statut, référence et fiche technique (pas de prix, de date ni de lien d'achat).
// Usage : node scripts/reduire-inventaire.mjs <export.json> [inventaire/inventaire-fablab.json]
import { readFileSync, writeFileSync } from "node:fs";
import { reduireInventaire } from "../src/lib/pieces.ts";

const [entree, sortie = "inventaire/inventaire-fablab.json"] = process.argv.slice(2);
if (!entree) {
  console.error("Usage : node scripts/reduire-inventaire.mjs <export.json> [sortie.json]");
  process.exit(1);
}
const inv = reduireInventaire(JSON.parse(readFileSync(entree, "utf8")));
writeFileSync(sortie, JSON.stringify(inv, null, 1) + "\n");
console.log(`${sortie} : ${inv.composants.length} fiches (${inv.date})`);
