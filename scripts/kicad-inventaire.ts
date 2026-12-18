// Empreinte KiCad de chaque fiche d'un inventaire, pour la base partagée (projet Inventaire).
// Ne modifie pas l'inventaire : écrit un fichier à reprendre par le projet Inventaire.
// Usage : node scripts/kicad-inventaire.ts <inventaire.json> <sortie.json>
//   kicad            : à recopier dans la fiche (champ « kicad »)
//   montage_propose  : points de montage tirés de KiCad, seulement pour une empreinte sûre et une fiche sans « montage »
//   ecarts           : différences entre le « montage » existant de la fiche et l'empreinte KiCad (à regarder, rien d'automatique)
import { readFileSync, writeFileSync } from "node:fs";
import { correspondanceKicad, cotesKicad, empreinteBrute, montageDepuisKicad, texteFiche } from "../src/lib/kicad.ts";
import type { FicheInventaire } from "../src/lib/pieces.ts";

const [entree, sortie] = process.argv.slice(2);
if (!entree || !sortie) {
  console.error("Usage : node scripts/kicad-inventaire.ts <inventaire.json> <sortie.json>");
  process.exit(1);
}
const brut = JSON.parse(readFileSync(entree, "utf8"));
const fiches: FicheInventaire[] = Array.isArray(brut) ? brut : (brut.composants ?? brut.fiches ?? []);
const res: Record<string, { kicad: ReturnType<typeof correspondanceKicad>; montage_propose?: unknown; ecarts?: string[] }> = {};
const compte = { sure: 0, a_verifier: 0, sans_objet: 0, montage_propose: 0, ecarts: 0 };
for (const f of fiches) {
  if (!f?.id || !f.nom) continue;
  const kicad = correspondanceKicad(texteFiche(f), f.famille);
  const r: (typeof res)[string] = { kicad };
  compte[kicad.confiance]++;
  const nom = kicad.empreinte && !kicad.empreinte.includes("{n") ? kicad.empreinte : undefined;
  const b = nom ? empreinteBrute(nom) : undefined;
  if (b && nom) {
    if (!f.montage && kicad.confiance === "sure") {
      const m = montageDepuisKicad(nom);
      if (m) {
        r.montage_propose = m;
        compte.montage_propose++;
      }
    } else if (f.montage) {
      const ecarts: string[] = [];
      const c = cotesKicad(b);
      if (f.montage.broches.length !== b.pastilles.length) ecarts.push(`${f.montage.broches.length} broche(s) dans la fiche, ${b.pastilles.length} pastille(s) dans KiCad`);
      const pas = f.montage.pas_mm;
      if (pas && c.pas_mm && Math.abs(pas - c.pas_mm) > 0.05) ecarts.push(`pas ${pas} mm dans la fiche, ${c.pas_mm} mm dans KiCad`);
      const perc = Math.min(...f.montage.broches.map((x) => x.percage ?? Infinity));
      if (Number.isFinite(perc) && c.percage_mm && Math.abs(perc - c.percage_mm) > 0.15) ecarts.push(`perçage ${perc} mm dans la fiche, ${c.percage_mm} mm dans KiCad`);
      if (ecarts.length) {
        r.ecarts = ecarts;
        compte.ecarts++;
      }
    }
  }
  res[f.id] = r;
}
writeFileSync(
  sortie,
  JSON.stringify(
    {
      version: 1,
      source: "Fablab-Riviera EAO src/lib/kicad-regles.ts + bibliothèque officielle KiCad",
      licence: "Cotes des empreintes : bibliothèque KiCad, CC BY-SA 4.0 (exception pour les cartes conçues avec)",
      fiches: res,
    },
    null,
    1,
  ) + "\n",
);
console.log(`${Object.keys(res).length} fiche(s) → ${sortie} : ${compte.sure} sûre(s), ${compte.a_verifier} à vérifier, ${compte.sans_objet} hors carte ; ${compte.montage_propose} montage(s) proposé(s), ${compte.ecarts} écart(s) avec un montage existant`);
