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

function ecrire(cle: string, valeur: string | null): void {
  try {
    if (valeur === null) globalThis.localStorage?.removeItem(cle);
    else globalThis.localStorage?.setItem(cle, valeur);
  } catch {
    /* stockage indisponible : on continue sans */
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

export function ecrireBrouillon(json: string | null): void {
  ecrire(CLE_PROJET, json);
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
