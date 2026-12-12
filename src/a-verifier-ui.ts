import type { CoteAVerifier } from "./lib/a-verifier.ts";
import { lienCompleter } from "./lib/a-verifier.ts";
import { echapper } from "./dialogue-ia.ts";

/** Liste des cotes à vérifier, sous un dessin : chaque pièce ouvre sa fenêtre « Compléter ». */
export function listeAVerifier(items: CoteAVerifier[]): string {
  if (!items.length) return "";
  const parRef = new Map<string, string[]>();
  for (const x of items) parRef.set(x.ref, [...(parRef.get(x.ref) ?? []), x.quoi]);
  return `<div class="a-verifier-liste">
    <p><b>En orange : cotes à vérifier.</b> Mesure la pièce au pied à coulisse, puis mets sa fiche à jour.</p>
    <ul>${[...parRef].map(([ref, quoi]) => `<li><a href="${lienCompleter(ref)}" class="lien-completer">Compléter la fiche de ${echapper(ref)}</a> : ${echapper(quoi.join(" ; "))}</li>`).join("")}</ul>
  </div>`;
}
