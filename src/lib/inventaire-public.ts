// Garde-fou de la copie publique de l'inventaire : rien sur les achats (fournisseur, prix exact, date, lien).
import type { Inventaire } from "./pieces.ts";

export const CLES_PUBLIQUES = new Set([
  "id", "nom", "valeur", "famille", "tiroir", "emplacement", "quantite", "statut", "reference", "fiche_technique", "prix_estimatif_chf",
]);
const CLES_RACINE = new Set(["date", "source", "composants"]);
const MOTS_INTERDITS = /ali\s?-?express|prix_unitaire|date_achat|lien_produit|\bUSD\b/gi;

/** Liste des fuites trouvées dans une copie publique (vide si tout va bien). */
export function fuitesInventaire(inv: Inventaire | Record<string, unknown>): string[] {
  const f: string[] = [];
  const texte = JSON.stringify(inv);
  for (const m of new Set((texte.match(MOTS_INTERDITS) ?? []).map((x) => x.toLowerCase()))) f.push(`mot interdit trouvé : « ${m} »`);
  for (const k of Object.keys(inv)) if (!CLES_RACINE.has(k)) f.push(`champ racine non autorisé : ${k}`);
  const liste = (inv as { composants?: unknown }).composants;
  if (!Array.isArray(liste)) return [...f, "pas de liste « composants »"];
  for (const x of liste as Record<string, unknown>[]) {
    const id = String(x.id);
    for (const k of Object.keys(x)) if (!CLES_PUBLIQUES.has(k)) f.push(`${id} : champ non autorisé « ${k} »`);
    if (id.startsWith("ae-")) f.push(`${id} : identifiant d'achat`);
    if (x.prix_estimatif_chf !== undefined && typeof x.prix_estimatif_chf !== "number") f.push(`${id} : prix estimatif non numérique`);
    if (x.fiche_technique !== undefined && !/^https:\/\//.test(String(x.fiche_technique))) f.push(`${id} : fiche technique non https`);
    for (const [k, v] of Object.entries(x)) if (typeof v === "string" && /https?:\/\//.test(v) && k !== "fiche_technique") f.push(`${id} : lien dans « ${k} »`);
  }
  return f;
}
