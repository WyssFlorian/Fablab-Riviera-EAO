// Prépare la copie publique de l'inventaire du Fablab à partir du fichier source complet du projet « Inventaire ».
// Garde seulement : nom, valeur, famille, tiroir, case, quantité, statut, référence, fiche technique et prix estimatif.
// Jamais de prix exact, de date d'achat, de lien d'achat ni de mention du fournisseur des achats.
// Usage : npm run inventaire -- <source-complete.json> [sortie.json] [date de la copie AAAA-MM-JJ]
// Formes de source acceptées : une liste de fiches, { composants: [...] }, { composants: { id: fiche } }
// ou { collections: { composants: ... } } (export de la base de la page d'inventaire).
import { readFileSync, writeFileSync } from "node:fs";
import { reduireInventaire } from "../src/lib/pieces.ts";
import { fuitesInventaire } from "../src/lib/inventaire-public.ts";

const [entree, sortie = "inventaire/inventaire-fablab.json", date] = process.argv.slice(2);
if (!entree) {
  console.error("Usage : npm run inventaire -- <source-complete.json> [sortie.json] [AAAA-MM-JJ]");
  process.exit(1);
}
if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.error(`Date « ${date} » illisible : il faut AAAA-MM-JJ.`);
  process.exit(1);
}

let brut = JSON.parse(readFileSync(entree, "utf8"));
if (brut && !Array.isArray(brut) && brut.collections) brut = brut.collections;
if (brut && !Array.isArray(brut) && brut.composants && !Array.isArray(brut.composants)) {
  brut = { composants: Object.entries(brut.composants).map(([id, f]) => ({ id, ...f })) };
}

const inv = reduireInventaire(brut, date);
if (!inv.composants.length) {
  console.error("Aucune fiche lue : le fichier source n'a pas la forme attendue (liste « composants »).");
  process.exit(1);
}
const fuites = fuitesInventaire(inv);
if (fuites.length) {
  console.error("Copie publique refusée, fuite détectée :\n- " + fuites.slice(0, 20).join("\n- "));
  process.exit(1);
}
writeFileSync(sortie, JSON.stringify(inv, null, 1) + "\n");
const avecPrix = inv.composants.filter((f) => f.prix_estimatif_chf !== undefined).length;
console.log(`${sortie} : ${inv.composants.length} fiches (${inv.date}), dont ${avecPrix} avec prix estimatif.`);
