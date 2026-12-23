// Préférences propres à ce navigateur. Le stockage local peut être indisponible
// (navigation privée, données bloquées) : tout fonctionne sans lui.
import type { Mode } from "./projet.ts";

const CLE_MODE = "eao.mode";
const CLE_PROJET = "eao.projet-en-cours";
const CLE_PC = "eao.pc-atelier";
const CLE_CODE = "eao.code-membre";

function lire(cle: string): string | null {
  try {
    return globalThis.localStorage?.getItem(cle) ?? null;
  } catch {
    return null;
  }
}

/** Rend faux si le navigateur n'a rien gardé (stockage plein ou bloqué) : on continue sans, l'appelant peut le dire. */
function ecrire(cle: string, valeur: string | null): boolean {
  try {
    if (valeur === null) globalThis.localStorage?.removeItem(cle);
    else if (!globalThis.localStorage) return false;
    else globalThis.localStorage.setItem(cle, valeur);
    return true;
  } catch {
    return false;
  }
}

export function lireMode(): Mode {
  return lire(CLE_MODE) === "confirme" ? "confirme" : "debutant";
}

export function ecrireMode(mode: Mode): void {
  ecrire(CLE_MODE, mode);
}

export function lireBrouillon(): string | null {
  return lire(CLE_PROJET);
}

/** Garde le projet en cours. Si la place manque, les projets récents les plus anciens lui laissent la leur. */
export function ecrireBrouillon(json: string | null): boolean {
  let ok = ecrire(CLE_PROJET, json);
  for (let liste = lireRecents(); !ok && liste.length; ) {
    liste = liste.slice(0, -1);
    ecrire(CLE_RECENTS, liste.length ? JSON.stringify(liste) : null);
    ok = ecrire(CLE_PROJET, json);
  }
  return ok;
}

// ------------------------------------------------------------------ projets récents (ce navigateur seulement)

const CLE_RECENTS = "eao.projets-recents";
export const MAX_RECENTS = 5;

export interface ProjetRecent {
  id: string;
  titre: string;
  /** Date de mise de côté (ISO). */
  date: string;
  /** Fichier complet du projet. */
  json: string;
}

export function lireRecents(): ProjetRecent[] {
  try {
    const l: unknown = JSON.parse(lire(CLE_RECENTS) ?? "[]");
    if (!Array.isArray(l)) return [];
    return l.filter((x): x is ProjetRecent => !!x && ["id", "titre", "date", "json"].every((k) => typeof (x as Record<string, unknown>)[k] === "string")).slice(0, MAX_RECENTS);
  } catch {
    return [];
  }
}

/** Met un projet en tête des récents (une seule version par projet). Rend faux s'il n'a pas pu être gardé. */
export function garderRecent(x: ProjetRecent): boolean {
  const liste = [x, ...lireRecents().filter((y) => y.id !== x.id)].slice(0, MAX_RECENTS);
  for (; liste.length; liste.pop()) if (ecrire(CLE_RECENTS, JSON.stringify(liste))) return true;
  return false;
}

export function retirerRecent(id: string): void {
  const liste = lireRecents().filter((x) => x.id !== id);
  ecrire(CLE_RECENTS, liste.length ? JSON.stringify(liste) : null);
}

export function viderRecents(): void {
  ecrire(CLE_RECENTS, null);
}

// ------------------------------------------------------------------ état du travail

const CLE_CHANGE = "eao.non-enregistre";
/** Le projet en cours a-t-il des changements absents du dernier fichier enregistré ? */
export function lireNonEnregistre(): boolean {
  return lire(CLE_CHANGE) === "oui";
}
export function ecrireNonEnregistre(oui: boolean): void {
  ecrire(CLE_CHANGE, oui ? "oui" : null);
}

const CLE_AFFICHAGE = "eao.affichage-en-cours";
/** Posé pendant le calcul de la page, retiré à la fin : encore là au démarrage, c'est que la page s'est figée. */
export function affichageInterrompu(): boolean {
  return lire(CLE_AFFICHAGE) === "oui";
}
export function marquerAffichage(enCours: boolean): void {
  ecrire(CLE_AFFICHAGE, enCours ? "oui" : null);
}

/** Dernier choix de la case « PC de l'atelier », repris pour le projet suivant. */
export function lirePcAtelier(): boolean {
  return lire(CLE_PC) === "oui";
}

export function ecrirePcAtelier(oui: boolean): void {
  ecrire(CLE_PC, oui ? "oui" : null);
}

/** Mode « combiner des composants » (résistances, selfs, condensateurs en série ou en parallèle) : désactivé par défaut. */
export function lireCombiner(): boolean {
  return lire("eao.combiner") === "oui";
}

export function ecrireCombiner(oui: boolean): void {
  ecrire("eao.combiner", oui ? "oui" : null);
}

/** Code membre gardé le temps de l'onglet seulement (jamais dans le fichier du projet). */
export function lireCodeMembre(): string {
  try {
    return globalThis.sessionStorage?.getItem(CLE_CODE) ?? "";
  } catch {
    return "";
  }
}

export function ecrireCodeMembre(code: string): void {
  try {
    if (code) globalThis.sessionStorage?.setItem(CLE_CODE, code);
    else globalThis.sessionStorage?.removeItem(CLE_CODE);
  } catch {
    /* stockage indisponible */
  }
}

const CLE_GUIDE = "eao.guide-vu";
let guideVuIci = false;

/** Le guide d'accueil a-t-il déjà été vu dans ce navigateur ? */
export function lireGuideVu(): boolean {
  return guideVuIci || lire(CLE_GUIDE) === "oui";
}

export function ecrireGuideVu(): void {
  guideVuIci = true;
  ecrire(CLE_GUIDE, "oui");
}
