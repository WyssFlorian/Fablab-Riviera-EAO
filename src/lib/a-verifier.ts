// Cotes à vérifier (Florian, 12.12.2026) : en orange sur le dessin d'implantation et sur le boîtier,
// avec un lien vers la fiche de la pièce (bouton « Compléter » de l'étape 2) pour la mettre à jour.
import type { Projet } from "./projet.ts";
import { composantsPlaces } from "./carte.ts";

export const ORANGE = "#d9730d";

export interface CoteAVerifier {
  ref: string;
  quoi: string;
}

/** Lien interne qui ouvre la fenêtre « Compléter » de la pièce. */
export const lienCompleter = (ref: string) => `#completer-${encodeURIComponent(ref)}`;

export function refDuLien(href: string): string | undefined {
  const m = /#completer-(.+)$/.exec(href);
  return m ? decodeURIComponent(m[1]!) : undefined;
}

/** Pièces de la carte dont l'empreinte est supposée (cotes du boîtier standard, pas mesurées). */
export function empreintesAVerifier(p: Projet): CoteAVerifier[] {
  try {
    return composantsPlaces(p)
      .filter((q) => q.empreinte.approx)
      .map((q) => ({ ref: q.c.ref, quoi: `empreinte supposée (${q.empreinte.nom}) : écartement des pattes et encombrement à mesurer` }));
  } catch {
    return [];
  }
}
