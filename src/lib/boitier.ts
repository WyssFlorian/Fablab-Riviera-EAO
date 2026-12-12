// Étape 8 : boîtier imprimé en 3D (ou du commerce) pour la carte montée.
// Florian (12.12.2026) : mesures réelles de la carte montée d'abord, puis la forme voulue, puis une esquisse où
// le membre déplace écrans, boutons et connecteurs. Formes simples aux angles arrondis ; ouvertures, logement
// de piles, pieds (patins), fixations et inserts en laiton ; tout doit pouvoir se monter et se démonter.
//
// Construction retenue (à confirmer par un premier essai d'impression) :
// - fond = plancher + parois + 4 colonnes d'angle percées pour inserts laiton (vis du couvercle) ;
// - la carte n'a pas de trous de fixation : elle pose sur 4 appuis d'angle, des butées la calent, et 4 presseurs
//   sous le couvercle la tiennent quand il est vissé. On dévisse le couvercle, la carte sort.
// - couvercle = plaque percée (écran, boutons…) + rebord de centrage + presseurs ; imprimé à l'envers.
import type { Composant, Projet } from "./projet.ts";
import { composantsPlaces, estDeporte, netsSecteur, type ComposantPlace } from "./carte.ts";
import { cocher, estMecanique } from "./schema.ts";
import { carteProgrammable } from "./programmation.ts";
import {
  cercle,
  deplacer,
  extruder,
  fichier3mf,
  pave,
  rectArrondi,
  rectangle,
  retourner,
  secteurAnneau,
  tube,
  type Maillage,
  type P2,
  type Repere,
} from "./maillage.ts";

export type Boitier = NonNullable<Projet["boitier"]>;
export type Ouverture = NonNullable<Boitier["ouvertures"]>[number];
export type FaceBoitier = Ouverture["face"];
export type Mesures = NonNullable<Boitier["mesures"]>;

export const FACES: { id: FaceBoitier; nom: string }[] = [
  { id: "dessus", nom: "Dessus (couvercle)" },
  { id: "avant", nom: "Face avant" },
  { id: "arriere", nom: "Face arrière" },
  { id: "gauche", nom: "Côté gauche" },
  { id: "droite", nom: "Côté droit" },
  { id: "dessous", nom: "Dessous" },
];

/** Inserts laiton à chaud courants (trou conseillé, à confirmer selon les inserts du Fablab). */
export const INSERTS = {
  M2: { trou_mm: 3.2, profondeur_mm: 4, passage_mm: 2.4 },
  "M2.5": { trou_mm: 3.6, profondeur_mm: 5, passage_mm: 2.9 },
  M3: { trou_mm: 4.0, profondeur_mm: 6, passage_mm: 3.4 },
} as const;

const EPAISSEUR_FOND = 2;
const EPAISSEUR_COUVERCLE = 2;
const JEU_HAUT = 3;
const REBORD_H = 2;
const REBORD_E = 1.2;

const r1 = (x: number) => Math.round(x * 10) / 10;

// ---------- hauteurs des pièces ----------

function microfarads(t: string): number {
  const m = /(\d+(?:[.,]\d+)?)\s*(µ|u|m)F/i.exec(t);
  if (!m) return 0;
  const v = Number(m[1]!.replace(",", "."));
  return m[2]!.toLowerCase() === "m" ? v * 1000 : v;
}

/** Hauteur estimée d'une pièce au-dessus de la carte (mm), faute de mesure. */
export function hauteurPiece(c: Composant): number {
  if (c.dimensions?.hauteur_mm) return c.dimensions.hauteur_mm;
  const t = `${c.designation} ${c.valeur ?? ""}`;
  if (/nano|uno|esp|pico|pro mini|module/i.test(t)) return /arduino|nano|uno|esp|pico/i.test(t) ? 16 : 15;
  if (/chimique|[ée]lectrolytique/i.test(t) || (/^C\d/.test(c.ref) && microfarads(t) >= 10)) {
    const uf = microfarads(t);
    return uf >= 1000 ? 25 : uf >= 220 ? 17 : uf >= 47 ? 12 : 9;
  }
  if (/transfo/i.test(t)) return 30;
  if (/r[ée]gulateur|78\d\d|79\d\d|lm317|to-?220|dissipateur/i.test(t)) return 20;
  if (/relais/i.test(t)) return 16;
  if (/potentiom[eè]tre/i.test(t)) return 15;
  if (/porte[- ]?fusible/i.test(t)) return 12;
  if (/jack|embase|coaxial/i.test(t)) return 11;
  if (/bornier|borne/i.test(t)) return 10;
  if (/buzzer|piezo|piézo/i.test(t)) return 10;
  if (/\bled\b/i.test(t)) return 9;
  if (/support|dip|circuit int/i.test(t)) return 8;
  if (/transistor|to-?92/i.test(t)) return 6;
  if (/r[ée]sistance|diode|condensateur/i.test(t)) return 6;
  return 8;
}

function piecesCarte(p: Projet): ComposantPlace[] {
  try {
    return composantsPlaces(p);
  } catch {
    return [];
  }
}

/** Mesures proposées avant que le membre mesure sa carte montée. */
export function mesuresParDefaut(p: Projet): Mesures {
  const places = piecesCarte(p);
  const hauteur = Math.max(5, ...places.map((q) => hauteurPiece(q.c)));
  return {
    longueur_mm: p.carte.largeur_mm ?? 80,
    largeur_mm: p.carte.hauteur_mm ?? 60,
    epaisseur_mm: 1.6,
    dessus_mm: Math.ceil(hauteur),
    dessous_mm: 2.5,
    confirme: false,
  };
}

// ---------- piles ----------

interface Pile {
  ref: string;
  nom: string;
  l: number; // le long de x
  p: number; // profondeur (y)
  h: number;
}

function pileDe(c: Composant): Pile | undefined {
  const t = `${c.designation} ${c.valeur ?? ""}`;
  if (!/pile|batterie|accu|coupleur/i.test(t) || /bouton|cr\s?20\d\d|cr\s?1220/i.test(t)) return undefined;
  const n = Number(/(\d)\s*[x×]\s*(?:pile|aa)/i.exec(t)?.[1] ?? /(\d)\s*piles/i.exec(t)?.[1] ?? 1);
  if (/9\s*V|6F22|6LR61/i.test(t)) return { ref: c.ref, nom: "pile 9 V", l: 49, p: 27, h: 18 };
  if (/18650/.test(t)) return { ref: c.ref, nom: `${n} × 18650`, l: 78, p: 21 * n + 2, h: 22 };
  if (/\bAAA\b|LR03/i.test(t)) return { ref: c.ref, nom: `${n} × AAA`, l: 50, p: 11 * n + 3, h: 13 };
  return { ref: c.ref, nom: `${n} × AA`, l: 58, p: 15 * n + 3, h: 16 };
}

/** Piles reliées par fils (pas soudées sur la carte) : elles ont besoin d'un logement. */
export function pilesALoger(p: Projet): Pile[] {
  const surCarte = new Set(p.carte.placements.map((x) => x.ref));
  return p.composants.filter((c) => !surCarte.has(c.ref) || estDeporte(c)).map(pileDe).filter((x): x is Pile => !!x);
}

// ---------- cotes ----------

export interface Cotes {
  /** Extérieur (mm). */
  Lo: number;
  Wo: number;
  /** Hauteur du fond (plancher + parois) ; le couvercle s'ajoute dessus. */
  Hfond: number;
  tc: number;
  t: number;
  tf: number;
  R: number;
  Hi: number;
  /** Carte dans le boîtier : coin avant gauche, dessous de la carte. */
  bx0: number;
  by0: number;
  bz: number;
  L: number;
  W: number;
  e: number;
  H: number;
  appui: number;
  jeu: number;
  /** Colonnes d'angle (vis du couvercle). */
  postes: P2[];
  dp: number;
  /** Axe où la carte laisse la place aux colonnes : marges aux extrémités x ou y. */
  axe: "x" | "y";
  piles: { pile: Pile; y0: number; y1: number }[];
  insert: { vis: "M2" | "M2.5" | "M3"; trou_mm: number; profondeur_mm: number; passage_mm: number };
  /** Ce qui fixe la hauteur intérieure. */
  hauteurPar: string;
}

/** Bord de carte le plus proche d'une pièce placée (repère carte : y vers le bas = vers l'avant du boîtier). */
function bordProche(q: ComposantPlace, L: number, W: number): { face: FaceBoitier; distance: number } {
  const d: [FaceBoitier, number][] = [
    ["gauche", q.boite.x0],
    ["droite", L - q.boite.x1],
    ["arriere", q.boite.y0],
    ["avant", W - q.boite.y1],
  ];
  d.sort((a, b) => a[1] - b[1]);
  return { face: d[0]![0], distance: Math.max(0, d[0]![1]) };
}

const estPriseCarte = (c: Composant) => /jack|embase\s*dc|coaxial|usb|iec|rj45|d-?sub/i.test(c.designation);

export function cotes(p: Projet): Cotes {
  const b = p.boitier ?? {};
  const m = b.mesures ?? mesuresParDefaut(p);
  const t = b.paroi_mm ?? 2;
  const tf = EPAISSEUR_FOND;
  const tc = EPAISSEUR_COUVERCLE;
  const jeu = b.jeu_mm ?? 0.5;
  const vis = b.insert?.vis ?? "M3";
  const ins = { ...INSERTS[vis], ...(b.insert ?? {}), vis };
  const dp = ins.trou_mm + 4;
  const appui = Math.max(3, m.dessous_mm + 1);
  const L = m.longueur_mm;
  const W = m.largeur_mm;
  // les colonnes d'angle prennent la place aux deux bouts où il y a le moins de prises
  const places = piecesCarte(p);
  const faces = places.filter((q) => estPriseCarte(q.c)).map((q) => bordProche(q, p.carte.largeur_mm ?? L, p.carte.hauteur_mm ?? W).face);
  const surX = faces.filter((f) => f === "gauche" || f === "droite").length;
  const surY = faces.length - surX;
  const axe: "x" | "y" = surX <= surY ? "x" : "y";
  const marge = dp + 1;
  const mx = axe === "x" ? marge : jeu;
  const my = axe === "y" ? marge : jeu;
  const piles = pilesALoger(p);
  const R = Math.max(t + 0.6, b.rayon_mm ?? 4);
  const Li = L + 2 * mx;
  let Wi = W + 2 * my;
  const pilesY: Cotes["piles"] = [];
  for (const pile of piles) {
    const y0 = t + Wi + 1.6;
    Wi += 1.6 + pile.p + 1;
    pilesY.push({ pile, y0, y1: y0 + pile.p + 1 });
  }
  const bz = tf + appui;
  let Hi = appui + m.epaisseur_mm + m.dessus_mm + JEU_HAUT;
  let hauteurPar = "la carte montée et sa pièce la plus haute";
  for (const pile of piles)
    if (pile.h + 3 > Hi) {
      Hi = pile.h + 3;
      hauteurPar = `le logement de ${pile.nom}`;
    }
  const Lo = Li + 2 * t;
  const Wo = Wi + 2 * t;
  const base: Cotes = {
    Lo, Wo, Hfond: tf + Hi, tc, t, tf, R, Hi, bx0: t + mx, by0: t + my, bz, L, W, e: m.epaisseur_mm, H: m.dessus_mm, appui, jeu,
    postes: [], dp, axe, piles: pilesY, insert: ins, hauteurPar,
  };
  // pièces de façade (écran, boutons) qui descendent sous le couvercle au-dessus de la carte
  for (const o of b.ouvertures ?? []) {
    if (o.face !== "dessus" || !o.profondeur_mm) continue;
    const sous = hauteurSousOuverture(p, base, o);
    if (sous + o.profondeur_mm + 1 > Hi + 0.01) {
      Hi = sous + o.profondeur_mm + 1;
      base.hauteurPar = `${o.ref ?? o.nom} (${o.profondeur_mm} mm sous le couvercle) au-dessus des pièces de la carte`;
    }
  }
  if (b.hauteur_interieure_mm && b.hauteur_interieure_mm > Hi) {
    Hi = b.hauteur_interieure_mm;
    base.hauteurPar = "la hauteur intérieure choisie";
  }
  base.Hi = r1(Hi);
  base.Hfond = r1(tf + Hi);
  const c = t + dp / 2 - 0.3;
  base.postes = [[c, c], [Lo - c, c], [Lo - c, Wo - c], [c, Wo - c]];
  return base;
}

/** Carte → boîtier (x, y en mm). Le bord haut de la carte (y = 0) est vers l'arrière. */
export function versBoite(k: Cotes, xc: number, yc: number): P2 {
  return [k.bx0 + xc, k.by0 + (k.W - yc)];
}

/** Plus haut point (z) des pièces de la carte sous l'empreinte d'une ouverture du couvercle. */
function hauteurSousOuverture(p: Projet, k: Cotes, o: Ouverture): number {
  const demi = [o.largeur_mm / 2 + 2, o.hauteur_mm / 2 + 2];
  let haut = 0;
  const carteX = [k.bx0, k.bx0 + k.L];
  const carteY = [k.by0, k.by0 + k.W];
  if (o.x_mm + demi[0]! < carteX[0]! || o.x_mm - demi[0]! > carteX[1]! || o.y_mm + demi[1]! < carteY[0]! || o.y_mm - demi[1]! > carteY[1]!) return 0;
  haut = k.appui + k.e + 1; // au-dessus de la carte nue
  for (const q of piecesCarte(p)) {
    const [ax, ay] = versBoite(k, q.boite.x0, q.boite.y1);
    const [bx, by] = versBoite(k, q.boite.x1, q.boite.y0);
    if (o.x_mm + demi[0]! < ax || o.x_mm - demi[0]! > bx || o.y_mm + demi[1]! < ay || o.y_mm - demi[1]! > by) continue;
    haut = Math.max(haut, k.appui + k.e + hauteurPiece(q.c));
  }
  return haut;
}

/** Taille extérieure d'une face (largeur u, hauteur v), vue de l'extérieur. */
export function tailleFace(k: Cotes, f: FaceBoitier): P2 {
  if (f === "dessus" || f === "dessous") return [k.Lo, k.Wo];
  if (f === "avant" || f === "arriere") return [k.Lo, k.Hfond];
  return [k.Wo, k.Hfond];
}

/** Zone permise pour le centre d'une ouverture sur sa face (bords, coins arrondis, rebord du couvercle). */
export function zonePermise(k: Cotes, o: Ouverture): { u0: number; u1: number; v0: number; v1: number } {
  const [U] = tailleFace(k, o.face);
  const dw = o.largeur_mm / 2;
  const dh = o.hauteur_mm / 2;
  if (o.face === "dessus" || o.face === "dessous") {
    const m = k.t + REBORD_E + 1.5;
    return { u0: m + dw, u1: k.Lo - m - dw, v0: m + dh, v1: k.Wo - m - dh };
  }
  return { u0: k.R + 1 + dw, u1: U - k.R - 1 - dw, v0: k.tf + 1 + dh, v1: k.Hfond - REBORD_H - 1.5 - dh };
}

// ---------- ouvertures proposées ----------

interface Modele {
  forme: Ouverture["forme"];
  l: number;
  h: number;
  profondeur?: number;
  fixations?: Ouverture["fixations"];
  ou: "dessus" | "arriere";
  quoi: string;
}

/** Découpe proposée pour une pièce posée par fils (cotes courantes, toutes à confirmer au pied à coulisse). */
function modeleFacade(c: Composant): Modele | undefined {
  const t = `${c.designation} ${c.valeur ?? ""}`;
  if (pileDe(c)) return undefined;
  if (/lcd|1602|2004/i.test(t)) return { forme: "rectangle", l: 72, h: 25, profondeur: 14, fixations: { entraxe_x_mm: 75, entraxe_y_mm: 31, trou_mm: 2.5 }, ou: "dessus", quoi: "fenêtre de l'écran" };
  if (/oled|ssd1306/i.test(t)) return { forme: "rectangle", l: 25, h: 14, profondeur: 6, fixations: { entraxe_x_mm: 23.5, entraxe_y_mm: 23.8, trou_mm: 1.8 }, ou: "dessus", quoi: "fenêtre de l'écran" };
  if (/afficheur|7 segments|tm1637|max7219|[ée]cran/i.test(t)) return { forme: "rectangle", l: 31, h: 13, profondeur: 10, fixations: { entraxe_x_mm: 38, entraxe_y_mm: 19.5, trou_mm: 1.8 }, ou: "dessus", quoi: "fenêtre de l'afficheur" };
  if (/interrupteur|inverseur|commutateur/i.test(t)) {
    if (/levier|toggle|mts/i.test(t)) return { forme: "rond", l: 6.2, h: 6.2, profondeur: 15, ou: "dessus", quoi: "trou de l'interrupteur" };
    return { forme: "rectangle", l: 19.5, h: 13, profondeur: 15, ou: /secteur|230/i.test(t) ? "arriere" : "dessus", quoi: "découpe de l'interrupteur à bascule" };
  }
  if (/bouton|poussoir/i.test(t)) return { forme: "rond", l: 12, h: 12, profondeur: 18, ou: "dessus", quoi: "trou du bouton" };
  if (/potentiom/i.test(t)) return { forme: "rond", l: 7.2, h: 7.2, profondeur: 18, ou: "dessus", quoi: "trou de l'axe du potentiomètre" };
  if (/buzzer|piezo|piézo/i.test(t)) return { forme: "grille", l: 14, h: 14, profondeur: 8, ou: "dessus", quoi: "grille du buzzer" };
  if (/haut-parleur/i.test(t)) return { forme: "grille", l: 30, h: 30, profondeur: 15, ou: "dessus", quoi: "grille du haut-parleur" };
  if (/ventilateur/i.test(t)) {
    const d = Number(/(\d{2})\s*mm/.exec(t)?.[1] ?? 40);
    const e = d >= 80 ? 71.5 : d >= 60 ? 50 : d >= 50 ? 40 : d >= 40 ? 32 : d >= 30 ? 24 : d - 8;
    return { forme: "grille", l: d - 4, h: d - 4, ou: "arriere", quoi: "grille du ventilateur", fixations: { entraxe_x_mm: e, entraxe_y_mm: e, trou_mm: 3.4, traversantes: true } };
  }
  if (/iec|c14|prise secteur|embase secteur/i.test(t)) return { forme: "rectangle", l: 27.5, h: 20, ou: "arriere", quoi: "découpe de l'embase secteur" };
  if (/\bled\b/i.test(t) && !/ruban|bande|strip|ws28/i.test(t)) return { forme: "rond", l: 5.2, h: 5.2, profondeur: 8, ou: "dessus", quoi: "trou de la LED" };
  return { forme: "rond", l: 6, h: 6, ou: "arriere", quoi: "passage du câble" };
}

const court = (c: Composant) => c.designation.replace(/\s*\(.*$/, "").slice(0, 40);

export interface Proposition {
  ouvertures: Ouverture[];
  alertes: string[];
}

/** Ouvertures proposées : prises au bord de la carte, USB, pièces de façade posées par fils, buzzer. */
export function ouverturesProposees(p: Projet, k = cotes({ ...p, boitier: { ...(p.boitier ?? {}), ouvertures: [] } })): Proposition {
  const res: Ouverture[] = [];
  const alertes: string[] = [];
  const Lc = p.carte.largeur_mm ?? k.L;
  const Wc = p.carte.hauteur_mm ?? k.W;
  const places = piecesCarte(p);
  const surMur = (q: ComposantPlace, centreZ: number, forme: Ouverture["forme"], l: number, h: number, nom: string) => {
    const { face, distance } = bordProche(q, Lc, Wc);
    const [cx, cy] = versBoite(k, (q.boite.x0 + q.boite.x1) / 2, (q.boite.y0 + q.boite.y1) / 2);
    const u = face === "avant" ? cx : face === "arriere" ? k.Lo - cx : face === "gauche" ? k.Wo - cy : cy;
    const versParoi = distance + (face === "gauche" || face === "droite" ? k.bx0 - k.t : k.by0 - k.t);
    if (versParoi > 6) alertes.push(`${q.c.ref} est à ${r1(versParoi)} mm de la paroi : la fiche risque de ne pas atteindre la prise. Rapproche ${q.c.ref} du bord de la carte (étape 4) ou vérifie la longueur de la fiche (à confirmer).`);
    res.push({ nom, ref: q.c.ref, face, forme, largeur_mm: l, hauteur_mm: h, x_mm: r1(u), y_mm: r1(centreZ) });
  };
  for (const q of places) {
    const t = `${q.c.designation} ${q.c.valeur ?? ""}`;
    if (/jack|embase\s*dc|coaxial/i.test(t)) surMur(q, k.bz + k.e + 6.5, "rond", 8, 8, `Prise d'alimentation ${q.c.ref}`);
    else if (/usb/i.test(t)) {
      const [l, h] = /micro/i.test(t) ? [10, 5] : /type[- ]?c/i.test(t) ? [10, 4.5] : /mini/i.test(t) ? [9, 5] : /type[- ]?b/i.test(t) ? [13, 12] : [12, 8];
      surMur(q, k.bz + k.e + h / 2 + 1, "rectangle", l + 1, h + 1, `Prise USB ${q.c.ref}`);
    } else {
      // pièces soudées sur la carte qu'on regarde ou qu'on manipule à travers le couvercle
      const [x, y] = versBoite(k, (q.boite.x0 + q.boite.x1) / 2, (q.boite.y0 + q.boite.y1) / 2);
      const dessus = (nom: string, forme: Ouverture["forme"], l: number, h: number) =>
        res.push({ nom: `${nom} ${q.c.ref}`, ref: q.c.ref, face: "dessus", forme, largeur_mm: r1(l), hauteur_mm: r1(h), x_mm: r1(x), y_mm: r1(y) });
      const atteint = (quoi: string, plus: number) => {
        const manque = k.Hfond + k.tc - (k.bz + k.e);
        alertes.push(`${q.c.ref} est soudé sur la carte : ${quoi} doit dépasser de la carte d'au moins ${Math.ceil(manque + plus)} mm pour sortir du couvercle (axe long, rallonge ou capuchon, à confirmer).`);
      };
      const corps: P2 = [q.boite.x1 - q.boite.x0, q.boite.y1 - q.boite.y0];
      if (/pilote|driver|lm391\d|max72\d\d|uln2003|ampli/i.test(t)) continue; // circuit qui commande l'affichage, pas l'affichage
      if (/buzzer|piezo|piézo/i.test(t)) dessus("Grille du buzzer", "grille", 12, 12);
      else if (/bargraph|barre de \d* ?led|afficheur|7 segments|[ée]cran|lcd|oled/i.test(t)) dessus("Fenêtre de l'affichage", "rectangle", Math.max(6, corps[0] - 2), Math.max(4, corps[1] - 2));
      else if (/potentiom/i.test(t) && !/ajustable|trimmer/i.test(t)) {
        dessus("Trou de l'axe du potentiomètre", "rond", 7.2, 7.2);
        atteint("son axe", 8);
      } else if (/interrupteur|inverseur/i.test(t)) {
        if (/levier|toggle|mts/i.test(t)) {
          dessus("Trou du levier de l'interrupteur", "rond", 6.2, 6.2);
          atteint("le levier", 5);
        } else {
          dessus("Découpe de l'interrupteur", "rectangle", Math.max(6, corps[0] + 0.5), Math.max(4, corps[1] + 0.5));
          atteint("l'interrupteur", 3);
        }
      } else if (/bouton|poussoir/i.test(t)) {
        dessus("Trou du bouton", "rond", 6, 6);
        atteint("le bouton (capuchon ou poussoir prolongé)", 2);
      } else if (/ntc|thermistance|capteur de temp|dht\d|ds18b20|lm35(?!\d)|bme\d|sht\d/i.test(t)) dessus("Aération au-dessus de la sonde", "grille", 14, 14);
      else if (/\bled\b/i.test(t) && !/ruban|bande|strip|ws28/i.test(t)) dessus("Trou de la LED", "rond", 5.2, 5.2);
    }
  }
  // prise USB de la carte programmable (Arduino Nano…) : seulement si elle arrive au bord
  const prog = carteProgrammable(p);
  const qp = prog && places.find((q) => q.c.ref === prog.ref);
  if (prog && qp) {
    const pads = new Map(qp.pastilles.map((x) => [x.n, x]));
    const p1 = pads.get(1);
    const a = pads.get(prog.type === "nano" ? 16 : Math.floor(qp.pastilles.length / 2));
    const b2 = pads.get(prog.type === "nano" ? 17 : Math.floor(qp.pastilles.length / 2) + 1);
    if (p1 && a && b2 && prog.type === "nano") {
      const mx = (a.x + b2.x) / 2;
      const my = (a.y + b2.y) / 2;
      const d = Math.hypot(mx - p1.x, my - p1.y) || 1;
      const ux = (mx - p1.x) / d;
      const uy = (my - p1.y) / d;
      const fx = mx + ux * 5;
      const fy = my + uy * 5;
      const vers = Math.abs(ux) > Math.abs(uy) ? (ux > 0 ? { face: "droite" as const, dist: Lc - fx } : { face: "gauche" as const, dist: fx }) : uy > 0 ? { face: "avant" as const, dist: Wc - fy } : { face: "arriere" as const, dist: fy };
      const paroi = vers.dist + (vers.face === "gauche" || vers.face === "droite" ? k.bx0 - k.t : k.by0 - k.t);
      if (paroi <= 6) {
        const [cx, cy] = versBoite(k, fx, fy);
        const u = vers.face === "avant" ? cx : vers.face === "arriere" ? k.Lo - cx : vers.face === "gauche" ? k.Wo - cy : cy;
        res.push({ nom: `Prise USB de ${prog.ref} (programmation)`, ref: prog.ref, face: vers.face, forme: "rectangle", largeur_mm: 12, hauteur_mm: 9, x_mm: r1(u), y_mm: r1(k.bz + k.e + 8.5 + 1.6 + 2) });
      } else
        alertes.push(`La prise USB de ${prog.ref} est à ${r1(paroi)} mm de la paroi : pas d'ouverture, le câble n'y arrive pas. Programme la carte avant de fermer le boîtier (le couvercle se dévisse), ou place ${prog.ref} au bord de la carte (étape 4).`);
    }
  }
  // pièces posées par fils : sur le couvercle ou à l'arrière
  const surCarte = new Set(places.map((q) => q.c.ref));
  // « (prise 3 fils) » ne fait pas d'un ventilateur une pièce mécanique : on juge le nom sans ses précisions
  const mecanique = (c: Composant) => estMecanique({ ...c, designation: c.designation.replace(/\([^)]*\)/g, " ") });
  const facade = p.composants.filter((c) => !mecanique(c) && !/bo[iî]tier/i.test(c.designation) && (estDeporte(c) || (!surCarte.has(c.ref) && p.carte.placements.length > 0 && !/^X\d/.test(c.ref) && !/support|barrette/i.test(c.designation))));
  const modeles = facade.map((c) => ({ c, m: modeleFacade(c) })).filter((x): x is { c: Composant; m: Modele } => !!x.m);
  // trop haut pour la paroi (ventilateur de 40 mm dans un boîtier bas) : sur le couvercle
  for (const x of modeles) if (x.m.ou === "arriere" && x.m.h > k.Hfond - k.tf - REBORD_H - 4) x.m = { ...x.m, ou: "dessus", profondeur: x.m.profondeur ?? 12 };
  const ecrans = modeles.filter((x) => x.m.ou === "dessus" && x.m.fixations);
  const autres = modeles.filter((x) => x.m.ou === "dessus" && !x.m.fixations);
  const arriere = modeles.filter((x) => x.m.ou === "arriere");
  const rangee = (liste: typeof modeles, face: FaceBoitier, v: number, longueur: number) =>
    liste.forEach(({ c, m }, i) =>
      res.push({
        nom: `${m.quoi[0]!.toUpperCase()}${m.quoi.slice(1)} ${c.ref} (${court(c)})`,
        ref: c.ref,
        face,
        forme: m.forme,
        largeur_mm: m.l,
        hauteur_mm: m.h,
        x_mm: r1((longueur * (i + 1)) / (liste.length + 1)),
        y_mm: r1(v),
        ...(m.profondeur ? { profondeur_mm: m.profondeur } : {}),
        ...(m.fixations ? { fixations: m.fixations } : {}),
      }),
    );
  rangee(ecrans, "dessus", k.Wo * 0.65, k.Lo);
  rangee(autres, "dessus", ecrans.length ? k.Wo * 0.28 : k.Wo / 2, k.Lo);
  rangee(arriere, "arriere", Math.min(k.Hfond / 2, k.Hfond - 8), k.Lo);
  // aucune ouverture proposée ne chevauche une autre : on cherche la place libre la plus proche
  const placees: Ouverture[] = [];
  for (const o of res) {
    const libre = (x: number, y: number) => {
      const z = zonePermise(k, o);
      if (x < z.u0 || x > z.u1 || y < z.v0 || y > z.v1) return false;
      const [l, h] = encombrement(o);
      if (o.face === "dessus" && k.postes.some(([px, py]) => Math.abs(x - px) < l / 2 + k.dp / 2 + 1 && Math.abs(y - py) < h / 2 + k.dp / 2 + 1)) return false;
      return !placees.some((a) => a.face === o.face && Math.abs(a.x_mm - x) < (encombrement(a)[0] + l) / 2 + 2 && Math.abs(a.y_mm - y) < (encombrement(a)[1] + h) / 2 + 2);
    };
    if (!libre(o.x_mm, o.y_mm)) {
      const [U, V] = tailleFace(k, o.face);
      let best: P2 | undefined;
      let bd = Infinity;
      for (let x = 0; x <= U; x += 1)
        for (let y = 0; y <= V; y += 1) {
          const d = (x - o.x_mm) ** 2 + (y - o.y_mm) ** 2;
          if (d < bd && libre(x, y)) {
            bd = d;
            best = [x, y];
          }
        }
      if (best) [o.x_mm, o.y_mm] = best;
      else alertes.push(`Pas de place pour « ${o.nom} » sur ${FACES.find((f) => f.id === o.face)!.nom.toLowerCase()} : change-la de face, réduis-la ou augmente la hauteur intérieure.`);
    }
    placees.push(o);
  }
  return { ouvertures: res, alertes };
}

/** Crée le boîtier du projet avec ses valeurs de départ (mesures à confirmer, ouvertures proposées). */
export function initialiserBoitier(p: Projet): Boitier {
  if (!p.boitier) p.boitier = {};
  const b = p.boitier;
  b.mesures ??= mesuresParDefaut(p);
  b.forme ??= "simple";
  b.couvercle ??= "visse";
  b.fixation_carte ??= "appuis";
  b.pieds ??= "patins";
  b.materiau ??= "PETG (ou PLA pour un premier essai)";
  if (!b.ouvertures) b.ouvertures = ouverturesProposees(p).ouvertures;
  return b;
}

/** Recalcule les ouvertures proposées (les déplacements du membre sont perdus). */
export function reproposerOuvertures(p: Projet): string[] {
  const b = initialiserBoitier(p);
  const r = ouverturesProposees(p);
  b.ouvertures = r.ouvertures;
  return r.alertes;
}

// ---------- vérifications ----------

export function alertesBoitier(p: Projet): string[] {
  const b = p.boitier;
  if (!b) return [];
  const k = cotes(p);
  const res: string[] = [...ouverturesProposees(p).alertes];
  const ouv = b.ouvertures ?? [];
  for (const o of ouv) {
    const z = zonePermise(k, o);
    if (o.x_mm < z.u0 - 0.01 || o.x_mm > z.u1 + 0.01 || o.y_mm < z.v0 - 0.01 || o.y_mm > z.v1 + 0.01)
      res.push(`« ${o.nom} » dépasse de sa face (${FACES.find((f) => f.id === o.face)!.nom.toLowerCase()}) ou touche un bord : elle n'est pas découpée tant que tu ne la déplaces pas ou ne la réduis pas.`);
    if (o.face === "dessus")
      for (const [px, py] of k.postes)
        if (Math.abs(o.x_mm - px) < o.largeur_mm / 2 + k.dp / 2 + 0.5 && Math.abs(o.y_mm - py) < o.hauteur_mm / 2 + k.dp / 2 + 0.5)
          res.push(`« ${o.nom} » touche une vis du couvercle : elle n'est pas découpée tant que tu ne l'éloignes pas du coin.`);
  }
  for (let i = 0; i < ouv.length; i++)
    for (let j = i + 1; j < ouv.length; j++) {
      const a = ouv[i]!;
      const c = ouv[j]!;
      if (a.face !== c.face) continue;
      const ea = encombrement(a);
      const ec = encombrement(c);
      if (Math.abs(a.x_mm - c.x_mm) < (ea[0] + ec[0]) / 2 + 1 && Math.abs(a.y_mm - c.y_mm) < (ea[1] + ec[1]) / 2 + 1) res.push(`« ${a.nom} » et « ${c.nom} » se chevauchent : la seconde n'est pas découpée tant que tu ne les écartes pas.`);
    }
  if (k.R > Math.min(k.Lo, k.Wo) / 3) res.push("Rayon des angles trop grand pour ce boîtier : réduis-le.");
  if (netsSecteur(p).size) res.push("Carte reliée au 230 V : boîtier fermé, aucune vis ni pièce sous tension accessible, embase avec terre et fusible ; contrôle obligatoire par un membre expérimenté avant la première mise sous tension. Imprime en PETG ou ASA, pas en PLA (à confirmer).");
  if (b.forme === "particuliere") res.push("Forme particulière demandée : la page dessine une boîte simple aux angles arrondis comme point de départ ; la forme voulue est à adapter avec un·e membre (à confirmer).");
  return res;
}

/** Encombrement d'une ouverture sur sa face, pièce comprise (écran avec ses fixations). */
export function encombrement(o: Ouverture): P2 {
  if (o.fixations) return [Math.max(o.largeur_mm, o.fixations.entraxe_x_mm + 5), Math.max(o.hauteur_mm, o.fixations.entraxe_y_mm + 5)];
  return [o.largeur_mm, o.hauteur_mm];
}

// ---------- géométrie ----------

/** Contour(s) d'une ouverture dans le repère de sa face (u, v). */
export function contoursOuverture(o: Ouverture, u = o.x_mm, v = o.y_mm): P2[][] {
  const vis: P2[][] = [];
  if (o.fixations?.traversantes) {
    const { entraxe_x_mm: ex, entraxe_y_mm: ey, trou_mm } = o.fixations;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) vis.push(cercle(u + (sx! * ex) / 2, v + (sy! * ey) / 2, trou_mm / 2, 20));
  }
  return [...contourSeul(o, u, v), ...vis];
}

function contourSeul(o: Ouverture, u: number, v: number): P2[][] {
  const l = o.largeur_mm;
  const h = o.hauteur_mm;
  if (o.forme === "rond") return [cercle(u, v, l / 2, 32)];
  if (o.forme === "rectangle") return [rectArrondi(u - l / 2, v - h / 2, u + l / 2, v + h / 2, Math.min(1, l / 4, h / 4), 3)];
  // grille : trous de 2 mm en quinconce dans l'ellipse
  const res: P2[][] = [];
  const pas = 3.4;
  for (let j = -Math.floor(h / 2 / pas); j <= Math.floor(h / 2 / pas); j++)
    for (let i = -Math.floor(l / 2 / pas) - 1; i <= Math.floor(l / 2 / pas) + 1; i++) {
      const x = i * pas + (j % 2 ? pas / 2 : 0);
      const y = j * pas * 0.87;
      if ((x / (l / 2)) ** 2 + (y / (h / 2)) ** 2 <= 1) res.push(cercle(u + x, v + y, 1, 12));
    }
  return res;
}

/** Ouvertures découpées sur une face : celles qui sortent de la face ou en chevauchent une autre sont laissées de côté (signalées). */
export function ouverturesDecoupees(p: Projet, f: FaceBoitier, k = cotes(p)): Ouverture[] {
  const res: Ouverture[] = [];
  for (const o of p.boitier?.ouvertures ?? []) {
    if (o.face !== f) continue;
    const z = zonePermise(k, o);
    if (o.x_mm < z.u0 - 0.01 || o.x_mm > z.u1 + 0.01 || o.y_mm < z.v0 - 0.01 || o.y_mm > z.v1 + 0.01) continue;
    if (res.some((x) => Math.abs(x.x_mm - o.x_mm) < (x.largeur_mm + o.largeur_mm) / 2 + 0.8 && Math.abs(x.y_mm - o.y_mm) < (x.hauteur_mm + o.hauteur_mm) / 2 + 0.8)) continue;
    if (f === "dessus" && k.postes.some(([px, py]) => Math.abs(o.x_mm - px) < o.largeur_mm / 2 + k.dp / 2 + 0.5 && Math.abs(o.y_mm - py) < o.hauteur_mm / 2 + k.dp / 2 + 0.5)) continue;
    res.push(o);
  }
  return res;
}

function trousFace(p: Projet, k: Cotes, f: FaceBoitier, versPlan: (u: number, v: number) => P2): P2[][] {
  return ouverturesDecoupees(p, f, k).flatMap((o) => contoursOuverture(o).map((c) => c.map(([u, v]) => versPlan(u, v))));
}

export interface Geometrie {
  cotes: Cotes;
  fond: Maillage[];
  couvercle: Maillage[];
}

/** Volumes du boîtier, assemblé (couvercle en place). */
export function geometrie(p: Projet): Geometrie {
  const b = p.boitier ?? {};
  const k = cotes(p);
  const { Lo, Wo, Hfond, t, tf, tc, R } = k;
  const fond: Maillage[] = [];
  const couvercle: Maillage[] = [];
  // plancher (logements de patins dans la première couche)
  const trousDessous = trousFace(p, k, "dessous", (u, v) => [Lo - u, v]);
  const patins: P2[][] = b.pieds === "aucun" ? [] : [[12, 12], [Lo - 12, 12], [Lo - 12, Wo - 12], [12, Wo - 12]].map(([x, y]) => cercle(x!, y!, 5.25, 32));
  fond.push(extruder("Plancher (patins)", rectArrondi(0, 0, Lo, Wo, R), [...trousDessous, ...patins], 0, 1));
  fond.push(extruder("Plancher", rectArrondi(0, 0, Lo, Wo, R), trousDessous, 1, tf));
  // parois planes, percées
  const parois: { f: FaceBoitier; S: number; r: Repere; nom: string }[] = [
    { f: "avant", S: Lo, nom: "Paroi avant", r: { origine: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1], w: [0, 1, 0] } },
    { f: "arriere", S: Lo, nom: "Paroi arrière", r: { origine: [Lo, Wo, 0], u: [-1, 0, 0], v: [0, 0, 1], w: [0, -1, 0] } },
    { f: "gauche", S: Wo, nom: "Paroi gauche", r: { origine: [0, Wo, 0], u: [0, -1, 0], v: [0, 0, 1], w: [1, 0, 0] } },
    { f: "droite", S: Wo, nom: "Paroi droite", r: { origine: [Lo, 0, 0], u: [0, 1, 0], v: [0, 0, 1], w: [-1, 0, 0] } },
  ];
  for (const x of parois) fond.push(extruder(x.nom, rectangle(R - 0.05, 0, x.S - R + 0.05, Hfond), trousFace(p, k, x.f, (u, v) => [u, v]), 0, t, x.r));
  // coins arrondis
  const coins: [number, number, number][] = [[R, R, 180], [Lo - R, R, 270], [Lo - R, Wo - R, 0], [R, Wo - R, 90]];
  for (const [cx, cy, a] of coins) fond.push(extruder("Coin", secteurAnneau(cx, cy, R, R - t, a, a + 90), [], 0, Hfond));
  // colonnes d'angle, percées pour l'insert laiton
  for (const [x, y] of k.postes) fond.push(tube("Colonne (insert laiton)", x, y, k.dp / 2, k.insert.trou_mm / 2, tf - 0.01, Hfond));
  // appuis de la carte (coins) et butées
  const [bx0, by0] = [k.bx0, k.by0];
  const [bx1, by1] = [k.bx0 + k.L, k.by0 + k.W];
  const a = 4;
  for (const [x, y, sx, sy] of [[bx0, by0, 1, 1], [bx1, by0, -1, 1], [bx1, by1, -1, -1], [bx0, by1, 1, -1]] as [number, number, number, number][]) {
    fond.push(pave("Appui de la carte", x, y, tf - 0.01, x + sx * a, y + sy * a, k.bz));
    const haut = k.bz + k.e + 1.5;
    if (k.axe === "x") fond.push(pave("Butée de la carte", x - sx * k.jeu, y + sy * 1, tf - 0.01, x - sx * (k.jeu + 2), y + sy * 9, haut));
    else fond.push(pave("Butée de la carte", x + sx * 1, y - sy * k.jeu, tf - 0.01, x + sx * 9, y - sy * (k.jeu + 2), haut));
  }
  // logements de piles : cloison et maintien sous le couvercle
  for (const { pile, y0, y1 } of k.piles) {
    fond.push(pave(`Cloison du logement (${pile.nom})`, t - 0.01, y0 - 1.6, tf - 0.01, Lo - t + 0.01, y0, Math.min(Hfond - REBORD_H - 0.5, tf + pile.h * 0.6)));
    const yc = (y0 + y1) / 2;
    couvercle.push(pave(`Maintien de la pile (${pile.nom})`, Lo / 2 - 8, yc - 1, tf + pile.h + 0.5, Lo / 2 + 8, yc + 1, Hfond + 0.01));
  }
  // couvercle : plaque percée (ouvertures du dessus, vis)
  const trousDessus = [...trousFace(p, k, "dessus", (u, v) => [u, v]), ...k.postes.map(([x, y]) => cercle(x, y, k.insert.passage_mm / 2, 24))];
  couvercle.push(extruder("Couvercle", rectArrondi(0, 0, Lo, Wo, R), trousDessus, Hfond, Hfond + tc));
  // rebord de centrage, entre les colonnes
  const j = 0.3;
  const zr = Hfond - REBORD_H;
  const xa = t + k.dp + 1;
  const ya = t + k.dp + 1;
  couvercle.push(pave("Rebord", xa, t + j, zr, Lo - xa, t + j + REBORD_E, Hfond + 0.01));
  couvercle.push(pave("Rebord", xa, Wo - t - j - REBORD_E, zr, Lo - xa, Wo - t - j, Hfond + 0.01));
  couvercle.push(pave("Rebord", t + j, ya, zr, t + j + REBORD_E, Wo - ya, Hfond + 0.01));
  couvercle.push(pave("Rebord", Lo - t - j - REBORD_E, ya, zr, Lo - t - j, Wo - ya, Hfond + 0.01));
  // presseurs : tiennent la carte quand le couvercle est vissé
  for (const [x, y] of presseurs(p, k)) couvercle.push(tube("Presseur de la carte", x, y, 2.5, 0, k.bz + k.e + 0.3, Hfond + 0.01, 20));
  // fixations des écrans sous le couvercle (vis autotaraudeuses)
  for (const o of b.ouvertures ?? []) {
    if (o.face !== "dessus" || !o.fixations || o.fixations.traversantes) continue;
    const { entraxe_x_mm: ex, entraxe_y_mm: ey, trou_mm } = o.fixations;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]])
      couvercle.push(tube(`Fixation de ${o.ref ?? "l'écran"}`, o.x_mm + (sx! * ex) / 2, o.y_mm + (sy! * ey) / 2, 2.6, trou_mm / 2, Hfond - 5, Hfond + 0.01, 20));
  }
  return { cotes: k, fond, couvercle };
}

/** Presseurs aux coins de la carte, là où aucune pièce ne gêne. */
export function presseurs(p: Projet, k = cotes(p)): P2[] {
  const places = piecesCarte(p);
  const res: P2[] = [];
  for (const [xc, yc] of [[3, 3], [k.L - 3, 3], [k.L - 3, k.W - 3], [3, k.W - 3]] as P2[]) {
    const gene = places.some((q) => xc > q.boite.x0 - 3 && xc < q.boite.x1 + 3 && yc > q.boite.y0 - 3 && yc < q.boite.y1 + 3);
    if (!gene) res.push(versBoite(k, xc, yc));
  }
  return res;
}

/** Fichier 3MF prêt à trancher : fond debout, couvercle retourné à côté. */
export function fichierBoitier(p: Projet): Uint8Array {
  const g = geometrie(p);
  const k = g.cotes;
  const couvercle = g.couvercle.map((m) => deplacer(retourner(m, k.Hfond + k.tc, k.Wo), k.Lo + 10, 0, 0));
  return fichier3mf(
    [
      { nom: "Fond du boîtier", volumes: g.fond },
      { nom: "Couvercle du boîtier (imprimé à l'envers)", volumes: couvercle },
    ],
    `${p.meta.titre} : boîtier Fablab-Riviera`,
  );
}

export function nomFichierBoitier(p: Projet): string {
  const t = p.meta.titre.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "projet";
  return `Fablab-Riviera-boitier-${t}`;
}

/** Visserie et accessoires à prévoir. */
export function materielBoitier(p: Projet): string[] {
  const b = p.boitier ?? {};
  const k = cotes(p);
  const v = k.insert.vis;
  const res = [
    `4 inserts laiton à chaud ${v} (trou de ${k.insert.trou_mm} mm, profondeur ${k.insert.profondeur_mm} mm, à confirmer selon les inserts du Fablab)`,
    `4 vis ${v} × ${Math.max(6, Math.round(k.tc + k.insert.profondeur_mm))} à tête cylindrique pour le couvercle`,
  ];
  if (b.pieds !== "aucun") res.push("4 patins caoutchouc adhésifs Ø 10 mm (logements de 1 mm sous le fond)");
  const ecrans = (b.ouvertures ?? []).filter((o) => o.fixations && !o.fixations.traversantes);
  for (const o of (b.ouvertures ?? []).filter((x) => x.fixations?.traversantes)) res.push(`4 vis pour fixer ${o.ref ?? "la pièce"} à travers la paroi (vis de ventilateur ou M3, longueur à confirmer)`);
  if (ecrans.length) res.push(`${ecrans.length * 4} vis autotaraudeuses M2 × 5 pour ${ecrans.length > 1 ? "les écrans" : "l'écran"} (entraxe à mesurer sur le module, à confirmer)`);
  for (const { pile } of k.piles) res.push(`Logement pour ${pile.nom} (${pile.ref}) derrière la carte, tenu par le couvercle`);
  return res;
}

/** Dimensions intérieures minimales pour choisir un boîtier du commerce. */
export function dimensionsCommerce(p: Projet): { L: number; W: number; H: number } {
  const m = p.boitier?.mesures ?? mesuresParDefaut(p);
  const piles = pilesALoger(p);
  return {
    L: Math.ceil(m.longueur_mm + 4),
    W: Math.ceil(m.largeur_mm + 4 + piles.reduce((s, x) => s + x.p + 3, 0)),
    H: Math.ceil(Math.max(m.dessous_mm + 3 + m.epaisseur_mm + m.dessus_mm + 3, ...piles.map((x) => x.h + 3))),
  };
}

export const MESURES_OK = "Carte montée mesurée au pied à coulisse";
export const ESQUISSE_OK = "Ouvertures vérifiées sur l'esquisse (écran, boutons, prises)";
export const APERCU_OK = "Aperçu 3D vérifié avant l'impression";

export function controlesBoitier(p: Projet): string[] {
  const res = [
    MESURES_OK,
    ESQUISSE_OK,
    APERCU_OK,
    "Premier essai : coin du fond imprimé seul pour vérifier inserts et jeux (à confirmer)",
    "Inserts laiton posés au fer à souder, droits et affleurants",
    "Carte posée sur ses appuis, couvercle vissé : la carte ne bouge pas et tout se démonte",
  ];
  if (netsSecteur(p).size) res.push("Boîtier 230 V fermé, aucune partie sous tension accessible, contrôlé par un membre expérimenté");
  return res;
}

export const cocherBoitier = (p: Projet, libelle: string, ok: boolean) => cocher(p, libelle, ok, "boitier");
