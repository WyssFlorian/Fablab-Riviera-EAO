// Empreinte KiCad d'une pièce : nom dans la bibliothèque officielle, degré de confiance et cotes utiles
// (pastilles, pas, écart entre rangées, perçage, contour). Demande de Florian (17.12.2026).
// Les fiches d'inventaire la reçoivent par le projet Inventaire (npm run empreintes-kicad), les nouvelles pièces
// à l'ajout (compléments, ajout manuel). La page s'en sert pour dessiner la carte quand elle est sûre.
import { BIBLIOTHEQUE_KICAD, VERSION_BIBLIOTHEQUE } from "./kicad-bibliotheque.ts";
import { FAMILLES_SANS_OBJET, REGLES_KICAD, nomPourN, type ConfianceKicad } from "./kicad-regles.ts";
import type { Montage } from "./projet.ts";

export type { ConfianceKicad } from "./kicad-regles.ts";

/** Empreinte telle qu'extraite de la bibliothèque (repère KiCad, mm). */
export interface EmpreinteBruteKicad {
  description: string;
  version?: string;
  pastilles: { n: string; x: number; y: number; percage: number; l: number; h: number; forme: string }[];
  trous?: { x: number; y: number; diametre: number }[];
  cms?: boolean;
  contour?: [number, number, number, number];
  encombrement?: [number, number, number, number];
}

/** Cotes utiles d'une empreinte KiCad, en mm. */
export interface CotesKicad {
  pastilles?: number;
  pas_mm?: number;
  entraxe_rangees_mm?: number;
  percage_mm?: number;
  pastille_mm?: number;
  longueur_mm?: number;
  largeur_mm?: number;
  /** Composant monté en surface (pas de perçage). */
  cms?: boolean;
}

/** Empreinte KiCad d'une fiche ou d'une pièce du projet. */
export interface EmpreinteKicad {
  /** « Bibliothèque:Empreinte » ; {n:02} ou {n} = nombre de broches choisi dans le projet (barrette, support). */
  empreinte?: string;
  /** « KiCad 10.0.8 » (version de la bibliothèque d'où viennent les cotes). */
  bibliotheque?: string;
  confiance: ConfianceKicad;
  raison?: string;
  cotes?: CotesKicad;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const PAS_N = 2;

/** Empreinte brute de la bibliothèque, ou undefined si elle n'a pas été extraite. */
export function empreinteBrute(nom: string): EmpreinteBruteKicad | undefined {
  return BIBLIOTHEQUE_KICAD[nom];
}

/** Cotes utiles tirées d'une empreinte brute. */
export function cotesKicad(b: EmpreinteBruteKicad, avecNombre = true): CotesKicad {
  const p = b.pastilles;
  const c: CotesKicad = {};
  if (avecNombre) c.pastilles = p.length;
  if (p.length >= 2) {
    // pas = distance entre les deux pastilles les plus proches
    let min = Infinity;
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) min = Math.min(min, Math.hypot(p[i]!.x - p[j]!.x, p[i]!.y - p[j]!.y));
    if (Number.isFinite(min) && min > 0) c.pas_mm = r2(min);
    // deux rangées : deux x (ou deux y) distincts, au moins deux pastilles chacune
    const rangees = (k: "x" | "y") => {
      const v = [...new Set(p.map((q) => r2(q[k])))];
      return v.length === 2 && p.length >= 4 ? r2(Math.abs(v[0]! - v[1]!)) : undefined;
    };
    const e = rangees("x") ?? rangees("y");
    if (e) c.entraxe_rangees_mm = e;
  }
  const percages = p.map((q) => q.percage).filter((v) => v > 0);
  if (percages.length) c.percage_mm = Math.min(...percages);
  if (p[1] ?? p[0]) c.pastille_mm = r2(Math.min((p[1] ?? p[0])!.l, (p[1] ?? p[0])!.h));
  if (b.contour) {
    const [x0, y0, x1, y1] = b.contour;
    c.longueur_mm = r2(Math.max(x1 - x0, y1 - y0));
    c.largeur_mm = r2(Math.min(x1 - x0, y1 - y0));
  }
  if (b.cms) c.cms = true;
  return c;
}

const cache = new Map<string, EmpreinteKicad>();

/**
 * Empreinte KiCad d'après le texte d'une pièce (nom, valeur, référence, boîtier). Avec `n` (nombre de broches
 * dans le projet), une empreinte à gabarit devient concrète (PinHeader_1x04…). Sans règle : « à vérifier ».
 */
export function correspondanceKicad(texte: string, famille?: string, n?: number): EmpreinteKicad {
  const cle = `${famille ?? ""}|${n ?? ""}|${texte}`;
  const deja = cache.get(cle);
  if (deja) return structuredClone(deja);
  const res = calculer(texte, famille, n);
  if (cache.size > 2000) cache.clear();
  cache.set(cle, res);
  return structuredClone(res);
}

function calculer(texte: string, famille?: string, n?: number): EmpreinteKicad {
  if (famille && FAMILLES_SANS_OBJET.test(famille)) return { confiance: "sans_objet", raison: "pièce qui ne se soude pas sur la carte" };
  for (const r of REGLES_KICAD) {
    const m = r.motif.exec(texte);
    if (!m || r.sauf?.test(texte)) continue;
    const res: EmpreinteKicad = { confiance: r.confiance };
    if (r.raison) res.raison = r.raison;
    if (!r.empreinte) return res;
    let nom = r.empreinte.replace("$1", m[1] ?? "");
    if (nom.includes("{n")) {
      const concret = n ? nomPourN(nom, n) : undefined;
      if (concret) nom = concret;
      else if (n) {
        // nombre de broches hors des tailles extraites : nom donné, cotes du gabarit, à vérifier
        nom = nom.replace(/\{n:02\}/g, String(n).padStart(2, "0")).replace(/\{n\}/g, String(n));
        res.confiance = "a_verifier";
        res.raison = `${r.raison ?? ""} (taille de ${n} broches : cotes non extraites)`.trim();
      }
    }
    res.empreinte = nom;
    res.bibliotheque = `KiCad ${r.version ?? VERSION_BIBLIOTHEQUE}`;
    const brute = empreinteBrute(nom) ?? (r.empreinte.includes("{n") ? empreinteBrute(nomPourN(r.empreinte, PAS_N) ?? "") : undefined);
    if (brute) res.cotes = cotesKicad(brute, !nom.includes("{n") && !!empreinteBrute(nom));
    return res;
  }
  return { confiance: "a_verifier", raison: "aucune empreinte KiCad sûre pour ce nom : à relever sur la pièce (fiche technique ou pied à coulisse)" };
}

/** Texte d'une fiche d'inventaire pour la correspondance. */
export function texteFiche(f: { nom: string; valeur?: string; reference?: string }): string {
  return [f.nom, f.valeur, f.reference].filter(Boolean).join(" ");
}

/** Nom court affiché (« TO-92_Inline_Wide ») d'une empreinte « Bibliothèque:Empreinte ». */
export const nomCourtKicad = (nom: string): string => nom.split(":").pop() ?? nom;

/**
 * Points de montage (format convenu avec le projet Inventaire) tirés d'une empreinte KiCad : origine = broche 1,
 * axe x de la broche 1 vers la broche 2 (le long de la première rangée), y vers le bas. Rien pour un CMS,
 * une empreinte sans pastille numérotée ou avec des numéros en double.
 */
export function montageDepuisKicad(nom: string): Montage | undefined {
  const b = empreinteBrute(nom);
  if (!b || b.cms || !b.pastilles.length) return undefined;
  const noms = b.pastilles.map((p) => p.n);
  if (noms.some((x) => !x || x.length > 10) || new Set(noms).size !== noms.length) return undefined;
  const p1 = b.pastilles.find((p) => p.n === "1") ?? b.pastilles[0]!;
  const p2 = b.pastilles.find((p) => p.n === "2");
  const a = p2 ? Math.atan2(p2.y - p1.y, p2.x - p1.x) : 0;
  const tourne = (x: number, y: number) => {
    const dx = x - p1.x;
    const dy = y - p1.y;
    return { x: r2(dx * Math.cos(a) + dy * Math.sin(a)) + 0, y: r2(-dx * Math.sin(a) + dy * Math.cos(a)) + 0 };
  };
  const m: Montage = { broches: b.pastilles.map((p) => ({ nom: p.n, ...tourne(p.x, p.y), percage: p.percage })) };
  const c = cotesKicad(b);
  if (c.pas_mm) m.pas_mm = c.pas_mm;
  if (b.trous?.length) m.fixations = b.trous.slice(0, 8).map((t) => ({ ...tourne(t.x, t.y), diametre: t.diametre }));
  return m;
}

/** Lit un champ « kicad » venu d'une fiche ou d'un projet : seulement les clés et valeurs connues. */
export function lireKicad(brut: unknown): EmpreinteKicad | undefined {
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) return undefined;
  const o = brut as Record<string, unknown>;
  if (o.confiance !== "sure" && o.confiance !== "a_verifier" && o.confiance !== "sans_objet") return undefined;
  const k: EmpreinteKicad = { confiance: o.confiance };
  if (typeof o.empreinte === "string" && /^[\w.,+-]+:[\w.,+{}:-]+$/.test(o.empreinte) && o.empreinte.length <= 120) k.empreinte = o.empreinte;
  if (typeof o.bibliotheque === "string" && /^KiCad \d+(\.\d+){0,2}$/.test(o.bibliotheque)) k.bibliotheque = o.bibliotheque;
  if (typeof o.raison === "string" && o.raison.trim() && !/https?:/.test(o.raison)) k.raison = o.raison.trim().slice(0, 300);
  if (o.cotes && typeof o.cotes === "object" && !Array.isArray(o.cotes)) {
    const c = o.cotes as Record<string, unknown>;
    const cotes: CotesKicad = {};
    for (const cle of ["pastilles", "pas_mm", "entraxe_rangees_mm", "percage_mm", "pastille_mm", "longueur_mm", "largeur_mm"] as const) {
      const v = c[cle];
      if (typeof v === "number" && Number.isFinite(v) && v > 0 && v < 500) cotes[cle] = r2(v);
    }
    if (c.cms === true) cotes.cms = true;
    if (Object.keys(cotes).length) k.cotes = cotes;
  }
  return k;
}
