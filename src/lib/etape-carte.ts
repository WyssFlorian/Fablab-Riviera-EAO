// Enchaînement de l'étape 4 : placement, routage, contrôle et check-list.
import type { Projet } from "./projet.ts";
import { composantsCarte, placerAutomatiquement, regles, type Regles } from "./carte.ts";
import { concerneSecteur } from "./pre-etude.ts";
import { routerCarte } from "./routage.ts";
import { controlerDRC, type PointDRC } from "./drc.ts";
import { estCoche } from "./schema.ts";
import type { PropositionCarte } from "./conseil-carte.ts";

export const IMPRESSION = "Carte imprimée à l'échelle 1, composants posés dessus";
export const ISOLEMENT_SECTEUR = "Isolement secteur de la carte vérifié par un membre expérimenté";

export interface Bilan {
  pistes: number;
  ponts: number;
  ms: number;
}

function enregistrerRoutage(p: Projet, debut: number, action: string, maintenant: Date): Bilan {
  const r = routerCarte(p);
  p.carte.faces = 1;
  p.carte.pistes = r.pistes.map((t) => ({ net: t.net, largeur_mm: t.largeur_mm, face: "dessous", points: t.points }));
  p.carte.ponts = r.ponts;
  // une vérification d'impression faite sur l'ancienne carte ne vaut plus
  p.verifications = p.verifications.filter((v) => !(v.etape === "carte" && v.statut === "ok"));
  p.historique.push({ date: maintenant.toISOString(), etape: "carte", action: `${action} : ${r.pistes.length} pistes, ${r.ponts.length} ponts`, par: "moteur-navigateur" });
  return { pistes: r.pistes.length, ponts: r.ponts.length, ms: Date.now() - debut };
}

/** Placement automatique puis routage. */
export function placerEtRouter(p: Projet, nouvellesRegles?: Partial<Regles>, maintenant = new Date()): Bilan & { horsCarte: string[] } {
  const debut = Date.now();
  if (nouvellesRegles) p.carte.regles = { ...regles(p), ...nouvellesRegles };
  const pl = placerAutomatiquement(p);
  p.carte.largeur_mm = pl.largeur;
  p.carte.hauteur_mm = pl.hauteur;
  p.carte.placements = pl.placements;
  return { ...enregistrerRoutage(p, debut, "Placement automatique et routage", maintenant), horsCarte: pl.horsCarte };
}

/** Garde le placement, refait seulement le routage (après un changement de règles). */
export function routerANouveau(p: Projet, nouvellesRegles?: Partial<Regles>, maintenant = new Date()): Bilan {
  const debut = Date.now();
  if (nouvellesRegles) p.carte.regles = { ...regles(p), ...nouvellesRegles };
  return enregistrerRoutage(p, debut, "Routage", maintenant);
}

/** Applique le placement proposé par Claude, puis route. */
export function appliquerPropositionCarte(p: Projet, s: PropositionCarte, maintenant = new Date()): Bilan {
  const debut = Date.now();
  if (s.largeur) p.carte.largeur_mm = s.largeur;
  if (s.hauteur) p.carte.hauteur_mm = s.hauteur;
  p.carte.placements = s.placements;
  p.verifications = p.verifications.filter((v) => !(v.etape === "carte" && v.statut === "a_verifier"));
  for (const m of s.conseils) p.verifications.push({ etape: "carte", statut: "a_verifier", message: m });
  p.historique.push({ date: maintenant.toISOString(), etape: "carte", action: "Placement proposé par l'IA", par: "ia" });
  return enregistrerRoutage(p, debut, "Routage du placement de l'IA", maintenant);
}

export interface ControleCarte {
  libelle: string;
  ok: boolean;
  manuel?: string;
}

export function controlerCarte(p: Projet, drc: PointDRC[] = controlerDRC(p)): ControleCarte[] {
  const routee = p.carte.placements.length > 0 && composantsCarte(p).length > 0;
  const erreurs = drc.filter((d) => d.niveau === "erreur").length;
  const ponts = p.carte.ponts?.length ?? 0;
  const res: ControleCarte[] = [
    { libelle: "Composants placés et carte routée", ok: routee && p.carte.pistes.length > 0 },
    { libelle: erreurs ? `Erreurs du contrôle DRC (${erreurs})` : "Contrôle DRC sans erreur", ok: routee && erreurs === 0 },
    { libelle: ponts ? `Ponts à souder (${ponts}) : notés pour le montage` : "Aucun pont à souder", ok: routee && ponts === 0 },
    { libelle: IMPRESSION, ok: estCoche(p, IMPRESSION, "carte"), manuel: IMPRESSION },
  ];
  if (concerneSecteur(p)) res.push({ libelle: ISOLEMENT_SECTEUR, ok: estCoche(p, ISOLEMENT_SECTEUR, "carte"), manuel: ISOLEMENT_SECTEUR });
  return res;
}
