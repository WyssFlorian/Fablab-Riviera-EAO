// Garde-fou de la copie publique de l'inventaire : rien sur les achats (fournisseur, prix exact, date, lien).
// Photos de tiroirs et repères autorisés, dans un format strict.
import { lireMontage, lireVignette, PRECISIONS_REPERE, valeurEstUnPrix, type Inventaire } from "./pieces.ts";
import { lireFacade } from "./facade.ts";
import { lireKicad } from "./kicad.ts";

export const CLES_PUBLIQUES = new Set([
  "id", "nom", "valeur", "famille", "tiroir", "emplacement", "quantite", "statut", "reference", "fiche_technique", "prix_estimatif_chf", "repere", "dimensions", "montage", "facade", "vignette", "libre_service", "kicad",
]);
const CLES_REPERE = new Set(["x", "y", "precision"]);
const CLES_RACINE = new Set(["date", "source", "composants", "tiroirs"]);
const CLES_TIROIR = new Set(["id", "nom", "photo", "avertissement"]);
/** Photo de tiroir : fichier publié avec le site (photos/…), adresse https ou image intégrée. */
const PHOTO = /^(photos\/[\w.-]+\.(jpe?g|png|webp)|https:\/\/\S+|data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+)$/;
const MOTS_INTERDITS = /ali\s?-?express|prix_unitaire|date_achat|lien_produit|\bUSD\b/gi;

/** JSON aux clés triées, pour comparer deux objets quel que soit l'ordre des clés. */
const canonique = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canonique).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonique((v as Record<string, unknown>)[k])}`).join(",")}}`
  : JSON.stringify(v);

/** Liste des fuites trouvées dans une copie publique (vide si tout va bien). */
export function fuitesInventaire(inv: Inventaire | Record<string, unknown>): string[] {
  const f: string[] = [];
  const texte = JSON.stringify(inv);
  for (const m of new Set((texte.match(MOTS_INTERDITS) ?? []).map((x) => x.toLowerCase()))) f.push(`mot interdit trouvé : « ${m} »`);
  for (const k of Object.keys(inv)) if (!CLES_RACINE.has(k)) f.push(`champ racine non autorisé : ${k}`);
  const tiroirs = (inv as { tiroirs?: unknown }).tiroirs;
  if (tiroirs !== undefined && !Array.isArray(tiroirs)) f.push("« tiroirs » n'est pas une liste");
  for (const t of (Array.isArray(tiroirs) ? tiroirs : []) as Record<string, unknown>[]) {
    for (const k of Object.keys(t)) if (!CLES_TIROIR.has(k)) f.push(`tiroir ${String(t.id)} : champ non autorisé « ${k} »`);
    if (t.photo !== undefined && !PHOTO.test(String(t.photo))) f.push(`tiroir ${String(t.id)} : photo non autorisée`);
    for (const k of ["nom", "avertissement"]) if (typeof t[k] === "string" && /https?:\/\//.test(t[k] as string)) f.push(`tiroir ${String(t.id)} : lien dans « ${k} »`);
  }
  const liste = (inv as { composants?: unknown }).composants;
  if (!Array.isArray(liste)) return [...f, "pas de liste « composants »"];
  for (const x of liste as Record<string, unknown>[]) {
    const id = String(x.id);
    for (const k of Object.keys(x)) if (!CLES_PUBLIQUES.has(k)) f.push(`${id} : champ non autorisé « ${k} »`);
    if (id.startsWith("ae-")) f.push(`${id} : identifiant d'achat`);
    if (typeof x.valeur === "string" && valeurEstUnPrix(x.valeur, x.tiroir === "NL" || /^(nl|cmd)-/.test(id))) f.push(`${id} : « valeur » ressemble à un prix exact`);
    if (x.prix_estimatif_chf !== undefined && typeof x.prix_estimatif_chf !== "number") f.push(`${id} : prix estimatif non numérique`);
    if (x.fiche_technique !== undefined && !/^https:\/\//.test(String(x.fiche_technique))) f.push(`${id} : fiche technique non https`);
    if (x.repere !== undefined) {
      const r = x.repere as Record<string, unknown> | null;
      const dans = (v: unknown) => typeof v === "number" && v >= 0 && v <= 100;
      if (!r || typeof r !== "object" || Array.isArray(r)) f.push(`${id} : repère illisible`);
      else {
        for (const k of Object.keys(r)) if (!CLES_REPERE.has(k)) f.push(`${id} : champ non autorisé « repere.${k} »`);
        if (!dans(r.x) || !dans(r.y)) f.push(`${id} : repère hors de la photo`);
        if (r.precision !== undefined && !(PRECISIONS_REPERE as readonly unknown[]).includes(r.precision)) f.push(`${id} : précision de repère inconnue`);
      }
    }
    if (x.dimensions !== undefined) {
      const d = x.dimensions as Record<string, unknown> | null;
      if (!d || typeof d !== "object" || Array.isArray(d) || Object.entries(d).some(([k, v]) => !/^[a-z_]+_mm$/.test(k) || typeof v !== "number"))
        f.push(`${id} : dimensions illisibles`);
    }
    if (x.montage !== undefined) {
      // La forme publiée doit être exactement celle que le lecteur garde : rien de plus (ni note, ni source).
      const lu = lireMontage(x.montage);
      if (!lu || canonique(lu) !== canonique(x.montage)) f.push(`${id} : points de montage illisibles ou champ non autorisé`);
    }
    if (x.facade !== undefined) {
      const lu = lireFacade(x.facade);
      if (!lu || canonique(lu) !== canonique(x.facade)) f.push(`${id} : cotes de façade illisibles ou champ non autorisé`);
    }
    if (x.kicad !== undefined) {
      const lu = lireKicad(x.kicad);
      if (!lu || canonique(lu) !== canonique(x.kicad)) f.push(`${id} : empreinte KiCad illisible ou champ non autorisé`);
    }
    if (x.libre_service !== undefined && x.libre_service !== true) f.push(`${id} : libre_service doit être true`);
    if (x.vignette !== undefined) {
      const lu = lireVignette(x.vignette);
      if (!lu || canonique(lu) !== canonique(x.vignette)) f.push(`${id} : vignette illisible ou champ non autorisé`);
    }
    for (const [k, v] of Object.entries(x)) if (typeof v === "string" && /https?:\/\//.test(v) && k !== "fiche_technique") f.push(`${id} : lien dans « ${k} »`);
  }
  return f;
}
