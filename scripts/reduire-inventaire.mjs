// Prépare la copie publique de l'inventaire du Fablab : seulement nom, valeur, famille, tiroir, case,
// quantité, statut, référence, fiche technique et prix estimatif (pas de prix exact, de date, de lien d'achat
// ni de mention du fournisseur des achats).
// Usage : node scripts/reduire-inventaire.mjs <export.json> [sortie.json] [date de la copie AAAA-MM-JJ]
import { readFileSync, writeFileSync } from "node:fs";
import { reduireInventaire } from "../src/lib/pieces.ts";

const [entree, sortie = "inventaire/inventaire-fablab.json", date] = process.argv.slice(2);
if (!entree) {
  console.error("Usage : node scripts/reduire-inventaire.mjs <export.json> [sortie.json]");
  process.exit(1);
}
const inv = reduireInventaire(JSON.parse(readFileSync(entree, "utf8")), date);
writeFileSync(sortie, JSON.stringify(inv, null, 1) + "\n");
console.log(`${sortie} : ${inv.composants.length} fiches (${inv.date})`);
