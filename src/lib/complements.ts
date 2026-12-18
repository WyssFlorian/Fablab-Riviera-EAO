// Pièces hors stock (lien de commande ou fiche technique) et compléments d'inventaire.
// Demande de Florian (5.12.2026) : lire le lien pour connaître les dimensions (carte, boîtier),
// passer la pièce en « commande en cours, emplacement à confirmer », lister ce qui manque aux pièces
// du stock et garder les compléments saisis pour ne pas les redemander.
// Le stock appartient au projet Inventaire : l'EAO prépare les compléments, il ne modifie pas l'inventaire.
import type { Composant, Dimensions, Projet } from "./projet.ts";
import { STATUT_FICHE_INTROUVABLE, extraireJSON, type FicheInventaire } from "./pieces.ts";
import { choisirEmpreinte, empreinteKicadComposant } from "./empreintes.ts";
import { correspondanceKicad, type EmpreinteKicad } from "./kicad.ts";
import { familleSymbole } from "./schema.ts";
import { COTES_FAMILLE, cotesFacade, familleFacade, lireFacade, type CotesFacade } from "./facade.ts";

export const STATUT_COMMANDE = "commande en cours, emplacement à confirmer";

export const CLES_DIMENSIONS = ["longueur_mm", "largeur_mm", "hauteur_mm", "pas_mm", "entraxe_rangees_mm", "diametre_percage_mm"] as const;
export type CleDimension = (typeof CLES_DIMENSIONS)[number];
export const LIBELLES_DIMENSIONS: Record<CleDimension, string> = {
  longueur_mm: "Longueur (mm)",
  largeur_mm: "Largeur (mm)",
  hauteur_mm: "Hauteur (mm)",
  pas_mm: "Pas des broches (mm)",
  entraxe_rangees_mm: "Écart entre rangées (mm)",
  diametre_percage_mm: "Perçage (mm)",
};

/**
 * Lien http(s) trouvé dans un texte collé : les applications de boutique partagent souvent
 * « Regarde cet article ! https://… » ; on garde seulement l'adresse (sans ponctuation finale).
 */
export function extraireLien(texte: string): string {
  const m = /https?:\/\/[^\s<>"'«»]+/i.exec(texte ?? "");
  return m ? m[0].replace(/[.,;:!?)\]]+$/, "") : (texte ?? "").trim();
}

/** Lit des dimensions plausibles (nombres positifs < 500 mm) ; rend undefined si rien d'utile. */
export function lireDimensions(brut: unknown): Dimensions | undefined {
  if (!brut || typeof brut !== "object") return undefined;
  const o = brut as Record<string, unknown>;
  const d: Dimensions = {};
  for (const k of CLES_DIMENSIONS) {
    const v = typeof o[k] === "string" ? Number(String(o[k]).replace(",", ".")) : o[k];
    if (typeof v === "number" && Number.isFinite(v) && v > 0 && v < 500) d[k] = Math.round(v * 100) / 100;
  }
  return Object.keys(d).length ? d : undefined;
}

/** Boîtier normalisé reconnu dans un nom (« LM358 (DIP-8) », « BC337 TO-92 »…) et ses cotes nominales. */
export interface BoitierStandard {
  nom: string;
  dimensions: Dimensions;
}

// Longueur du corps des boîtiers DIP (mm, valeurs JEDEC courantes) ; sinon n/2 × 2,54 + 1,3.
const LONGUEUR_DIP: Record<number, number> = { 4: 4.9, 6: 7.6, 8: 9.3, 14: 19.0, 16: 19.3, 18: 22.9, 20: 26.2, 24: 31.8, 28: 35.6, 40: 52.1 };

/**
 * Cotes nominales d'un boîtier traversant standard (DIP, TO-92, TO-220, LED 3 et 5 mm,
 * résistance 1/4 W, diode DO-41), d'après le nom, la valeur ou la référence.
 * Ce sont des valeurs de catalogue : à contrôler au pied à coulisse.
 */
export function boitierStandard(texte: string): BoitierStandard | undefined {
  const t = ` ${texte ?? ""} `;
  const dip = /\b(?:P?DIP|DIL)[\s-]?(\d{1,2})\b/i.exec(t);
  if (dip) {
    const n = Number(dip[1]);
    if (n >= 4 && n <= 64 && n % 2 === 0) {
      const large = n > 28;
      return {
        nom: `DIP-${n}`,
        dimensions: { longueur_mm: LONGUEUR_DIP[n] ?? Math.round((n / 2) * 2.54 * 10 + 13) / 10, largeur_mm: large ? 13.8 : 6.4, hauteur_mm: 3.3, pas_mm: 2.54, entraxe_rangees_mm: large ? 15.24 : 7.62, diametre_percage_mm: 0.8 },
      };
    }
  }
  if (/\bTO-?220\b/i.test(t)) return { nom: "TO-220", dimensions: { longueur_mm: 10.2, largeur_mm: 4.6, hauteur_mm: 15.6, pas_mm: 2.54, diametre_percage_mm: 1 } };
  if (/\bTO-?92\b/i.test(t)) return { nom: "TO-92", dimensions: { longueur_mm: 4.8, largeur_mm: 3.8, hauteur_mm: 4.6, pas_mm: 2.54, diametre_percage_mm: 0.8 } };
  if (/\bDO-?41\b|\b1N400[1-7]\b/i.test(t)) return { nom: "DO-41", dimensions: { longueur_mm: 5.2, largeur_mm: 2.7, hauteur_mm: 2.7, pas_mm: 10.16, diametre_percage_mm: 1 } };
  const led = /\bLED\b/i.test(t) && !/barre|bargraph|ruban|matrice|afficheur|pilote|driver/i.test(t) && /\b([35])\s?mm\b/i.exec(t);
  if (led) {
    const d = Number(led[1]);
    return { nom: `LED ${d} mm`, dimensions: { longueur_mm: d, largeur_mm: d, hauteur_mm: d === 5 ? 8.6 : 5.3, pas_mm: 2.54, diametre_percage_mm: 0.8 } };
  }
  if (/r[ée]sistance|resistor/i.test(t) && /\b1\/4\s?W\b|\b0[.,]25\s?W\b/i.test(t)) {
    return { nom: "Résistance 1/4 W", dimensions: { longueur_mm: 6.3, largeur_mm: 2.5, hauteur_mm: 2.5, pas_mm: 10.16, diametre_percage_mm: 0.8 } };
  }
  return undefined;
}

/** Texte où chercher le boîtier d'une pièce du projet (et de sa fiche d'inventaire). */
function texteBoitier(c: Composant, f?: FicheInventaire): string {
  return [c.designation, c.valeur, c.reference, f?.nom, f?.valeur, f?.reference].filter(Boolean).join(" ");
}

/** Dimensions connues ou, à défaut, celles du boîtier standard reconnu (avec standard = true). */
export function dimensionsAuto(c: Composant, f?: FicheInventaire): { dimensions: Dimensions; standard: boolean; boitier?: string } | undefined {
  if (c.dimensions) return { dimensions: c.dimensions, standard: false };
  // Une fiche générique (« Support de circuit intégré » pour DIP-8 à DIP-40) ne donne pas les cotes de
  // cette pièce-ci : si le nom de la pièce indique un autre boîtier que la fiche, on prend ce boîtier.
  const propre = boitierStandard([c.designation, c.valeur, c.reference].filter(Boolean).join(" "));
  const deFiche = f ? boitierStandard([f.nom, f.valeur, f.reference].filter(Boolean).join(" ")) : undefined;
  if (f?.dimensions && (!propre || propre.nom === deFiche?.nom)) return { dimensions: f.dimensions, standard: false };
  if (propre) return { dimensions: { ...propre.dimensions }, standard: true, boitier: propre.nom };
  if (f?.dimensions) return { dimensions: f.dimensions, standard: false };
  const b = boitierStandard(texteBoitier(c, f));
  return b ? { dimensions: { ...b.dimensions }, standard: true, boitier: b.nom } : undefined;
}

export type InfoManquante = "fiche_technique" | "dimensions" | "facade" | "reference" | "quantite" | "emplacement";
export const LIBELLES_MANQUES: Record<InfoManquante, string> = {
  fiche_technique: "lien vers la fiche technique",
  dimensions: "dimensions (longueur, largeur, hauteur, pas des broches)",
  facade: "cotes de façade pour le boîtier (découpe, profondeur)",
  reference: "numéro exact de l'article",
  quantite: "quantité en stock",
  emplacement: "emplacement (tiroir et case)",
};

/** Pièces standards (résistances, condensateurs, bobines, diodes, LED) : la valeur suffit, ni numéro d'article ni fiche technique requis. */
function valeurSuffit(c: Composant): boolean {
  return ["R", "C", "L", "D"].includes(familleSymbole(c)) || /\bled\b/i.test(c.designation);
}

/** Informations à compléter pour une pièce du stock (fiche + ce que la personne a déjà saisi). */
export function informationsManquantes(c: Composant, f?: FicheInventaire): InfoManquante[] {
  if (c.source !== "inventaire" && !c.commande) return [];
  const m: InfoManquante[] = [];
  if (!c.fiche_technique && !f?.fiche_technique && !valeurSuffit(c)) m.push("fiche_technique");
  const dims = dimensionsAuto(c, f);
  if (!dims && (c.broches?.length ?? 0) > 0 && choisirEmpreinte(c).approx) m.push("dimensions");
  // pièce qui sort du boîtier : découpe et profondeur encore aux valeurs courantes (Florian, 13.12.2026)
  const fac = cotesFacade(c, f);
  if (fac && fac.famille !== "led" && fac.aVerifier.length) m.push("facade");
  if (!c.reference && !f?.reference && !valeurSuffit(c)) m.push("reference");
  if (c.commande) return m; // quantité et emplacement : connus à la réception
  const qte = c.stock?.quantite ?? f?.quantite ?? "";
  const douteuse = !/\d/.test(qte) || /vérifier|commandé|\?/i.test(`${qte} ${f?.statut ?? ""}`);
  if (douteuse && !c.stock?.quantite) m.push("quantite");
  if (!c.stock?.emplacement && (!f || f.tiroir === "NL" || /localiser|\?/.test(f.emplacement ?? ""))) m.push("emplacement");
  return m;
}

/** Réponse de Claude sur une pièce commandée ou une fiche technique. */
export interface LecturePiece {
  designation?: string;
  valeur?: string;
  reference?: string;
  fiche_technique?: string;
  quantite_lot?: number;
  dimensions?: Dimensions;
  /** Cotes de façade (pièce qui sort du boîtier), lues dans la fiche technique. */
  facade?: CotesFacade;
  broches?: { numero: string; nom: string }[];
  points_a_verifier: string[];
}

/** Pièce qui sort du boîtier : ce que Claude doit lire en plus dans la fiche technique (Florian, 13.12.2026). */
function consigneFacade(c: Composant): string {
  const fam = familleFacade(c);
  if (!fam) return "";
  return `Cette pièce sort du boîtier imprimé : donne aussi dans « facade » ses cotes de façade en mm, d'après le dessin coté de la fiche technique : ${COTES_FAMILLE[fam].join(", ")}. « filetage » est le filetage du canon (par exemple « M7 × 0,75 »), « ecrou_mm » la taille de l'écrou sur plats, « panneau_max_mm » l'épaisseur de panneau que le canon accepte, « profondeur_mm » l'encombrement derrière la façade (corps et pattes), « hauteur_carte_mm » la hauteur au-dessus de la carte si la pièce y est soudée, « decoupe_* » la découpe ou la fenêtre conseillée dans le panneau. Ne mets que des cotes lues ; les autres vont dans « points_a_verifier ».
`;
}

export function construireInviteLien(c: Composant, lien: string, texte = "", photos = 0): string {
  return `Tu aides un·e membre du Fablab-Riviera (Suisse romande) à intégrer une pièce électronique à sa carte.
Pièce prévue dans le projet : ${c.ref} — ${c.designation}${c.valeur ? ` (${c.valeur})` : ""}, ${c.broches?.length ?? 0} broche(s).
Lien fourni (page de la pièce commandée ou fiche technique) : ${lien}
${photos ? `\n${photos} image${photos > 1 ? "s" : ""} jointe${photos > 1 ? "s" : ""} : capture${photos > 1 ? "s" : ""} d'écran de la page de l'article ou photo de la pièce (ou de son emballage). Lis-y les caractéristiques, le tableau des dimensions et le contenu du lot. Une photo de la pièce ne donne pas de cote fiable : n'estime pas une dimension à l'œil, mets-la dans « points_a_verifier ».\n` : ""}${texte.trim() ? `\nTexte copié de la page ou de la fiche technique par le membre :\n"""\n${texte.trim().slice(0, 6000)}\n"""\n` : ""}
Ouvre le lien si tu le peux. N'invente rien : si tu ne peux lire ni le lien, ni le texte, ni les images, ou si une valeur n'y figure pas, laisse le champ absent et ajoute-le dans « points_a_verifier ».
Donne en millimètres le corps de la pièce (longueur × largeur × hauteur hors broches), le pas entre broches, l'écart entre deux rangées de broches (module ou circuit à deux rangées) et le diamètre de perçage conseillé.
« quantite_lot » = nombre de pièces dans l'article commandé (lot de 5 → 5).
${consigneFacade(c)}Ne mentionne jamais le prix ni le nom du vendeur.
Réponds avec une courte explication en français, puis un seul bloc \`\`\`json :
{"designation": "…", "valeur": "…", "reference": "numéro exact du fabricant", "fiche_technique": "https://… (fiche du fabricant si tu la connais)", "quantite_lot": 1,
 "dimensions": {"longueur_mm": 0, "largeur_mm": 0, "hauteur_mm": 0, "pas_mm": 2.54, "entraxe_rangees_mm": 0, "diametre_percage_mm": 0.8},${familleFacade(c) ? `\n "facade": {${COTES_FAMILLE[familleFacade(c)!].map((k) => `"${k}": ${k === "filetage" ? '"M7 × 0,75"' : 0}`).join(", ")}},` : ""}
 "broches": [{"numero": "1", "nom": "VCC"}], "points_a_verifier": ["…"]}`;
}

export function lireReponseLien(texte: string): { ok: boolean; lecture?: LecturePiece; explication: string; erreurs: string[] } {
  const r = extraireJSON(texte);
  if (r.erreur) return { ok: false, explication: r.explication, erreurs: [r.erreur.replace("liste de pièces", "fiche de pièce")] };
  const o = (r.valeur ?? {}) as Record<string, unknown>;
  const ch = (k: string, max = 200) => (typeof o[k] === "string" && (o[k] as string).trim() ? (o[k] as string).trim().slice(0, max) : undefined);
  const l: LecturePiece = { points_a_verifier: Array.isArray(o.points_a_verifier) ? o.points_a_verifier.filter((x): x is string => typeof x === "string").slice(0, 12) : [] };
  const designation = ch("designation");
  if (designation) l.designation = designation;
  const valeur = ch("valeur", 60);
  if (valeur) l.valeur = valeur;
  const reference = ch("reference", 80);
  if (reference) l.reference = reference;
  const ft = ch("fiche_technique", 500);
  if (ft && /^https:\/\//.test(ft)) l.fiche_technique = ft;
  const q = Number(o.quantite_lot);
  if (Number.isInteger(q) && q >= 1 && q <= 10000) l.quantite_lot = q;
  const d = lireDimensions(o.dimensions);
  if (d) l.dimensions = d;
  const fac = lireFacade(o.facade);
  if (fac) l.facade = fac;
  if (Array.isArray(o.broches)) {
    const b = o.broches
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
      .map((x) => ({ numero: String(x.numero ?? "").slice(0, 10), nom: String(x.nom ?? x.numero ?? "").slice(0, 40) }))
      .filter((x) => x.numero && x.nom);
    if (b.length) l.broches = b;
  }
  if (!l.dimensions && !l.facade && !l.reference && !l.designation) return { ok: false, explication: r.explication, erreurs: ["Claude n'a rien pu lire sur cette pièce. Colle le texte de la page ou de la fiche technique dans le champ prévu, puis redemande."] };
  return { ok: true, lecture: l, explication: r.explication, erreurs: [] };
}

/** Nombre de cette pièce utilisé dans le projet (même désignation et valeur). */
function utilisees(p: Projet, c: Composant): number {
  const cle = (x: Composant) => `${x.designation}|${x.valeur ?? ""}`.toLowerCase();
  return p.composants.filter((x) => cle(x) === cle(c)).reduce((s, x) => s + x.quantite, 0);
}

/**
 * Applique le lien et la lecture de Claude à une pièce : référence, dimensions, broches manquantes,
 * statut « commande en cours, emplacement à confirmer » si c'est une commande.
 */
export function appliquerLecture(p: Projet, ref: string, lien: string, l: LecturePiece, commande: boolean, quantiteCommandee?: number): Composant | undefined {
  const c = p.composants.find((x) => x.ref === ref);
  if (!c) return undefined;
  const lienValide = /^https?:\/\//.test(lien);
  if (l.reference) c.reference = l.reference;
  if (l.valeur && !c.valeur) c.valeur = l.valeur;
  if (l.dimensions) c.dimensions = { ...c.dimensions, ...l.dimensions };
  if (l.facade) {
    c.facade = { ...c.facade, ...l.facade };
    ajouterVerif(p, `${ref} : cotes de façade lues par Claude, à contrôler au pied à coulisse avant d'imprimer le boîtier.`);
  }
  if (!c.broches?.length && l.broches) c.broches = l.broches.map((b) => ({ ...b }));
  if (commande) {
    const lot = l.quantite_lot ?? 1;
    const qte = Math.max(1, quantiteCommandee ?? lot);
    c.commande = { ...(lienValide ? { lien } : c.commande?.lien ? { lien: c.commande.lien } : {}), quantite_commandee: qte, statut: STATUT_COMMANDE };
    if (l.fiche_technique) c.fiche_technique = l.fiche_technique;
    c.source = "web";
  } else {
    const ft = l.fiche_technique ?? (lienValide ? lien : undefined);
    if (ft) c.fiche_technique = ft;
  }
  for (const t of l.points_a_verifier) ajouterVerif(p, `${ref} : ${t}`);
  ajouterVerif(p, `${ref} : dimensions lues par Claude, à contrôler au pied à coulisse à la réception de la pièce.`);
  return c;
}

function ajouterVerif(p: Projet, message: string): void {
  if (!p.verifications.some((v) => v.message === message)) p.verifications.push({ etape: "pieces", statut: "a_verifier", message });
}

/** Complément saisi pour le stock : à reprendre par le projet Inventaire. */
export interface ComplementStock {
  /** Fiche existante complétée, ou absent pour une nouvelle pièce commandée. */
  inventaire_id?: string;
  nom: string;
  valeur?: string;
  reference?: string;
  fiche_technique?: string;
  dimensions?: Dimensions;
  /** Cotes de façade (pièce qui sort du boîtier), à reprendre dans la fiche par le projet Inventaire. */
  facade?: CotesFacade;
  quantite?: string;
  emplacement?: string;
  /** Tiroir de la fiche (T3, P1…), envoyé avec les signalements. */
  tiroir?: string;
  statut?: string;
  /** Lien de la commande : privé, jamais dans la copie publique. */
  lien_commande?: string;
  /** Étape 6 : pièces prélevées dans le stock pour le projet (à retirer de la quantité). */
  sortie?: number;
  /** Pièces commandées qui restent après le projet (ajoutées au stock). */
  reste_en_stock?: number;
  /** Signalé : la pièce n'est pas à l'emplacement indiqué. */
  introuvable?: boolean;
  /** Cotes nominales du boîtier standard (DIP-8…), pas mesurées : à contrôler. */
  dimensions_standard?: boolean;
  /** Boîtier reconnu ou saisi (DIP-8, TO-92…). */
  boitier?: string;
  /** Article ajouté à la main au stock (hors tiroirs d'électronique). */
  ajout_manuel?: boolean;
  famille?: string;
  remarque?: string;
  /** Empreinte KiCad trouvée pour la pièce (nouvelle pièce, ou fiche qui n'en a pas encore). */
  kicad?: EmpreinteKicad;
  /** Repère corrigé sur la photo du tiroir (en % de la photo). */
  repere?: { x: number; y: number; precision: "manuel" };
  projet: string;
  saisi_le: string;
}

/** Compléments du projet : pièces du stock complétées et pièces commandées. */
export function complementsStock(p: Projet, inv: FicheInventaire[], maintenant = new Date()): ComplementStock[] {
  const parId = new Map(inv.map((f) => [f.id, f]));
  const res: ComplementStock[] = [];
  const vus = new Set<string>();
  for (const c of p.composants) {
    const f = c.inventaire_id ? parId.get(c.inventaire_id) : undefined;
    const base = { nom: f?.nom ?? c.designation, projet: p.meta.titre, saisi_le: maintenant.toISOString().slice(0, 10) };
    const x: ComplementStock = c.inventaire_id ? { inventaire_id: c.inventaire_id, ...base } : { ...base };
    if (c.valeur && c.valeur !== f?.valeur) x.valeur = c.valeur;
    if (c.reference && c.reference !== f?.reference) x.reference = c.reference;
    if (c.fiche_technique && c.fiche_technique !== f?.fiche_technique && /^https:\/\//.test(c.fiche_technique)) x.fiche_technique = c.fiche_technique;
    if (c.dimensions) {
      x.dimensions = c.dimensions;
      const std = boitierStandard(texteBoitier(c, f));
      if (std && CLES_DIMENSIONS.every((k) => c.dimensions![k] === undefined || c.dimensions![k] === std.dimensions[k])) {
        x.dimensions_standard = true;
        x.boitier = std.nom;
      }
    } else if ((c.inventaire_id || c.commande) && !f?.dimensions) {
      const auto = dimensionsAuto(c, f);
      if (auto?.standard) {
        x.dimensions = auto.dimensions;
        x.dimensions_standard = true;
        x.boitier = auto.boitier;
      }
    }
    if (c.facade) x.facade = { ...c.facade };
    if (c.stock?.quantite) x.quantite = c.stock.quantite;
    if (c.stock?.emplacement) x.emplacement = c.stock.emplacement;
    if (c.commande) {
      x.statut = c.commande.statut;
      if (c.commande.lien) x.lien_commande = c.commande.lien;
      x.quantite = `${c.commande.quantite_commandee} commandé${c.commande.quantite_commandee > 1 ? "s" : ""}`;
      const reste = c.commande.quantite_commandee - utilisees(p, c);
      if (reste > 0) x.reste_en_stock = reste;
    }
    // fiche retirée ou fusionnée par l'inventaire : signalée, jamais recréée (projet Inventaire, 15.12.2026)
    if (c.source === "inventaire" && c.inventaire_id && !f && inv.length && !x.statut) x.statut = STATUT_FICHE_INTROUVABLE;
    const utile = Object.keys(x).some((k) => !["inventaire_id", "nom", "projet", "saisi_le"].includes(k));
    // empreinte KiCad (Florian, 17.12.2026) : jointe à un complément envoyé de toute façon, pour une fiche qui
    // n'en a pas encore ; elle ne suffit pas à envoyer un complément (le projet Inventaire traite le stock existant)
    if (utile && !f?.kicad && x.statut !== STATUT_FICHE_INTROUVABLE) x.kicad = empreinteKicadComposant(c);
    const cle = x.inventaire_id ?? `${x.nom}|${x.reference ?? ""}`;
    if (utile && !vus.has(cle)) {
      vus.add(cle);
      res.push(x);
    }
  }
  return res;
}

/** Signalement depuis la photo du tiroir : pièce introuvable, ou repère déplacé (x, y en %). */
export function signalement(f: FicheInventaire, projet: string, quoi: { introuvable: true } | { repere: { x: number; y: number } }, maintenant = new Date()): ComplementStock {
  const x: ComplementStock = { inventaire_id: f.id, nom: f.nom, projet, saisi_le: maintenant.toISOString().slice(0, 10) };
  // où la pièce est censée être (format attendu par le projet Inventaire : tiroir séparé + « T3 R2-C4 »)
  if (f.tiroir) x.tiroir = f.tiroir;
  const ou = [f.tiroir, f.emplacement].filter(Boolean).join(" ");
  if (ou) x.emplacement = ou;
  if ("introuvable" in quoi) x.introuvable = true;
  else {
    const borne = (v: number) => Math.round(Math.min(100, Math.max(0, v)) * 10) / 10;
    x.repere = { x: borne(quoi.repere.x), y: borne(quoi.repere.y), precision: "manuel" };
  }
  return x;
}

/** Complète les fiches d'inventaire de cette page avec les compléments (pour ne pas les redemander). */
export function appliquerComplements(inv: FicheInventaire[], cs: ComplementStock[]): void {
  const parId = new Map(inv.map((f) => [f.id, f]));
  for (const x of cs) {
    const f = x.inventaire_id ? parId.get(x.inventaire_id) : undefined;
    if (!f) continue;
    if (x.reference) f.reference = x.reference;
    if (x.fiche_technique) f.fiche_technique = x.fiche_technique;
    if (x.dimensions) f.dimensions = { ...f.dimensions, ...x.dimensions };
    if (x.facade) f.facade = { ...f.facade, ...x.facade };
    if (x.quantite) {
      f.quantite = x.quantite;
      f.statut = "complété dans l'EAO (à valider)";
    }
    if (x.kicad && !f.kicad) f.kicad = structuredClone(x.kicad);
    if (x.repere) f.repere = { ...x.repere };
    if (x.introuvable) f.statut = "introuvable à cet emplacement (signalé)";
    if (x.emplacement && !x.introuvable && !x.repere) {
      f.emplacement = x.emplacement;
      const tiroir = /^([A-Z]+\d*)\b/.exec(x.emplacement)?.[1];
      if (tiroir && f.tiroir === "NL") f.tiroir = tiroir;
    }
  }
}

/** Taille réelle de l'empreinte : corps d'après les dimensions lues, si elles existent. */
export function dimensionsConnues(c: Composant, f?: FicheInventaire): Dimensions | undefined {
  return c.dimensions ?? f?.dimensions;
}

/** Article ajouté à la main au stock du Fablab (pièce hors tiroirs d'électronique). */
export interface SaisieAjoutManuel {
  nom: string;
  valeur?: string;
  famille?: string;
  boitier?: string;
  reference?: string;
  quantite: string;
  emplacement: string;
  fiche_technique?: string;
  lien_commande?: string;
  dimensions?: Dimensions;
  remarque?: string;
}

export const STATUT_AJOUT_MANUEL = "ajout manuel, à valider";

/** Vérifie la saisie et construit le complément ; rend la liste des erreurs sinon. */
export function ajoutManuel(s: SaisieAjoutManuel, projet: string, maintenant = new Date()): { complement?: ComplementStock; erreurs: string[] } {
  const net = (v?: string, max = 200) => (v ?? "").trim().slice(0, max) || undefined;
  const erreurs: string[] = [];
  const nom = net(s.nom);
  if (!nom) erreurs.push("Donne le nom de l'article.");
  const quantite = net(s.quantite, 60);
  if (!quantite) erreurs.push("Indique la quantité.");
  const emplacement = net(s.emplacement, 60);
  if (!emplacement) erreurs.push("Indique où l'article est rangé (meuble, tiroir, case).");
  const lien = (k: "fiche_technique" | "lien_commande") => {
    const v = net(s[k], 500);
    if (!v) return undefined;
    const l = extraireLien(v);
    if (!/^https?:\/\/\S+$/.test(l)) erreurs.push("Un lien doit commencer par https://");
    return l;
  };
  const ft = lien("fiche_technique");
  const commande = lien("lien_commande");
  if (erreurs.length) return { erreurs };
  const x: ComplementStock = { nom: nom!, quantite, emplacement, statut: STATUT_AJOUT_MANUEL, ajout_manuel: true, projet: projet.slice(0, 120), saisi_le: maintenant.toISOString().slice(0, 10) };
  const valeur = net(s.valeur, 60);
  if (valeur) x.valeur = valeur;
  const famille = net(s.famille, 60);
  if (famille) x.famille = famille;
  const reference = net(s.reference, 80);
  if (reference) x.reference = reference;
  if (ft) x.fiche_technique = ft;
  if (commande) x.lien_commande = commande;
  const remarque = net(s.remarque, 300);
  if (remarque) x.remarque = remarque;
  const std = boitierStandard([s.boitier, nom, valeur, reference].filter(Boolean).join(" "));
  const boitier = net(s.boitier, 40) ?? std?.nom;
  if (boitier) x.boitier = boitier;
  x.kicad = correspondanceKicad([boitier, nom, valeur, reference].filter(Boolean).join(" "), famille);
  const d = lireDimensions(s.dimensions);
  if (d) {
    x.dimensions = d;
    // cotes laissées telles que proposées : standard, pas mesurées
    if (std && CLES_DIMENSIONS.every((k) => d[k] === undefined || d[k] === std.dimensions[k])) x.dimensions_standard = true;
  } else if (std) {
    x.dimensions = { ...std.dimensions };
    x.dimensions_standard = true;
  }
  return { complement: x, erreurs: [] };
}

/** Clé d'une pièce identique : même désignation, même valeur, même fiche d'inventaire (ou même source). */
function cleIdentique(c: Composant): string {
  return [c.designation, c.valeur ?? "", c.inventaire_id ?? c.source ?? ""].join("|").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Pièces identiques regroupées (U1 et U2 = deux LM3914), dans l'ordre de la liste. */
export function grouperPieces(composants: Composant[]): Composant[][] {
  const groupes = new Map<string, Composant[]>();
  for (const c of composants) {
    const k = cleIdentique(c);
    const g = groupes.get(k);
    if (g) g.push(c);
    else groupes.set(k, [c]);
  }
  return [...groupes.values()];
}

/** Les autres pièces identiques à `ref` (même groupe), sans elle. */
export function piecesIdentiques(p: Projet, ref: string): Composant[] {
  const c = p.composants.find((x) => x.ref === ref);
  if (!c) return [];
  const k = cleIdentique(c);
  return p.composants.filter((x) => x.ref !== ref && cleIdentique(x) === k);
}

/** Pièce du groupe qui porte le plus d'informations (commande, cotes, référence) : celle qu'on affiche. */
export function representant(g: Composant[]): Composant {
  const score = (c: Composant) => (c.commande ? 4 : 0) + (c.dimensions ? 2 : 0) + (c.reference ? 1 : 0) + (c.fiche_technique ? 1 : 0);
  return g.reduce((a, b) => (score(b) > score(a) ? b : a), g[0]!);
}

/**
 * Recopie ce qui a été complété sur `ref` aux pièces identiques : référence, fiche technique, cotes,
 * commande (ou son retrait), stock. Un complément saisi une fois vaut pour tout le groupe.
 */
export function harmoniserIdentiques(p: Projet, ref: string): string[] {
  const c = p.composants.find((x) => x.ref === ref);
  if (!c) return [];
  const autres = piecesIdentiques(p, ref);
  const copie = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
  for (const x of autres) {
    for (const k of ["reference", "fiche_technique", "dimensions", "commande", "stock"] as const) {
      if (c[k] === undefined) delete x[k];
      else (x as unknown as Record<string, unknown>)[k] = copie(c[k]);
    }
    if (c.commande) x.source = c.source;
  }
  return autres.map((x) => x.ref);
}
