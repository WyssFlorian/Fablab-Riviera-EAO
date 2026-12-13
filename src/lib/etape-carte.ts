// Enchaînement de l'étape 4 : placement, routage, contrôle et check-list.
import type { Projet } from "./projet.ts";
import { composantsCarte, netsSecteur, placerAutomatiquement, regles, type Regles } from "./carte.ts";
import { ciblesCarte, mesuresParDefaut, suivreCarte } from "./boitier.ts";

const f1 = (v: number) => v.toLocaleString("fr-CH", { maximumFractionDigits: 2 });
import { concerneSecteur } from "./pre-etude.ts";
import { routerCarte } from "./routage.ts";
import { controlerDRC, type PointDRC } from "./drc.ts";
import { estCoche } from "./schema.ts";
import type { PropositionCarte } from "./conseil-carte.ts";

export const IMPRESSION = "Carte imprimée à l'échelle 1, composants posés dessus";
export const ISOLEMENT_SECTEUR = "Isolement secteur de la carte vérifié par un·e membre expérimenté·e";

/** Au-delà de ce nombre de ponts, la page propose de passer en double face. */
export const SEUIL_PONTS_DOUBLE_FACE = 3;

export interface Bilan {
  pistes: number;
  ponts: number;
  /** Pistes tracées côté composants (double face). */
  dessus: number;
  ms: number;
  /** Projet 230 V : vrai si toutes les pistes tiennent l'écart secteur, faux si la basse tension a dû se rapprocher. */
  ecartLarge?: boolean;
}

function enregistrerRoutage(p: Projet, debut: number, action: string, maintenant: Date): Bilan {
  const faces = p.carte.faces === 2 ? 2 : 1;
  const r = routerCarte(p, { faces });
  p.carte.faces = faces;
  p.carte.pistes = r.pistes.map((t) => ({ net: t.net, largeur_mm: t.largeur_mm, face: t.face, points: t.points }));
  p.carte.ponts = r.ponts;
  const dessus = r.pistes.filter((t) => t.face === "dessus").length;
  // une vérification d'impression faite sur l'ancienne carte ne vaut plus
  p.verifications = p.verifications.filter((v) => !(v.etape === "carte" && v.statut === "ok"));
  const large = netsSecteur(p).size ? (r.ecart_large ? `, toutes les pistes à ${f1(regles(p).ecart_secteur_mm)} mm ou plus` : `, basse tension à l'écart normal (plus de ponts sinon)`) : "";
  const detail = faces === 2 ? `${r.pistes.length} pistes dont ${dessus} côté composants, ${r.ponts.length} ponts (double face)` : `${r.pistes.length} pistes, ${r.ponts.length} ponts`;
  p.historique.push({ date: maintenant.toISOString(), etape: "carte", action: `${action} : ${detail}${large}`, par: "moteur-navigateur" });
  return { pistes: r.pistes.length, ponts: r.ponts.length, dessus, ms: Date.now() - debut, ...(netsSecteur(p).size ? { ecartLarge: !!r.ecart_large } : {}) };
}

/** Passe la carte en simple ou double face et refait le routage (le placement est gardé). */
export function changerFaces(p: Projet, faces: 1 | 2, maintenant = new Date()): Bilan {
  const debut = Date.now();
  p.carte.faces = faces;
  return enregistrerRoutage(p, debut, faces === 2 ? "Passage en double face et routage" : "Retour en simple face et routage", maintenant);
}

/** Vrai quand la page doit proposer la double face : simple face avec trop de ponts à souder. */
export function doubleFaceConseillee(p: Projet): boolean {
  return p.carte.faces !== 2 && (p.carte.ponts?.length ?? 0) > SEUIL_PONTS_DOUBLE_FACE;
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

export interface BilanReagencement extends Bilan {
  deplaces: string[];
  tailleChangee: boolean;
  horsCarte: string[];
}

/**
 * Réagence la carte d'après le boîtier (Florian, 13.12.2026) : prises et pièces vues à travers le couvercle sous
 * leurs ouvertures, tournées vers leur paroi ; puis routage, et les étapes 5 et 6 sont à refaire (gravure, montage).
 * Les ouvertures des pièces de la carte suivent leur nouvelle place ; celles des pièces posées par fils restent.
 */
export function reagencerSelonBoitier(p: Projet, maintenant = new Date()): BilanReagencement {
  const debut = Date.now();
  const cibles = ciblesCarte(p);
  const avant = new Map(p.carte.placements.map((x) => [x.ref, x]));
  const taille = p.carte.largeur_mm && p.carte.hauteur_mm ? { largeur: p.carte.largeur_mm, hauteur: p.carte.hauteur_mm } : undefined;
  let pl = placerAutomatiquement(p, regles(p), { cibles, taille });
  if (pl.horsCarte.length && taille) pl = placerAutomatiquement(p, regles(p), { cibles }); // carte trop petite : elle grandit
  const tailleChangee = !!taille && (pl.largeur !== taille.largeur || pl.hauteur !== taille.hauteur);
  p.carte.largeur_mm = pl.largeur;
  p.carte.hauteur_mm = pl.hauteur;
  p.carte.placements = pl.placements;
  const deplaces = pl.placements.filter((x) => {
    const a = avant.get(x.ref);
    return !a || Math.abs(a.x - x.x) > 0.01 || Math.abs(a.y - x.y) > 0.01 || a.rotation !== x.rotation;
  }).map((x) => x.ref);
  const bilan = enregistrerRoutage(p, debut, `Réagencement d'après le boîtier (${deplaces.length} pièce${deplaces.length > 1 ? "s" : ""} déplacée${deplaces.length > 1 ? "s" : ""}) et routage`, maintenant);
  // étapes 5 et 6 : la carte a changé, gravure, soudure, contrôles et validation 230 V sont à refaire
  delete p.fabrication.reglages_cnc;
  p.fabrication.fichiers = p.fabrication.fichiers.filter((f) => f.type !== "gcode");
  p.verifications = p.verifications.filter((v) => v.etape !== "cnc" && v.etape !== "montage");
  // étape 8 : mesures à refaire si la carte change de taille ; ouvertures des pièces de la carte recalées
  if (p.boitier) {
    if (tailleChangee || !p.boitier.mesures) p.boitier.mesures = { ...mesuresParDefaut(p), ...(p.boitier.mesures && !tailleChangee ? p.boitier.mesures : {}) };
    if (tailleChangee) p.verifications = p.verifications.filter((v) => v.etape !== "boitier");
    suivreCarte(p);
  }
  return { ...bilan, deplaces, tailleChangee, horsCarte: pl.horsCarte };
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
  ];
  const dessus = p.carte.faces === 2 ? p.carte.pistes.filter((t) => t.face === "dessus").length : 0;
  if (dessus) res.push({ libelle: `Double face : ${dessus} piste${dessus > 1 ? "s" : ""} côté composants, pastilles à souder des deux côtés`, ok: true });
  res.push(
    { libelle: IMPRESSION, ok: estCoche(p, IMPRESSION, "carte"), manuel: IMPRESSION },
  );
  if (concerneSecteur(p)) res.push({ libelle: ISOLEMENT_SECTEUR, ok: estCoche(p, ISOLEMENT_SECTEUR, "carte"), manuel: ISOLEMENT_SECTEUR });
  return res;
}
