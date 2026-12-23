// Calculs longs de la carte (placement, routage), décrits par une demande : la même fonction sert dans la page
// et dans le fil de calcul (src/calcul.worker.ts). Sans DOM.
import type { Projet } from "./projet.ts";
import type { Regles } from "./carte.ts";
import {
  ajusterCarte,
  appliquerPropositionCarte,
  changerFaces,
  choisirFormat,
  placerEtRouter,
  reagencerSelonBoitier,
  routerANouveau,
  type Bilan,
  type BilanReagencement,
  type FormatDemande,
} from "./etape-carte.ts";
import type { PropositionCarte } from "./conseil-carte.ts";

export type DemandeCarte =
  | { action: "placer"; format: FormatDemande; regles: Partial<Regles> }
  | { action: "ajuster"; format: FormatDemande }
  | { action: "router"; regles: Partial<Regles> }
  | { action: "faces"; faces: 1 | 2 }
  | { action: "proposition"; proposition: PropositionCarte }
  | { action: "reagencer" };

export type BilanCalcul = Bilan & Partial<BilanReagencement> & { actuelleGardee?: boolean };

/** Fait le calcul demandé sur le projet donné (qu'il modifie). */
export function executerCalcul(p: Projet, d: DemandeCarte): BilanCalcul {
  switch (d.action) {
    case "placer":
      choisirFormat(p, d.format);
      return placerEtRouter(p, d.regles);
    case "ajuster":
      return ajusterCarte(p, d.format);
    case "router":
      return routerANouveau(p, d.regles);
    case "faces":
      return changerFaces(p, d.faces);
    case "proposition":
      return appliquerPropositionCarte(p, d.proposition);
    case "reagencer":
      return reagencerSelonBoitier(p);
  }
}

/** Parties du projet que le calcul lit ou écrit : si l'une change pendant le calcul, son résultat ne vaut plus. */
const PARTIES = ["besoins", "composants", "netlist", "carte", "fabrication", "verifications", "boitier"] as const;
export type Empreinte = Record<(typeof PARTIES)[number], string>;

export function empreinteProjet(p: Projet): Empreinte {
  return Object.fromEntries(PARTIES.map((k) => [k, JSON.stringify(p[k]) ?? ""])) as Empreinte;
}

/** Vrai si le projet n'a pas bougé depuis `avant` (l'historique et les réglages d'affichage ne comptent pas). */
export function inchange(p: Projet, avant: Empreinte): boolean {
  const e = empreinteProjet(p);
  return PARTIES.every((k) => e[k] === avant[k]);
}

/** Recopie dans le projet ouvert ce que le calcul a produit ; `nHistorique` : lignes d'historique déjà là au départ. */
export function reporterCalcul(p: Projet, calcule: Projet, nHistorique: number): void {
  for (const k of PARTIES) {
    if (calcule[k] === undefined) delete (p as unknown as Record<string, unknown>)[k];
    else (p as unknown as Record<string, unknown>)[k] = calcule[k];
  }
  p.historique.push(...calcule.historique.slice(nHistorique));
}
