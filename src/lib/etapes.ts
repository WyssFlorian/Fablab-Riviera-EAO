// État de chaque étape, lu dans le projet : sert à la barre d'étapes, au message de reprise
// et au repli des étapes terminées. Fonctions pures, sans DOM.
import { ORDRE_ETAPES, type Etape, type Projet } from "./projet.ts";
import { carteProgrammable } from "./programmation.ts";
import { MESSAGE_SORTIE } from "./assemblage.ts";

export type EtatEtape = "a_faire" | "en_cours" | "faite" | "sans_objet";

function verifsOk(p: Projet, etape: Etape): number {
  return p.verifications.filter((v) => v.etape === etape && v.statut === "ok").length;
}

/** État de chaque étape, dans l'ordre du logiciel. */
export function etatsEtapes(p: Projet): Record<Etape, EtatEtape> {
  const b = p.besoins;
  const preEtude: EtatEtape =
    b.description.trim() && b.fonctions.length ? "faite" : b.description.trim() || b.questions_reponses.length ? "en_cours" : "a_faire";
  const pieces: EtatEtape = p.composants.length ? "faite" : "a_faire";
  const schema: EtatEtape = p.netlist.nets.length ? "faite" : "a_faire";
  const carteFaite = p.carte.placements.length > 0 && p.carte.pistes.length > 0;
  const carte: EtatEtape = carteFaite ? "faite" : p.carte.placements.length ? "en_cours" : "a_faire";
  // Le G-code est calculé par la page : l'étape est faite quand les contrôles à la machine sont cochés.
  const cnc: EtatEtape = !carteFaite ? "a_faire" : verifsOk(p, "cnc") ? "faite" : "en_cours";
  // fini quand le retrait du stock est confirmé, même sans pièce du stock à retirer (rien n'est alors enregistré)
  const montageFini =
    (p.retraits_stock ?? []).some((r) => r.etape === "montage") || p.verifications.some((v) => v.etape === "montage" && v.statut === "ok" && v.message === MESSAGE_SORTIE);
  const montage: EtatEtape = montageFini ? "faite" : verifsOk(p, "montage") ? "en_cours" : "a_faire";
  const programmation: EtatEtape = p.composants.length && !carteProgrammable(p) ? "sans_objet" : p.programme ? "faite" : "a_faire";
  const bt = p.boitier;
  const boitier: EtatEtape = !bt?.choix
    ? "a_faire"
    : bt.choix === "commerce"
      ? bt.commerce?.reference || bt.commerce?.lien
        ? "faite"
        : "en_cours"
      : bt.mesures?.confirme && verifsOk(p, "boitier")
        ? "faite"
        : "en_cours";
  return { "pre-etude": preEtude, pieces, schema, carte, cnc, montage, programmation, boitier };
}

/** Première étape qui n'est ni faite ni sans objet ; la dernière si tout est fait. */
export function etapeCourante(etats: Record<Etape, EtatEtape>): Etape {
  return ORDRE_ETAPES.find((e) => etats[e] === "a_faire" || etats[e] === "en_cours") ?? ORDRE_ETAPES[ORDRE_ETAPES.length - 1];
}

export const LIBELLES_ETAT: Record<EtatEtape, string> = {
  a_faire: "à faire",
  en_cours: "en cours",
  faite: "faite",
  sans_objet: "rien à faire",
};
