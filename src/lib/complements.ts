// Pièces hors stock (lien de commande ou fiche technique) et compléments d'inventaire.
// Demande de Florian (5.12.2026) : lire le lien pour connaître les dimensions (carte, boîtier),
// passer la pièce en « commande en cours, emplacement à confirmer », lister ce qui manque aux pièces
// du stock et garder les compléments saisis pour ne pas les redemander.
// Le stock appartient au projet Inventaire : l'EAO prépare les compléments, il ne modifie pas l'inventaire.
import type { Composant, Dimensions, Projet } from "./projet.ts";
import { extraireJSON, type FicheInventaire } from "./pieces.ts";
import { choisirEmpreinte } from "./empreintes.ts";
import { familleSymbole } from "./schema.ts";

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

/** Lit des dimensions plausibles (nombres positifs < 500 mm) ; rend undefined si rien d'utile. */
/**
 * Lien http(s) trouvé dans un texte collé : les applications de boutique partagent souvent
 * « Regarde cet article ! https://… » ; on garde seulement l'adresse (sans ponctuation finale).
 */
export function extraireLien(texte: string): string {
  const m = /https?:\/\/[^\s<>"'«»]+/i.exec(texte ?? "");
  return m ? m[0].replace(/[.,;:!?)\]]+$/, "") : (texte ?? "").trim();
}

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

export type InfoManquante = "fiche_technique" | "dimensions" | "reference" | "quantite" | "emplacement";
export const LIBELLES_MANQUES: Record<InfoManquante, string> = {
  fiche_technique: "lien vers la fiche technique",
  dimensions: "dimensions (longueur, largeur, hauteur, pas des broches)",
  reference: "numéro exact de l'article",
  quantite: "quantité en stock",
  emplacement: "emplacement (tiroir et case)",
};

/** Pièces courantes dont la valeur suffit (pas besoin d'un numéro d'article). */
function valeurSuffit(c: Composant): boolean {
  return ["R", "C", "L"].includes(familleSymbole(c)) || /\bled\b/i.test(c.designation);
}

/** Informations à compléter pour une pièce du stock (fiche + ce que la personne a déjà saisi). */
export function informationsManquantes(c: Composant, f?: FicheInventaire): InfoManquante[] {
  if (c.source !== "inventaire" && !c.commande) return [];
  const m: InfoManquante[] = [];
  if (!c.fiche_technique && !f?.fiche_technique) m.push("fiche_technique");
  const dims = c.dimensions ?? f?.dimensions;
  if (!dims && (c.broches?.length ?? 0) > 0 && choisirEmpreinte(c).approx) m.push("dimensions");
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
  broches?: { numero: string; nom: string }[];
  points_a_verifier: string[];
}

export function construireInviteLien(c: Composant, lien: string, texte = ""): string {
  return `Tu aides un·e membre du Fablab-Riviera (Suisse romande) à intégrer une pièce électronique à sa carte.
Pièce prévue dans le projet : ${c.ref} — ${c.designation}${c.valeur ? ` (${c.valeur})` : ""}, ${c.broches?.length ?? 0} broche(s).
Lien fourni (page de la pièce commandée ou fiche technique) : ${lien}
${texte.trim() ? `\nTexte copié de la page ou de la fiche technique par le membre :\n"""\n${texte.trim().slice(0, 6000)}\n"""\n` : ""}
Ouvre le lien si tu le peux. N'invente rien : si tu ne peux lire ni le lien ni le texte, ou si une valeur n'y figure pas, laisse le champ absent et ajoute-le dans « points_a_verifier ».
Donne en millimètres le corps de la pièce (longueur × largeur × hauteur hors broches), le pas entre broches, l'écart entre deux rangées de broches (module ou circuit à deux rangées) et le diamètre de perçage conseillé.
« quantite_lot » = nombre de pièces dans l'article commandé (lot de 5 → 5).
Ne mentionne jamais le prix ni le nom du vendeur.
Réponds avec une courte explication en français, puis un seul bloc \`\`\`json :
{"designation": "…", "valeur": "…", "reference": "numéro exact du fabricant", "fiche_technique": "https://… (fiche du fabricant si tu la connais)", "quantite_lot": 1,
 "dimensions": {"longueur_mm": 0, "largeur_mm": 0, "hauteur_mm": 0, "pas_mm": 2.54, "entraxe_rangees_mm": 0, "diametre_percage_mm": 0.8},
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
  if (Array.isArray(o.broches)) {
    const b = o.broches
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
      .map((x) => ({ numero: String(x.numero ?? "").slice(0, 10), nom: String(x.nom ?? x.numero ?? "").slice(0, 40) }))
      .filter((x) => x.numero && x.nom);
    if (b.length) l.broches = b;
  }
  if (!l.dimensions && !l.reference && !l.designation) return { ok: false, explication: r.explication, erreurs: ["Claude n'a rien pu lire sur cette pièce. Colle le texte de la page ou de la fiche technique dans le champ prévu, puis redemande."] };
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
  if (!c || !/^https?:\/\//.test(lien)) return undefined;
  if (l.reference) c.reference = l.reference;
  if (l.valeur && !c.valeur) c.valeur = l.valeur;
  if (l.dimensions) c.dimensions = { ...c.dimensions, ...l.dimensions };
  if (!c.broches?.length && l.broches) c.broches = l.broches.map((b) => ({ ...b }));
  if (commande) {
    const lot = l.quantite_lot ?? 1;
    const qte = Math.max(1, quantiteCommandee ?? lot);
    c.commande = { lien, quantite_commandee: qte, statut: STATUT_COMMANDE };
    if (l.fiche_technique) c.fiche_technique = l.fiche_technique;
    c.source = "web";
  } else {
    c.fiche_technique = l.fiche_technique ?? lien;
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
  quantite?: string;
  emplacement?: string;
  statut?: string;
  /** Lien de la commande : privé, jamais dans la copie publique. */
  lien_commande?: string;
  /** Pièces commandées qui restent après le projet (ajoutées au stock). */
  reste_en_stock?: number;
  /** Signalé : la pièce n'est pas à l'emplacement indiqué. */
  introuvable?: boolean;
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
    if (c.dimensions) x.dimensions = c.dimensions;
    if (c.stock?.quantite) x.quantite = c.stock.quantite;
    if (c.stock?.emplacement) x.emplacement = c.stock.emplacement;
    if (c.commande) {
      x.statut = c.commande.statut;
      x.lien_commande = c.commande.lien;
      x.quantite = `${c.commande.quantite_commandee} commandé${c.commande.quantite_commandee > 1 ? "s" : ""}`;
      const reste = c.commande.quantite_commandee - utilisees(p, c);
      if (reste > 0) x.reste_en_stock = reste;
    }
    const utile = Object.keys(x).some((k) => !["inventaire_id", "nom", "projet", "saisi_le"].includes(k));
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
    if (x.quantite) {
      f.quantite = x.quantite;
      f.statut = "complété dans l'EAO (à valider)";
    }
    if (x.repere) f.repere = { ...x.repere };
    if (x.introuvable) f.statut = "introuvable à cet emplacement (signalé)";
    if (x.emplacement) {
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
