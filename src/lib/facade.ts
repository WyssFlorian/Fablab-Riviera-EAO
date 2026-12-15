// Fiches « de façade » (Florian, 13.12.2026) : pour les pièces qui sortent du boîtier (potentiomètre, écran,
// afficheur, bouton, interrupteur, jack, LED), les cotes utiles au boîtier : découpe du panneau, axe, filetage et
// écrou, épaisseur de panneau admise, hauteur au-dessus de la carte, profondeur derrière la façade, fixations.
// Chaque famille a un gabarit et des valeurs courantes « à confirmer » pour les modèles standard ; le membre
// (ou Claude d'après la fiche technique) les remplace par les cotes de sa pièce. L'étape 8 découpe d'après elles.
// Format repris par le projet Inventaire (champ « facade » d'une fiche) : voir le fichier de transfert.
import type { Composant } from "./projet.ts";

export type FamilleFacade = "potentiometre" | "ecran" | "afficheur" | "bouton" | "interrupteur" | "bascule" | "jack" | "led";

export interface CotesFacade {
  /** Trou rond du panneau (mm). */
  decoupe_diametre_mm?: number;
  /** Découpe rectangulaire ou fenêtre d'un écran (mm). */
  decoupe_largeur_mm?: number;
  decoupe_hauteur_mm?: number;
  /** Axe (potentiomètre), levier (interrupteur) ou poussoir (bouton) : diamètre et longueur devant la façade. */
  axe_diametre_mm?: number;
  axe_longueur_mm?: number;
  /** Filetage du canon (« M7 × 0,75 ») et écrou (mm sur plats). */
  filetage?: string;
  ecrou_mm?: number;
  /** Épaisseur de panneau que le canon ou les clips acceptent (mm). */
  panneau_max_mm?: number;
  /** Pièce soudée sur la carte : du dessus de la carte au sommet de la pièce (mm). */
  hauteur_carte_mm?: number;
  /** Encombrement derrière la façade (corps, pattes, connecteur) (mm). */
  profondeur_mm?: number;
  /** Module (écran) : taille de la plaquette et trous de fixation. */
  module_largeur_mm?: number;
  module_hauteur_mm?: number;
  fixation_entraxe_x_mm?: number;
  fixation_entraxe_y_mm?: number;
  fixation_trou_mm?: number;
}

export type CleFacade = keyof CotesFacade;
export const CLES_FACADE: CleFacade[] = [
  "decoupe_diametre_mm", "decoupe_largeur_mm", "decoupe_hauteur_mm", "axe_diametre_mm", "axe_longueur_mm", "filetage", "ecrou_mm",
  "panneau_max_mm", "hauteur_carte_mm", "profondeur_mm", "module_largeur_mm", "module_hauteur_mm", "fixation_entraxe_x_mm", "fixation_entraxe_y_mm", "fixation_trou_mm",
];

export const LIBELLES_FACADE: Record<CleFacade, string> = {
  decoupe_diametre_mm: "Trou du panneau Ø (mm)",
  decoupe_largeur_mm: "Découpe, largeur (mm)",
  decoupe_hauteur_mm: "Découpe, hauteur (mm)",
  axe_diametre_mm: "Axe ou poussoir Ø (mm)",
  axe_longueur_mm: "Axe ou levier, longueur devant (mm)",
  filetage: "Filetage du canon",
  ecrou_mm: "Écrou, sur plats (mm)",
  panneau_max_mm: "Panneau, épaisseur max (mm)",
  hauteur_carte_mm: "Hauteur au-dessus de la carte (mm)",
  profondeur_mm: "Profondeur derrière la façade (mm)",
  module_largeur_mm: "Module, largeur (mm)",
  module_hauteur_mm: "Module, hauteur (mm)",
  fixation_entraxe_x_mm: "Fixations, entraxe x (mm)",
  fixation_entraxe_y_mm: "Fixations, entraxe y (mm)",
  fixation_trou_mm: "Fixations, trou Ø (mm)",
};

export const NOMS_FAMILLES: Record<FamilleFacade, string> = {
  potentiometre: "potentiomètre à axe",
  ecran: "écran (module)",
  afficheur: "afficheur (module)",
  bouton: "bouton-poussoir",
  interrupteur: "interrupteur à levier",
  bascule: "interrupteur à bascule",
  jack: "prise jack ou embase",
  led: "LED dans son support",
};

/** Cotes utiles à chaque famille, dans l'ordre du dessin. */
export const COTES_FAMILLE: Record<FamilleFacade, CleFacade[]> = {
  potentiometre: ["decoupe_diametre_mm", "axe_diametre_mm", "axe_longueur_mm", "filetage", "ecrou_mm", "panneau_max_mm", "profondeur_mm", "hauteur_carte_mm"],
  ecran: ["decoupe_largeur_mm", "decoupe_hauteur_mm", "module_largeur_mm", "module_hauteur_mm", "fixation_entraxe_x_mm", "fixation_entraxe_y_mm", "fixation_trou_mm", "profondeur_mm"],
  afficheur: ["decoupe_largeur_mm", "decoupe_hauteur_mm", "module_largeur_mm", "module_hauteur_mm", "fixation_entraxe_x_mm", "fixation_entraxe_y_mm", "fixation_trou_mm", "profondeur_mm"],
  bouton: ["decoupe_diametre_mm", "axe_diametre_mm", "axe_longueur_mm", "filetage", "panneau_max_mm", "profondeur_mm", "hauteur_carte_mm"],
  interrupteur: ["decoupe_diametre_mm", "axe_longueur_mm", "filetage", "ecrou_mm", "panneau_max_mm", "profondeur_mm"],
  bascule: ["decoupe_largeur_mm", "decoupe_hauteur_mm", "panneau_max_mm", "profondeur_mm"],
  jack: ["decoupe_diametre_mm", "filetage", "ecrou_mm", "panneau_max_mm", "profondeur_mm", "hauteur_carte_mm"],
  led: ["decoupe_diametre_mm", "hauteur_carte_mm", "profondeur_mm"],
};

/** Cotes sans lesquelles le boîtier ne peut pas être découpé juste. */
export const COTES_ESSENTIELLES: Record<FamilleFacade, CleFacade[]> = {
  potentiometre: ["decoupe_diametre_mm", "profondeur_mm"],
  ecran: ["decoupe_largeur_mm", "decoupe_hauteur_mm", "fixation_entraxe_x_mm", "fixation_entraxe_y_mm"],
  afficheur: ["decoupe_largeur_mm", "decoupe_hauteur_mm", "fixation_entraxe_x_mm", "fixation_entraxe_y_mm"],
  bouton: ["decoupe_diametre_mm", "profondeur_mm"],
  interrupteur: ["decoupe_diametre_mm", "profondeur_mm"],
  bascule: ["decoupe_largeur_mm", "decoupe_hauteur_mm"],
  jack: ["decoupe_diametre_mm", "profondeur_mm"],
  led: ["decoupe_diametre_mm"],
};

interface Standard {
  famille: FamilleFacade;
  motif?: RegExp;
  nom: string;
  cotes: CotesFacade;
}

// Valeurs courantes des modèles les plus répandus : toutes « à confirmer » sur la pièce (pied à coulisse).
const STANDARDS: Standard[] = [
  { famille: "potentiometre", motif: /\b9\s*mm|rv09/i, nom: "potentiomètre 9 mm, axe 6 mm", cotes: { decoupe_diametre_mm: 7.2, axe_diametre_mm: 6, axe_longueur_mm: 15, filetage: "M7 × 0,75", ecrou_mm: 10, panneau_max_mm: 4, profondeur_mm: 12 } },
  { famille: "potentiometre", nom: "potentiomètre 16 mm, axe 6 mm", cotes: { decoupe_diametre_mm: 7.2, axe_diametre_mm: 6, axe_longueur_mm: 15, filetage: "M7 × 0,75", ecrou_mm: 10, panneau_max_mm: 4, profondeur_mm: 18 } },
  { famille: "ecran", motif: /2004|20\s*[x×]\s*4/i, nom: "écran LCD 2004", cotes: { decoupe_largeur_mm: 98, decoupe_hauteur_mm: 40, module_largeur_mm: 98, module_hauteur_mm: 60, fixation_entraxe_x_mm: 93, fixation_entraxe_y_mm: 55, fixation_trou_mm: 3.2, profondeur_mm: 14 } },
  { famille: "ecran", motif: /oled|ssd1306|0[,.]96/i, nom: "écran OLED 0,96 pouce", cotes: { decoupe_largeur_mm: 25, decoupe_hauteur_mm: 14, module_largeur_mm: 27.3, module_hauteur_mm: 27.8, fixation_entraxe_x_mm: 23.5, fixation_entraxe_y_mm: 23.8, fixation_trou_mm: 1.8, profondeur_mm: 6 } },
  { famille: "ecran", nom: "écran LCD 1602", cotes: { decoupe_largeur_mm: 72, decoupe_hauteur_mm: 25, module_largeur_mm: 80, module_hauteur_mm: 36, fixation_entraxe_x_mm: 75, fixation_entraxe_y_mm: 31, fixation_trou_mm: 2.5, profondeur_mm: 14 } },
  { famille: "afficheur", nom: "afficheur 4 chiffres 0,36 pouce (TM1637)", cotes: { decoupe_largeur_mm: 31, decoupe_hauteur_mm: 13, module_largeur_mm: 42, module_hauteur_mm: 24, fixation_entraxe_x_mm: 38, fixation_entraxe_y_mm: 19.5, fixation_trou_mm: 1.8, profondeur_mm: 10 } },
  { famille: "bouton", motif: /6\s*[x×]\s*6|tactile/i, nom: "bouton tactile 6 × 6 mm soudé", cotes: { decoupe_diametre_mm: 6, axe_diametre_mm: 3.5, hauteur_carte_mm: 5, profondeur_mm: 5 } },
  { famille: "bouton", nom: "bouton-poussoir de panneau 12 mm", cotes: { decoupe_diametre_mm: 12, axe_diametre_mm: 9, axe_longueur_mm: 4, filetage: "M12 × 0,75", panneau_max_mm: 5, profondeur_mm: 18 } },
  { famille: "interrupteur", nom: "interrupteur à levier miniature (MTS)", cotes: { decoupe_diametre_mm: 6.2, axe_longueur_mm: 10, filetage: "M6 × 0,75", ecrou_mm: 8, panneau_max_mm: 5, profondeur_mm: 15 } },
  { famille: "bascule", nom: "interrupteur à bascule (KCD1)", cotes: { decoupe_largeur_mm: 19.5, decoupe_hauteur_mm: 13, panneau_max_mm: 2, profondeur_mm: 15 } },
  { famille: "jack", nom: "embase jack DC 5,5 × 2,1 de panneau", cotes: { decoupe_diametre_mm: 8, filetage: "M8 × 0,75", ecrou_mm: 10, panneau_max_mm: 4, profondeur_mm: 15 } },
  { famille: "led", motif: /\b3\s*mm\b/i, nom: "LED 3 mm, support de LED", cotes: { decoupe_diametre_mm: 4.2, profondeur_mm: 6 } },
  { famille: "led", nom: "LED 5 mm, support de LED", cotes: { decoupe_diametre_mm: 6.2, profondeur_mm: 8 } },
];

const texte = (c: Pick<Composant, "designation" | "valeur" | "reference">) => `${c.designation} ${c.valeur ?? ""} ${c.reference ?? ""}`;

/** Pièces dont le nom contient un mot de façade sans en être une : piles et supports de pile, chargeurs, alimentations, capteurs, câbles, accessoires. */
const HORS_FACADE = new RegExp(
  [
    "\\bpiles?\\b", "\\baccus?\\b", "batterie", "18650", "supports? de ", "bo[îi]tiers?", "chargeur", "alimentation", "blocs? secteur", "fiches? (jack|secteur)", "à cl[ée]", "adaptateur",
    "\\bpir\\b", "d[ée]tecteur", "capteur", "variateur", "voltm[èe]tre", "amp[èe]rem[èe]tre", "thermom[èe]tre", "wattm[èe]tre", "testeur",
    "ampoule", "filament", "projecteur", "\\bbarre\\b", "ruban", "\\bkit\\b", "c[âa]ble", "cordon", "cadres?\\b", "capuchon", "boutons? de potentiom",
    "microscope", "iec|\\bc14\\b", "porte-fusible", "p[ée]dale", "[ée]tanche", "connect[ée]", "smart", "encodeur", "joystick", "module interrupteur",
    "interrupteur de protection", "interrupteur de tiroir", "klaxon", "avertisseur", "tactile capacitif", "ttp223", "relais",
  ].join("|"),
  "i",
);

/** Famille de façade d'une pièce (ou rien : pièce qui reste dans le boîtier). */
export function familleFacade(c: Pick<Composant, "designation" | "valeur" | "reference">): FamilleFacade | undefined {
  // Un mot de façade qui qualifie une autre pièce (« boîtier 2×18650 avec interrupteur », « piles bouton ») ne décide pas.
  const t = texte(c).replace(/\b(avec|à|et|sans)\s+(un\s+|une\s+|des\s+)?(interrupteur|bouton|poussoir|led|jack|afficheur|écran)s?\b/gi, " ");
  if (HORS_FACADE.test(t)) return undefined;
  if (/ajustable|trimmer|dip\b|pilote|driver|lm391\d|max72\d\d/i.test(t)) return undefined;
  if (/potentiom/i.test(t)) return "potentiometre";
  if (/lcd|1602|2004|oled|ssd1306|[ée]cran/i.test(t)) return "ecran";
  if (/bargraph|barre de \d* ?led/i.test(t)) return undefined;
  if (/afficheur|7 segments|tm1637/i.test(t)) return "afficheur";
  if (/bascule|rocker|kcd/i.test(t)) return "bascule";
  if (/interrupteur|inverseur/i.test(t)) return "interrupteur";
  if (/bouton|poussoir/i.test(t)) return "bouton";
  if (/jack|embase\s*dc|coaxial/i.test(t)) return "jack";
  if (/\bled\b/i.test(t) && !/ruban|bande|strip|ws28|matrice|module/i.test(t)) return "led";
  return undefined;
}

/** Modèle courant reconnu pour la pièce (valeurs « à confirmer »). */
export function standardFacade(c: Pick<Composant, "designation" | "valeur" | "reference">): { nom: string; cotes: CotesFacade } | undefined {
  const fam = familleFacade(c);
  if (!fam) return undefined;
  const t = texte(c);
  const s = STANDARDS.find((x) => x.famille === fam && (!x.motif || x.motif.test(t)));
  return s ? { nom: s.nom, cotes: { ...s.cotes } } : undefined;
}

/** Lit des cotes de façade (fiche d'inventaire, réponse de Claude, saisie) : nombres en mm et filetage court seulement. */
export function lireFacade(brut: unknown): CotesFacade | undefined {
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) return undefined;
  const o = brut as Record<string, unknown>;
  const res: CotesFacade = {};
  for (const k of CLES_FACADE) {
    const v = o[k];
    if (k === "filetage") {
      if (typeof v === "string" && /^[MmØ]?\s*\d[\d.,]*\s*([x×]\s*[\d.,]+)?(\s*mm)?$/.test(v.trim()) && v.trim().length <= 20) res.filetage = v.trim().replace(/^m/, "M");
      continue;
    }
    const n = typeof v === "string" ? Number(v.replace(",", ".")) : v;
    if (typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 500) (res as Record<string, number>)[k] = Math.round(n * 100) / 100;
  }
  return Object.keys(res).length ? res : undefined;
}

export type SourceCote = "saisie" | "fiche" | "standard";

export interface FacadeResolue {
  famille: FamilleFacade;
  /** Modèle courant reconnu (pour les valeurs « à confirmer »). */
  modele?: string;
  valeurs: CotesFacade;
  source: Partial<Record<CleFacade, SourceCote>>;
  /** Cotes de la famille sans aucune valeur. */
  manquantes: CleFacade[];
  /** Cotes essentielles encore à la valeur courante ou absentes : le boîtier les marque « à vérifier ». */
  aVerifier: CleFacade[];
}

/**
 * Cotes de façade d'une pièce : saisie du membre (ou lecture de Claude) d'abord, puis fiche d'inventaire,
 * puis valeur courante du modèle standard (à confirmer).
 */
export function cotesFacade(c: Composant, fiche?: { facade?: CotesFacade }): FacadeResolue | undefined {
  const famille = familleFacade(c);
  if (!famille) return undefined;
  const std = standardFacade(c);
  const valeurs: CotesFacade = {};
  const source: FacadeResolue["source"] = {};
  for (const k of COTES_FAMILLE[famille]) {
    for (const [s, src] of [[c.facade, "saisie"], [fiche?.facade, "fiche"], [std?.cotes, "standard"]] as [CotesFacade | undefined, SourceCote][]) {
      const v = s?.[k];
      if (v === undefined) continue;
      (valeurs as Record<string, unknown>)[k] = v;
      source[k] = src;
      break;
    }
  }
  const manquantes = COTES_FAMILLE[famille].filter((k) => valeurs[k] === undefined);
  const aVerifier = COTES_ESSENTIELLES[famille].filter((k) => source[k] !== "saisie" && source[k] !== "fiche");
  return { famille, ...(std ? { modele: std.nom } : {}), valeurs, source, manquantes, aVerifier };
}

// ---------- dessin technique ----------

const n1 = (x: number) => String(Math.round(x * 10) / 10).replace(".", ",");
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** Texte d'une cote : valeur connue, « ≈ valeur ? » (courante, à confirmer) ou « ? » (à compléter). */
function etiquette(r: FacadeResolue, k: CleFacade, prefixe = ""): { t: string; classe: string } {
  const v = r.valeurs[k];
  if (v === undefined) return { t: `${prefixe}?`, classe: "a-completer" };
  const txt = typeof v === "number" ? n1(v) : v;
  return r.source[k] === "standard" ? { t: `${prefixe}≈ ${txt}`, classe: "a-confirmer" } : { t: `${prefixe}${txt}`, classe: "connue" };
}

/**
 * Dessin technique de la pièce, vue de face (ce qu'on voit sur la façade) et vue de côté (traversée du panneau),
 * avec ses cotes : noires si mesurées, orange « ≈ » si valeur courante à confirmer, orange « ? » si à compléter.
 * Le dessin n'est pas à l'échelle exacte : il montre où se prend chaque cote.
 */
export function dessinFacade(r: FacadeResolue, titre = ""): string {
  const v = r.valeurs;
  const rect = ["ecran", "afficheur", "bascule"].includes(r.famille);
  const lignes: string[] = [];
  const cote = (x1: number, y1: number, x2: number, y2: number, k: CleFacade, tx: number, ty: number, prefixe = "", ancre = "middle") => {
    const e = etiquette(r, k, prefixe);
    lignes.push(
      `<g class="cote ${e.classe}" data-cote="${k}"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" marker-start="url(#fl-${e.classe === "connue" ? "n" : "o"})" marker-end="url(#fl-${e.classe === "connue" ? "n" : "o"})"/><text x="${tx}" y="${ty}" text-anchor="${ancre}">${esc(e.t)}</text></g>`,
    );
  };
  const note = (x: number, y: number, k: CleFacade, prefixe: string, ancre = "start") => {
    const e = etiquette(r, k, prefixe);
    lignes.push(`<text class="cote ${e.classe}" data-cote="${k}" x="${x}" y="${y}" text-anchor="${ancre}">${esc(e.t)}</text>`);
  };
  // vue de face, centrée en (90, 95) ; un peu plus à droite pour un rectangle (cote de hauteur à gauche)
  const cx = rect ? 112 : 90;
  const cy = 95;
  lignes.push(`<text class="vue" x="${cx}" y="16" text-anchor="middle">Vue de face</text>`);
  if (rect) {
    const ml = 120;
    const mh = Math.max(30, Math.min(70, ml * ((v.module_hauteur_mm ?? v.decoupe_hauteur_mm ?? 30) / (v.module_largeur_mm ?? v.decoupe_largeur_mm ?? 80))));
    const dl = r.famille === "bascule" ? 60 : ml * Math.min(0.92, (v.decoupe_largeur_mm ?? 70) / (v.module_largeur_mm ?? (v.decoupe_largeur_mm ?? 70) * 1.1));
    const dh = r.famille === "bascule" ? 40 : mh * Math.min(0.8, (v.decoupe_hauteur_mm ?? 20) / (v.module_hauteur_mm ?? (v.decoupe_hauteur_mm ?? 20) * 1.4));
    if (r.famille !== "bascule") {
      lignes.push(`<rect class="contour pointille" x="${cx - ml / 2}" y="${cy - mh / 2}" width="${ml}" height="${mh}"/>`);
      cote(cx - ml / 2, cy + mh / 2 + 22, cx + ml / 2, cy + mh / 2 + 22, "module_largeur_mm", cx, cy + mh / 2 + 34);
      if (r.valeurs.fixation_entraxe_x_mm !== undefined || COTES_FAMILLE[r.famille].includes("fixation_entraxe_x_mm")) {
        const fx = ml / 2 - 5;
        const fy = mh / 2 - 5;
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) lignes.push(`<circle class="contour" cx="${cx + sx! * fx}" cy="${cy + sy! * fy}" r="2.5"/>`);
        cote(cx - fx, cy - mh / 2 - 10, cx + fx, cy - mh / 2 - 10, "fixation_entraxe_x_mm", cx, cy - mh / 2 - 14, "entraxe ");
        cote(cx + ml / 2 + 10, cy - fy, cx + ml / 2 + 10, cy + fy, "fixation_entraxe_y_mm", cx + ml / 2 + 13, cy + 4, "", "start");
        note(cx - ml / 2, cy - mh / 2 - 26, "fixation_trou_mm", "trous Ø ");
      }
      cote(cx - ml / 2 - 10, cy - mh / 2, cx - ml / 2 - 10, cy + mh / 2, "module_hauteur_mm", cx - ml / 2 - 13, cy + 4, "", "end");
    }
    lignes.push(`<rect class="contour decoupe" x="${cx - dl / 2}" y="${cy - dh / 2}" width="${dl}" height="${dh}"/>`);
    // largeur de la découpe cotée à l'intérieur de la fenêtre : la cote du module reste dessous
    if (r.famille === "bascule") cote(cx - dl / 2, cy + dh / 2 + 9, cx + dl / 2, cy + dh / 2 + 9, "decoupe_largeur_mm", cx, cy + dh / 2 + 21);
    else cote(cx - dl / 2, cy + dh / 2 - 7, cx + dl / 2, cy + dh / 2 - 7, "decoupe_largeur_mm", cx - 6, cy + dh / 2 - 11);
    cote(cx + dl / 2 - 8, cy - dh / 2, cx + dl / 2 - 8, cy + dh / 2, "decoupe_hauteur_mm", cx + dl / 2 - 11, cy + 4, "", "end");
  } else {
    const rd = 26;
    if (v.ecrou_mm !== undefined || COTES_FAMILLE[r.famille].includes("ecrou_mm")) {
      const re = rd + 12;
      const hex = Array.from({ length: 6 }, (_, i) => `${cx + re * Math.cos((Math.PI / 3) * i)},${cy + re * Math.sin((Math.PI / 3) * i)}`).join(" ");
      lignes.push(`<polygon class="contour pointille" points="${hex}"/>`);
      cote(cx - re * 0.866, cy + re + 10, cx + re * 0.866, cy + re + 10, "ecrou_mm", cx, cy + re + 22, "écrou ");
    }
    lignes.push(`<circle class="contour decoupe" cx="${cx}" cy="${cy}" r="${rd}"/>`);
    // textes à droite du dessin, pour ne pas se chevaucher dans le cercle
    const xd = cx + rd + 16;
    cote(cx - rd, cy, cx + rd, cy, "decoupe_diametre_mm", xd, cy - 3, "Ø ", "start");
    if (COTES_FAMILLE[r.famille].includes("axe_diametre_mm")) {
      lignes.push(`<circle class="contour" cx="${cx}" cy="${cy}" r="${rd * 0.55}"/>`);
      note(xd, cy + 13, "axe_diametre_mm", "axe Ø ");
    }
    if (COTES_FAMILLE[r.famille].includes("filetage")) note(cx - 40, cy - rd - 22, "filetage", "filetage ");
  }
  // vue de côté : panneau vertical en x = 270 ; devant (dehors) à gauche, derrière (dedans) à droite
  const px = 285;
  lignes.push(`<text class="vue" x="${px}" y="16" text-anchor="middle">Vue de côté</text>`);
  lignes.push(`<rect class="panneau-coupe" x="${px - 4}" y="30" width="8" height="130"/>`);
  lignes.push(`<text class="legende" x="${px - 8}" y="172" text-anchor="end">dehors</text><text class="legende" x="${px + 8}" y="172">dedans</text>`);
  const corpsH = rect ? 70 : 44;
  lignes.push(`<rect class="contour" x="${px + 4}" y="${cy - corpsH / 2}" width="58" height="${corpsH}"/>`);
  cote(px + 4, cy + corpsH / 2 + 10, px + 62, cy + corpsH / 2 + 10, "profondeur_mm", px + 33, cy + corpsH / 2 + 22);
  if (COTES_FAMILLE[r.famille].includes("axe_longueur_mm")) {
    const lev = r.famille === "interrupteur";
    lignes.push(lev ? `<line class="contour" x1="${px - 4}" y1="${cy}" x2="${px - 52}" y2="${cy - 14}"/>` : `<rect class="contour" x="${px - 52}" y="${cy - 8}" width="48" height="16"/>`);
    cote(px - 52, cy - 26, px - 4, cy - 26, "axe_longueur_mm", px - 28, cy - 30);
  }
  if (COTES_FAMILLE[r.famille].includes("panneau_max_mm")) note(px - 8, 27, "panneau_max_mm", "panneau ≤ ", "end");
  if (COTES_FAMILLE[r.famille].includes("hauteur_carte_mm")) note(px + 8, 27, "hauteur_carte_mm", "si soudé : h ");
  return `<svg class="dessin-facade" viewBox="0 0 380 186" role="img" aria-label="${esc(`Dessin technique ${titre ? `de ${titre} ` : ""}(${NOMS_FAMILLES[r.famille]})`)}">
  <defs>${["n", "o"].map((x) => `<marker id="fl-${x}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path class="fleche-${x}" d="M0,1 L7,4 L0,7 z"/></marker>`).join("")}</defs>
  ${lignes.join("\n  ")}
</svg>`;
}
