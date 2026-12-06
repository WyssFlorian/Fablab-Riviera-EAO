// Étape 4 : géométrie de la carte et placement automatique des composants.
// Coordonnées en mm, vues de dessus, origine en bas à gauche de la carte (y vers le haut), comme le format de projet.
import type { Composant, Net, Projet } from "./projet.ts";
import { brochesVersPastilles, choisirEmpreinte, type Empreinte } from "./empreintes.ts";
import { familleSymbole, supportsTenus } from "./schema.ts";
import { concerneSecteur } from "./pre-etude.ts";

export interface Regles {
  piste_mm: number;
  piste_alim_mm: number;
  ecart_mm: number;
  ecart_secteur_mm: number;
  marge_bord_mm: number;
}

/** Valeurs de départ pour la gravure à l'outil en V (à confirmer par les essais du Fablab). */
export const REGLES_DEFAUT: Regles = { piste_mm: 0.8, piste_alim_mm: 1.2, ecart_mm: 0.4, ecart_secteur_mm: 3, marge_bord_mm: 1 };

export function regles(p: Projet): Regles {
  return { ...REGLES_DEFAUT, ...(p.carte.regles ?? {}) };
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface PastillePlacee {
  ref: string;
  /** Numéro de la pastille dans l'empreinte. */
  n: number;
  broche?: string;
  net?: string;
  x: number;
  y: number;
  diametre: number;
  percage: number;
}

export interface ComposantPlace {
  c: Composant;
  empreinte: Empreinte;
  x: number;
  y: number;
  rotation: number;
  pastilles: PastillePlacee[];
  /** Encombrement du corps et des pastilles, sur la carte. */
  boite: Rect;
}

function tourner(x: number, y: number, rotation: number): [number, number] {
  const a = (rotation * Math.PI) / 180;
  const c = Math.round(Math.cos(a) * 1e9) / 1e9;
  const s = Math.round(Math.sin(a) * 1e9) / 1e9;
  return [x * c - y * s, x * s + y * c];
}

/** Les empreintes sont dessinées avec y vers le bas (comme une fiche technique) : on retourne y pour la carte. */
function versCarte(px: number, py: number, x: number, y: number, rotation: number): [number, number] {
  const [rx, ry] = tourner(px, -py, rotation);
  return [x + rx, y + ry];
}

export function placerComposant(c: Composant, x: number, y: number, rotation: number, netDe: Map<string, Net>, empreinte = choisirEmpreinte(c)): ComposantPlace {
  const broches = brochesVersPastilles(c, empreinte);
  const brocheDe = new Map<number, string>();
  for (const [b, pad] of broches) brocheDe.set(pad.n, b);
  const pastilles = empreinte.pastilles.map((pad) => {
    const [px, py] = versCarte(pad.x, pad.y, x, y, rotation);
    const broche = brocheDe.get(pad.n);
    const pp: PastillePlacee = { ref: c.ref, n: pad.n, x: arrondi(px), y: arrondi(py), diametre: pad.diametre, percage: pad.percage };
    if (broche !== undefined) {
      pp.broche = broche;
      const net = netDe.get(`${c.ref}:${broche}`);
      if (net) pp.net = net.nom;
    }
    return pp;
  });
  const coins = [
    [empreinte.corps.x0, empreinte.corps.y0],
    [empreinte.corps.x1, empreinte.corps.y0],
    [empreinte.corps.x0, empreinte.corps.y1],
    [empreinte.corps.x1, empreinte.corps.y1],
  ].map(([a, b]) => versCarte(a!, b!, x, y, rotation));
  const xs = [...coins.map((k) => k[0]), ...pastilles.flatMap((p) => [p.x - p.diametre / 2, p.x + p.diametre / 2])];
  const ys = [...coins.map((k) => k[1]), ...pastilles.flatMap((p) => [p.y - p.diametre / 2, p.y + p.diametre / 2])];
  return { c, empreinte, x, y, rotation, pastilles, boite: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } };
}

export function arrondi(v: number, pas = 1e-4): number {
  return Math.round(v / pas) * pas;
}

export function indexNets(p: Projet): Map<string, Net> {
  const m = new Map<string, Net>();
  for (const n of p.netlist.nets) for (const x of n.connexions) m.set(`${x.ref}:${x.broche}`, n);
  return m;
}

/**
 * Composants du schéma (avec broches) qui vont sur la carte. Un fusible tenu par un porte-fusible
 * n'a pas d'empreinte à lui (c'est le porte-fusible qui est soudé) ; un support de circuit intégré
 * prend la place du circuit, qui ne compte qu'une fois.
 */
export function composantsCarte(p: Projet): Composant[] {
  const ecartes = new Set<string>();
  for (const [support, tenu] of supportsTenus(p)) ecartes.add(/fusible/i.test(tenu.designation) || /^F\d/.test(tenu.ref) ? tenu.ref : support);
  return p.composants.filter((c) => c.broches?.length && !ecartes.has(c.ref));
}

/** Composants placés d'après p.carte.placements (ceux sans placement sont ignorés). */
export function composantsPlaces(p: Projet): ComposantPlace[] {
  const netDe = indexNets(p);
  const parRef = new Map(composantsCarte(p).map((c) => [c.ref, c]));
  const res: ComposantPlace[] = [];
  for (const pl of p.carte.placements) {
    const c = parRef.get(pl.ref);
    if (c) res.push(placerComposant(c, pl.x, pl.y, pl.rotation ?? 0, netDe));
  }
  return res;
}

/** Nets du secteur 230 V : par leur nom, ou reliés à un fusible. */
export function netsSecteur(p: Projet): Set<string> {
  const res = new Set<string>();
  if (!concerneSecteur(p)) return res;
  const fusibles = new Set(p.composants.filter((c) => /^F\d/.test(c.ref)).map((c) => c.ref));
  for (const n of p.netlist.nets) {
    // AC1, AC2 au secondaire d'un transformateur : c'est de la basse tension alternative
    const secondaire = /^(AC|VAC)/i.test(n.nom) && n.connexions.some((x) => /sec/i.test(p.composants.find((c) => c.ref === x.ref)?.broches?.find((b) => b.numero === x.broche)?.nom ?? ""));
    if ((/^(L|N|PE|PHASE|NEUTRE|TERRE|LIGNE|AC\w*|VAC\w*|230\w*|SECTEUR\w*|MAINS\w*)(_\d+)?$/i.test(n.nom) && !secondaire) || n.connexions.some((x) => fusibles.has(x.ref))) res.add(n.nom);
  }
  // Le secteur passe aussi par les contacts d'un relais (COM, NO, NC) et par les autres bornes d'un bornier secteur.
  const contact = (ref: string, broche: string) => {
    const c = p.composants.find((x) => x.ref === ref);
    if (!c) return false;
    if (/^(J|X|P|XT|TB|CN)\d/.test(ref)) return true;
    const nom = c.broches?.find((b) => b.numero === broche)?.nom ?? broche;
    return /^K\d/.test(ref) && /^(COM|NO|NC|C|11|12|14)$/i.test(nom);
  };
  for (let change = true; change; ) {
    change = false;
    const refs = new Set(p.netlist.nets.filter((n) => res.has(n.nom)).flatMap((n) => n.connexions.filter((x) => contact(x.ref, x.broche)).map((x) => x.ref)));
    for (const n of p.netlist.nets)
      if (!res.has(n.nom) && n.connexions.some((x) => refs.has(x.ref) && contact(x.ref, x.broche))) {
        res.add(n.nom);
        change = true;
      }
  }
  return res;
}

export function estAlim(n: Net | undefined): boolean {
  return !!n && (n.classe === "alimentation" || n.classe === "masse");
}

/** Largeur de piste d'un net selon les règles. */
export function largeurNet(nom: string, p: Projet, r = regles(p), secteur = netsSecteur(p)): number {
  const n = p.netlist.nets.find((x) => x.nom === nom);
  const base = estAlim(n) ? r.piste_alim_mm : r.piste_mm;
  return secteur.has(nom) ? Math.max(base, 1.5) : base;
}

// ---------------------------------------------------------------------------
// Placement automatique

const ESPACE = 2.2; // espace libre entre deux composants, pour laisser passer une piste
const PAS_GRILLE = 1.27;

function chevauche(a: Rect, b: Rect, marge: number): boolean {
  return a.x0 < b.x1 + marge && b.x0 < a.x1 + marge && a.y0 < b.y1 + marge && b.y0 < a.y1 + marge;
}

export interface ResultatPlacement {
  largeur: number;
  hauteur: number;
  placements: Projet["carte"]["placements"];
  /** Composants qui n'ont pas trouvé de place (carte trop petite). */
  horsCarte: string[];
}

/**
 * Place les composants un par un : le plus relié d'abord, puis chaque suivant là où ses liaisons
 * vers les composants déjà posés sont les plus courtes. Connecteurs, borniers et fusibles vont au bord.
 */
export function placerAutomatiquement(p: Projet, r = regles(p)): ResultatPlacement {
  const comps = composantsCarte(p);
  const netDe = indexNets(p);
  const empreintes = new Map(comps.map((c) => [c.ref, choisirEmpreinte(c)]));
  const fixe = p.besoins.contraintes.largeur_max_mm && p.besoins.contraintes.hauteur_max_mm;
  const marge = r.marge_bord_mm + 1;

  const surfaces = comps.map((c) => {
    const b = placerComposant(c, 0, 0, 0, netDe, empreintes.get(c.ref)).boite;
    return (b.x1 - b.x0 + ESPACE) * (b.y1 - b.y0 + ESPACE);
  });
  const aire = surfaces.reduce((a, b) => a + b, 0) * 2.4;
  let W = fixe ? p.besoins.contraintes.largeur_max_mm! : Math.max(30, Math.sqrt((aire * 4) / 3));
  let H = fixe ? p.besoins.contraintes.hauteur_max_mm! : Math.max(24, W * 0.75);

  const liens = (ref: string) => new Set(comps.filter((c) => c.ref !== ref).filter((c) => p.netlist.nets.some((n) => n.connexions.some((x) => x.ref === ref) && n.connexions.some((x) => x.ref === c.ref))).map((c) => c.ref));
  const voisins = new Map(comps.map((c) => [c.ref, liens(c.ref)]));
  const auBord = (c: Composant) => ["J", "BT", "F", "M"].includes(familleSymbole(c));

  for (let essai = 0; essai < 6; essai++) {
    const poses: ComposantPlace[] = [];
    const horsCarte: string[] = [];
    const reste = [...comps];
    while (reste.length) {
      // le prochain : le plus relié aux composants posés, puis le plus de broches
      reste.sort((a, b) => {
        const la = [...voisins.get(a.ref)!].filter((x) => poses.some((q) => q.c.ref === x)).length;
        const lb = [...voisins.get(b.ref)!].filter((x) => poses.some((q) => q.c.ref === x)).length;
        return lb - la || (b.broches?.length ?? 0) - (a.broches?.length ?? 0) || a.ref.localeCompare(b.ref, "fr", { numeric: true });
      });
      const c = reste.shift()!;
      const e = empreintes.get(c.ref)!;
      let meilleur: { cp: ComposantPlace; cout: number } | null = null;
      for (const rot of [0, 90, 180, 270]) {
        const modele = placerComposant(c, 0, 0, rot, netDe, e);
        const bw = modele.boite;
        for (let gx = marge - bw.x0; gx + bw.x1 <= W - marge + 1e-9; gx += PAS_GRILLE) {
          for (let gy = marge - bw.y0; gy + bw.y1 <= H - marge + 1e-9; gy += PAS_GRILLE) {
            const boite = { x0: bw.x0 + gx, y0: bw.y0 + gy, x1: bw.x1 + gx, y1: bw.y1 + gy };
            if (poses.some((q) => chevauche(q.boite, boite, ESPACE))) continue;
            let cout = 0;
            const pads = modele.pastilles.map((pp) => ({ ...pp, x: pp.x + gx, y: pp.y + gy }));
            for (const pp of pads) {
              if (!pp.net) continue;
              const autres = poses.flatMap((q) => q.pastilles).filter((q) => q.net === pp.net);
              if (!autres.length) continue;
              const d = Math.min(...autres.map((q) => Math.abs(q.x - pp.x) + Math.abs(q.y - pp.y)));
              cout += d;
            }
            if (!poses.length) cout = Math.abs((boite.x0 + boite.x1) / 2 - W / 2) + Math.abs((boite.y0 + boite.y1) / 2 - H / 2);
            if (auBord(c)) cout += 1.5 * Math.min(boite.x0, boite.y0, W - boite.x1, H - boite.y1);
            if (rot % 180) cout += 0.01; // à coût égal, garder l'orientation de la fiche technique
            if (!meilleur || cout < meilleur.cout - 1e-9) meilleur = { cp: placerComposant(c, arrondi(gx, 0.001), arrondi(gy, 0.001), rot, netDe, e), cout };
          }
        }
      }
      if (meilleur) poses.push(meilleur.cp);
      else horsCarte.push(c.ref);
    }
    if (horsCarte.length && !fixe && essai < 5) {
      W *= 1.2;
      H *= 1.2;
      continue;
    }
    // Carte libre : on la resserre autour des composants.
    if (!fixe && poses.length) {
      const x0 = Math.min(...poses.map((q) => q.boite.x0));
      const y0 = Math.min(...poses.map((q) => q.boite.y0));
      const x1 = Math.max(...poses.map((q) => q.boite.x1));
      const y1 = Math.max(...poses.map((q) => q.boite.y1));
      const bord = r.marge_bord_mm + 2;
      W = Math.ceil(x1 - x0 + 2 * bord);
      H = Math.ceil(y1 - y0 + 2 * bord);
      const dx = bord - x0 + (W - (x1 - x0 + 2 * bord)) / 2;
      const dy = bord - y0 + (H - (y1 - y0 + 2 * bord)) / 2;
      for (const q of poses) {
        q.x += dx;
        q.y += dy;
      }
    }
    return {
      largeur: arrondi(W, 0.01),
      hauteur: arrondi(H, 0.01),
      placements: poses.map((q) => ({ ref: q.c.ref, x: arrondi(q.x, 0.001), y: arrondi(q.y, 0.001), rotation: q.rotation })),
      horsCarte,
    };
  }
  throw new Error("placement impossible");
}
