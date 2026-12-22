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
// Florian (12.12.2026) : les LED ressortent toujours du couvercle (surélevées ou par fils) ; un câble qui sort
// du boîtier (sonde, moteur, ruban, alimentation) passe par un presse-étoupe, un connecteur à visser ou une
// encoche en haut de la paroi, serré par une languette du couvercle (passage en S quand la place le permet).
import type { Composant, Projet } from "./projet.ts";
import { composantsPlaces, estDeporte, netsSecteur, orientationPiece, raccordsFils, trousFixation, type Cible, type ComposantPlace } from "./carte.ts";
import { cocher, estMecanique } from "./schema.ts";
import { carteProgrammable } from "./programmation.ts";
import type { CoteAVerifier } from "./a-verifier.ts";
import { decrireConsigne, faceDuCote, lireConsignes, type Consigne } from "./consignes-boitier.ts";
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
  zip,
} from "./maillage.ts";
import { fichierStep, fichierStl } from "./step.ts";
import { cotesFacade, familleFacade } from "./facade.ts";

export type Boitier = NonNullable<Projet["boitier"]>;
export type Ouverture = NonNullable<Boitier["ouvertures"]>[number];
export type FaceBoitier = Ouverture["face"];
export type Mesures = NonNullable<Boitier["mesures"]>;
export type Ajout = NonNullable<Boitier["ajouts"]>[number];

export const FACES: { id: FaceBoitier; nom: string }[] = [
  { id: "dessus", nom: "Dessus (couvercle)" },
  { id: "avant", nom: "Face avant" },
  { id: "arriere", nom: "Face arrière" },
  { id: "gauche", nom: "Côté gauche" },
  { id: "droite", nom: "Côté droit" },
  { id: "dessous", nom: "Dessous" },
];

/** Boîtier debout (Florian, 19.12.2026) : posé sur sa face avant, le couvercle devient la façade tournée vers toi. */
export const estDebout = (b: Projet["boitier"]) => b?.orientation === "debout";

const NOMS_DEBOUT: Record<FaceBoitier, string> = {
  dessus: "Façade (couvercle, tournée vers toi)",
  avant: "Base (posée sur la table)",
  arriere: "Haut",
  gauche: "Côté gauche",
  droite: "Côté droit",
  dessous: "Dos (fond du boîtier)",
};

/** Nom d'une face tel que le membre la voit, selon que le boîtier est posé à plat ou debout. */
export function nomFace(b: Projet["boitier"], f: FaceBoitier): string {
  return estDebout(b) ? NOMS_DEBOUT[f] : FACES.find((x) => x.id === f)!.nom;
}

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
const n1 = (x: number) => String(r1(x)).replace(".", ",");

const PILOTE = /pilote|driver|lm391\d|max72\d\d|uln2003|ampli/i;
const BARRE = /bargraph|barre de \d* ?led|afficheur|7 segments/i;
const estLed = (t: string) => /\bled\b/i.test(t) && !/ruban|bande|strip|ws28|matrice|module/i.test(t);
/** LED ou barre de LED soudée sur la carte : elle doit monter jusqu'au couvercle. */
// Florian (13.12.2026) : une sonde de température soudée sur la carte sort à la surface du boîtier (trou du couvercle),
// plutôt que de mesurer l'air du boîtier derrière une grille. Les modules (DHT, BME, SHT) gardent leur grille.
const SONDE = /\bntc\b|thermistance|ds18b20|\blm35(?!\d)|tmp36/i;
const estSonde = (t: string) => SONDE.test(t) && !/module|dht\d|bme\d|sht\d/i.test(t);
/** Trou de la sonde dans le couvercle (tête d'une NTC en perle ou d'un boîtier TO-92), à confirmer sur la pièce. */
const trouSonde = (t: string) => (/ds18b20|lm35|tmp36|to-?92/i.test(t) ? 5.5 : 4);

export function affleurante(c: Composant): "led" | "barre" | "sonde" | undefined {
  const t = `${c.designation} ${c.valeur ?? ""}`;
  if (PILOTE.test(t)) return undefined;
  if (estSonde(t)) return "sonde";
  if (BARRE.test(t)) return "barre";
  return estLed(t) ? "led" : undefined;
}
const led3mm = (c: Composant) => /\b3\s*mm\b/i.test(`${c.designation} ${c.valeur ?? ""}`);
/** Florian (12.12.2026) : LED de façade tenues par un support en caoutchouc ou en plastique (stock, tiroir T1). Trou à confirmer sur le support. */
export const TROU_SUPPORT_LED = { "3": 4.2, "5": 6.2 } as const;
const trouLed = (c: Composant) => TROU_SUPPORT_LED[led3mm(c) ? "3" : "5"];

// ---------- sorties de câble ----------

export type Sortie = NonNullable<Ouverture["sortie"]>;
export const SORTIES: { id: Sortie; nom: string }[] = [
  { id: "presse_etoupe", nom: "Presse-étoupe" },
  { id: "connecteur", nom: "Connecteur à visser" },
  { id: "encoche", nom: "Encoche serrée par le couvercle" },
  { id: "prise_male", nom: "Prise mâle 230 V (entrée)" },
  { id: "prise_male_fusible", nom: "Prise mâle 230 V avec porte-fusible (entrée)" },
  { id: "prise_femelle", nom: "Prise femelle 230 V (sortie)" },
];
/** Sorties permises pour un câble 230 V (Florian, 13.12.2026) : presse-étoupe ou prise secteur. */
export const SORTIES_230V: Sortie[] = ["presse_etoupe", "prise_male", "prise_male_fusible", "prise_femelle"];
export const estPrise = (s?: Sortie) => !!s && s.startsWith("prise_");
export const CABLE_DEFAUT = 5;
const PAROIS: FaceBoitier[] = ["avant", "arriere", "gauche", "droite"];
const estEncoche = (o: Ouverture) => o.sortie === "encoche" && PAROIS.includes(o.face);

/** Découpe d'une sortie de câble (cotes courantes, à confirmer sur la pièce achetée). */
export function gabaritSortie(s: Sortie, cable = CABLE_DEFAUT): { forme: Ouverture["forme"]; l: number; h: number; piece: string } {
  if (s === "presse_etoupe") {
    const [nom, d, plage] = cable <= 6.5 ? ["PG7", 12.5, "3 à 6,5"] : cable <= 8 ? ["PG9", 15.2, "4 à 8"] : cable <= 10 ? ["PG11", 18.6, "5 à 10"] : ["PG13,5", 20.4, "6 à 12"];
    return { forme: "rond", l: d, h: d, piece: `presse-étoupe ${nom} (câble de ${plage} mm, trou Ø ${String(d).replace(".", ",")} mm)` };
  }
  // embases secteur à clipser, avec terre (cotes courantes, à confirmer sur l'embase achetée)
  if (s === "prise_male") return { forme: "rectangle", l: 27.5, h: 20, piece: "embase secteur mâle IEC C14 à clipser, avec terre (cordon C13), découpe 27,5 × 20 mm" };
  if (s === "prise_male_fusible") return { forme: "rectangle", l: 27.5, h: 31, piece: "embase secteur mâle IEC C14 avec porte-fusible 5 × 20 (et interrupteur selon le modèle), découpe 27,5 × 31 mm ; fusible au calibre du schéma" };
  if (s === "prise_femelle") return { forme: "rectangle", l: 27.5, h: 20, piece: "embase secteur femelle IEC C13 à clipser, avec terre, pour l'appareil branché en sortie, découpe 27,5 × 20 mm" };
  if (s === "connecteur") {
    const d = cable <= 5 ? 12.2 : 16.2;
    return { forme: "rond", l: d, h: d, piece: `connecteur rond à visser ${d < 13 ? "GX12" : "GX16"} (embase et fiche, trou Ø ${String(d).replace(".", ",")} mm)` };
  }
  return { forme: "rectangle", l: r1(cable + 0.6), h: r1(cable + 1.5), piece: `encoche de ${n1(cable + 0.6)} mm en haut de la paroi, câble serré par la languette du couvercle` };
}

/** Applique la sortie choisie : forme et cotes ; l'encoche reste collée en haut de sa paroi. */
export function appliquerSortie(o: Ouverture, k: Cotes): void {
  if (!o.sortie) return;
  const g = gabaritSortie(o.sortie, o.cable_mm ?? CABLE_DEFAUT);
  o.forme = g.forme;
  o.largeur_mm = g.l;
  o.hauteur_mm = g.h;
  if (estEncoche(o)) o.y_mm = k.Hfond - g.h / 2;
  else if (estPrise(o.sortie) && PAROIS.includes(o.face)) o.y_mm = r1(k.tf + 1.5 + g.h / 2); // en bas de la paroi, qui est rehaussée pour elle
}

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

export function piecesCarte(p: Projet): ComposantPlace[] {
  try {
    return composantsPlaces(p);
  } catch {
    return [];
  }
}

/** Mesures proposées avant que le membre mesure sa carte montée. */
export function mesuresParDefaut(p: Projet): Mesures {
  const places = piecesCarte(p);
  // les LED et barres de LED montent jusqu'au couvercle : elles ne fixent pas la hauteur du boîtier
  const hauteur = Math.max(5, ...places.filter((q) => !affleurante(q.c)).map((q) => hauteurPiece(q.c)));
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
  /** Module électronique relié par fils (convertisseur, pilote…), pas une pile. */
  module?: boolean;
  /** Piles rondes à dessiner dans leur support. */
  cellules?: { n: number; d: number; l: number };
}

const SUPPORT_PILES = /support|bo[iî]tier|coupleur|porte[- ]?piles?/i;

function pileDe(c: Composant): Pile | undefined {
  const t = `${c.designation} ${c.valeur ?? ""}`;
  const type = /9\s*V|6F22|6LR61/i.test(t) ? "9V" : /18650/.test(t) ? "18650" : /\bAAA\b|LR0?3\b/i.test(t) ? "AAA" : "AA";
  const nommee = /pile|batterie|accu|coupleur/i.test(t) || (SUPPORT_PILES.test(t) && /18650|\bAAA?\b|LR0?[36]\b/i.test(t));
  if (!nommee || /bouton|cr\s?20\d\d|cr\s?1220/i.test(t)) return undefined;
  const n = Number(/(\d)\s*[x×]\s*(?:pile|accu|aa|18650)/i.exec(t)?.[1] ?? /(\d)\s*(?:piles|accus)/i.exec(t)?.[1] ?? /(\d)\s*en\s+(?:s[ée]rie|parall)/i.exec(t)?.[1] ?? 1);
  if (type === "9V") return { ref: c.ref, nom: "pile 9 V", l: 49, p: 27, h: 18 };
  if (type === "18650") return { ref: c.ref, nom: `${n} × 18650`, l: 78, p: 21 * n + 2, h: 22, cellules: { n, d: 18.5, l: 65 } };
  if (type === "AAA") return { ref: c.ref, nom: `${n} × AAA`, l: 50, p: 11 * n + 3, h: 13, cellules: { n, d: 10.5, l: 44.5 } };
  return { ref: c.ref, nom: `${n} × AA`, l: 58, p: 15 * n + 3, h: 16, cellules: { n, d: 14.5, l: 50.5 } };
}

// Florian (22.12.2026) : une pièce reliée par fils n'est pas forcément dehors. Convertisseur, chargeur, pilote de
// moteur, ampli… restent dans le boîtier ; un capteur tactile se colle sous le couvercle et se touche à travers.
export type Lieu = "facade" | "dedans" | "sous_couvercle" | "dehors";
export const LIEUX: { id: Exclude<Lieu, "facade">; nom: string }[] = [
  { id: "dedans", nom: "Dans le boîtier" },
  { id: "sous_couvercle", nom: "Collée sous le couvercle (tactile)" },
  { id: "dehors", nom: "Dehors, reliée par un câble" },
];
const MODULE_INTERNE =
  /convertisseur|abaisseur|[ée]l[ée]vateur|step[- ]?(up|down)|\bbuck\b|\bboost\b|chargeur|tp4056|mt3608|mp1584|lm2596|uln2003|mx1508|l298|l9110|drv88\d\d|a4988|tb6612|pilote|module (relais|rtc|radio|bluetooth|mosfet)|\bampli|max98357|pam8403|dfplayer|ds3231|nrf24|hc-0[56]/i;
const TACTILE = /ttp22\d|tactile capacitif|capteur tactile|touche tactile/i;

/** Ruban de LED : gardé dans le boîtier, il se colle en anneau contre les parois et ne prend pas de place au fond. */
export const estRuban = (c: Composant) => /ruban|bande (de )?led|strip/i.test(c.designation) && /led|ws28|sk68/i.test(`${c.designation} ${c.valeur ?? ""}`);

/** Où va une pièce reliée par fils : choix du membre, sinon d'après sa désignation. */
export function lieuPiece(p: Projet, c: Composant): Lieu {
  const choisi = p.boitier?.lieux?.[c.ref];
  if (choisi) return choisi;
  const t = `${c.designation} ${c.valeur ?? ""}`;
  if (pileDe(c)) return "dedans";
  if (TACTILE.test(t)) return "sous_couvercle";
  if (MODULE_INTERNE.test(t)) return "dedans";
  const m = modeleFacadeCourant(c, `${p.besoins.description} ${p.besoins.fonctions.join(" ")}`);
  return m && !(m.sortie && !estPrise(m.sortie)) ? "facade" : "dehors";
}

/** Pièces reliées par fils, avec leur place dans le boîtier (étape 8, « Où va chaque pièce ? »). */
export function piecesParFils(p: Projet): { c: Composant; lieu: Lieu; auto: Lieu; pile: boolean; taille?: { l: number; p: number; h: number; mesuree: boolean } }[] {
  const surCarte = new Set(p.carte.placements.map((x) => x.ref));
  const sansChoix: Projet = { ...p, boitier: { ...(p.boitier ?? {}), lieux: {} } };
  return p.composants
    .filter((c) => (!surCarte.has(c.ref) || estDeporte(c, p.composants)) && !estAccessoire(c) && !estMecanique({ ...c, designation: c.designation.replace(/\([^)]*\)/g, " ") }))
    .map((c) => {
      // une ouverture posée à la main pour la pièce elle-même (pas pour son câble) : elle est en façade
      const montee = (p.boitier?.ouvertures ?? []).some((o) => o.ref === c.ref && !o.sortie && !!o.profondeur_mm);
      const prevu = lieuPiece(p, c);
      const lieu = prevu === "dehors" && montee ? "facade" : prevu;
      const pile = !!pileDe(c);
      const m = lieu === "dedans" && !pile && !estRuban(c) ? moduleDe(p, c) : undefined;
      const mesuree = !!p.boitier?.a_loger?.some((x) => x.ref === c.ref) || !!(c.dimensions?.longueur_mm && c.dimensions.largeur_mm && c.dimensions.hauteur_mm);
      return { c, lieu, auto: lieuPiece(sansChoix, c), pile, ...(m ? { taille: { l: m.l, p: m.p, h: m.h, mesuree } } : {}) };
    });
}

/** Barrettes, supports, fils et boîtier : accessoires qui n'ont pas de place à eux dans le boîtier. */
const estAccessoire = (c: Composant) => /^(XS?|J|W)\d/.test(c.ref) || /^(barrette|support de circuit|connecteur|fils?\b|bo[iî]tier imprim)/i.test(c.designation);

/** Encombrement d'un module logé dans le boîtier : sa fiche, sinon une cote courante (à confirmer). */
function moduleDe(p: Projet, c: Composant): Pile {
  const mesure = p.boitier?.a_loger?.find((x) => x.ref === c.ref);
  const t = `${c.designation} ${c.valeur ?? ""}`;
  const [l, q, h] = mesure
    ? [mesure.longueur_mm, mesure.largeur_mm, mesure.hauteur_mm]
    : c.dimensions?.longueur_mm && c.dimensions.largeur_mm
      ? [c.dimensions.longueur_mm, c.dimensions.largeur_mm, c.dimensions.hauteur_mm ?? 10]
      : /uln2003/i.test(t) ? [35, 32, 12]
      : /l298/i.test(t) ? [43, 43, 27]
      : /lm2596/i.test(t) ? [43, 21, 14]
      : /relais/i.test(t) ? [50, 26, 18]
      : /mx1508|l9110|tb6612|drv88|a4988/i.test(t) ? [25, 21, 8]
      : /tp4056|mt3608|mp1584|mini|converti|abaisseur/i.test(t) ? [28, 18, 8]
      : [30, 22, 12];
  return { ref: c.ref, nom: c.designation.replace(/\s*\(.*$/, "").slice(0, 40), l, p: q, h, module: true };
}

/** Piles et modules reliés par fils (pas soudés sur la carte) : ils ont besoin d'un logement. */
export function pilesALoger(p: Projet): Pile[] {
  const surCarte = new Set(p.carte.placements.map((x) => x.ref));
  const libres = p.composants.filter((c) => (!surCarte.has(c.ref) || estDeporte(c, p.composants)) && lieuPiece(p, c) === "dedans");
  const piles = libres.map((c) => ({ c, pile: pileDe(c) })).filter((x): x is { c: Composant; pile: Pile } => !!x.pile);
  // des accus et leur support ne prennent qu'une place : celle du support, avec le plus grand nombre de piles
  const supports = piles.filter((x) => SUPPORT_PILES.test(x.c.designation));
  const type = (x: Pile) => x.nom.replace(/^\d × /, "");
  const nb = (x: Pile) => x.cellules?.n ?? 1;
  const gardees = supports.length
    ? supports.map((s) => {
        const seule = supports.filter((x) => type(x.pile) === type(s.pile)).length === 1;
        const plus = piles.filter((x) => type(x.pile) === type(s.pile) && nb(x.pile) > nb(s.pile))[0];
        return seule && plus ? { ...plus.pile, ref: s.pile.ref } : s.pile;
      }).concat(piles.filter((x) => !supports.some((s) => type(s.pile) === type(x.pile))).map((x) => x.pile))
    : piles.map((x) => x.pile);
  const modules = libres.filter((c) => !pileDe(c) && !estRuban(c) && p.carte.placements.length > 0 && !estAccessoire(c)).map((c) => moduleDe(p, c));
  const connus = new Set([...gardees, ...modules].map((x) => x.ref));
  const ajoutes = (p.boitier?.a_loger ?? []).filter((x) => !x.ref || !connus.has(x.ref)).map((x, i): Pile => ({ ref: x.ref ?? `M${i + 1}`, nom: x.nom, l: x.longueur_mm, p: x.largeur_mm, h: x.hauteur_mm, module: true }));
  return [...gardees, ...modules, ...ajoutes];
}

const CLOISON = 1.6;
const JEU_LOGE = 1;
/** Range les pièces à loger derrière la carte, en rangées centrées ; profondeur totale prise en y. */
function ranger(items: Pile[], Li: number, reserve: number): { rangs: { items: Pile[]; prof: number }[]; prof: number } {
  const rangs: { items: Pile[]; prof: number; large: number }[] = [];
  for (const x of items) {
    const place = rangs.find((r) => r.large + 3 + x.l <= Li - 2 * reserve);
    if (place) {
      place.items.push(x);
      place.large += 3 + x.l;
      place.prof = Math.max(place.prof, x.p + JEU_LOGE);
    } else rangs.push({ items: [x], prof: x.p + JEU_LOGE, large: x.l });
  }
  return { rangs, prof: rangs.reduce((s, r) => s + CLOISON + r.prof, 0) };
}

// ---------- formes particulières (Florian, 13.12.2026) ----------

export type ModeleForme = "galet" | "pupitre" | "pans" | "libre";

export const MODELES_FORME: { id: ModeleForme; nom: string; detail: string }[] = [
  { id: "galet", nom: "Galet", detail: "très arrondi vu de dessus, dessus bombé ; fond plat pour qu'il tienne posé" },
  { id: "pupitre", nom: "Pupitre incliné", detail: "boîte simple posée sur un socle en biais, imprimé à part : la façade est tournée vers toi" },
  { id: "pans", nom: "Pans coupés", detail: "angles coupés en biais (allure octogonale)" },
  { id: "libre", nom: "Forme décrite (Claude)", detail: "Claude part d'une boîte et la sculpte d'après ta description : boîtier debout ou à plat, taille, visières, anneaux, pied, place de chaque pièce ; sans Claude, la page garde une boîte simple" },
];

/** Forme reconnue dans la description du membre. */
export function modeleDemande(texte = ""): ModeleForme {
  const t = texte.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/pupitre|incline|pente|en biais|pupitre|lutrin|console/.test(t)) return "pupitre";
  if (/galet|ovale|oval|bombe|arrondi|rond|organique|doux|savon|oeuf/.test(t)) return "galet";
  if (/pans? coupes?|octogon|hexagon|chanfrein|biseau/.test(t)) return "pans";
  return "libre";
}

/** Forme particulière effective (choix du membre, sinon d'après sa description). */
export function modeleForme(b: Projet["boitier"]): ModeleForme | undefined {
  if (b?.forme !== "particuliere") return undefined;
  return b.modele_forme ?? modeleDemande(b.forme_demandee);
}

/** Profil du dessus bombé : arc jusqu'à 45°, puis pente à 45° (imprimable à l'envers sans support). */
export function retraitDome(rd: number, z: number): number {
  const za = rd * Math.SQRT1_2;
  if (z <= za) return rd - Math.sqrt(Math.max(0, rd * rd - z * z));
  return rd * (1 - Math.SQRT1_2) + (z - za);
}

/** Distance depuis l'angle extérieur (en x et en y) d'un point de la diagonale à q mm à l'intérieur du contour. */
function pointCoin(plan: Cotes["plan"], R: number, q: number): number {
  if (plan === "pans") return Math.max(q, (R + q * Math.SQRT2) / 2);
  return q >= R ? q : R - (R - q) * Math.SQRT1_2;
}

/** Le point (x, y), compté depuis un angle extérieur, est-il à au moins d mm à l'intérieur du contour ? */
function dansContour(plan: Cotes["plan"], R: number, x: number, y: number, d: number): boolean {
  if (x < d || y < d) return false;
  if (plan === "pans") return (x + y - R) * Math.SQRT1_2 >= d - 1e-9;
  if (x >= R || y >= R) return true;
  return Math.hypot(R - x, R - y) <= R - d + 1e-9;
}

/** Contour du boîtier vu de dessus, rentré de d mm. */
export function contourPlan(k: Pick<Cotes, "Lo" | "Wo" | "R" | "plan">, d = 0): P2[] {
  const r = k.R - d;
  if (k.plan === "pans") {
    const c = Math.max(0.05, k.R - d * (Math.SQRT2 - 1));
    const [x0, y0, x1, y1] = [d, d, k.Lo - d, k.Wo - d];
    return [[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]];
  }
  return rectArrondi(d, d, k.Lo - d, k.Wo - d, Math.max(0, r), 8);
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
  /** Contour vu de dessus : angles arrondis (rayon R) ou pans coupés (côté R). */
  plan: "arrondi" | "pans";
  /** Galet : dessus bombé (hauteur h au-dessus du fond, retrait du plateau). */
  dome?: { rd: number; h: number; retrait: number };
  /** Pupitre : socle incliné imprimé à part. */
  socle?: { angle: number; h0: number };
  /** Dessous du plateau du couvercle et sommet du boîtier. */
  zDessous: number;
  zHaut: number;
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
  /** Trous de fixation de la carte (centres, repère du boîtier) ; vide : carte posée sur ses appuis. */
  trous: P2[];
  /** Colonnes d'angle (vis du couvercle). */
  postes: P2[];
  dp: number;
  /** Axe où la carte laisse la place aux colonnes : marges aux extrémités x ou y. */
  axe: "x" | "y";
  /** Piles et modules logés derrière la carte, rangée par rangée. */
  piles: { pile: Pile; x0: number; x1: number; y0: number; y1: number }[];
  /** Cloisons devant chaque rangée (y de leur face arrière, hauteur). */
  cloisons: { y: number; h: number }[];
  insert: { vis: "M2" | "M2.5" | "M3"; trou_mm: number; profondeur_mm: number; passage_mm: number };
  /** Fermeture du couvercle : vis dans des inserts laiton, ou clips (boîtier trop petit pour les colonnes). */
  fermeture: "vis" | "clips";
  /** Choisie par la page (réglage « automatique ») plutôt que par le membre. */
  fermetureAuto: boolean;
  /** Clips : fenêtre dans la paroi f, centrée en u, où s'accroche le crochet de la languette du couvercle. */
  clips: { f: FaceBoitier; u: number }[];
  /** Ce qui fixe la hauteur intérieure. */
  hauteurPar: string;
}

const largeurRang = (items: Pile[]) => items.reduce((s, x) => s + x.l, 3 * (items.length - 1));

/** Bord de carte le plus proche d'une pièce placée (repère carte : y vers le haut = vers l'arrière du boîtier). */
function bordProche(q: ComposantPlace, L: number, W: number, tient: (f: FaceBoitier) => boolean = () => true): { face: FaceBoitier; distance: number } {
  const d: [FaceBoitier, number][] = [
    ["gauche", q.boite.x0],
    ["droite", L - q.boite.x1],
    ["arriere", W - q.boite.y1],
    ["avant", q.boite.y0],
  ];
  d.sort((a, b) => a[1] - b[1]);
  const choix = d.find(([f]) => tient(f)) ?? d[0]!;
  return { face: choix[0], distance: Math.max(0, choix[1]) };
}

/** Vide entre le bord de la carte et la paroi (piles et modules compris). */
const vide = (k: Cotes, f: FaceBoitier) => (f === "avant" ? k.by0 - k.t : f === "arriere" ? k.Wo - k.t - k.by0 - k.W : k.bx0 - k.t);

/** Paroi vers laquelle regarde l'entrée d'une embase soudée sur la carte. */
function faceEntree(q: ComposantPlace): FaceBoitier {
  const [vx, vy] = orientationPiece(q);
  return vx > 0 ? "droite" : vx < 0 ? "gauche" : vy > 0 ? "arriere" : "avant";
}

const estPriseCarte = (c: Composant) => /jack|embase\s*dc|coaxial|usb|iec|rj45|d-?sub/i.test(c.designation);

// Florian (13.12.2026) : quand le boîtier devient trop petit pour être fermé avec des vis, proposer des clips.
// Réglage « automatique » : clips si le boîtier à vis fait 40 mm de large ou moins (les colonnes de 8 mm y prennent
// trop de place), ou si les colonnes l'agrandissent de plus de 25 % (surface vue de dessus).
const SEUIL_CLIPS = 1.25;
const PETIT_POUR_VIS = 40;
/** Clip : fenêtre de la paroi (largeur, hauteur) et languette du couvercle ; cotes à confirmer par un essai d'impression. */
export const CLIP = { l: 8, h: 1.8, crochet: 0.8, languette: 1.4 } as const;
/** Hauteur (z) du centre de la fenêtre d'un clip, sous le rebord du couvercle. */
const zClip = (k: Pick<Cotes, "Hfond">) => k.Hfond - REBORD_H - 2.2;

export function cotes(p: Projet, forcer?: "vis" | "clips"): Cotes {
  const choix = forcer ?? p.boitier?.fermeture ?? "auto";
  if (choix === "auto") {
    const vis = cotes(p, "vis");
    const clips = cotes(p, "clips");
    const ok = clips.Hi >= 10 && clips.clips.length > 0;
    const petit = Math.min(vis.Lo, vis.Wo) <= PETIT_POUR_VIS || vis.Lo * vis.Wo > SEUIL_CLIPS * clips.Lo * clips.Wo;
    return ok && petit ? { ...clips, fermetureAuto: true } : { ...vis, fermetureAuto: true };
  }
  const avecClips = choix === "clips";
  const b = p.boitier ?? {};
  const m = b.mesures ?? mesuresParDefaut(p);
  const t = b.paroi_mm ?? 2;
  const tf = EPAISSEUR_FOND;
  const tc = EPAISSEUR_COUVERCLE;
  const jeu = b.jeu_mm ?? 0.5;
  const vis = b.insert?.vis ?? "M3";
  const ins = { ...INSERTS[vis], ...(b.insert ?? {}), vis };
  const dp = ins.trou_mm + 4;
  // carte percée de trous de fixation (Florian, 22.12.2026) : vissée sur 4 colonnes à inserts, assez hautes pour l'insert
  const trous = trousFixation(p);
  const appui = Math.max(3, m.dessous_mm + 1, trous.length ? ins.profondeur_mm : 0);
  const L = m.longueur_mm;
  const W = m.largeur_mm;
  // les colonnes d'angle prennent la place aux deux bouts où il y a le moins de prises
  const places = piecesCarte(p);
  const faces = places.filter((q) => estPriseCarte(q.c)).map(faceEntree);
  const surX = faces.filter((f) => f === "gauche" || f === "droite").length;
  const surY = faces.length - surX;
  const axe: "x" | "y" = surX <= surY ? "x" : "y";
  // clips : pas de colonnes, seulement la place des butées de la carte
  const marge = avecClips ? 2.5 : dp + 1;
  let mx = axe === "x" ? marge : jeu;
  let my = axe === "y" ? marge : jeu;
  const piles = pilesALoger(p);
  let R = Math.max(t + 0.6, b.rayon_mm ?? 4);
  const modele = modeleForme(b);
  const plan: Cotes["plan"] = modele === "pans" ? "pans" : "arrondi";
  let dome: Cotes["dome"];
  let qPoste = 0;
  if (modele === "galet" || modele === "pans") {
    // colonnes dans les angles, sur la diagonale ; la carte s'écarte jusqu'à ce qu'elle tienne dans le contour
    if (modele === "galet") {
      const rd = b.arrondi_dessus_mm ?? Math.round(Math.min(10, Math.max(3, Math.min(L, W) / 6)));
      const h = Math.max(tc + 0.5, rd * Math.SQRT1_2 + rd * 0.5);
      dome = { rd, h: r1(h), retrait: retraitDome(rd, h) };
    }
    qPoste = avecClips ? 0 : Math.max(t + dp / 2 - 0.3, dome ? dome.retrait + t + ins.passage_mm / 2 + 0.6 : 0);
    // marges en x et en y cherchées séparément : la plus petite boîte où la carte et les colonnes tiennent
    let meilleur: { mx: number; my: number; R: number; aire: number } | undefined;
    const R0 = R;
    const k0axe = axe;
    for (let ax = jeu; ax < 60; ax += 0.5)
      for (let ay = jeu; ay < 60; ay += 0.5) {
        const Lo = L + 2 * ax + 2 * t;
        const rangement = ranger(piles, L + 2 * ax, avecClips ? 0.5 : dp);
        const Wo = W + 2 * ay + 2 * t + rangement.prof;
        // une prise de la carte doit atteindre sa paroi : le vide devant elle compte comme de la surface en plus
        const videPrise = (surX ? Math.max(0, ax - 4) : 0) + (surY ? Math.max(0, ay - 4) : 0);
        const aire = Lo * Wo + 150 * videPrise;
        if (meilleur && aire >= meilleur.aire) continue;
        const court = Math.min(Lo, Wo);
        let r = modele === "galet" ? Math.max(R0, court * 0.3) : Math.max(R0, court * 0.2);
        r = Math.min(r, court / 2 - 1);
        const sc = pointCoin(plan, r, qPoste);
        const [x0, y0] = [t + ax, t + ay];
        const ecart = Math.hypot(Math.max(0, x0 - sc), Math.max(0, y0 - sc));
        const tient = avecClips
          ? dansContour(plan, r, x0 - (k0axe === "x" ? 2.5 : 0), y0 - (k0axe === "y" ? 2.5 : 0), t + 0.3)
          : dansContour(plan, r, x0, y0, t + 0.3) && ecart >= dp / 2 + 0.5;
        // la dernière rangée (piles, modules) tient aussi dans l'arrondi, à côté des colonnes
        const dernier = rangement.rangs.at(-1);
        const demi = dernier ? largeurRang(dernier.items) / 2 : 0;
        const xr = Lo / 2 - demi;
        const loge = !dernier || (dansContour(plan, r, xr, t, t) && (avecClips || Math.hypot(Math.max(0, xr - sc), 0) >= dp / 2 + 0.3));
        if (tient && loge) meilleur = { mx: ax, my: ay, R: r, aire };
      }
    if (meilleur) ({ mx, my, R } = meilleur);
  }
  else {
    // boîte simple : la plus longue rangée passe entre les colonnes d'angle
    const large = Math.max(0, ...piles.map((x) => x.l));
    if (large) mx = Math.max(mx, (large + 2 * (avecClips ? 0.5 : dp + 0.3) - L) / 2);
    // les colonnes restent dans l'angle : au-delà de ce rayon, elles dépasseraient dehors
    const c = t + dp / 2 - 0.3;
    if (!avecClips) R = Math.min(R, Math.max(t + 0.6, Math.floor(((c * Math.SQRT2 - dp / 2) / (Math.SQRT2 - 1)) * 10) / 10));
  }
  // taille intérieure minimale demandée (forme générée par Claude, par exemple un feu plus haut que la carte) : carte centrée
  if (b.interieur?.largeur_mm && b.interieur.largeur_mm > L + 2 * mx) mx = (b.interieur.largeur_mm - L) / 2;
  const Li = L + 2 * mx;
  const { rangs, prof: profPiles } = ranger(piles, Li, avecClips ? 0.5 : dp);
  if (b.interieur?.profondeur_mm && b.interieur.profondeur_mm > W + 2 * my + profPiles) my = (b.interieur.profondeur_mm - profPiles - W) / 2;
  let Wi = W + 2 * my;
  const pilesY: Cotes["piles"] = [];
  const cloisons: Cotes["cloisons"] = [];
  for (const rang of rangs) {
    const y0 = t + Wi + CLOISON;
    Wi += CLOISON + rang.prof;
    cloisons.push({ y: y0, h: Math.max(...rang.items.map((x) => x.h)) * 0.6 });
    let x0 = t + Li / 2 - largeurRang(rang.items) / 2;
    for (const pile of rang.items) {
      pilesY.push({ pile, x0, x1: x0 + pile.l, y0, y1: y0 + pile.p + JEU_LOGE });
      x0 += pile.l + 3;
    }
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
    Lo, Wo, Hfond: tf + Hi, tc, t, tf, R, Hi, plan, dome, zDessous: 0, zHaut: 0, bx0: t + mx, by0: t + my, bz, L, W, e: m.epaisseur_mm, H: m.dessus_mm, appui, jeu, trous: [],
    postes: [], dp, axe, piles: pilesY, cloisons, insert: ins, hauteurPar, fermeture: avecClips ? "clips" : "vis", fermetureAuto: false, clips: [],
  };
  // une prise de la carte regarde l'arrière : piles et modules passent devant, la carte vient contre la paroi arrière
  if (pilesY.length && faces.includes("arriere") && !faces.includes("avant")) {
    base.by0 = Wo - (base.by0 + W);
    base.piles = pilesY.map((x) => ({ ...x, y0: Wo - x.y1, y1: Wo - x.y0 }));
    base.cloisons = cloisons.map((c) => ({ ...c, y: Wo - c.y + CLOISON }));
  }
  base.trous = trous.map((q) => versBoite(base, (q.x * L) / (p.carte.largeur_mm ?? L), (q.y * W) / (p.carte.hauteur_mm ?? W)));
  // pièces de façade (écran, boutons) qui descendent sous le couvercle au-dessus de la carte
  const occupe = (b.ouvertures ?? []).some((o) => o.face === "dessus" && o.profondeur_mm) ? obstacles(p, base) : [];
  for (const o of b.ouvertures ?? []) {
    if (o.face !== "dessus" || !o.profondeur_mm) continue;
    // le dôme d'un galet laisse de la place en plus au-dessus des parois
    const besoin = hauteurSous(occupe, o) + o.profondeur_mm + 1 - (dome ? r1(dome.h) - tc : 0);
    if (besoin > Hi + 0.01) {
      Hi = besoin;
      base.hauteurPar = `${o.ref ?? o.nom} (${o.profondeur_mm} mm sous le couvercle) au-dessus des pièces de la carte`;
    }
  }
  // prises secteur sur une paroi (embase à clipser) : la paroi doit être assez haute
  const prises = [
    ...(b.ouvertures ?? []).filter((o) => PAROIS.includes(o.face) && estPrise(o.sortie)).map((o) => ({ h: o.hauteur_mm, qui: o.ref ?? o.nom })),
    ...p.composants.map((c) => ({ c, m: modeleFacade(c) })).filter((x) => x.m && x.m.ou === "arriere" && estPrise(x.m.sortie)).map((x) => ({ h: x.m!.h, qui: x.c.ref })),
  ];
  for (const x of prises) {
    const besoin = x.h + 1 + REBORD_H + 1.5 + 0.5;
    if (besoin > Hi + 0.01) {
      Hi = besoin;
      base.hauteurPar = `la prise secteur ${x.qui} sur la paroi`;
    }
  }
  if (b.hauteur_interieure_mm && b.hauteur_interieure_mm > Hi) {
    Hi = b.hauteur_interieure_mm;
    base.hauteurPar = "la hauteur intérieure choisie";
  }
  base.Hi = r1(Hi);
  base.Hfond = r1(tf + Hi);
  base.zHaut = r1(base.Hfond + (dome ? dome.h : tc));
  base.zDessous = r1(base.zHaut - tc);
  if (modele === "pupitre") base.socle = { angle: b.pupitre_angle_deg ?? 15, h0: 4 };
  const c = modele === "galet" || modele === "pans" ? pointCoin(plan, R, qPoste) : t + dp / 2 - 0.3;
  base.postes = avecClips ? [] : [[c, c], [Lo - c, c], [Lo - c, Wo - c], [c, Wo - c]];
  if (avecClips) base.clips = positionsClips(base, b.ouvertures ?? []);
  return base;
}

/**
 * Clips sur deux parois opposées (les plus longues d'abord, sur leur partie droite), un ou deux par paroi,
 * décalés pour ne pas toucher les ouvertures déjà placées sur la paroi.
 */
function positionsClips(k: Cotes, ouvertures: Ouverture[]): { f: FaceBoitier; u: number }[] {
  if (zClip(k) - CLIP.h / 2 < k.tf + 3) return [];
  const marge = k.R + 1 + CLIP.l / 2;
  const paires: [FaceBoitier, FaceBoitier, number][] = [["avant", "arriere", k.Lo], ["gauche", "droite", k.Wo]];
  paires.sort((a, b) => b[2] - a[2]);
  const libre = (f: FaceBoitier, u: number) =>
    !ouvertures.some((o) => o.face === f && touche(k, u, o.x_mm, estEncoche(o) ? k.Hfond - o.hauteur_mm / 2 : o.y_mm, ...encombrement(o)));
  let repli: { f: FaceBoitier; u: number }[] = [];
  for (const [f1, f2, S] of paires) {
    if (S - 2 * marge < 0) continue;
    const voulus = S - 2 * marge > 50 ? [S / 3, (2 * S) / 3] : [S / 2];
    const res: { f: FaceBoitier; u: number }[] = [];
    let ok = true;
    for (const f of [f1, f2])
      for (const u of voulus) {
        // place libre la plus proche, par pas de 0,5 mm, sur la partie droite de la paroi
        let trouve: number | undefined;
        for (let d = 0; d <= S && trouve === undefined; d += 0.5)
          for (const x of [u - d, u + d]) if (x >= marge && x <= S - marge && libre(f, x) && !res.some((c) => c.f === f && Math.abs(c.u - x) < CLIP.l + 4)) trouve ??= x;
        if (trouve === undefined) ok = false;
        res.push({ f, u: r1(trouve ?? u) });
      }
    if (ok) return res;
    if (!repli.length) repli = res;
  }
  return repli;
}

/** La fenêtre d'un clip centrée en u touche-t-elle une ouverture (centre u, v ; encombrement l × h) de la même paroi ? */
function touche(k: Pick<Cotes, "Hfond">, uClip: number, u: number, v: number, l: number, h: number): boolean {
  return Math.abs(uClip - u) < (CLIP.l + l) / 2 + 2 && Math.abs(zClip(k) - v) < (CLIP.h + h) / 2 + 1.5;
}

/** Une ouverture de paroi (centre u, v ; encombrement l × h) touche-t-elle la fenêtre d'un clip ? */
export function toucheClip(k: Cotes, f: FaceBoitier, u: number, v: number, l: number, h: number): boolean {
  return k.clips.some((c) => c.f === f && touche(k, c.u, u, v, l, h));
}

/**
 * Carte → boîtier (x, y en mm), les deux vus de dessus : le bord bas du dessin de la carte (y = 0) est vers l'avant.
 * Jusqu'au 22.12.2026, y était retourné : le boîtier était l'image miroir de la carte réelle.
 */
export function versBoite(k: Cotes, xc: number, yc: number): P2 {
  return [k.bx0 + xc, k.by0 + yc];
}

/** Profondeur d'une pièce derrière une ouverture de paroi (embase, presse-étoupe…), à confirmer. */
export function profondeurInterieure(o: Ouverture): number {
  if (o.profondeur_mm) return o.profondeur_mm;
  if (estPrise(o.sortie)) return 22;
  if (o.sortie === "connecteur") return 15;
  if (o.sortie === "presse_etoupe") return 9;
  if (o.sortie === "encoche") return 0;
  return o.fixations?.traversantes ? 11 : 6;
}

interface Obstacle {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Sommet, compté depuis le plancher. */
  h: number;
}

/** Ce qui occupe le fond du boîtier : carte nue, pièces de la carte, piles et modules logés. */
function obstacles(p: Projet, k: Cotes): Obstacle[] {
  const res: Obstacle[] = [{ x0: k.bx0, y0: k.by0, x1: k.bx0 + k.L, y1: k.by0 + k.W, h: k.appui + k.e + 1 }];
  const enFacade = new Set((p.boitier?.ouvertures ?? []).filter((o) => o.face === "dessus" && o.ref).map((o) => o.ref));
  for (const q of piecesCarte(p)) {
    const [x0, y0] = versBoite(k, q.boite.x0, q.boite.y0);
    const [x1, y1] = versBoite(k, q.boite.x1, q.boite.y1);
    // une LED surélevée monte jusqu'au couvercle : rien ne passe au-dessus d'elle
    res.push({ x0, y0, x1, y1, h: k.appui + k.e + hauteurPiece(q.c) + (enFacade.has(q.c.ref) && affleurante(q.c) ? 5 : 0) });
  }
  for (const { pile, x0, x1, y0, y1 } of k.piles) res.push({ x0, y0, x1, y1, h: pile.h });
  return res;
}

/** Plus haut point (z au-dessus du plancher) sous l'empreinte d'une ouverture du couvercle. */
function hauteurSous(obs: Obstacle[], o: Pick<Ouverture, "x_mm" | "y_mm" | "largeur_mm" | "hauteur_mm">): number {
  const [dx, dy] = [o.largeur_mm / 2 + 2, o.hauteur_mm / 2 + 2];
  let haut = 0;
  for (const q of obs) if (q.h > haut && o.x_mm + dx >= q.x0 && o.x_mm - dx <= q.x1 && o.y_mm + dy >= q.y0 && o.y_mm - dy <= q.y1) haut = q.h;
  return haut;
}

const hauteurSousOuverture = (p: Projet, k: Cotes, o: Ouverture): number => hauteurSous(obstacles(p, k), o);

/** Taille extérieure d'une face (largeur u, hauteur v), vue de l'extérieur. */
export function tailleFace(k: Cotes, f: FaceBoitier): P2 {
  if (f === "dessus" || f === "dessous") return [k.Lo, k.Wo];
  if (f === "avant" || f === "arriere") return [k.Lo, k.Hfond];
  return [k.Wo, k.Hfond];
}

/**
 * Silhouette réelle d'une paroi vue de l'extérieur, en (u, v) de la face (Florian, 13.12.2026 : l'esquisse suit la
 * forme demandée) : dessus bombé du galet au-dessus de la paroi, socle incliné du pupitre sous le plancher.
 * Le rectangle de la paroi (0..U, 0..Hfond) reste la zone où l'on place les ouvertures.
 */
export function silhouetteFace(k: Cotes, f: FaceBoitier): { dessus?: P2[]; socle?: P2[] } {
  if (f === "dessus" || f === "dessous") return {};
  const [U] = tailleFace(k, f);
  const res: { dessus?: P2[]; socle?: P2[] } = {};
  if (k.dome) {
    const { rd, h } = k.dome;
    const n = 12;
    const gauche: P2[] = [];
    for (let i = 0; i <= n; i++) {
      const z = (h * i) / n;
      gauche.push([retraitDome(rd, z), k.Hfond + z]);
    }
    res.dessus = [...gauche, ...gauche.slice().reverse().map(([u, v]) => [U - u, v] as P2)];
  }
  if (k.socle) {
    const tg = Math.tan((k.socle.angle * Math.PI) / 180);
    const haut = (y: number) => k.socle!.h0 + y * tg;
    // hauteur du socle sous chaque bord de la face : y = 0 à l'avant, y = Wo à l'arrière ; gauche vue de dehors : u = Wo - y
    const [ha, hb] = f === "avant" ? [haut(0), haut(0)] : f === "arriere" ? [haut(k.Wo), haut(k.Wo)] : f === "gauche" ? [haut(k.Wo), haut(0)] : [haut(0), haut(k.Wo)];
    res.socle = [[0, 0], [U, 0], [U, -hb], [0, -ha]];
  }
  return res;
}

/** Zone permise pour le centre d'une ouverture sur sa face (bords, coins arrondis, rebord du couvercle). */
export function zonePermise(k: Cotes, o: Ouverture): { u0: number; u1: number; v0: number; v1: number } {
  const [U] = tailleFace(k, o.face);
  const dw = o.largeur_mm / 2;
  const dh = o.hauteur_mm / 2;
  if (o.face === "dessus" || o.face === "dessous") {
    const m = Math.max(k.t + REBORD_E + 1.5, k.dome && o.face === "dessus" ? k.dome.retrait + 2 : 0);
    return { u0: m + dw, u1: k.Lo - m - dw, v0: m + dh, v1: k.Wo - m - dh };
  }
  if (estEncoche(o)) {
    const m = Math.max(k.R + 1, k.t + k.dp + 1.5);
    return { u0: m + dw, u1: U - m - dw, v0: k.Hfond - dh, v1: k.Hfond - dh };
  }
  return { u0: k.R + 1 + dw, u1: U - k.R - 1 - dw, v0: k.tf + 1 + dh, v1: k.Hfond - REBORD_H - 1.5 - dh };
}

/** L'ouverture du dessus ou du dessous reste-t-elle dans le contour (angles arrondis ou coupés, plateau du galet) ? */
function dansLeContour(k: Cotes, o: Ouverture, u = o.x_mm, v = o.y_mm): boolean {
  if (PAROIS.includes(o.face)) return true;
  const [l, h] = encombrement(o);
  const d = o.face === "dessus" && k.dome ? k.dome.retrait + 1 : k.t + 1;
  return [[u - l / 2, v - h / 2], [u + l / 2, v - h / 2], [u + l / 2, v + h / 2], [u - l / 2, v + h / 2]].every(([x, y]) => dansContour(k.plan, k.R, Math.min(x!, k.Lo - x!), Math.min(y!, k.Wo - y!), d));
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
  sortie?: Sortie;
}

/** Découpe proposée pour une pièce posée par fils (cotes courantes, toutes à confirmer au pied à coulisse). */
// Florian (13.12.2026) : un ventilateur aère d'habitude la pièce ou l'appareil où la carte est placée ; il reste hors
// du boîtier et son câble sort par un presse-étoupe. Sur la paroi seulement si le projet dit qu'il refroidit le boîtier.
const VENTILATEUR_DU_BOITIER =
  /(refroidi\w*|a[ée]rer|ventiler)\s+(le|du|l'int[ée]rieur du)\s+bo[iî]tier|ventilateur\s+(dans|sur)\s+(le\s+|la\s+)?(bo[iî]tier|couvercle|paroi)/i;

/** Le ventilateur fait-il partie du boîtier (refroidissement) ? Sinon il est dehors, relié par un câble. */
export const ventilateurDuBoitier = (c: Composant, contexte = ""): boolean => VENTILATEUR_DU_BOITIER.test(`${c.designation} ${contexte}`);

/**
 * Cotes de façade mesurées (fiche « Compléter ») : elles remplacent les cotes courantes de la découpe,
 * de la profondeur et des fixations. Les grilles et sorties de câble ne changent pas.
 */
function selonFacade(m: Modele | undefined, c: Composant): Modele | undefined {
  const f = c.facade;
  if (!m || !f || !familleFacade(c) || m.sortie || m.forme === "grille") return m;
  const r = { ...m };
  if (r.forme === "rond" && f.decoupe_diametre_mm) r.l = r.h = f.decoupe_diametre_mm;
  if (r.forme === "rectangle") {
    if (f.decoupe_largeur_mm) r.l = f.decoupe_largeur_mm;
    if (f.decoupe_hauteur_mm) r.h = f.decoupe_hauteur_mm;
  }
  if (f.profondeur_mm) r.profondeur = f.profondeur_mm;
  if (f.fixation_entraxe_x_mm && f.fixation_entraxe_y_mm)
    r.fixations = { ...r.fixations, entraxe_x_mm: f.fixation_entraxe_x_mm, entraxe_y_mm: f.fixation_entraxe_y_mm, trou_mm: f.fixation_trou_mm ?? r.fixations?.trou_mm ?? 2.5 };
  return r;
}

function modeleFacade(c: Composant, contexte = ""): Modele | undefined {
  return selonFacade(modeleFacadeCourant(c, contexte), c);
}

function modeleFacadeCourant(c: Composant, contexte = ""): Modele | undefined {
  const t = `${c.designation} ${c.valeur ?? ""}`;
  if (pileDe(c)) return undefined;
  if (TACTILE.test(t)) return { forme: "tactile", l: 16, h: 16, profondeur: 4, ou: "dessus", quoi: "zone tactile" };
  if (/lcd|1602|2004/i.test(t)) return { forme: "rectangle", l: 72, h: 25, profondeur: 14, fixations: { entraxe_x_mm: 75, entraxe_y_mm: 31, trou_mm: 2.5 }, ou: "dessus", quoi: "fenêtre de l'écran" };
  if (/oled|ssd1306/i.test(t)) return { forme: "rectangle", l: 25, h: 14, profondeur: 6, fixations: { entraxe_x_mm: 23.5, entraxe_y_mm: 23.8, trou_mm: 1.8 }, ou: "dessus", quoi: "fenêtre de l'écran" };
  if (/afficheur|7 segments|tm1637|max7219|[ée]cran/i.test(t)) return { forme: "rectangle", l: 31, h: 13, profondeur: 10, fixations: { entraxe_x_mm: 38, entraxe_y_mm: 19.5, trou_mm: 1.8 }, ou: "dessus", quoi: "fenêtre de l'afficheur" };
  if (/interrupteur|inverseur|commutateur/i.test(t)) {
    if (/levier|toggle|mts/i.test(t)) return { forme: "rond", l: 6.2, h: 6.2, profondeur: 15, ou: "dessus", quoi: "trou de l'interrupteur" };
    return { forme: "rectangle", l: 19.5, h: 13, profondeur: 15, ou: /secteur|230/i.test(t) ? "arriere" : "dessus", quoi: "découpe de l'interrupteur à bascule" };
  }
  // détecteur de mouvement PIR (HC-SR501…) : la lentille en dôme sort par un trou du boîtier (cotes courantes, à confirmer)
  if (/\bpir\b|hc-?sr50\d|d[ée]tecteur de (mouvement|pr[ée]sence)/i.test(t)) return { forme: "rond", l: 23.5, h: 23.5, profondeur: 25, ou: "dessus", quoi: "trou de la lentille du détecteur" };
  if (/bouton|poussoir/i.test(t)) return { forme: "rond", l: 12, h: 12, profondeur: 18, ou: "dessus", quoi: "trou du bouton" };
  if (/potentiom/i.test(t)) return { forme: "rond", l: 7.2, h: 7.2, profondeur: 18, ou: "dessus", quoi: "trou de l'axe du potentiomètre" };
  if (/buzzer|piezo|piézo/i.test(t)) return { forme: "grille", l: 14, h: 14, profondeur: 8, ou: "dessus", quoi: "grille du buzzer" };
  if (/haut-parleur/i.test(t)) return { forme: "grille", l: 30, h: 30, profondeur: 15, ou: "dessus", quoi: "grille du haut-parleur" };
  if (/ventilateur/i.test(t) && ventilateurDuBoitier(c, contexte)) {
    const d = Number(/(\d{2})\s*mm/.exec(t)?.[1] ?? 40);
    const e = d >= 80 ? 71.5 : d >= 60 ? 50 : d >= 50 ? 40 : d >= 40 ? 32 : d >= 30 ? 24 : d - 8;
    return { forme: "grille", l: d - 4, h: d - 4, ou: "arriere", quoi: "grille du ventilateur", fixations: { entraxe_x_mm: e, entraxe_y_mm: e, trou_mm: 3.4, traversantes: true } };
  }
  if (/iec|c1[34]|prise secteur|embase secteur/i.test(t)) {
    const s: Sortie = /femelle|c13|sortie/i.test(t) ? "prise_femelle" : /fusible/i.test(t) ? "prise_male_fusible" : "prise_male";
    const g = gabaritSortie(s);
    return { forme: g.forme, l: g.l, h: g.h, ou: "arriere", quoi: "découpe de l'embase secteur", sortie: s };
  }
  if (estLed(t)) return { forme: "rond", l: trouLed(c), h: trouLed(c), profondeur: led3mm(c) ? 6 : 8, ou: "dessus", quoi: "trou du support de LED" };
  // le reste (sonde, moteur, ruban…) est hors du boîtier : son câble sort par un presse-étoupe
  const g = gabaritSortie("presse_etoupe");
  return { forme: g.forme, l: g.l, h: g.h, ou: "arriere", quoi: "sortie du câble (presse-étoupe)", sortie: "presse_etoupe" };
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
  const secteurs = netsSecteur(p);
  // borniers des pièces posées par fils : pas de sortie de câble en plus
  const borniersInternes = new Set<string>();
  try {
    // (si la pièce est hors du boîtier, sa propre ouverture porte déjà la sortie de câble)
    for (const g of raccordsFils(p).groupes) for (const r of [...g.connecteurs, ...(g.bornier ? [g.bornier] : [])]) borniersInternes.add(r);
  } catch {
    /* schéma incomplet */
  }
  const surMur = (q: ComposantPlace, centreZ: number, forme: Ouverture["forme"], l: number, h: number, nom: string) => {
    // la prise sort du côté où regarde son entrée, pas forcément du bord le plus proche
    const face = faceEntree(q);
    const distance = Math.max(0, face === "droite" ? Lc - q.boite.x1 : face === "gauche" ? q.boite.x0 : face === "arriere" ? Wc - q.boite.y1 : q.boite.y0);
    const [cx, cy] = versBoite(k, (q.boite.x0 + q.boite.x1) / 2, (q.boite.y0 + q.boite.y1) / 2);
    const u = face === "avant" ? cx : face === "arriere" ? k.Lo - cx : face === "gauche" ? k.Wo - cy : cy;
    const versParoi = distance + vide(k, face);
    if (versParoi > 6) alertes.push(`${q.c.ref} est à ${r1(versParoi)} mm de la paroi : la fiche risque de ne pas atteindre la prise. Tourne ${q.c.ref} vers le bord de la carte et rapproche-le (étape 4) ou vérifie la longueur de la fiche (à confirmer).`);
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
        const manque = k.zHaut - (k.bz + k.e);
        alertes.push(`${q.c.ref} est soudé sur la carte : ${quoi} doit dépasser de la carte d'au moins ${Math.ceil(manque + plus)} mm pour sortir du couvercle (axe long, rallonge ou capuchon, à confirmer).`);
      };
      const corps: P2 = [q.boite.x1 - q.boite.x0, q.boite.y1 - q.boite.y0];
      if (PILOTE.test(t)) continue; // circuit qui commande l'affichage, pas l'affichage
      if (/buzzer|piezo|piézo/i.test(t)) dessus("Grille du buzzer", "grille", 12, 12);
      else if (/bargraph|barre de \d* ?led|afficheur|7 segments|[ée]cran|lcd|oled/i.test(t)) dessus("Fenêtre de l'affichage", "rectangle", Math.max(6, corps[0] - 2), Math.max(4, corps[1] - 2));
      else if (/potentiom/i.test(t) && !/ajustable|trimmer/i.test(t)) {
        dessus("Trou de l'axe du potentiomètre", "rond", q.c.facade?.decoupe_diametre_mm ?? 7.2, q.c.facade?.decoupe_diametre_mm ?? 7.2);
        atteint("son axe", 8);
      } else if (/interrupteur|inverseur/i.test(t)) {
        if (/levier|toggle|mts/i.test(t)) {
          dessus("Trou du levier de l'interrupteur", "rond", q.c.facade?.decoupe_diametre_mm ?? 6.2, q.c.facade?.decoupe_diametre_mm ?? 6.2);
          atteint("le levier", 5);
        } else {
          dessus("Découpe de l'interrupteur", "rectangle", Math.max(6, corps[0] + 0.5), Math.max(4, corps[1] + 0.5));
          atteint("l'interrupteur", 3);
        }
      } else if (/bouton|poussoir/i.test(t)) {
        dessus("Trou du bouton", "rond", q.c.facade?.decoupe_diametre_mm ?? 6, q.c.facade?.decoupe_diametre_mm ?? 6);
        atteint("le bouton (capuchon ou poussoir prolongé)", 2);
      } else if (estSonde(t)) dessus("Trou de la sonde", "rond", trouSonde(t), trouSonde(t));
      else if (/capteur de temp|dht\d|bme\d|sht\d/i.test(t)) dessus("Aération au-dessus du capteur", "grille", 14, 14);
      else if (estLed(t)) dessus("Trou du support de LED", "rond", trouLed(q.c), trouLed(q.c));
      else if (/bornier|borne à vis/i.test(t) && !borniersInternes.has(q.c.ref)) {
        // bornier de la carte où arrive un câble venu de l'extérieur (sonde, alimentation…) : sortie au plus près
        const secteur = (p.netlist?.nets ?? []).some((n) => secteurs.has(n.nom) && n.connexions.some((x) => x.ref === q.c.ref));
        const cable = secteur ? 6.5 : CABLE_DEFAUT;
        const pe = gabaritSortie("presse_etoupe", cable);
        // paroi la plus proche où la sortie tient en largeur (colonnes et angles arrondis compris)
        const bout = Math.max(k.R + 1, k.t + k.dp + 1.5);
        const { face } = bordProche(q, Lc, Wc, (f) => !modeleForme(p.boitier) || (f === "avant" || f === "arriere" ? k.Lo : k.Wo) - 2 * bout >= Math.min(pe.l, cable + 0.6) + 0.5);
        const [cx, cy] = versBoite(k, (q.boite.x0 + q.boite.x1) / 2, (q.boite.y0 + q.boite.y1) / 2);
        const u = face === "avant" ? cx : face === "arriere" ? k.Lo - cx : face === "gauche" ? k.Wo - cy : cy;
        const plat = (face === "avant" || face === "arriere" ? k.Lo : k.Wo) - 2 * k.R - 2;
        const sortie: Sortie = secteur || (pe.h <= k.Hfond - REBORD_H - 1.5 - k.tf - 1 && pe.l <= plat) ? "presse_etoupe" : "encoche";
        res.push({ nom: `Sortie du câble du bornier ${q.c.ref}`, ref: q.c.ref, face, forme: pe.forme, largeur_mm: pe.l, hauteur_mm: pe.h, x_mm: r1(u), y_mm: r1(Math.max(k.bz + k.e + 6, k.tf + 1 + pe.h / 2)), sortie, cable_mm: cable });
      }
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
      const vers = Math.abs(ux) > Math.abs(uy) ? (ux > 0 ? { face: "droite" as const, dist: Lc - fx } : { face: "gauche" as const, dist: fx }) : uy > 0 ? { face: "arriere" as const, dist: Wc - fy } : { face: "avant" as const, dist: fy };
      const paroi = vers.dist + vide(k, vers.face);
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
  const estSecteur = (c: Composant) => (p.netlist?.nets ?? []).some((n) => secteurs.has(n.nom) && n.connexions.some((x) => x.ref === c.ref));
  const mecanique = (c: Composant) => estMecanique({ ...c, designation: c.designation.replace(/\([^)]*\)/g, " ") });
  const facade = p.composants.filter((c) => lieuPiece(p, c) !== "dedans" && !mecanique(c) && !/bo[iî]tier/i.test(c.designation) && (estDeporte(c, p.composants) || (!surCarte.has(c.ref) && p.carte.placements.length > 0 && !/^X\d/.test(c.ref) && !/support|barrette/i.test(c.designation))));
  const contexte = `${p.besoins.description} ${p.besoins.fonctions.join(" ")}`;
  // le membre peut mettre dehors une pièce que la page mettait en façade, et inversement (choix « Où va la pièce »)
  const modeleDe = (c: Composant): Modele | undefined => {
    const lieu = p.boitier?.lieux?.[c.ref];
    if (lieu === "dehors") {
      const g = gabaritSortie("presse_etoupe");
      return { forme: g.forme, l: g.l, h: g.h, ou: "arriere", quoi: "sortie du câble (presse-étoupe)", sortie: "presse_etoupe" };
    }
    if (lieu === "sous_couvercle") return { forme: "tactile", l: 16, h: 16, profondeur: 4, ou: "dessus", quoi: "zone tactile" };
    return modeleFacade(c, contexte);
  };
  const modeles = facade.map((c) => ({ c, m: modeleDe(c) })).filter((x): x is { c: Composant; m: Modele } => !!x.m);
  // trop haut pour la paroi (ventilateur de 40 mm dans un boîtier bas) : sur le couvercle
  // une sortie de câble trop grande pour la paroi devient une encoche en haut de la paroi
  for (const x of modeles)
    if (x.m.ou === "arriere" && x.m.h > k.Hfond - k.tf - REBORD_H - 4) {
      if (x.m.sortie && !estPrise(x.m.sortie) && !estSecteur(x.c)) {
        const g = gabaritSortie("encoche");
        x.m = { ...x.m, forme: g.forme, l: g.l, h: g.h, sortie: "encoche", quoi: "sortie du câble (encoche serrée par le couvercle)" };
      } else if (!x.m.sortie) x.m = { ...x.m, ou: "dessus", profondeur: x.m.profondeur ?? 12 };
      // une prise secteur reste sur la paroi : le boîtier est rehaussé pour elle (voir cotes)
    }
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
        ...(m.sortie ? { sortie: m.sortie, cable_mm: estSecteur(c) ? 6.5 : CABLE_DEFAUT } : {}),
      }),
    );
  // Florian (22.12.2026) : les pièces de façade descendent sous le couvercle ; on les met au-dessus des pièces basses
  // pour que le boîtier ne soit pas plus haut que nécessaire.
  const obs = obstacles(p, k);
  const hautMin = k.zDessous - k.tf;
  const coinsCarte = ([[3, 3], [k.L - 3, 3], [k.L - 3, k.W - 3], [3, k.W - 3]] as P2[]).map(([x, y]) => versBoite(k, x, y));
  const surLeCouvercle = (liste: typeof modeles, v0: number) => {
    if (!liste.length) return;
    const debut = res.length;
    rangee(liste, "dessus", v0, k.Lo);
    const os = res.slice(debut);
    const z = os.map((o) => zonePermise(k, o));
    let meilleur = { cout: Infinity, v: v0, u: os.map((o) => o.x_mm) };
    const large = os.map((o) => encombrement(o)[0]);
    const fixes = res.slice(0, debut).filter((o) => o.face === "dessus");
    for (let v = Math.ceil(Math.max(...z.map((q) => q.v0))); v <= Math.min(...z.map((q) => q.v1)); v += 1)
      // rangée répartie sur toute la largeur, ou serrée puis décalée à gauche ou à droite
      for (const mode of [0, 1, 2] as const) {
        const u: number[] = [];
        let x = 0;
        const total = large.reduce((s, l) => s + l + 6, -6);
        for (let i = 0; i < os.length; i++) {
          if (mode === 0) u.push((k.Lo * (i + 1)) / (os.length + 1));
          else {
            const depart = mode === 1 ? z[0]!.u0 - large[0]! / 2 : z.at(-1)!.u1 + large.at(-1)! / 2 - total;
            u.push(depart + x + large[i]! / 2);
            x += large[i]! + 6;
          }
        }
        if (u.some((q, i) => q < z[i]!.u0 - 0.01 || q > z[i]!.u1 + 0.01)) continue;
        let exces = 0;
        let gene = 0;
        os.forEach((o, i) => {
          const [l, h] = encombrement(o);
          if (!dansLeContour(k, o, u[i]!, v)) gene++;
          exces = Math.max(exces, hauteurSous(obs, { ...o, x_mm: u[i]!, y_mm: v }) + (o.profondeur_mm ?? 0) + 1 - hautMin);
          for (const a of fixes) if (Math.abs(a.x_mm - u[i]!) < (encombrement(a)[0] + l) / 2 + 2 && Math.abs(a.y_mm - v) < (encombrement(a)[1] + h) / 2 + 2) gene++;
          for (const [px, py] of coinsCarte) if (Math.abs(u[i]! - px) < l / 2 + 4 && Math.abs(v - py) < h / 2 + 4) gene += 0.3;
          for (const [px, py] of k.postes) if (Math.abs(u[i]! - px) < l / 2 + k.dp / 2 + 1 && Math.abs(v - py) < h / 2 + k.dp / 2 + 1) gene++;
        });
        const cout = Math.max(0, exces) * 5 + gene * 40 + Math.abs(v - v0) * 0.1 + (mode ? 3 : 0);
        if (cout < meilleur.cout - 1e-9) meilleur = { cout, v, u };
      }
    os.forEach((o, i) => [o.x_mm, o.y_mm] = [r1(meilleur.u[i]!), r1(meilleur.v)]);
  };
  surLeCouvercle(ecrans, k.Wo * 0.65);
  surLeCouvercle(autres, ecrans.length ? k.Wo * 0.28 : k.Wo / 2);
  rangee(arriere, "arriere", Math.min(k.Hfond / 2, k.Hfond - 8), k.Lo);
  for (const o of res) appliquerSortie(o, k);
  // aucune ouverture proposée ne chevauche une autre : on cherche la place libre la plus proche ; une sortie de câble
  // évite aussi les piles, les modules, les colonnes et les pièces de la carte derrière la paroi (Florian, 22.12.2026)
  const placees: Ouverture[] = [];
  const surLaCarte = new Set(places.filter((q) => !estDeporte(q.c, p.composants)).map((q) => q.c.ref));
  const encombre = (o: Ouverture, x: number, y: number): boolean => {
    if (!PAROIS.includes(o.face) || (o.ref && surLaCarte.has(o.ref))) return false;
    const prof = profondeurInterieure(o);
    if (prof <= 0) return false;
    const [l, h] = encombrement(o);
    const [u0, u1, w1] = [x - l / 2 - 1, x + l / 2 + 1, k.t + prof];
    const [x0, x1, y0, y1] = o.face === "avant" ? [u0, u1, 0, w1] : o.face === "arriere" ? [k.Lo - u1, k.Lo - u0, k.Wo - w1, k.Wo] : o.face === "gauche" ? [0, w1, k.Wo - u1, k.Wo - u0] : [k.Lo - w1, k.Lo, u0, u1];
    return (
      obs.some((q) => q.h + k.tf > y - h / 2 && q.x0 < x1 && q.x1 > x0 && q.y0 < y1 && q.y1 > y0) ||
      placees.some((a) => a.face === "dessus" && a.profondeur_mm && k.zDessous - a.profondeur_mm < y + h / 2 && a.x_mm - encombrement(a)[0] / 2 < x1 && a.x_mm + encombrement(a)[0] / 2 > x0 && a.y_mm - encombrement(a)[1] / 2 < y1 && a.y_mm + encombrement(a)[1] / 2 > y0) ||
      k.postes.some(([px, py]) => px + k.dp / 2 > x0 && px - k.dp / 2 < x1 && py + k.dp / 2 > y0 && py - k.dp / 2 < y1)
    );
  };
  for (const o of res) {
    const libre = (x: number, y: number, degage: boolean) => {
      const z = zonePermise(k, o);
      if (estEncoche(o)) y = z.v0;
      if (x < z.u0 || x > z.u1 || y < z.v0 || y > z.v1 || !dansLeContour(k, o, x, y)) return false;
      const [l, h] = encombrement(o);
      if (o.face === "dessus" && k.postes.some(([px, py]) => Math.abs(x - px) < l / 2 + k.dp / 2 + 1 && Math.abs(y - py) < h / 2 + k.dp / 2 + 1)) return false;
      if (placees.some((a) => a.face === o.face && Math.abs(a.x_mm - x) < (encombrement(a)[0] + l) / 2 + 2 && Math.abs(a.y_mm - y) < (encombrement(a)[1] + h) / 2 + 2)) return false;
      return !degage || !encombre(o, x, y);
    };
    const chercher = (degage: boolean): P2 | undefined => {
      if (libre(o.x_mm, o.y_mm, degage)) return [o.x_mm, o.y_mm];
      const [U, V] = tailleFace(k, o.face);
      let best: P2 | undefined;
      let bd = Infinity;
      for (let x = 0; x <= U; x += 1)
        for (let y = 0; y <= V; y += 1) {
          const d = (x - o.x_mm) ** 2 + (y - o.y_mm) ** 2;
          if (d < bd && libre(x, y, degage)) {
            bd = d;
            best = [x, y];
          }
        }
      return best;
    };
    const poser = (q: P2) => ([o.x_mm, o.y_mm] = estEncoche(o) ? [q[0], o.y_mm] : q);
    let place = chercher(true);
    if (!place && o.sortie && PAROIS.includes(o.face) && !surLaCarte.has(o.ref ?? "")) {
      // la paroi voulue est prise par les piles ou les pièces : une autre paroi
      const voulue = o.face;
      for (const f of PAROIS.filter((x) => x !== voulue)) {
        o.face = f;
        const [avantX] = [o.x_mm];
        o.x_mm = tailleFace(k, f)[0] / 2;
        place = chercher(true);
        if (place) break;
        o.x_mm = avantX;
      }
      if (!place) o.face = voulue;
    }
    place ??= chercher(false);
    if (place) poser(place);
    else alertes.push(`Pas de place pour « ${o.nom} » sur ${nomFace(p.boitier, o.face).toLowerCase()} : change-la de face, réduis-la ou augmente la hauteur intérieure.`);
    placees.push(o);
  }
  return { ouvertures: res, alertes };
}

// ---------- réagencement de la carte d'après le boîtier (Florian, 13.12.2026) ----------

const BORD_DE: Partial<Record<FaceBoitier, Cible["bord"]>> = { avant: "bas", arriere: "haut", gauche: "gauche", droite: "droite" };

/** Point de la carte sous une ouverture (paroi : point du bord de la carte en face). */
export function versCarte(p: Projet, k: Cotes, o: Ouverture): { x: number; y: number; bord?: Cible["bord"] } {
  const Lc = p.carte.largeur_mm ?? k.L;
  const Wc = p.carte.hauteur_mm ?? k.W;
  const [bx, by] =
    o.face === "dessus" || o.face === "dessous" ? [o.x_mm, o.y_mm] : o.face === "avant" ? [o.x_mm, 0] : o.face === "arriere" ? [k.Lo - o.x_mm, k.Wo] : o.face === "gauche" ? [0, k.Wo - o.x_mm] : [k.Lo, o.x_mm];
  const x = Math.min(Math.max(bx - k.bx0, 0), Lc);
  const y = Math.min(Math.max(by - k.by0, 0), Wc);
  return { x, y, ...(BORD_DE[o.face] ? { bord: BORD_DE[o.face] } : {}) };
}

/**
 * Places voulues des pièces de la carte d'après les ouvertures : prises et pièces vues à travers le couvercle
 * sous leur ouverture (prises tournées vers leur paroi), borniers des pièces posées par fils au plus près d'elles.
 */
export function ciblesCarte(p: Projet, k = cotes(p)): Cible[] {
  const ouv = p.boitier?.ouvertures ?? [];
  const surCarte = new Set(p.carte.placements.map((x) => x.ref));
  const parRef = new Map(p.composants.map((c) => [c.ref, c]));
  const res = new Map<string, Cible>();
  for (const o of ouv) {
    const c = o.ref ? parRef.get(o.ref) : undefined;
    if (!c || !surCarte.has(c.ref) || estDeporte(c, p.composants)) continue;
    const pt = versCarte(p, k, o);
    res.set(c.ref, { ref: c.ref, x: pt.x, y: pt.y, poids: pt.bord ? 4 : 3, ...(pt.bord ? { bord: pt.bord } : {}) });
  }
  let groupes: ReturnType<typeof raccordsFils>["groupes"] = [];
  try {
    groupes = raccordsFils(p).groupes;
  } catch {
    /* schéma incomplet */
  }
  for (const g of groupes) {
    const pts = g.refs.flatMap((r) => ouv.filter((o) => o.ref === r).map((o) => versCarte(p, k, o)));
    const arrivee = [...(g.bornier ? [g.bornier] : []), ...g.connecteurs].find((r) => surCarte.has(r) && !res.has(r));
    if (!pts.length || !arrivee) continue;
    res.set(arrivee, { ref: arrivee, x: pts.reduce((s, q) => s + q.x, 0) / pts.length, y: pts.reduce((s, q) => s + q.y, 0) / pts.length, poids: 1.5 });
  }
  return [...res.values()];
}

/** Après un réagencement : les ouvertures des pièces de la carte suivent leur nouvelle place (face gardée si possible). */
export function suivreCarte(p: Projet): void {
  const b = p.boitier;
  if (!b?.ouvertures) return;
  const prop = ouverturesProposees(p).ouvertures;
  const surCarte = new Set(p.carte.placements.map((x) => x.ref));
  b.ouvertures = b.ouvertures.map((o) => {
    if (!o.ref || !surCarte.has(o.ref)) return o;
    const n = prop.find((x) => x.ref === o.ref && x.face === o.face) ?? prop.find((x) => x.ref === o.ref);
    return n ? { ...o, face: n.face, x_mm: n.x_mm, y_mm: n.y_mm } : o;
  });
}

// ---------- matière (Florian, 13.12.2026 : PLA par défaut, sauf contrainte particulière) ----------

export const MATIERES = ["PLA", "PETG", "ASA"] as const;
export type Matiere = (typeof MATIERES)[number];
const ANCIEN_DEFAUT = "PETG (ou PLA pour un premier essai)";

/** Matière conseillée et pourquoi : PLA, sauf usage en extérieur (ASA), chaleur, choc ou 230 V (PETG). À confirmer. */
export function matiereConseillee(p: Projet): { matiere: Matiere; raison: string } {
  const t = [p.meta.titre, p.besoins.description, ...p.besoins.fonctions, p.besoins.contraintes.remarques ?? "", ...p.besoins.questions_reponses.flatMap((q) => [q.question, q.reponse])].join(" ").toLowerCase();
  if (/ext[ée]rieur|dehors|jardin|balcon|terrasse|pluie|soleil|\buv\b|serre|piscine|outdoor/.test(t))
    return { matiere: "ASA", raison: "usage en extérieur : l'ASA tient au soleil (UV) et à la pluie ; le PLA se déforme et jaunit (à confirmer)" };
  // l'appareil est dans un endroit chaud (pas : il mesure une température)
  if (/voiture|v[ée]hicule|\bfour\b|radiateur|source de chaleur|endroit chaud|pr[eè]s d'un (po[eê]le|chauffage)|haute temp[ée]rature/.test(t))
    return { matiere: "PETG", raison: "chaleur : le PLA ramollit vers 55 °C, le PETG tient mieux (à confirmer)" };
  if (/r[ée]sistan|robuste|choc|chute|vibration|enfant|m[ée]canique|solide/.test(t))
    return { matiere: "PETG", raison: "résistance demandée : le PETG est moins cassant que le PLA (à confirmer)" };
  if (netsSecteur(p).size) return { matiere: "PETG", raison: "carte reliée au 230 V : pièces qui chauffent, le PETG tient mieux à la chaleur que le PLA (à confirmer)" };
  return { matiere: "PLA", raison: "pas de contrainte particulière : le PLA est le plus simple à imprimer" };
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
  if (!b.materiau || b.materiau === ANCIEN_DEFAUT) b.materiau = matiereConseillee(p).matiere;
  if (!b.ouvertures) b.ouvertures = ouverturesProposees(p).ouvertures;
  return b;
}

/** Recalcule les ouvertures proposées (les déplacements du membre sont perdus). */
export function reproposerOuvertures(p: Projet): string[] {
  const b = initialiserBoitier(p);
  const r = ouverturesProposees(p);
  b.ouvertures = r.ouvertures;
  appliquerConsignes(p);
  return r.alertes;
}

// ---------- consignes de placement de la description (Florian, 19.12.2026) ----------

/** Consignes lues dans la description de la forme (seulement pour une forme particulière). */
export function consignesBoitier(p: Projet): Consigne[] {
  const b = p.boitier;
  if (b?.forme !== "particuliere") return [];
  return lireConsignes(b.forme_demandee, p.composants);
}

/** Face où la consigne place la pièce (côté demandé, ou face des pièces de référence). */
function faceVoulue(p: Projet, c: Consigne): FaceBoitier | undefined {
  if (c.cote) return faceDuCote(c.cote, p.boitier?.orientation);
  const cibles = (p.boitier?.ouvertures ?? []).filter((o) => o.ref && c.relation!.cibles.includes(o.ref));
  return cibles[0]?.face;
}

const bornes = (os: Ouverture[]) => ({
  u0: Math.min(...os.map((o) => o.x_mm - encombrement(o)[0] / 2)),
  u1: Math.max(...os.map((o) => o.x_mm + encombrement(o)[0] / 2)),
  v0: Math.min(...os.map((o) => o.y_mm - encombrement(o)[1] / 2)),
  v1: Math.max(...os.map((o) => o.y_mm + encombrement(o)[1] / 2)),
});

/** La consigne est-elle tenue par les ouvertures actuelles ? */
export function consigneTenue(p: Projet, c: Consigne): { ok: boolean; pourquoi?: string } {
  const ouv = p.boitier?.ouvertures ?? [];
  const o = ouv.find((x) => x.ref === c.ref);
  if (!o) return { ok: false, pourquoi: `${c.ref} n'a pas d'ouverture dans le boîtier` };
  const face = faceVoulue(p, c);
  if (!face) return { ok: false, pourquoi: `les pièces de référence (${c.relation!.cibles.join(", ")}) n'ont pas d'ouverture` };
  if (o.face !== face) return { ok: false, pourquoi: `${c.ref} est sur ${nomFace(p.boitier, o.face).toLowerCase()}, pas sur ${nomFace(p.boitier, face).toLowerCase()}` };
  if (c.relation) {
    const cibles = ouv.filter((x) => x.ref && c.relation!.cibles.includes(x.ref) && x.face === face);
    const z = bornes(cibles);
    const [l, h] = encombrement(o);
    const ok =
      c.relation.sens === "dessus" ? o.y_mm - h / 2 >= z.v1 - 0.01
      : c.relation.sens === "dessous" ? o.y_mm + h / 2 <= z.v0 + 0.01
      : c.relation.sens === "gauche" ? o.x_mm + l / 2 <= z.u0 + 0.01
      : o.x_mm - l / 2 >= z.u1 - 0.01;
    if (!ok) return { ok: false, pourquoi: `${c.ref} n'est pas ${{ dessus: "au-dessus de", dessous: "en dessous de", gauche: "à gauche de", droite: "à droite de" }[c.relation.sens]} ${c.relation.nom}` };
  }
  return { ok: true };
}

/**
 * Place les ouvertures selon les consignes : la pièce change de face, puis se met au-dessus (en dessous, à gauche,
 * à droite) des pièces citées, sinon au milieu de la face demandée. Rend les consignes qui n'ont pas pu être tenues.
 */
export function appliquerConsignes(p: Projet): string[] {
  const b = p.boitier;
  if (!b?.ouvertures) return [];
  const res: string[] = [];
  for (const c of consignesBoitier(p)) {
    if (consigneTenue(p, c).ok) continue;
    const o = b.ouvertures.find((x) => x.ref === c.ref);
    const face = faceVoulue(p, c);
    if (!o || !face) continue;
    if (o.face !== face) {
      o.face = face;
      if (o.sortie === "encoche" && !PAROIS.includes(face)) o.sortie = "presse_etoupe";
    }
    const k = cotes(p);
    appliquerSortie(o, k);
    const z = zonePermise(k, o);
    const [l, h] = encombrement(o);
    let [u, v] = [(z.u0 + z.u1) / 2, (z.v0 + z.v1) / 2];
    if (c.relation) {
      const cibles = b.ouvertures.filter((x) => x.ref && c.relation!.cibles.includes(x.ref) && x.face === face);
      const r = bornes(cibles);
      const [cu, cv] = [(r.u0 + r.u1) / 2, (r.v0 + r.v1) / 2];
      if (c.relation.sens === "dessus") [u, v] = [cu, r.v1 + 4 + h / 2];
      else if (c.relation.sens === "dessous") [u, v] = [cu, r.v0 - 4 - h / 2];
      else if (c.relation.sens === "gauche") [u, v] = [r.u0 - 4 - l / 2, cv];
      else [u, v] = [r.u1 + 4 + l / 2, cv];
    }
    o.x_mm = r1(Math.min(Math.max(u, z.u0), z.u1));
    o.y_mm = r1(Math.min(Math.max(v, z.v0), z.v1));
    if (!consigneTenue(p, c).ok) res.push(decrireConsigne(c));
  }
  return res;
}

// ---------- vérifications ----------

export interface Surelevation {
  ref: string;
  /** Hauteur (mm) entre la carte et le bas de la collerette de la LED (ou le dessous de la barre de LED). */
  mm: number;
  texte: string;
}

/** LED, barres de LED et sondes soudées sur la carte : à quelle hauteur les monter pour qu'elles ressortent du couvercle. */
export function surelevations(p: Projet, k = cotes(p)): Surelevation[] {
  const res: Surelevation[] = [];
  const dessous = k.zDessous - (k.bz + k.e); // du dessus de la carte au dessous du couvercle
  const ouv = new Set((p.boitier?.ouvertures ?? []).filter((o) => o.face === "dessus" && o.ref).map((o) => o.ref!));
  for (const q of piecesCarte(p)) {
    const quoi = affleurante(q.c);
    if (!quoi || !ouv.has(q.c.ref)) continue;
    if (quoi === "led") {
      // la collerette (≈ 1 mm) bute sous le couvercle, la tête passe dans le trou et dépasse
      const mm = Math.floor(dessous - 1 - 0.3);
      if (mm < 1) continue;
      res.push({
        ref: q.c.ref,
        mm,
        texte:
          mm > 20
            ? `${q.c.ref} (LED) : pour qu'elle ressorte du couvercle, il faudrait la monter à ${mm} mm de la carte : pose-la plutôt par fils (étape 4), dans son support de LED clipsé sur le couvercle.`
            : `${q.c.ref} (LED) : pour qu'elle ressorte du couvercle par son support de LED, soude-la avec environ ${mm} mm de pattes entre la carte et sa collerette (entretoise de LED, ou barrette femelle en rallonge). Ajuste la hauteur avec le support en place (à confirmer).`,
      });
    } else if (quoi === "sonde") {
      // la tête traverse le couvercle et dépasse de 2 mm à la surface ; les pattes allongées la portent
      const tete = Math.ceil(dessous + k.tc + 2);
      const mm = Math.max(0, tete - hauteurPiece(q.c));
      // une NTC en perle a des pattes de 30 à 40 mm ; un boîtier TO-92, d'environ 14 mm (à confirmer sur la pièce)
      const limite = trouSonde(`${q.c.designation} ${q.c.valeur ?? ""}`) > 4 ? 12 : 35;
      res.push({
        ref: q.c.ref,
        mm,
        texte:
          tete > limite
            ? `${q.c.ref} (sonde) : pour qu'elle sorte à la surface du boîtier, sa tête devrait être à ${tete} mm de la carte : relie-la plutôt par fils (étape 4) et colle-la dans le trou du couvercle.`
            : `${q.c.ref} (sonde) : pour qu'elle sorte à la surface du boîtier, soude-la avec des pattes longues, la tête à environ ${tete} mm au-dessus de la carte : elle sort alors de 2 mm au-dessus du couvercle. Gaine les pattes et tiens la tête dans le trou avec une goutte de colle chaude ou de silicone (à confirmer).`,
      });
    } else {
      const mm = Math.floor(dessous - hauteurPiece(q.c) - 0.3);
      if (mm < 1) continue;
      res.push({
        ref: q.c.ref,
        mm,
        texte: `${q.c.ref} (barre de LED ou afficheur) : surélève-la de ${mm} mm pour qu'elle touche le dessous du couvercle, sur un support tulipe ou des barrettes femelles empilées en rallonge (à confirmer).`,
      });
    }
  }
  return res;
}

/** Une seule phrase pour toutes les LED à monter à la même hauteur (au lieu d'une alerte par LED). */
export function textesSurelevations(liste: Surelevation[]): string[] {
  const groupes = new Map<string, Surelevation[]>();
  for (const s of liste) {
    const cle = s.texte.slice(s.ref.length);
    groupes.set(cle, [...(groupes.get(cle) ?? []), s]);
  }
  return [...groupes].map(([cle, ss]) => {
    if (ss.length === 1) return ss[0]!.texte;
    const refs = `${ss.slice(0, -1).map((s) => s.ref).join(", ")} et ${ss.at(-1)!.ref}`;
    return `${refs}${cle.replace("qu'elle ressorte", "qu'elles ressortent").replace("faudrait la monter", "faudrait les monter").replace("pose-la", "pose-les").replace("dans son support", "chacune dans son support").replace("par son support", "par leur support").replace("soude-la", "soude-les").replace("sa collerette", "leur collerette").replace("(barre de LED ou afficheur) : surélève-la", "(barres de LED ou afficheurs) : surélève-les").replace("pour qu'elle touche", "pour qu'elles touchent")}`;
  });
}

/** Sortie de câble d'une ouverture reliée au 230 V. */
function sortieSecteur(p: Projet, o: Ouverture): boolean {
  if (!o.sortie || !o.ref) return false;
  const s = netsSecteur(p);
  return (p.netlist?.nets ?? []).some((n) => s.has(n.nom) && n.connexions.some((x) => x.ref === o.ref));
}

export interface AlerteBoitier {
  texte: string;
  /** À corriger avant d'imprimer (découpe absente, pièces qui se touchent) ; sinon conseil de montage. */
  grave: boolean;
}

export const alertesBoitier = (p: Projet): string[] => alertesTriees(p).map((a) => a.texte);

/** Alertes du boîtier, d'abord ce qui empêche une bonne impression, puis les conseils (Florian, 22.12.2026). */
export function alertesTriees(p: Projet): AlerteBoitier[] {
  const b = p.boitier;
  if (!b) return [];
  const k = cotes(p);
  const res: AlerteBoitier[] = [];
  const grave = (texte: string) => res.push({ texte, grave: true });
  const conseil = (...textes: string[]) => res.push(...textes.map((texte) => ({ texte, grave: false })));
  // « pas de place » : seulement si l'ouverture n'est toujours pas découpée (dit plus bas)
  conseil(...ouverturesProposees(p).alertes.filter((t) => !t.startsWith("Pas de place")));
  const ouv = b.ouvertures ?? [];
  for (const o of ouv) {
    const z = zonePermise(k, o);
    if (o.x_mm < z.u0 - 0.01 || o.x_mm > z.u1 + 0.01 || o.y_mm < z.v0 - 0.01 || o.y_mm > z.v1 + 0.01)
      grave(`« ${o.nom} » dépasse de sa face (${nomFace(b, o.face).toLowerCase()}) ou touche un bord : elle n'est pas découpée tant que tu ne la déplaces pas ou ne la réduis pas.`);
    if (o.face === "dessus")
      for (const [px, py] of k.postes)
        if (Math.abs(o.x_mm - px) < o.largeur_mm / 2 + k.dp / 2 + 0.5 && Math.abs(o.y_mm - py) < o.hauteur_mm / 2 + k.dp / 2 + 0.5)
          grave(`« ${o.nom} » touche une vis du couvercle : elle n'est pas découpée tant que tu ne l'éloignes pas du coin.`);
    if (PAROIS.includes(o.face) && toucheClip(k, o.face, o.x_mm, estEncoche(o) ? k.Hfond - o.hauteur_mm / 2 : o.y_mm, ...encombrement(o)))
      grave(`« ${o.nom} » touche un clip du couvercle : elle n'est pas découpée tant que tu ne l'éloignes pas du clip.`);
  }
  for (let i = 0; i < ouv.length; i++)
    for (let j = i + 1; j < ouv.length; j++) {
      const a = ouv[i]!;
      const c = ouv[j]!;
      if (a.face !== c.face) continue;
      const ea = encombrement(a);
      const ec = encombrement(c);
      if (Math.abs(a.x_mm - c.x_mm) < (ea[0] + ec[0]) / 2 + 1 && Math.abs(a.y_mm - c.y_mm) < (ea[1] + ec[1]) / 2 + 1) grave(`« ${a.nom} » et « ${c.nom} » se chevauchent : la seconde n'est pas découpée tant que tu ne les écartes pas.`);
    }
  conseil(...textesSurelevations(surelevations(p, k)));
  for (const o of ouv) {
    if (o.sortie === "encoche" && !PAROIS.includes(o.face)) grave(`« ${o.nom} » : une encoche se fait en haut d'une paroi ; choisis une face avant, arrière ou un côté.`);
    if (o.sortie && !SORTIES_230V.includes(o.sortie) && sortieSecteur(p, o)) grave(`« ${o.nom} » : câble 230 V, mets un presse-étoupe ou une prise secteur (mâle en entrée, femelle en sortie), pas d'encoche ni de connecteur qui n'est pas prévu pour le secteur.`);
    if (estPrise(o.sortie)) conseil(`« ${o.nom} » : prise 230 V ; terre de l'embase reliée au PE, fils de section adaptée sertis ou soudés et isolés (gaine thermo), contrôle par un·e membre expérimenté·e avant la première mise sous tension.`);
    if (estEncoche(o) && !chicane(p, k, o).length) conseil(`« ${o.nom} » : pas de place pour le passage en S sous le couvercle ; fais un nœud ou mets un collier serré sur le câble à l'intérieur, contre la paroi, pour qu'il ne s'arrache pas.`);
  }
  const modele = modeleForme(b);
  if (!modele && k.R > Math.min(k.Lo, k.Wo) / 3) grave("Rayon des angles trop grand pour ce boîtier : réduis-le.");
  // forme particulière : les ouvertures du dessus et du dessous doivent rester dans le contour (angles arrondis ou coupés)
  for (const o of ouv) {
    if (o.face !== "dessus" && o.face !== "dessous") continue;
    if (!dansLeContour(k, o)) grave(`« ${o.nom} » touche le bord ${k.plan === "pans" ? "d'un pan coupé" : "arrondi"} du ${o.face === "dessus" ? "dessus" : "fond"} : rapproche-la du centre.`);
  }
  if (netsSecteur(p).size) conseil("Carte reliée au 230 V : boîtier fermé, aucune vis ni pièce sous tension accessible, embase avec terre et fusible ; contrôle obligatoire par un·e membre expérimenté·e avant la première mise sous tension. Imprime en PETG ou ASA plutôt qu'en PLA (à confirmer).");
  if (modele === "libre" && !b.ajouts?.length && !estDebout(b))
    conseil("Forme décrite pas encore générée : la page montre une boîte simple. Demande à Claude de générer la forme (bouton « Générer la forme avec Claude »), ou télécharge le boîtier modifiable et adapte-le dans Fusion 360, FreeCAD ou Tinkercad.");
  for (const c of consignesBoitier(p)) {
    const t = consigneTenue(p, c);
    if (!t.ok) grave(`Consigne de ta description pas respectée : « ${c.texte} » (${t.pourquoi}). Déplace l'ouverture dans l'esquisse ou demande à Claude de générer la forme.`);
  }
  for (const a of b.ajouts ?? []) if (!ajoutDansFace(k, a)) grave(`« ${a.nom} » (volume ajouté) dépasse de sa face (${nomFace(b, a.face).toLowerCase()}) : il n'est pas imprimé tant que tu ne le déplaces pas ou ne le réduis pas.`);
  if (b.ajouts?.length) conseil(`${b.ajouts.length > 1 ? `${b.ajouts.length} pièces ajoutées, imprimées` : "Une pièce ajoutée, imprimée"} à part et à plat : ${b.ajouts.map((a) => a.nom).join(", ")}. Le montage de chacune est dans la liste du matériel.`);
  if (estDebout(b)) {
    // posé sur sa face avant : profondeur = hauteur du fond + couvercle, hauteur = Wo
    const pied = (b.ajouts ?? []).some((a) => a.face === "avant" && a.type === "pave");
    if (!pied && k.zHaut < 0.3 * k.Wo) conseil(`Boîtier debout de ${n1(k.Wo)} mm de haut pour ${n1(k.zHaut)} mm de profondeur : il risque de basculer. Ajoute un pied sous la base, ou leste-le (à confirmer).`);
    if ((b.ouvertures ?? []).some((o) => o.face === "avant")) conseil("Une pièce est sous la base du boîtier debout : pense à des pieds assez hauts pour qu'elle ne touche pas la table.");
  }
  if (modele === "galet") conseil("Galet : le couvercle bombé s'imprime à l'envers sans support (pente de 45° au plus) ; la façade du dessus reste plate là où sont les ouvertures. Les couches se voient sur l'arrondi : ponce-le si tu le veux lisse (à confirmer).");
  if (modele === "pupitre" && k.socle) conseil(`Pupitre : socle incliné à ${k.socle.angle}° imprimé à part, face plate sur le plateau, puis collé sous le fond (à confirmer).`);
  return res.sort((x, y) => Number(y.grave) - Number(x.grave));
}

/** Encombrement d'une ouverture sur sa face, pièce comprise (écran avec ses fixations). */
// ---------- placement dans l'esquisse : grille, magnétisme, alignements (Florian, 13.12.2026) ----------

export const PAS_GRILLE = [0.5, 1, 2.5, 5] as const;
const AIMANT_MM = 2;

/** Ligne vers laquelle une ouverture a été attirée (repère de la face), pour l'afficher pendant le glisser. */
export interface Guide {
  u?: number;
  v?: number;
}

/**
 * Position d'une ouverture après grille et magnétisme : son centre ou ses bords s'accrochent au milieu de la
 * face, aux bords de la zone permise et aux centres et bords des autres ouvertures de la face (à moins de 2 mm).
 */
export function magnetiser(p: Projet, k: Cotes, i: number, u: number, v: number, pas: number, aimant: boolean): { u: number; v: number; guides: Guide[] } {
  const ouv = p.boitier?.ouvertures ?? [];
  const o = ouv[i]!;
  const z = zonePermise(k, o);
  const [U, V] = tailleFace(k, o.face);
  const [l, h] = encombrement(o);
  const guides: Guide[] = [];
  const accroche = (x: number, cibles: { c: number; g: number }[], demi: number): { x: number; g?: number } => {
    let best: { x: number; g: number; d: number } | undefined;
    for (const { c, g } of cibles)
      for (const [dx, nx] of [[0, c], [-demi, c + demi], [demi, c - demi]] as const) {
        const d = Math.abs(x + dx - c);
        if (d <= AIMANT_MM && (!best || d < best.d)) best = { x: nx, g, d };
      }
    return best ? { x: best.x, g: best.g } : { x };
  };
  let ru = u;
  let rv = v;
  let su = false;
  let sv = false;
  if (aimant) {
    const autres = ouv.filter((x, j) => j !== i && x.face === o.face);
    const cu = [{ c: U / 2, g: U / 2 }, ...autres.flatMap((a) => [a.x_mm, a.x_mm - encombrement(a)[0] / 2, a.x_mm + encombrement(a)[0] / 2].map((c) => ({ c, g: c })))];
    const cv = [{ c: V / 2, g: V / 2 }, ...autres.flatMap((a) => [a.y_mm, a.y_mm - encombrement(a)[1] / 2, a.y_mm + encombrement(a)[1] / 2].map((c) => ({ c, g: c })))];
    const au = accroche(u, cu, l / 2);
    const av = accroche(v, cv, h / 2);
    if (au.g !== undefined) {
      ru = au.x;
      su = true;
      guides.push({ u: au.g });
    }
    if (av.g !== undefined) {
      rv = av.x;
      sv = true;
      guides.push({ v: av.g });
    }
    // bords de la zone permise
    if (!su && Math.abs(u - z.u0) <= AIMANT_MM) [ru, su] = [z.u0, true];
    if (!su && Math.abs(u - z.u1) <= AIMANT_MM) [ru, su] = [z.u1, true];
    if (!sv && Math.abs(v - z.v0) <= AIMANT_MM) [rv, sv] = [z.v0, true];
    if (!sv && Math.abs(v - z.v1) <= AIMANT_MM) [rv, sv] = [z.v1, true];
  }
  const grille = (x: number) => Math.round(x / pas) * pas;
  if (!su) ru = grille(ru);
  if (!sv) rv = grille(rv);
  const borne = (x: number, a: number, b: number) => Math.min(Math.max(x, Math.min(a, b)), Math.max(a, b));
  ru = borne(ru, z.u0, z.u1);
  rv = borne(rv, z.v0, z.v1);
  return { u: Math.round(ru * 100) / 100, v: Math.round(rv * 100) / 100, guides };
}

export type Alignement = "gauche" | "milieu" | "droite" | "haut" | "centre" | "bas";
export const ALIGNEMENTS: { id: Alignement; nom: string }[] = [
  { id: "gauche", nom: "Gauche" },
  { id: "milieu", nom: "Milieu" },
  { id: "droite", nom: "Droite" },
  { id: "haut", nom: "Haut" },
  { id: "centre", nom: "Centre" },
  { id: "bas", nom: "Bas" },
];

/**
 * Aligne une ouverture sur sa face (gauche, milieu, droite ; haut, centre, bas de la zone permise).
 * Avec plusieurs ouvertures choisies, les suivantes s'alignent sur la première (bords ou centre), qui ne bouge pas.
 */
export function aligner(p: Projet, indices: number[], sens: Alignement, k = cotes(p)): void {
  const ouv = p.boitier?.ouvertures ?? [];
  const liste = indices.map((i) => ouv[i]).filter((o): o is Ouverture => !!o);
  const ref = liste[0];
  if (!ref) return;
  const horiz = sens === "gauche" || sens === "milieu" || sens === "droite";
  const cibles = liste.length === 1 ? liste : liste.slice(1).filter((o) => o.face === ref.face);
  const [lr, hr] = encombrement(ref);
  for (const o of cibles) {
    if (!horiz && estEncoche(o)) continue; // l'encoche reste en haut de la paroi
    const z = zonePermise(k, o);
    const [U, V] = tailleFace(k, o.face);
    const [l, h] = encombrement(o);
    const seule = liste.length === 1;
    if (sens === "gauche") o.x_mm = seule ? z.u0 : ref.x_mm - lr / 2 + l / 2;
    else if (sens === "droite") o.x_mm = seule ? z.u1 : ref.x_mm + lr / 2 - l / 2;
    else if (sens === "milieu") o.x_mm = seule ? U / 2 : ref.x_mm;
    else if (sens === "haut") o.y_mm = seule ? z.v1 : ref.y_mm + hr / 2 - h / 2;
    else if (sens === "bas") o.y_mm = seule ? z.v0 : ref.y_mm - hr / 2 + h / 2;
    else o.y_mm = seule ? V / 2 : ref.y_mm;
    o.x_mm = Math.round(Math.min(Math.max(o.x_mm, Math.min(z.u0, z.u1)), Math.max(z.u0, z.u1)) * 100) / 100;
    o.y_mm = Math.round(Math.min(Math.max(o.y_mm, Math.min(z.v0, z.v1)), Math.max(z.v0, z.v1)) * 100) / 100;
  }
}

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
    // entraxe nul ou presque dans un sens : deux trous seulement (moteur 28BYJ-48)
    for (const [sx, sy] of ey < trou_mm ? [[-1, 0], [1, 0]] : ex < trou_mm ? [[0, -1], [0, 1]] : [[-1, -1], [1, -1], [1, 1], [-1, 1]]) vis.push(cercle(u + (sx! * ex) / 2, v + (sy! * ey) / 2, trou_mm / 2, 20));
  }
  return [...contourSeul(o, u, v), ...vis];
}

function contourSeul(o: Ouverture, u: number, v: number): P2[][] {
  const l = o.largeur_mm;
  const h = o.hauteur_mm;
  if (estEncoche(o)) return [encoche(u, v + h / 2, l, h)];
  if (o.forme === "tactile") return [cercle(u, v, l / 2, 40)];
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
    if (PAROIS.includes(f) && toucheClip(k, f, o.x_mm, estEncoche(o) ? k.Hfond - o.hauteur_mm / 2 : o.y_mm, ...encombrement(o))) continue;
    res.push(o);
  }
  return res;
}

/** Encoche en U ouverte vers le haut (haut = v), fond arrondi pour le câble ; sens trigonométrique. */
function encoche(u: number, haut: number, l: number, h: number): P2[] {
  const r = l / 2;
  const yc = haut - h + r;
  const arc: P2[] = Array.from({ length: 13 }, (_, i) => {
    const a = Math.PI + (Math.PI * i) / 12; // de gauche à droite par le bas
    return [u + r * Math.cos(a), yc + r * Math.sin(a)] as P2;
  });
  return [[u - r, haut], ...arc, [u + r, haut]];
}

function trousFace(p: Projet, k: Cotes, f: FaceBoitier, versPlan: (u: number, v: number) => P2): P2[][] {
  return ouverturesDecoupees(p, f, k).filter((o) => !estEncoche(o) && o.forme !== "tactile").flatMap((o) => contoursOuverture(o).map((c) => c.map(([u, v]) => versPlan(u, v))));
}

/** Profondeur du cercle gravé d'une zone tactile (mm). */
const GRAVURE = 0.5;

/** Coque fermée entre deux surfaces empilées (dehors et dedans), chacune donnée par ses contours de bas en haut. */
function coque(nom: string, dehors: { d: number; z: number }[], dedans: { d: number; z: number }[], contour: (d: number) => P2[]): Maillage {
  const anneaux = [...dehors, ...[...dedans].reverse()].map(({ d, z }) => ({ pts: contour(d), z }));
  const n = anneaux[0]!.pts.length;
  const sommets = anneaux.flatMap(({ pts, z }) => pts.map(([x, y]): [number, number, number] => [x, y, z]));
  const triangles: Maillage["triangles"] = [];
  const m = anneaux.length;
  for (let a = 0; a < m; a++) {
    const b = (a + 1) % m;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      triangles.push([a * n + i, a * n + j, b * n + j], [a * n + i, b * n + j, b * n + i]);
    }
  }
  return { nom, sommets, triangles };
}

export interface Geometrie {
  cotes: Cotes;
  fond: Maillage[];
  couvercle: Maillage[];
  /** Pupitre : socle incliné, imprimé à part. */
  socle: Maillage[];
  /** Volumes ajoutés (visières, pied…), à leur place sur le boîtier ; imprimés à part puis collés. */
  ajouts: Maillage[];
}

/** Repère d'une face vue de l'extérieur : (u, v) comme pour les ouvertures, w vers l'extérieur, origine sur la face. */
export function repereFace(k: Cotes, f: FaceBoitier): Repere {
  if (f === "dessus") return { origine: [0, 0, k.zHaut], u: [1, 0, 0], v: [0, 1, 0], w: [0, 0, 1] };
  if (f === "dessous") return { origine: [k.Lo, 0, 0], u: [-1, 0, 0], v: [0, 1, 0], w: [0, 0, -1] };
  const r = paroisDe(k).find((x) => x.f === f)!.r;
  return { ...r, w: [-r.w[0], -r.w[1], -r.w[2]] };
}

/** Contour d'un volume ajouté sur sa face (u, v), avec ses trous. */
export function contourAjout(a: Ajout, u = a.x_mm, v = a.y_mm): { contour: P2[]; trous: P2[][] } {
  if (a.type === "pave") {
    const h = a.hauteur_mm ?? a.largeur_mm;
    return { contour: rectangle(u - a.largeur_mm / 2, v - h / 2, u + a.largeur_mm / 2, v + h / 2), trous: [] };
  }
  if (a.type === "profil") return { contour: (a.contour ?? []).map(([x, y]) => [u + x, v + y] as P2), trous: (a.trous ?? []).map((t) => cercle(u + t.x_mm, v + t.y_mm, t.diametre_mm / 2, 32)) };
  if (a.type === "cylindre") return { contour: cercle(u, v, a.largeur_mm / 2, 40), trous: [] };
  // visière : tube coupé, centré vers le haut de la face (paroi de 1,6 mm, à confirmer à l'impression)
  const rInt = a.largeur_mm / 2;
  const rExt = rInt + EPAISSEUR_VISIERE;
  const tour = Math.min(360, Math.max(30, a.tour_deg ?? 180));
  if (tour >= 359.9) return { contour: cercle(u, v, rExt, 48), trous: [cercle(u, v, rInt, 48)] };
  return { contour: secteurAnneau(u, v, rExt, rInt, 90 - tour / 2, 90 + tour / 2, 24), trous: [] };
}

const EPAISSEUR_VISIERE = 1.6;

/** Le centre du volume ajouté est-il sur sa face ? (un pied peut déborder de la base pour la stabilité) */
export function ajoutDansFace(k: Cotes, a: Ajout): boolean {
  const [U, V] = tailleFace(k, a.face);
  return a.x_mm >= 0 && a.x_mm <= U && a.y_mm >= 0 && a.y_mm <= V;
}

function volumesAjouts(p: Projet, k: Cotes): Maillage[] {
  return (p.boitier?.ajouts ?? []).filter((a) => ajoutDansFace(k, a)).map((a) => {
    const e = a.ecart_mm ?? 0;
    const f = repereFace(k, a.face);
    if (a.type !== "profil" || !estDresse(a)) {
      const { contour, trous } = contourAjout(a);
      return extruder(a.nom, contour, trous, e, e + a.saillie_mm, f);
    }
    // profil dressé sur la face : x le long de la face, y = distance à la face, épaisseur en travers
    const { contour, trous } = contourAjout(a, 0, 0);
    const au = (x: number, y: number, z: number) => [0, 1, 2].map((i) => f.origine[i]! + x * f.u[i]! + y * f.v[i]! + z * f.w[i]!) as [number, number, number];
    const long = a.pose === "debout_x" ? f.u : f.v;
    const travers = a.pose === "debout_x" ? f.v : f.u;
    return extruder(a.nom, contour, trous, -a.largeur_mm / 2, a.largeur_mm / 2, { origine: au(a.x_mm, a.y_mm, e), u: long, v: f.w, w: travers });
  });
}

const estDresse = (a: Ajout) => a.pose === "debout_x" || a.pose === "debout_y";

/** Volumes ajoutés couchés sur leur face à coller, côte à côte à partir de x0, pour l'impression. */
function ajoutsAImprimer(p: Projet, k: Cotes, x0: number): Maillage[] {
  let x = x0;
  const res: Maillage[] = [];
  for (const a of (p.boitier?.ajouts ?? []).filter((q) => ajoutDansFace(k, q))) {
    const { contour, trous } = contourAjout(a, 0, 0);
    const xs = contour.map((q) => q[0]);
    const ys = contour.map((q) => q[1]);
    const [minX, maxX, minY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys)];
    res.push(deplacer(extruder(a.nom, contour, trous, 0, estDresse(a) ? a.largeur_mm : a.saillie_mm), x - minX, -minY, 0));
    x += maxX - minX + 5;
  }
  return res;
}

/** Parois planes : repère (u le long de la face vue de l'extérieur, v vers le haut, w vers l'intérieur). */
export function paroisDe(k: Cotes): { f: FaceBoitier; S: number; r: Repere; nom: string }[] {
  const { Lo, Wo } = k;
  return [
    { f: "avant", S: Lo, nom: "Paroi avant", r: { origine: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1], w: [0, 1, 0] } },
    { f: "arriere", S: Lo, nom: "Paroi arrière", r: { origine: [Lo, Wo, 0], u: [-1, 0, 0], v: [0, 0, 1], w: [0, -1, 0] } },
    { f: "gauche", S: Wo, nom: "Paroi gauche", r: { origine: [0, Wo, 0], u: [0, -1, 0], v: [0, 0, 1], w: [1, 0, 0] } },
    { f: "droite", S: Wo, nom: "Paroi droite", r: { origine: [Lo, 0, 0], u: [0, 1, 0], v: [0, 0, 1], w: [-1, 0, 0] } },
  ];
}

/** Ouvertures dont les cotes sont supposées (pièce pas mesurée) : en orange, avec lien vers la fiche. */
export function ouverturesAVerifier(p: Projet): (CoteAVerifier & { index: number })[] {
  const places = new Map(piecesCarte(p).map((q) => [q.c.ref, q]));
  const res: (CoteAVerifier & { index: number })[] = [];
  (p.boitier?.ouvertures ?? []).forEach((o, index) => {
    const c = o.ref ? p.composants.find((x) => x.ref === o.ref) : undefined;
    if (!c) return;
    const q = places.get(c.ref);
    if (q && !estDeporte(c, p.composants)) {
      if (q.empreinte.approx) res.push({ ref: c.ref, index, quoi: `« ${o.nom} » placée sur une empreinte supposée : position et taille à vérifier` });
    } else if (familleFacade(c) && familleFacade(c) !== "led") {
      // pièce de façade : ce sont ses cotes de façade (découpe, profondeur, fixations) qui comptent
      const r = cotesFacade(c);
      if (r && r.aVerifier.length) res.push({ ref: c.ref, index, quoi: `« ${o.nom} » : cotes de façade à compléter (${r.modele ? `valeur courante ${r.modele}` : "valeur courante"}, à confirmer)` });
    } else if (!(c.dimensions?.longueur_mm && c.dimensions?.largeur_mm)) res.push({ ref: c.ref, index, quoi: `« ${o.nom} » : découpe à la cote courante, dimensions de la pièce pas encore dans sa fiche` });
  });
  return res;
}

/** Cadres orange autour des ouvertures à vérifier, pour l'aperçu seulement (pas dans le 3MF). */
export function reperesAVerifier(p: Projet, k = cotes(p)): { fond: Maillage[]; couvercle: Maillage[] } {
  const res = { fond: [] as Maillage[], couvercle: [] as Maillage[] };
  const ouv = p.boitier?.ouvertures ?? [];
  const cadre = (o: Ouverture): [P2[], P2[]] => {
    const [l, h] = encombrement(o);
    const v = estEncoche(o) ? k.Hfond - h / 2 - 0.9 : o.y_mm;
    return [rectangle(o.x_mm - l / 2 - 1.8, v - h / 2 - 1.8, o.x_mm + l / 2 + 1.8, v + h / 2 + 1.8), rectangle(o.x_mm - l / 2 - 0.6, v - h / 2 - 0.6, o.x_mm + l / 2 + 0.6, v + h / 2 + 0.6)];
  };
  for (const { index } of ouverturesAVerifier(p)) {
    const o = ouv[index]!;
    const [ext, int] = cadre(o);
    if (o.face === "dessus") res.couvercle.push(extruder("À vérifier", ext, [int], k.zHaut, k.zHaut + 0.4));
    else {
      const x = paroisDe(k).find((w) => w.f === o.face);
      if (x) res.fond.push(extruder("À vérifier", ext, [int], -0.4, 0, x.r));
    }
  }
  return res;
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
  const pp = k.plan === "arrondi" && R < 8 ? 12 : pointCoin(k.plan, R, 7);
  const patins: P2[][] = b.pieds === "aucun" || estDebout(b) ? [] : [[pp, pp], [Lo - pp, pp], [Lo - pp, Wo - pp], [pp, Wo - pp]].map(([x, y]) => cercle(x!, y!, 5.25, 32));
  fond.push(extruder("Plancher (patins)", contourPlan(k), [...trousDessous, ...patins], 0, 1));
  fond.push(extruder("Plancher", contourPlan(k), trousDessous, 1, tf));
  // parois planes, percées
  const parois = paroisDe(k);
  const encoches = (f: FaceBoitier) => ouverturesDecoupees(p, f, k).filter(estEncoche).sort((a, c) => c.x_mm - a.x_mm);
  for (const x of parois) {
    // contour de la paroi, entaillé par le haut là où passe un câble (de droite à gauche le long du bord haut)
    const contour: P2[] = [[R - 0.05, 0], [x.S - R + 0.05, 0], [x.S - R + 0.05, Hfond]];
    for (const o of encoches(x.f)) contour.push(...encoche(o.x_mm, Hfond, o.largeur_mm, o.hauteur_mm).reverse());
    contour.push([R - 0.05, Hfond]);
    // clips : fenêtre où s'accroche le crochet du couvercle (on l'ouvre en poussant le crochet avec un petit tournevis)
    const fenetres = k.clips.filter((c) => c.f === x.f).map((c) => rectangle(c.u - CLIP.l / 2, zClip(k) - CLIP.h / 2, c.u + CLIP.l / 2, zClip(k) + CLIP.h / 2));
    fond.push(extruder(x.nom, contour, [...trousFace(p, k, x.f, (u, v) => [u, v]), ...fenetres], 0, t, x.r));
  }
  // coins arrondis
  if (k.plan === "pans") {
    // pan coupé : bande entre le contour extérieur et le contour intérieur, dans chaque angle
    const e = R + t * (Math.SQRT2 - 1);
    const local: P2[] = [[R + 0.05, 0], [e + 0.05, t], [t, e + 0.05], [0, R + 0.05]];
    const vers: ((q: P2) => P2)[] = [([x, y]) => [x, y], ([x, y]) => [Lo - x, y], ([x, y]) => [Lo - x, Wo - y], ([x, y]) => [x, Wo - y]];
    for (const f of vers) fond.push(extruder("Pan coupé", local.map(f), [], 0, Hfond));
  } else {
    const coins: [number, number, number][] = [[R, R, 180], [Lo - R, R, 270], [Lo - R, Wo - R, 0], [R, Wo - R, 90]];
    for (const [cx, cy, a] of coins) fond.push(extruder("Coin", secteurAnneau(cx, cy, R, R - t, a, a + 90), [], 0, Hfond));
  }
  // colonnes d'angle, percées pour l'insert laiton
  for (const [x, y] of k.postes) fond.push(tube("Colonne (insert laiton)", x, y, k.dp / 2, k.insert.trou_mm / 2, tf - 0.01, Hfond));
  // appuis de la carte (coins) et butées
  const [bx0, by0] = [k.bx0, k.by0];
  const [bx1, by1] = [k.bx0 + k.L, k.by0 + k.W];
  const a = 4;
  // carte percée : colonnes à inserts sous ses trous, elle se visse et ne bouge plus ; sinon appuis, butées et presseurs
  for (const [x, y] of k.trous) fond.push(tube("Colonne de la carte (insert laiton)", x, y, k.dp / 2, k.insert.trou_mm / 2, tf - 0.01, k.bz));
  if (!k.trous.length) for (const [x, y, sx, sy] of [[bx0, by0, 1, 1], [bx1, by0, -1, 1], [bx1, by1, -1, -1], [bx0, by1, 1, -1]] as [number, number, number, number][]) {
    fond.push(pave("Appui de la carte", x, y, tf - 0.01, x + sx * a, y + sy * a, k.bz));
    const haut = k.bz + k.e + 1.5;
    if (k.axe === "x") fond.push(pave("Butée de la carte", x - sx * k.jeu, y + sy * 1, tf - 0.01, x - sx * (k.jeu + 2), y + sy * 9, haut));
    else fond.push(pave("Butée de la carte", x + sx * 1, y - sy * k.jeu, tf - 0.01, x + sx * 9, y - sy * (k.jeu + 2), haut));
  }
  // logements de piles : cloison et maintien sous le couvercle
  for (const c of k.cloisons) {
    const xi = xInterieur(k, c.y);
    fond.push(pave("Cloison des logements", xi - 0.01, c.y - CLOISON, tf - 0.01, Lo - xi + 0.01, c.y, Math.min(Hfond - REBORD_H - 0.5, tf + Math.max(3, c.h))));
  }
  for (const { pile, x0, x1, y0, y1 } of k.piles) {
    // butées de chaque côté, et appui sous le couvercle qui l'empêche de bouger
    const hb = tf + Math.min(8, Math.max(3, pile.h * 0.5));
    const ym = Math.min(y1 - 1, y0 + Math.min(12, pile.p * 0.6));
    fond.push(pave(`Butée (${pile.nom})`, x0 - 1.7, y0 - 0.01, tf - 0.01, x0 - 0.5, ym, hb), pave(`Butée (${pile.nom})`, x1 + 0.5, y0 - 0.01, tf - 0.01, x1 + 1.7, ym, hb));
    const yc = (y0 + y1) / 2;
    const demi = Math.min(8, pile.l / 2 - 2);
    // appui au plus près du milieu, à côté des ouvertures du couvercle et de ce qui y est monté
    const libre = (xc: number) =>
      (p.boitier?.ouvertures ?? []).every((o) => {
        if (o.face !== "dessus") return true;
        const [l, h] = encombrement(o);
        return Math.abs(o.x_mm - xc) >= l / 2 + demi + 1.5 || Math.abs(o.y_mm - yc) >= h / 2 + 2.5;
      });
    const milieu = (x0 + x1) / 2;
    const xc = Array.from({ length: Math.floor(pile.l / 2) + 1 }, (_, i) => [milieu + i, milieu - i]).flat().find((x) => x - demi >= x0 && x + demi <= x1 && libre(x));
    if (xc === undefined) continue; // rien de libre au-dessus : adhésif double face (voir le matériel)
    const pied = rectangle(xc - demi, yc - 1, xc + demi, yc + 1);
    couvercle.push(extruder(`Maintien (${pile.nom})`, pied, [], tf + pile.h + 0.5, zSousDome(k, pied)));
  }
  // couvercle : plaque percée (ouvertures du dessus, vis)
  const trousDessus = [...trousFace(p, k, "dessus", (u, v) => [u, v]), ...k.postes.map(([x, y]) => cercle(x, y, k.insert.passage_mm / 2, 24))];
  // zone tactile : pas de trou, un cercle gravé de 0,5 mm montre où poser le doigt ; cadre pour coller le module dessous
  const tactiles = ouverturesDecoupees(p, "dessus", k).filter((o) => o.forme === "tactile");
  const plaque = (contour: P2[], z0: number, z1: number) => {
    if (!tactiles.length) return couvercle.push(extruder("Couvercle", contour, trousDessus, z0, z1));
    couvercle.push(extruder("Couvercle", contour, trousDessus, z0, z1 - GRAVURE));
    couvercle.push(extruder("Couvercle (dessus gravé)", contour, [...trousDessus, ...tactiles.map((o) => cercle(o.x_mm, o.y_mm, o.largeur_mm / 2, 48))], z1 - GRAVURE - 0.01, z1));
    for (const o of tactiles) couvercle.push(tube(`Zone tactile (${o.ref ?? o.nom})`, o.x_mm, o.y_mm, o.largeur_mm / 2 - 0.8, 0, z1 - GRAVURE - 0.01, z1, 48));
  };
  for (const o of tactiles) {
    const e = o.largeur_mm / 2 + 0.5;
    const cadre = extruder(`Cadre du module (${o.ref ?? o.nom})`, rectangle(o.x_mm - e - 1.2, o.y_mm - e - 1.2, o.x_mm + e + 1.2, o.y_mm + e + 1.2), [rectangle(o.x_mm - e, o.y_mm - e, o.x_mm + e, o.y_mm + e)], k.zDessous - 2, k.zDessous + 0.01);
    couvercle.push(cadre);
  }
  if (k.dome) {
    // dessus bombé : coque lisse (Florian, 22.12.2026), dehors le profil du dôme, dedans une paroi d'épaisseur t
    const { rd, h, retrait } = k.dome;
    const n = Math.max(6, Math.ceil(h / 0.8));
    const bordRebord = t + 0.3 + REBORD_E + 0.2;
    const hauteurs = Array.from({ length: n + 1 }, (_, i) => (h * i) / n);
    const dehors = hauteurs.map((z) => ({ d: retraitDome(rd, z), z: Hfond + z }));
    const dedans = hauteurs.map((z) => ({ d: Math.max(retraitDome(rd, Math.min(h, z + tc)) + t, bordRebord), z: Hfond + Math.min(z, h - 0.5) }));
    couvercle.push(coque("Dessus bombé", dehors, dedans, (d) => contourPlan(k, d)));
    plaque(contourPlan(k, retrait + 0.01), k.zDessous, k.zHaut);
    // bossages des vis : de la colonne jusqu'au plateau
    for (const [x, y] of k.postes) {
      const contour = cercle(x, y, k.dp / 2, 32).map(([a, b]): P2 => {
        // l'empreinte est rognée là où elle dépasserait de la pente du dôme
        for (let f = 1; f > 0.5; f -= 0.04) {
          const q: P2 = [x + (a - x) * f, y + (b - y) * f];
          if (dansContour(k.plan, R, Math.min(q[0], Lo - q[0]), Math.min(q[1], Wo - q[1]), retrait + 0.2)) return q;
        }
        return [x + (a - x) * 0.5, y + (b - y) * 0.5];
      });
      couvercle.push(extruder("Bossage de vis", contour, [cercle(x, y, k.insert.passage_mm / 2, 24)], Hfond, k.zDessous + 0.01));
    }
  } else plaque(contourPlan(k), Hfond, Hfond + tc);
  // rebord de centrage, entre les colonnes
  const j = 0.3;
  const zr = Hfond - REBORD_H;
  const xa = k.plan === "pans" || k.dome ? Math.max(R + 1, t + 1) : t + k.dp + 1;
  const ya = xa;
  // une paroi en (u, profondeur w depuis l'extérieur) → x, y du boîtier
  const versXY = (f: FaceBoitier, u: number, w: number): P2 =>
    f === "avant" ? [u, w] : f === "arriere" ? [Lo - u, Wo - w] : f === "gauche" ? [w, Wo - u] : [Lo - w, u];
  const bloc = (nom: string, f: FaceBoitier, u0: number, u1: number, w0: number, w1: number, z0: number, z1: number) => {
    const [ax, ay] = versXY(f, u0, w0);
    const [bx, by] = versXY(f, u1, w1);
    return pave(nom, Math.min(ax, bx), Math.min(ay, by), z0, Math.max(ax, bx), Math.max(ay, by), z1);
  };
  // rebord de centrage, coupé au droit des encoches
  for (const f of PAROIS) {
    const S = f === "avant" || f === "arriere" ? Lo : Wo;
    const a0 = f === "avant" || f === "arriere" ? xa : ya;
    let debut = a0;
    // le rebord s'interrompt au droit des encoches et des clips (la languette du clip doit pouvoir plier)
    const coupures = [
      ...encoches(f).map((o) => ({ u: o.x_mm, l: o.largeur_mm + 5 })),
      ...k.clips.filter((c) => c.f === f).map((c) => ({ u: c.u, l: CLIP.l + 2 })),
    ].sort((a, c) => a.u - c.u);
    for (const o of coupures) {
      const c0 = o.u - o.l / 2;
      if (c0 - debut > 2) couvercle.push(bloc("Rebord", f, debut, c0, t + j, t + j + REBORD_E, zr, Hfond + 0.01));
      debut = Math.max(debut, o.u + o.l / 2);
    }
    // clips : languette qui descend le long de la paroi, crochet en biseau (en marches) qui entre dans la fenêtre
    const zc = zClip(k);
    for (const c of k.clips.filter((x) => x.f === f)) {
      const [u0, u1] = [c.u - CLIP.l / 2 + 0.4, c.u + CLIP.l / 2 - 0.4];
      couvercle.push(bloc("Languette du clip", f, u0, u1, t + j, t + j + CLIP.languette, zc - CLIP.h / 2 - 0.6, Hfond + 0.01));
      const marches = 3;
      for (let i = 0; i < marches; i++) {
        const avance = (CLIP.crochet * (i + 1)) / marches;
        couvercle.push(bloc("Crochet du clip", f, u0, u1, t - avance, t + j + 0.01, zc - CLIP.h / 2 + 0.2 + i * 0.25, zc + CLIP.h / 2 - 0.3));
      }
    }
    if (S - a0 - debut > 2) couvercle.push(bloc("Rebord", f, debut, S - a0, t + j, t + j + REBORD_E, zr, Hfond + 0.01));
    // encoche : languette du couvercle qui descend serrer le câble, puis passage en S sous le couvercle
    for (const o of encoches(f)) {
      const cable = o.cable_mm ?? CABLE_DEFAUT;
      const fondEncoche = Hfond - o.hauteur_mm;
      couvercle.push(bloc(`Languette serre-câble (${o.ref ?? o.nom})`, f, o.x_mm - o.largeur_mm / 2 + 0.2, o.x_mm + o.largeur_mm / 2 - 0.2, 0, t + j + REBORD_E, fondEncoche + cable - SERRAGE, Hfond + 0.01));
      for (const [x, y] of chicane(p, k, o)) couvercle.push(tube(`Passage en S (${o.ref ?? o.nom})`, x, y, 2.5, 0, fondEncoche - 1, k.zDessous + 0.01, 20));
    }
  }
  // presseurs : tiennent la carte quand le couvercle est vissé
  for (const [x, y] of presseurs(p, k)) couvercle.push(tube("Presseur de la carte", x, y, 2.5, 0, k.bz + k.e + 0.3, zSousDome(k, cercle(x, y, 2.5, 12)), 20));
  // fixations des écrans sous le couvercle (vis autotaraudeuses)
  for (const o of b.ouvertures ?? []) {
    if (o.face !== "dessus" || !o.fixations || o.fixations.traversantes) continue;
    const { entraxe_x_mm: ex, entraxe_y_mm: ey, trou_mm } = o.fixations;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]])
      couvercle.push(tube(`Fixation de ${o.ref ?? "l'écran"}`, o.x_mm + (sx! * ex) / 2, o.y_mm + (sy! * ey) / 2, 2.6, trou_mm / 2, k.zDessous - 5, k.zDessous + 0.01, 20));
  }
  return { cotes: k, fond, couvercle, socle: socle(k), ajouts: volumesAjouts(p, k) };
}

/** Pupitre : socle en biais sous le boîtier (avant bas, arrière haut), vu assemblé sous le plancher. */
function socle(k: Cotes): Maillage[] {
  if (!k.socle) return [];
  const { angle, h0 } = k.socle;
  const h1 = h0 + k.Wo * Math.tan((angle * Math.PI) / 180);
  // profil dans le plan (y, z), extrudé le long de x ; évidé pour économiser la matière
  const r: Repere = { origine: [0, 0, 0], u: [0, 1, 0], v: [0, 0, 1], w: [1, 0, 0] };
  const profil: P2[] = [[0, -h0], [k.Wo, -h1], [k.Wo, 0], [0, 0]];
  const res = [extruder("Socle incliné (côté)", profil, [], 0, 8, r), extruder("Socle incliné (côté)", profil, [], k.Lo - 8, k.Lo, r)];
  res.push(extruder("Socle incliné (traverse)", [[0, -h0], [8, -h0 - 8 * Math.tan((angle * Math.PI) / 180)], [8, 0], [0, 0]], [], 7.99, k.Lo - 7.99, r));
  res.push(extruder("Socle incliné (traverse)", [[k.Wo - 8, -h1 + 8 * Math.tan((angle * Math.PI) / 180)], [k.Wo, -h1], [k.Wo, 0], [k.Wo - 8, 0]], [], 7.99, k.Lo - 7.99, r));
  return res;
}

/** Bord intérieur gauche (x) du boîtier à la hauteur y du plan. */
function xInterieur(k: Cotes, y: number): number {
  const yy = Math.min(y, k.Wo - y);
  for (let x = k.t; x < k.Lo / 2; x += 0.25) if (dansContour(k.plan, k.R, x, yy, k.t)) return x;
  return k.t;
}

/** Le câble est pincé de 0,4 mm par la languette (à confirmer selon le câble). */
const SERRAGE = 0.4;

/** Deux plots sous le couvercle, derrière l'encoche, qui obligent le câble à passer en S (rien si une pièce gêne). */
export function chicane(p: Projet, k: Cotes, o: Ouverture): P2[] {
  if (!estEncoche(o)) return [];
  const cable = o.cable_mm ?? CABLE_DEFAUT;
  const d = cable / 2 + 1.2;
  const pts: [number, number][] = [[k.t + 5, d], [k.t + 11, -d]];
  const res: P2[] = pts.map(([w, du]) => {
    const u = o.x_mm + du;
    return o.face === "avant" ? [u, w] : o.face === "arriere" ? [k.Lo - u, k.Wo - w] : o.face === "gauche" ? [w, k.Wo - u] : [k.Lo - w, u];
  });
  const bas = k.Hfond - o.hauteur_mm - 1;
  const libre = res.every(([x, y]) => {
    if (k.postes.some(([px, py]) => Math.hypot(px - x, py - y) < k.dp / 2 + 3)) return false;
    if (presseurs(p, k).some(([px, py]) => Math.hypot(px - x, py - y) < 6)) return false;
    const sous = hauteurSousOuverture(p, k, { nom: "", face: "dessus", forme: "rond", largeur_mm: 5, hauteur_mm: 5, x_mm: x, y_mm: y });
    return k.tf + sous + 1 < bas && x > k.t + 3 && x < k.Lo - k.t - 3 && y > k.t + 3 && y < k.Wo - k.t - 3;
  });
  return libre ? res : [];
}

/** Galet : hauteur jusqu'où monte une pièce du couvercle sans traverser le dôme ; pts = son empreinte. */
function zSousDome(k: Cotes, pts: P2[]): number {
  if (!k.dome) return k.zDessous + 0.01;
  const { rd, h } = k.dome;
  for (let z = h - k.tc; z > 0; z -= 0.2) {
    const d = retraitDome(rd, z) + 0.6;
    if (pts.every(([x, y]) => dansContour(k.plan, k.R, Math.min(x, k.Lo - x), Math.min(y, k.Wo - y), d))) return k.Hfond + z + (z > h - k.tc - 0.1 ? 0.01 : 0);
  }
  return k.Hfond;
}

/** Presseurs aux coins de la carte, là où aucune pièce ne gêne. */
export function presseurs(p: Projet, k = cotes(p)): P2[] {
  if (k.trous.length) return []; // carte vissée
  const places = piecesCarte(p);
  const res: P2[] = [];
  for (const [xc, yc] of [[3, 3], [k.L - 3, 3], [k.L - 3, k.W - 3], [3, k.W - 3]] as P2[]) {
    const gene = places.some((q) => xc > q.boite.x0 - 3 && xc < q.boite.x1 + 3 && yc > q.boite.y0 - 3 && yc < q.boite.y1 + 3);
    const [x, y] = versBoite(k, xc, yc);
    const facade = (p.boitier?.ouvertures ?? []).some((o) => o.face === "dessus" && Math.abs(o.x_mm - x) < encombrement(o)[0] / 2 + 3.5 && Math.abs(o.y_mm - y) < encombrement(o)[1] / 2 + 3.5);
    // presse-étoupe ou prise montée dans une paroi, avec ce qui dépasse dedans
    const soudees = new Set(places.map((q) => q.c.ref));
    const paroi = (p.boitier?.ouvertures ?? []).some((o) => {
      if (!PAROIS.includes(o.face) || (!o.sortie && !o.profondeur_mm) || (o.ref && soudees.has(o.ref))) return false;
      const fond = k.t + profondeurInterieure(o) + 3;
      const [u, w] = o.face === "avant" ? [x, y] : o.face === "arriere" ? [k.Lo - x, k.Wo - y] : o.face === "gauche" ? [k.Wo - y, x] : [y, k.Lo - x];
      return w < fond && Math.abs(o.x_mm - u) < encombrement(o)[0] * 0.8 + 3;
    });
    if (!gene && !facade && !paroi) res.push([x, y]);
  }
  return res;
}

/** Pièces du fichier 3MF, posées sur le plateau : fond debout, couvercle retourné à côté. L'aperçu montre les mêmes. */
export function plateauImpression(p: Projet): { nom: string; volumes: Maillage[] }[] {
  const g = geometrie(p);
  const k = g.cotes;
  const couvercle = g.couvercle.map((m) => deplacer(retourner(m, k.zHaut, k.Wo), k.Lo + 10, 0, 0));
  const socle = g.socle.map((m) => deplacer(retourner(m, 0, k.Wo), 0, k.Wo + 10, 0));
  const ajouts = ajoutsAImprimer(p, k, 2 * k.Lo + 20);
  return [
    { nom: "Fond du boîtier", volumes: g.fond },
    { nom: "Couvercle du boîtier (imprimé à l'envers)", volumes: couvercle },
    ...(socle.length ? [{ nom: "Socle incliné du pupitre (imprimé face plate en bas)", volumes: socle }] : []),
    ...(ajouts.length ? [{ nom: "Volumes ajoutés (visières, pied…), face à coller sur le plateau", volumes: ajouts }] : []),
  ];
}

/** Place prise sur le plateau de l'imprimante (mm). */
export function taillePlateau(p: Projet): P2 {
  const pts = plateauImpression(p).flatMap((q) => q.volumes.flatMap((m) => m.sommets));
  const large = (i: 0 | 1) => pts.reduce((a, q) => Math.max(a, q[i]), -Infinity) - pts.reduce((a, q) => Math.min(a, q[i]), Infinity);
  return [Math.ceil(large(0)), Math.ceil(large(1))];
}

/** Fichier 3MF prêt à trancher. */
export function fichierBoitier(p: Projet): Uint8Array {
  return fichier3mf(plateauImpression(p), `${p.meta.titre} : boîtier Fablab-Riviera`);
}

/**
 * Fichiers modifiables (Florian, 13.12.2026) : STEP pour Fusion 360, FreeCAD ou Onshape, STL pour Tinkercad ;
 * fond et couvercle à leur place (couvercle fermé, pas retourné), un volume par élément (paroi, colonne…).
 */
export function fichiersModifiables(p: Projet, date = new Date()): Uint8Array {
  const g = geometrie(p);
  const nom = nomFichierBoitier(p);
  const enc = new TextEncoder();
  const lisez = [
    `${nom} : boîtier en format modifiable (Fablab-Riviera EAO, licence CC BY-SA 4.0).`,
    "",
    "- Fusion 360, FreeCAD, Onshape : ouvre les fichiers .step (fond et couvercle).",
    "  Chaque paroi, colonne, appui... est un corps séparé : sélectionne-les tous puis « Combiner » (Fusion 360)",
    "  ou « Union » (FreeCAD) pour n'avoir qu'un seul corps par pièce.",
    "- Tinkercad : importe les fichiers .stl (fond, puis couvercle) ; ajoute ou retire des formes, puis exporte.",
    "- Fond et couvercle sont à leur place, couvercle fermé : retourne le couvercle avant de l'imprimer.",
    g.cotes.fermeture === "clips"
      ? "- Cotes en mm. Ouvertures et jeu des clips à confirmer avec tes pièces et un essai d'impression (voir l'étape 8 de la page)."
      : "- Cotes en mm. Ouvertures et inserts à confirmer avec tes pièces (voir l'étape 8 de la page).",
    "",
  ].join("\r\n");
  return zip([
    { nom: `${nom}-fond.step`, donnees: enc.encode(fichierStep(g.fond, `${nom}-fond`, date)) },
    { nom: `${nom}-couvercle.step`, donnees: enc.encode(fichierStep(g.couvercle, `${nom}-couvercle`, date)) },
    { nom: `${nom}-fond.stl`, donnees: fichierStl(g.fond, `${nom} fond`) },
    { nom: `${nom}-couvercle.stl`, donnees: fichierStl(g.couvercle, `${nom} couvercle`) },
    ...(g.ajouts.length
      ? [
          { nom: `${nom}-ajouts.step`, donnees: enc.encode(fichierStep(g.ajouts, `${nom}-ajouts`, date)) },
          { nom: `${nom}-ajouts.stl`, donnees: fichierStl(g.ajouts, `${nom} ajouts`) },
        ]
      : []),
    ...(g.socle.length
      ? [
          { nom: `${nom}-socle.step`, donnees: enc.encode(fichierStep(g.socle, `${nom}-socle`, date)) },
          { nom: `${nom}-socle.stl`, donnees: fichierStl(g.socle, `${nom} socle`) },
        ]
      : []),
    { nom: "LISEZMOI.txt", donnees: enc.encode(lisez) },
  ]);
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
  const res =
    k.fermeture === "clips"
      ? [
          `Couvercle fermé par ${k.clips.length} clips imprimés, sans vis ni insert${k.fermetureAuto ? " (boîtier trop petit pour les colonnes des vis)" : ""}. Pour l'ouvrir : pousse chaque crochet par sa fenêtre avec un petit tournevis (jeux à confirmer par un essai d'impression)`,
        ]
      : [
          `4 inserts laiton à chaud ${v} (trou de ${k.insert.trou_mm} mm, profondeur ${k.insert.profondeur_mm} mm, à confirmer selon les inserts du Fablab)`,
          `4 vis ${v} × ${Math.max(6, Math.round(k.zHaut - k.Hfond + k.insert.profondeur_mm))} à tête cylindrique pour le couvercle`,
        ];
  if (k.trous.length) res.push(`Carte vissée par ses 4 trous de fixation : 4 inserts laiton ${v} dans les colonnes du fond et 4 vis ${v} × ${Math.round(k.e + k.insert.profondeur_mm - 1)}, rondelles isolantes si une piste passe près du trou (à confirmer)`);
  if (k.socle) res.push(`Socle incliné à ${k.socle.angle}° imprimé à part, collé sous le fond (colle ou adhésif double face, à confirmer)`);
  if (b.pieds !== "aucun" && !estDebout(b)) res.push("4 patins caoutchouc adhésifs Ø 10 mm (logements de 1 mm sous le fond)");
  if (b.pieds !== "aucun" && estDebout(b)) res.push("Boîtier debout : 4 patins caoutchouc adhésifs Ø 10 mm collés sous la base (face avant), à confirmer");
  const comment = { colle: "à coller à la colle cyanoacrylate ou au stylo 3D (à confirmer)", visse: "à visser", libre: "mobile ou emboîté, sans colle" } as const;
  for (const [m, texte] of Object.entries(comment)) {
    const a = (b.ajouts ?? []).filter((x) => (x.montage ?? "colle") === m);
    if (a.length) res.push(`${a.length > 1 ? `${a.length} pièces imprimées` : "Pièce imprimée"} à part, ${texte} : ${a.map((x) => x.nom).join(", ")}`);
  }
  /** Entraxe nul dans un sens : deux trous seulement. */
  const nbVis = (o: Ouverture) => (o.fixations!.entraxe_x_mm < o.fixations!.trou_mm || o.fixations!.entraxe_y_mm < o.fixations!.trou_mm ? 2 : 4);
  const ecrans = (b.ouvertures ?? []).filter((o) => o.fixations && !o.fixations.traversantes);
  for (const o of (b.ouvertures ?? []).filter((x) => x.fixations?.traversantes)) res.push(`${nbVis(o)} vis pour fixer ${o.ref ?? o.nom} à travers la paroi (vis de ventilateur ou M3, longueur à confirmer)`);
  if (ecrans.length) res.push(`${ecrans.length * 4} vis autotaraudeuses M2 × 5 pour ${ecrans.length > 1 ? "les écrans" : "l'écran"} (entraxe à mesurer sur le module, à confirmer)`);
  for (const x of piecesParFils(p)) if (x.lieu === "dedans" && estRuban(x.c)) res.push(`${x.c.ref} (${x.c.designation}) collé en anneau contre l'intérieur des parois, juste sous le couvercle`);
  for (const { pile } of k.piles) res.push(`Logement pour ${pile.nom}${/^M\d/.test(pile.ref) ? "" : ` (${pile.ref})`} à côté de la carte, tenu par le couvercle ou par de l'adhésif double face${pile.module ? " (dimensions à confirmer sur la pièce)" : ""}`);
  for (const o of b.ouvertures ?? []) {
    if (!o.sortie) continue;
    const g = gabaritSortie(o.sortie, o.cable_mm ?? CABLE_DEFAUT);
    const qui = o.ref ? `câble de ${o.ref}` : "câble";
    if (estPrise(o.sortie)) {
      res.push(`${o.ref ? `${o.ref} : ` : ""}${g.piece}, à confirmer selon l'embase achetée`);
      continue;
    }
    if (o.sortie === "encoche") res.push(`Sortie du ${qui} : ${g.piece}${chicane(p, k, o).length ? ", puis passage en S entre deux plots" : ""} (câble Ø ${n1(o.cable_mm ?? CABLE_DEFAUT)} mm, à confirmer)`);
    else res.push(`Sortie du ${qui} : ${g.piece}, à confirmer selon la pièce achetée`);
  }
  // même matériel pour plusieurs LED : une seule ligne
  const hauts = new Map<string, string[]>();
  for (const x of surelevations(p, k)) {
    const quoi = /\(sonde\)/.test(x.texte) ? "gaine pour ses pattes longues, colle chaude ou silicone pour la tête" : x.mm > 20 ? "fils pour la monter sur le couvercle" : `entretoise de ${x.mm} mm ou barrette femelle en rallonge`;
    hauts.set(quoi, [...(hauts.get(quoi) ?? []), x.ref]);
  }
  for (const [quoi, refs] of hauts) res.push(`${refs.join(", ")} : ${quoi}`);
  const leds = (b.ouvertures ?? []).filter((o) => o.face === "dessus" && o.ref && o.forme === "rond" && Object.values(TROU_SUPPORT_LED).includes(o.largeur_mm as 4.2 | 6.2));
  for (const d of ["5", "3"] as const) {
    const n = leds.filter((o) => o.largeur_mm === TROU_SUPPORT_LED[d]).length;
    if (n) res.push(`${n} support${n > 1 ? "s" : ""} de LED ${d} mm en caoutchouc ou en plastique (en stock : tiroir T1, à droite des LED en vrac) ; trou Ø ${n1(TROU_SUPPORT_LED[d])} mm, à ajuster au pied à coulisse sur le support`);
  }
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
  const clips = p.boitier ? cotes(p).fermeture === "clips" : false;
  const res = clips
    ? [
        MESURES_OK,
        ESQUISSE_OK,
        APERCU_OK,
        "Premier essai : un clip et sa fenêtre imprimés seuls pour vérifier le jeu (à confirmer)",
        "Carte posée sur ses appuis, couvercle clipsé : la carte ne bouge pas, et le couvercle s'ouvre au tournevis",
      ]
    : [
        MESURES_OK,
        ESQUISSE_OK,
        APERCU_OK,
        "Premier essai : coin du fond imprimé seul pour vérifier inserts et jeux (à confirmer)",
        "Inserts laiton posés au fer à souder, droits et affleurants",
        "Carte posée sur ses appuis, couvercle vissé : la carte ne bouge pas et tout se démonte",
      ];
  if (netsSecteur(p).size) res.push("Boîtier 230 V fermé, aucune partie sous tension accessible, contrôlé par un·e membre expérimenté·e");
  return res;
}

export const cocherBoitier = (p: Projet, libelle: string, ok: boolean) => cocher(p, libelle, ok, "boitier");
