// Valeurs des résistances, condensateurs et inductances : lecture, valeurs du stock les plus proches,
// valeurs normalisées à commander et, en mode « combiner des composants », deux pièces du stock en série ou en parallèle.
import type { Composant, Projet } from "./projet.ts";
import type { FicheInventaire } from "./pieces.ts";

export type Genre = "resistance" | "condensateur" | "inductance";

const UNITE: Record<Genre, string> = { resistance: "Ω", condensateur: "F", inductance: "H" };
const NOM: Record<Genre, string> = { resistance: "résistance", condensateur: "condensateur", inductance: "inductance" };
const PREFIXES: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, μ: 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9 };

/** Genre d'un composant à deux pattes dont on peut changer la valeur (pas un potentiomètre ni un transformateur). */
export function genreDe(c: Pick<Composant, "ref" | "designation">): Genre | null {
  const d = c.designation;
  if (/potentiom|ajustable|transfo|thermistance|NTC|PTC|LDR|varistance/i.test(d)) return null;
  if (/^R\d/.test(c.ref) || /\br[ée]sistance/i.test(d)) return "resistance";
  if (/^C\d/.test(c.ref) || /condensateur/i.test(d)) return "condensateur";
  if (/^L\d/.test(c.ref) || /inductance|\bself\b/i.test(d)) return "inductance";
  return null;
}

export function genreFiche(f: FicheInventaire): Genre | null {
  if (/^R[ée]sistances/i.test(f.famille) && !/puissance|bande|faible valeur|interm/i.test(f.nom)) return "resistance";
  if (/^Condensateurs/i.test(f.famille)) return "condensateur";
  if (/^Inductances/i.test(f.famille) && !/transfo/i.test(f.nom)) return "inductance";
  return null;
}

/** Lit « 2,2 kΩ », « 4k7 », « 680R », « 100 nF », « 0.1µF », « 104 » (code céramique), « 10 µH ». Rien si ambigu. */
export function lireValeur(texte: string | undefined, genre: Genre): number | undefined {
  if (!texte) return undefined;
  const t = texte.trim().replace(/,/g, ".");
  if (genre === "condensateur" && /^\d{3}$/.test(t)) return Number(t.slice(0, 2)) * 10 ** Number(t[2]) * 1e-12;
  if (/[-/–]| et |à|jusqu|valeurs/i.test(t)) return undefined; // plage, lot de valeurs
  // 4k7, 2M2, 4R7, 4n7, 2u2
  const m1 = /^(\d+)([pnuµμmkKMGR])(\d+)$/.exec(t.replace(/\s+/g, "").replace(/(Ω|ohms?|F|H)$/i, ""));
  if (m1) {
    const mult = m1[2] === "R" ? 1 : (PREFIXES[m1[2]!] ?? 1);
    return Number(`${m1[1]}.${m1[3]}`) * mult;
  }
  const m = /^(\d+(?:\.\d+)?)\s*([pnuµμmkKMG]?)\s*(Ω|ohms?|R|F|H)?\b/i.exec(t) ?? /^(\d+(?:\.\d+)?)\s*([pnuµμmkKMG]?)(Ω|F|H)/.exec(t);
  if (!m) return undefined;
  const unite = m[3]?.toUpperCase();
  if (genre === "resistance" && unite && !/^(Ω|OHMS?|R)$/.test(unite)) return undefined;
  if (genre === "condensateur" && unite !== "F") return undefined;
  if (genre === "inductance" && unite !== "H") return undefined;
  const prefixe = m[2] ?? "";
  // « m » devant Ω est un milli, devant F aussi : rare, on le garde ; « M » = méga
  return Number(m[1]) * (prefixe ? (PREFIXES[prefixe] ?? 1) : 1);
}

/** « 2,2 kΩ », « 100 nF », « 4,7 µH ». */
export function formaterValeur(v: number, genre: Genre): string {
  const echelle: [number, string][] =
    genre === "resistance"
      ? [[1e6, "M"], [1e3, "k"], [1, ""]]
      : [[1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"]];
  for (const [f, p] of echelle)
    if (v >= f * 0.9999 || f === echelle[echelle.length - 1]![0]) {
      const x = Number((v / f).toPrecision(3));
      return `${x.toLocaleString("fr-CH", { maximumFractionDigits: 2 })} ${p}${UNITE[genre]}`;
    }
  return `${v} ${UNITE[genre]}`;
}

const ecart = (v: number, cible: number) => (v - cible) / cible;

export interface ValeurProche {
  fiche: FicheInventaire;
  valeur: number;
  /** Écart relatif signé (0,05 = 5 % de plus). */
  ecart: number;
}

/** Pièces du stock du même genre, de la plus proche à la plus éloignée de la valeur voulue. */
export function plusProches(cible: number, genre: Genre, fiches: FicheInventaire[], max = 6): ValeurProche[] {
  return fiches
    .filter((f) => genreFiche(f) === genre)
    .map((f) => ({ fiche: f, valeur: lireValeur(f.valeur, genre) ?? lireValeur(f.nom.replace(/^.*?(\d)/, "$1"), genre) }))
    .filter((x): x is { fiche: FicheInventaire; valeur: number } => x.valeur !== undefined && x.valeur > 0)
    .map((x) => ({ ...x, ecart: ecart(x.valeur, cible) }))
    .sort((a, b) => Math.abs(Math.log(a.valeur / cible)) - Math.abs(Math.log(b.valeur / cible)))
    .slice(0, max);
}

const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
const E24 = [1, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2, 2.2, 2.4, 2.7, 3, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1];

/** Valeurs normalisées à commander : la valeur elle-même si elle est normalisée, sinon les deux voisines (E24 pour les résistances, E12 sinon). */
export function valeursACommander(cible: number, genre: Genre): number[] {
  const serie = genre === "resistance" ? E24 : E12;
  const dec = 10 ** Math.floor(Math.log10(cible) + 1e-9);
  const candidats = [...serie.map((x) => x * dec / 10), ...serie.map((x) => x * dec), ...serie.map((x) => x * dec * 10)].map((x) => Number(x.toPrecision(3)));
  const exacte = candidats.find((x) => Math.abs(ecart(x, cible)) < 0.005);
  if (exacte) return [exacte];
  const dessous = Math.max(...candidats.filter((x) => x < cible));
  const dessus = Math.min(...candidats.filter((x) => x > cible));
  return [dessous, dessus].sort((a, b) => Math.abs(Math.log(a / cible)) - Math.abs(Math.log(b / cible)));
}

/** Texte de recherche chez un fournisseur. */
export function texteCommande(v: number, genre: Genre, designation = ""): string {
  const v_ = formaterValeur(v, genre).replace(/\s/g, " ");
  if (genre === "resistance") return `résistance ${v_} 1/4 W traversante`;
  if (genre === "inductance") return `inductance ${v_} traversante`;
  return /[ée]lectrolytique/i.test(designation) ? `condensateur électrolytique ${v_}` : `condensateur ${v_} traversant`;
}

export interface Combinaison {
  montage: "serie" | "parallele";
  a: FicheInventaire;
  b: FicheInventaire;
  va: number;
  vb: number;
  valeur: number;
  ecart: number;
}

const serie = (a: number, b: number) => a + b;
const parallele = (a: number, b: number) => (a * b) / (a + b);

/**
 * Mode « combiner des composants » : deux pièces du stock en série ou en parallèle, plus proches de la valeur
 * que la meilleure pièce seule. Résistances et inductances s'additionnent en série ; condensateurs en parallèle.
 * Pas d'électrolytique en série (polarité, tension) : le mode reste réservé à des cas simples.
 */
export function combinaisons(cible: number, genre: Genre, fiches: FicheInventaire[], max = 3, tolerance = genre === "resistance" ? 0.02 : 0.05): Combinaison[] {
  const pieces = fiches
    .filter((f) => genreFiche(f) === genre)
    .map((f) => ({ f, v: lireValeur(f.valeur, genre) }))
    .filter((x): x is { f: FicheInventaire; v: number } => x.v !== undefined && x.v > 0 && x.v < cible * 12 && x.v > cible / 12);
  const res: Combinaison[] = [];
  for (let i = 0; i < pieces.length; i++)
    for (let j = i; j < pieces.length; j++) {
      const A = pieces[i]!;
      const B = pieces[j]!;
      const polarise = /[ée]lectrolytique|tantale/i.test(`${A.f.nom} ${B.f.nom}`);
      for (const montage of ["serie", "parallele"] as const) {
        if (genre === "condensateur" && montage === "serie" && polarise) continue;
        const additif = (genre === "condensateur") === (montage === "parallele");
        const valeur = additif ? serie(A.v, B.v) : parallele(A.v, B.v);
        const e = ecart(valeur, cible);
        if (Math.abs(e) <= tolerance) res.push({ montage, a: A.f, b: B.f, va: A.v, vb: B.v, valeur, ecart: e });
      }
    }
  const seule = plusProches(cible, genre, fiches, 1)[0];
  const vus = new Set<string>();
  return res
    .filter((c) => !seule || Math.abs(c.ecart) < Math.abs(seule.ecart) - 1e-9)
    .sort((x, y) => Math.abs(x.ecart) - Math.abs(y.ecart) || Number(x.a.id !== x.b.id) - Number(y.a.id !== y.b.id))
    .filter((c) => {
      // deux fiches de même valeur (pièce à l'unité et lot) donnent la même combinaison : une seule suffit
      const cle = `${c.montage}|${[c.va, c.vb].map((v) => v.toPrecision(4)).sort().join("|")}`;
      if (vus.has(cle)) return false;
      vus.add(cle);
      return true;
    })
    .slice(0, max);
}

export const MARQUE_COMBINAISON = "combinaison voulue";

/**
 * Applique une combinaison : le composant devient la pièce A, une nouvelle pièce B (référence suivante) est ajoutée,
 * et la netlist est mise à jour (série : un net intermédiaire ; parallèle : B sur les mêmes nets que A).
 */
export function appliquerCombinaison(p: Projet, ref: string, k: Combinaison, prochaine: (prefixe: string) => string, maintenant = new Date()): Composant | undefined {
  const c = p.composants.find((x) => x.ref === ref);
  const genre = c ? genreDe(c) : null;
  if (!c || !genre) return undefined;
  const avant = [c.designation, c.valeur].filter(Boolean).join(" ");
  const nouvelle = (f: FicheInventaire, autre: string): Partial<Composant> => ({
    designation: `${f.nom.slice(0, 150)} (${k.montage === "serie" ? "en série" : "en parallèle"} avec ${autre}, ${MARQUE_COMBINAISON})`,
    source: "inventaire",
    inventaire_id: f.id,
    ...(f.valeur ? { valeur: f.valeur.slice(0, 60) } : {}),
  });
  const refB = prochaine(ref.replace(/\d+$/, ""));
  const b: Composant = { ref: refB, quantite: 1, ...(nouvelle(k.b, ref) as Omit<Composant, "ref" | "quantite">) };
  if (c.broches) b.broches = c.broches.map((x) => ({ ...x }));
  Object.assign(c, nouvelle(k.a, refB));
  if (!k.a.valeur) delete c.valeur;
  delete c.fiche_technique;
  delete c.dimensions;
  delete c.montage;
  p.composants.splice(p.composants.indexOf(c) + 1, 0, b);
  const broches = (c.broches ?? []).map((x) => x.numero);
  const relie = p.netlist.nets.some((n) => n.connexions.some((x) => x.ref === ref));
  if (relie && broches.length === 2) {
    const [b1, b2] = broches as [string, string];
    if (k.montage === "parallele") {
      for (const n of p.netlist.nets)
        for (const x of [...n.connexions]) if (x.ref === ref) n.connexions.push({ ref: refB, broche: x.broche });
    } else {
      const n2 = p.netlist.nets.find((n) => n.connexions.some((x) => x.ref === ref && x.broche === b2));
      if (n2) n2.connexions = n2.connexions.map((x) => (x.ref === ref && x.broche === b2 ? { ref: refB, broche: b2 } : x));
      p.netlist.nets.push({ nom: `${ref}_${refB}`, classe: "signal", connexions: [{ ref, broche: b2 }, { ref: refB, broche: b1 }] });
    }
  }
  const quoi = `${ref} (${avant}) → ${formaterValeur(k.va, genre)} ${k.montage === "serie" ? "en série avec" : "en parallèle avec"} ${refB} ${formaterValeur(k.vb, genre)} = ${formaterValeur(k.valeur, genre)}`;
  p.verifications.push({
    etape: "schema",
    statut: "a_verifier",
    message: relie ? `${quoi} : schéma mis à jour, refais le placement de la carte.` : `${quoi} : relie-les ainsi dans le schéma.`,
  });
  p.historique.push({ date: maintenant.toISOString(), etape: "pieces", action: `Combinaison : ${quoi}`, par: "membre" });
  return b;
}

export const nomGenre = (g: Genre) => NOM[g];
