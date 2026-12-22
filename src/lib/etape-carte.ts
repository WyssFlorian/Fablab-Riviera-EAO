// Enchaînement de l'étape 4 : placement, routage, contrôle et check-list.
import type { Projet } from "./projet.ts";
import { cadreAuto, composantsCarte, composantsPlaces, formatCarte, netsSecteur, placerAutomatiquement, regles, type Regles, type ResultatPlacement } from "./carte.ts";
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

/** Format auto : surfaces et proportions de départ essayées, de la plus sûre à la plus serrée. */
const ESSAIS_FORMAT: { aisance: number; proportion: number }[] = [
  { aisance: 2.4, proportion: 4 / 3 },
  { aisance: 2, proportion: 0.8 },
  { aisance: 1.6, proportion: 0.8 },
  { aisance: 2, proportion: 4 / 3 },
  { aisance: 1.2, proportion: 0.8 },
  { aisance: 1.6, proportion: 4 / 3 },
  { aisance: 1.2, proportion: 4 / 3 },
];
/** Un pont de plus n'est accepté que s'il fait gagner au moins cette part de la surface. */
const COUT_PONT = 0.15;

function poser(p: Projet, pl: ResultatPlacement): void {
  p.carte.largeur_mm = pl.largeur;
  p.carte.hauteur_mm = pl.hauteur;
  p.carte.placements = pl.placements;
}

/**
 * Format auto (Florian, 22.12.2026) : plusieurs placements plus ou moins serrés, routés rapidement ; on garde la carte la
 * plus petite, en comptant chaque pont à souder comme de la surface en plus. La taille maximale du cahier des charges est
 * tenue quand c'est possible. Le temps est limité ; le premier essai est toujours fait. Rend null si aucun essai ne
 * fait mieux que la carte actuelle.
 */
function placementAuJuste(p: Projet, actuelle: Projet["carte"] | null, budgetMs = 5000): ResultatPlacement | null {
  const t0 = Date.now();
  const { largeur_max_mm: Wmax = Infinity, hauteur_max_mm: Hmax = Infinity } = p.besoins.contraintes;
  const copie = structuredClone(p);
  let mieux: { pl: ResultatPlacement | null; note: number[] } | null = null;
  const noter = (hors: number, erreurs: number, W: number, H: number, ponts: number): number[] => [hors, erreurs, Number(W > Wmax + 1e-6 || H > Hmax + 1e-6), W * H * (1 + COUT_PONT * ponts)];
  if (actuelle) mieux = { pl: null, note: noter(0, 0, actuelle.largeur_mm!, actuelle.hauteur_mm!, actuelle.ponts?.length ?? 0) };
  const essayer = (pl: ResultatPlacement) => {
    poser(copie, pl);
    const r = routerCarte(copie, { faces: p.carte.faces === 2 ? 2 : 1, budgetMs: 500 });
    copie.carte.pistes = r.pistes;
    copie.carte.ponts = r.ponts;
    const erreurs = pl.horsCarte.length ? 0 : controlerDRC(copie).filter((d) => d.niveau === "erreur").length;
    const ponts = r.ponts.length;
    const note = noter(pl.horsCarte.length, erreurs, pl.largeur, pl.hauteur, ponts);
    const i = mieux ? note.findIndex((v, k) => Math.abs(v - mieux!.note[k]!) > 1e-6) : 0;
    if (!mieux || (i >= 0 && note[i]! < mieux.note[i]!)) mieux = { pl, note };
  };
  for (const [k, o] of ESSAIS_FORMAT.entries()) {
    if (k && Date.now() - t0 > budgetMs) break;
    essayer(placerAutomatiquement(p, regles(p), o));
  }
  // rien ne tient dans la taille maximale : on place dans cette taille, quitte à laisser des pièces dehors
  if (mieux!.note[2] && Number.isFinite(Wmax) && Number.isFinite(Hmax)) {
    const pl = placerAutomatiquement(p, regles(p), { taille: { largeur: Wmax, hauteur: Hmax } });
    if (!pl.horsCarte.length) return pl;
  }
  return mieux!.pl;
}

/** Placement automatique puis routage. */
export function placerEtRouter(p: Projet, nouvellesRegles?: Partial<Regles>, maintenant = new Date()): Bilan & { horsCarte: string[]; actuelleGardee?: boolean } {
  const debut = Date.now();
  const reglesAvant = JSON.stringify(regles(p));
  if (nouvellesRegles) p.carte.regles = { ...regles(p), ...nouvellesRegles };
  const reglesChangees = JSON.stringify(regles(p)) !== reglesAvant;
  const avant = [p.carte.largeur_mm, p.carte.hauteur_mm];
  const auto = formatCarte(p).auto && composantsCarte(p).length > 0;
  const actuelle = auto && !reglesChangees ? carteActuelle(p) : null;
  const pl = auto ? placementAuJuste(p, actuelle) : placerAutomatiquement(p);
  if (!pl) {
    // aucun essai n'est meilleur : la carte actuelle reste, au format demandé
    p.carte = actuelle!;
    const bilan = noterAjustement(p, debut, "Placer et router : la carte actuelle reste la meilleure", maintenant);
    carteChangee(p, avant[0] !== p.carte.largeur_mm || avant[1] !== p.carte.hauteur_mm);
    return { ...bilan, horsCarte: [], actuelleGardee: true };
  }
  poser(p, pl);
  const bilan = enregistrerRoutage(p, debut, "Placement automatique et routage", maintenant);
  carteChangee(p, avant[0] !== pl.largeur || avant[1] !== pl.hauteur);
  return { ...bilan, horsCarte: pl.horsCarte };
}

/** Carte déjà placée et routée, recadrée au format demandé, si elle est complète et sans erreur. */
function carteActuelle(p: Projet): Projet["carte"] | null {
  if (!p.carte.pistes.length || p.carte.placements.length !== composantsCarte(p).length) return null;
  const copie = structuredClone(p);
  recadrer(copie);
  return controlerDRC(copie).some((d) => d.niveau === "erreur") ? null : copie.carte;
}

/** Bilan et historique d'une carte dont le routage est gardé. */
function noterAjustement(p: Projet, debut: number, action: string, maintenant: Date): Bilan {
  p.historique.push({ date: maintenant.toISOString(), etape: "carte", action: `${action} : ${f1(p.carte.largeur_mm!)} × ${f1(p.carte.hauteur_mm!)} mm, routage gardé`, par: "moteur-navigateur" });
  return { pistes: p.carte.pistes.length, ponts: p.carte.ponts?.length ?? 0, dessus: p.carte.pistes.filter((t) => t.face === "dessus").length, ms: Date.now() - debut };
}

/** Recadre la carte autour des composants placés (format auto) ; placements, pistes et ponts suivent le décalage. */
function recadrer(p: Projet): void {
  const boites = composantsPlaces(p).map((q) => q.boite);
  if (!boites.length) return;
  const f = formatCarte(p);
  if (f.auto) {
    const c = cadreAuto(boites, f.marge, !!p.carte.trous_fixation);
    p.carte.largeur_mm = c.W;
    p.carte.hauteur_mm = c.H;
    decaler(p, c.dx, c.dy);
  }
}

function decaler(p: Projet, dx: number, dy: number): void {
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  const pt = ([x, y]: [number, number]): [number, number] => [r(x + dx), r(y + dy)];
  p.carte.placements = p.carte.placements.map((q) => ({ ...q, x: r(q.x + dx), y: r(q.y + dy) }));
  p.carte.pistes = p.carte.pistes.map((t) => ({ ...t, points: t.points.map(pt) }));
  if (p.carte.ponts) p.carte.ponts = p.carte.ponts.map((b) => ({ ...b, de: pt(b.de), a: pt(b.a) }));
}

export interface FormatDemande {
  auto: boolean;
  marge_mm?: number;
  /** Taille fixe voulue (format auto désactivé). */
  largeur_mm?: number;
  hauteur_mm?: number;
  trous_fixation: boolean;
}

/** Enregistre le format choisi à l'étape 4 ; la carte ne change qu'au prochain ajustement ou placement. */
export function choisirFormat(p: Projet, f: FormatDemande): void {
  p.carte.format = { auto: f.auto, ...(f.marge_mm !== undefined ? { marge_mm: f.marge_mm } : {}) };
  if (f.trous_fixation) p.carte.trous_fixation = true;
  else delete p.carte.trous_fixation;
  if (!f.auto && f.largeur_mm && f.hauteur_mm) {
    const [W, H] = [p.carte.largeur_mm, p.carte.hauteur_mm];
    p.carte.largeur_mm = f.largeur_mm;
    p.carte.hauteur_mm = f.hauteur_mm;
    // les composants déjà placés restent au milieu de la nouvelle taille
    if (W && H) decaler(p, (f.largeur_mm - W) / 2, (f.hauteur_mm - H) / 2);
  }
}

/**
 * Applique le format et les trous de fixation en gardant le placement des composants. Les pistes sont gardées si elles
 * tiennent dans la nouvelle carte sans erreur ; sinon la carte est routée à nouveau.
 */
export function ajusterCarte(p: Projet, f: FormatDemande, maintenant = new Date()): Bilan & { routageGarde: boolean } {
  const debut = Date.now();
  const avant = [p.carte.largeur_mm, p.carte.hauteur_mm];
  const etat = JSON.stringify(p.carte);
  choisirFormat(p, f);
  recadrer(p);
  const tailleChangee = avant[0] !== p.carte.largeur_mm || avant[1] !== p.carte.hauteur_mm;
  const routageGarde = p.carte.pistes.length > 0 && !controlerDRC(p).some((d) => d.niveau === "erreur");
  const bilan = routageGarde ? noterAjustement(p, debut, "Carte ajustée", maintenant) : enregistrerRoutage(p, debut, "Carte ajustée et routage", maintenant);
  if (JSON.stringify(p.carte) !== etat) {
    p.verifications = p.verifications.filter((v) => !(v.etape === "carte" && v.statut === "ok"));
    carteChangee(p, tailleChangee);
  }
  return { ...bilan, routageGarde };
}

/** La carte a changé : gravure, soudure, contrôles et validation 230 V sont à refaire, le boîtier suit. */
function carteChangee(p: Projet, tailleChangee: boolean): void {
  p.fabrication.fichiers = p.fabrication.fichiers.filter((f) => f.type !== "gcode");
  p.verifications = p.verifications.filter((v) => v.etape !== "cnc" && v.etape !== "montage");
  // étape 8 : mesures à refaire si la carte change de taille ; ouvertures des pièces de la carte recalées
  if (p.boitier) {
    if (tailleChangee || !p.boitier.mesures) p.boitier.mesures = { ...mesuresParDefaut(p), ...(p.boitier.mesures && !tailleChangee ? p.boitier.mesures : {}) };
    if (tailleChangee) p.verifications = p.verifications.filter((v) => v.etape !== "boitier");
    suivreCarte(p);
  }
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
  delete p.fabrication.reglages_cnc;
  carteChangee(p, tailleChangee);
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
  p.carte.placements = s.placements;
  // les anciennes pistes ne valent plus ; format auto : la page recadre elle-même la carte autour du placement
  p.carte.pistes = [];
  p.carte.ponts = [];
  if (formatCarte(p).auto) {
    if (s.largeur) p.carte.largeur_mm = s.largeur;
    if (s.hauteur) p.carte.hauteur_mm = s.hauteur;
    recadrer(p);
  }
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
