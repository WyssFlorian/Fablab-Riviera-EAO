// Routage sur une grille fine, par recherche du plus court chemin (A*), côté cuivre (dessous).
// Chaque net est relié pastille après pastille ; une liaison qui ne passe pas devient un pont (fil à souder).
// En double face, une liaison qui ne passe pas dessous est d'abord tentée côté composants (dessus),
// de pastille traversante à pastille traversante (pas de via : les trous ne sont pas métallisés au Fablab).
// Le résultat est ensuite vérifié par le contrôle DRC exact : la grille n'est qu'une aide au tracé.
import type { Projet } from "./projet.ts";
import { composantsPlaces, largeurNet, netsSecteur, regles, type PastillePlacee, type Regles } from "./carte.ts";

export type Face = "dessous" | "dessus";

export interface Piste {
  net: string;
  largeur_mm: number;
  /** Dessous = côté cuivre habituel ; dessus = côté composants (double face seulement). */
  face: Face;
  points: [number, number][];
}

export interface Pont {
  net: string;
  de: [number, number];
  a: [number, number];
}

export interface ResultatRoutage {
  pistes: Piste[];
  ponts: Pont[];
  longueur: number;
  essais: number;
  /** Ordre des nets qui a donné ce résultat. */
  ordre?: string[];
  /** Carte 230 V : toutes les pistes ont tenu l'écart secteur (3 mm), pas seulement celles du secteur. */
  ecart_large?: boolean;
}

const DIRS: [number, number][] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];

class Tas {
  private cles: number[] = [];
  private vals: number[] = [];
  get taille(): number {
    return this.cles.length;
  }
  pousser(v: number, cle: number): void {
    const k = this.cles;
    const d = this.vals;
    k.push(cle);
    d.push(v);
    let i = k.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p]! <= cle) break;
      k[i] = k[p]!;
      d[i] = d[p]!;
      i = p;
    }
    k[i] = cle;
    d[i] = v;
  }
  tirer(): number {
    const k = this.cles;
    const d = this.vals;
    const haut = d[0]!;
    const cle = k.pop()!;
    const v = d.pop()!;
    if (k.length) {
      let i = 0;
      for (;;) {
        const a = 2 * i + 1;
        if (a >= k.length) break;
        const b = a + 1 < k.length && k[a + 1]! < k[a]! ? a + 1 : a;
        if (k[b]! >= cle) break;
        k[i] = k[b]!;
        d[i] = d[b]!;
        i = b;
      }
      k[i] = cle;
      d[i] = v;
    }
    return haut;
  }
}

interface Grille {
  g: number;
  nx: number;
  ny: number;
  /** 0 libre, k+1 cuivre du net k, -1 cuivre sans net. */
  cuivre: Int32Array;
}

function nouvelleGrille(W: number, H: number, g: number): Grille {
  const nx = Math.ceil(W / g) + 1;
  const ny = Math.ceil(H / g) + 1;
  return { g, nx, ny, cuivre: new Int32Array(nx * ny) };
}

function marquerDisque(G: Grille, x: number, y: number, r: number, val: number, aussi?: (i: number) => void): void {
  const { g, nx, ny } = G;
  const i0 = Math.max(0, Math.floor((x - r) / g));
  const i1 = Math.min(nx - 1, Math.ceil((x + r) / g));
  const j0 = Math.max(0, Math.floor((y - r) / g));
  const j1 = Math.min(ny - 1, Math.ceil((y + r) / g));
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const dx = i * g - x;
      const dy = j * g - y;
      if (dx * dx + dy * dy <= r * r) {
        const c = j * nx + i;
        G.cuivre[c] = val;
        aussi?.(c);
      }
    }
}

function distSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const l = vx * vx + vy * vy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l)) : 0;
  const dx = ax + t * vx - px;
  const dy = ay + t * vy - py;
  return Math.hypot(dx, dy);
}

function marquerSegment(G: Grille, a: [number, number], b: [number, number], r: number, val: number): void {
  const { g, nx, ny } = G;
  const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - r) / g));
  const i1 = Math.min(nx - 1, Math.ceil((Math.max(a[0], b[0]) + r) / g));
  const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - r) / g));
  const j1 = Math.min(ny - 1, Math.ceil((Math.max(a[1], b[1]) + r) / g));
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) if (distSegment(i * g, j * g, a[0], a[1], b[0], b[1]) <= r) G.cuivre[j * nx + i] = val;
}

/** Distance (approchée, chanfrein 3-4) de chaque case au cuivre « étranger ». */
function champDistance(G: Grille, etranger: (v: number) => boolean): Float32Array {
  const { nx, ny, g, cuivre } = G;
  const D = new Float32Array(nx * ny);
  const INF = 1e9;
  for (let c = 0; c < D.length; c++) D[c] = etranger(cuivre[c]!) ? 0 : INF;
  const d1 = g;
  const d2 = g * Math.SQRT2;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const c = j * nx + i;
      let v = D[c]!;
      if (i > 0) v = Math.min(v, D[c - 1]! + d1);
      if (j > 0) {
        v = Math.min(v, D[c - nx]! + d1);
        if (i > 0) v = Math.min(v, D[c - nx - 1]! + d2);
        if (i < nx - 1) v = Math.min(v, D[c - nx + 1]! + d2);
      }
      D[c] = v;
    }
  for (let j = ny - 1; j >= 0; j--)
    for (let i = nx - 1; i >= 0; i--) {
      const c = j * nx + i;
      let v = D[c]!;
      if (i < nx - 1) v = Math.min(v, D[c + 1]! + d1);
      if (j < ny - 1) {
        v = Math.min(v, D[c + nx]! + d1);
        if (i < nx - 1) v = Math.min(v, D[c + nx + 1]! + d2);
        if (i > 0) v = Math.min(v, D[c + nx - 1]! + d2);
      }
      D[c] = v;
    }
  return D;
}

/** Retire les points intermédiaires alignés. */
export function simplifier(points: [number, number][]): [number, number][] {
  const res: [number, number][] = [];
  for (const p of points) {
    if (res.length && Math.abs(res[res.length - 1]![0] - p[0]) < 1e-9 && Math.abs(res[res.length - 1]![1] - p[1]) < 1e-9) continue;
    while (res.length >= 2) {
      const a = res[res.length - 2]!;
      const b = res[res.length - 1]!;
      const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      if (Math.abs(cross) > 1e-9) break;
      res.pop();
    }
    res.push(p);
  }
  return res;
}

interface Contexte {
  W: number;
  H: number;
  r: Regles;
  pads: PastillePlacee[];
  nets: string[];
  largeurs: Map<string, number>;
  secteur: Set<string>;
  faces: 1 | 2;
}

/** Recherche A* depuis les cases de `arbre` vers une pastille pas encore reliée ; rend les cases du chemin ou null. */
function chercher(G: Grille, libre: Uint8Array, padDe: Int32Array, arbre: Uint8Array, pads: PastillePlacee[], relie: Uint8Array): { cellules: number[]; cout: number } | null {
  const { nx, ny, g } = G;
  const cibles = pads.filter((_, i) => !relie[i]);
  const h = (c: number) => {
    const x = (c % nx) * g;
    const y = Math.floor(c / nx) * g;
    let m = Infinity;
    for (const p of cibles) {
      const dx = Math.abs(p.x - x);
      const dy = Math.abs(p.y - y);
      m = Math.min(m, Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy) - p.diametre / 2);
    }
    return Math.max(0, m);
  };
  const N = nx * ny * 8;
  const cout = new Float32Array(N).fill(Infinity);
  const prec = new Int32Array(N).fill(-1);
  const tas = new Tas();
  for (let c = 0; c < nx * ny; c++)
    if (arbre[c])
      for (let d = 0; d < 8; d++) {
        cout[c * 8 + d] = 0;
        tas.pousser(c * 8 + d, h(c));
      }
  let fin = -1;
  let iterations = 0;
  while (tas.taille && iterations++ < 4_000_000) {
    const s = tas.tirer();
    const c = s >> 3;
    const d = s & 7;
    if (padDe[c]! >= 0 && !relie[padDe[c]!]) {
      fin = s;
      break;
    }
    const cs = cout[s]!;
    const i = c % nx;
    const j = (c - i) / nx;
    for (let nd = 0; nd < 8; nd++) {
      const [dx, dy] = DIRS[nd]!;
      const ni = i + dx;
      const nj = j + dy;
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
      const nc = nj * nx + ni;
      if (!libre[nc]) continue;
      if (dx && dy && (!libre[j * nx + ni] || !libre[nj * nx + i])) continue; // pas de diagonale qui frôle un obstacle
      const pas = (dx && dy ? Math.SQRT2 : 1) * g;
      const virage = nd === d || arbre[c] ? 0 : g * 0.6;
      const ns = nc * 8 + nd;
      const nouveau = cs + pas + virage;
      if (nouveau < cout[ns]!) {
        cout[ns] = nouveau;
        prec[ns] = s;
        tas.pousser(ns, nouveau + h(nc));
      }
    }
  }
  if (fin < 0) return null;
  const cellules: number[] = [];
  for (let s = fin; s >= 0; s = prec[s]!) cellules.push(s >> 3);
  return { cellules: cellules.reverse(), cout: cout[fin]! };
}

/** Une piste du dessus coûte plus cher (soudure des deux côtés) : elle n'est prise que si elle raccourcit nettement. */
const PENALITE_DESSUS = 3;

function routerUneFois(ctx: Contexte, ordre: string[], g: number): ResultatRoutage {
  // une grille par face ; les pastilles traversantes sont sur les deux faces
  const faces: Face[] = ctx.faces === 2 ? ["dessous", "dessus"] : ["dessous"];
  const grilles = faces.map(() => nouvelleGrille(ctx.W, ctx.H, g));
  const idx = new Map(ctx.nets.map((n, i) => [n, i]));
  const estSecteur = ctx.nets.map((n) => ctx.secteur.has(n));
  for (const G of grilles) for (const p of ctx.pads) marquerDisque(G, p.x, p.y, p.diametre / 2, p.net ? idx.get(p.net)! + 1 : -1);

  const pistes: Piste[] = [];
  const ponts: Pont[] = [];
  let longueur = 0;
  const { nx, ny } = grilles[0]!;

  for (const net of ordre) {
    const k = idx.get(net)!;
    const val = k + 1;
    const pads = ctx.pads.filter((p) => p.net === net);
    if (pads.length < 2) continue;
    const w = ctx.largeurs.get(net)!;
    const ecart = estSecteur[k] ? ctx.r.ecart_secteur_mm : ctx.r.ecart_mm;
    const marge = w / 2 + g;
    const bord = ctx.r.marge_bord_mm + w / 2;
    // cases libres pour ce net, calculées à la demande pour chaque face
    const zones: ({ libre: Uint8Array; padDe: Int32Array } | null)[] = faces.map(() => null);
    const zone = (f: number) => {
      if (zones[f]) return zones[f]!;
      const G = grilles[f]!;
      const Dtous = champDistance(G, (v) => v !== 0 && v !== val);
      const Dsect = estSecteur[k] ? null : champDistance(G, (v) => v > 0 && v !== val && estSecteur[v - 1]!);
      const libre = new Uint8Array(nx * ny);
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const c = j * nx + i;
          const x = i * g;
          const y = j * g;
          if (x < bord || y < bord || x > ctx.W - bord || y > ctx.H - bord) continue;
          if (Dtous[c]! < marge + ecart) continue;
          if (Dsect && Dsect[c]! < marge + ctx.r.ecart_secteur_mm) continue;
          libre[c] = 1;
        }
      // l'intérieur des pastilles du net est toujours accessible
      const padDe = new Int32Array(nx * ny).fill(-1);
      pads.forEach((p, i) =>
        marquerDisque(G, p.x, p.y, p.diametre / 2, val, (c) => {
          libre[c] = 1;
          padDe[c] = i;
        }),
      );
      return (zones[f] = { libre, padDe });
    };

    const relie = new Uint8Array(pads.length);
    // morceau déjà relié, sur chaque face : pastilles reliées et pistes de ce net sur cette face
    const arbres = faces.map(() => new Uint8Array(nx * ny));
    const ajouterPad = (i: number) => {
      relie[i] = 1;
      for (const a of arbres) marquerDisque(grilles[0]!, pads[i]!.x, pads[i]!.y, pads[i]!.diametre / 2, val, (c) => (a[c] = 1));
    };
    ajouterPad(0);

    while (relie.some((x) => !x)) {
      // d'abord dessous ; dessus seulement pour ce qui ne passe pas dessous
      // en double face, le dessus est pris aussi quand il évite un long détour dessous
      let trouve: { f: number; cellules: number[]; cout: number } | null = null;
      for (let f = 0; f < faces.length; f++) {
        const z = zone(f);
        const r = chercher(grilles[f]!, z.libre, z.padDe, arbres[f]!, pads, relie);
        if (!r) continue;
        const cout = f ? r.cout * PENALITE_DESSUS + 2 : r.cout;
        if (!trouve || cout < trouve.cout) trouve = { f, cellules: r.cellules, cout };
      }
      if (!trouve) {
        // pas de chemin : un pont vers la pastille la plus proche du morceau déjà relié
        let best: { a: PastillePlacee; b: number; d: number } | null = null;
        pads.forEach((q, i) => {
          if (relie[i]) return;
          for (const [ri, a] of pads.entries()) {
            if (!relie[ri]) continue;
            const dd = Math.hypot(a.x - q.x, a.y - q.y);
            if (!best || dd < best.d) best = { a, b: i, d: dd };
          }
        });
        const b = best as { a: PastillePlacee; b: number; d: number } | null;
        if (!b) break;
        ponts.push({ net, de: [b.a.x, b.a.y], a: [pads[b.b]!.x, pads[b.b]!.y] });
        ajouterPad(b.b);
        continue;
      }
      const { f, cellules } = trouve;
      const G = grilles[f]!;
      const { padDe } = zone(f);
      const pts: [number, number][] = cellules.map((c) => [(c % nx) * g, Math.floor(c / nx) * g]);
      const padFin = pads[padDe[cellules[cellules.length - 1]!]!]!;
      pts.push([padFin.x, padFin.y]);
      const debut = padDe[cellules[0]!]!;
      if (debut >= 0) pts.unshift([pads[debut]!.x, pads[debut]!.y]);
      const ligne = simplifier(pts.map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]));
      if (ligne.length >= 2) {
        pistes.push({ net, largeur_mm: w, face: faces[f]!, points: ligne });
        for (let i = 1; i < ligne.length; i++) {
          marquerSegment(G, ligne[i - 1]!, ligne[i]!, w / 2, val);
          longueur += Math.hypot(ligne[i]![0] - ligne[i - 1]![0], ligne[i]![1] - ligne[i - 1]![1]);
        }
      }
      for (const c of cellules) arbres[f]![c] = 1;
      ajouterPad(padDe[cellules[cellules.length - 1]!]!);
    }
  }
  return { pistes, ponts, longueur, essais: 1 };
}

function longueurEstimee(pads: PastillePlacee[]): number {
  if (pads.length < 2) return 0;
  // arbre couvrant minimal (Prim), distance de Manhattan
  const dans = new Set([0]);
  let total = 0;
  while (dans.size < pads.length) {
    let m = Infinity;
    let k = -1;
    for (const i of dans)
      pads.forEach((q, j) => {
        if (dans.has(j)) return;
        const d = Math.abs(q.x - pads[i]!.x) + Math.abs(q.y - pads[i]!.y);
        if (d < m) {
          m = d;
          k = j;
        }
      });
    dans.add(k);
    total += m;
  }
  return total;
}

const nbDessus = (r: ResultatRoutage) => r.pistes.filter((t) => t.face === "dessus").length;

/** Le moins de ponts, puis le moins de pistes dessus (à souder des deux côtés), puis le plus court. */
function meilleurQue(a: ResultatRoutage, b: ResultatRoutage): boolean {
  if (a.ponts.length !== b.ponts.length) return a.ponts.length < b.ponts.length;
  if (nbDessus(a) !== nbDessus(b)) return nbDessus(a) < nbDessus(b);
  return a.longueur < b.longueur - 1e-6;
}

/** Route toute la carte ; essaie plusieurs ordres de nets et garde le meilleur (le moins de ponts, puis le plus court). */
export function routerCarte(p: Projet, options: { grille?: number; budgetMs?: number; faces?: 1 | 2 } = {}): ResultatRoutage {
  const r = regles(p);
  const W = p.carte.largeur_mm ?? 0;
  const H = p.carte.hauteur_mm ?? 0;
  if (!W || !H) throw new Error("Dimensions de la carte inconnues : place d'abord les composants.");
  const pads = composantsPlaces(p).flatMap((c) => c.pastilles);
  const secteur = netsSecteur(p);
  const nets = [...new Set(pads.filter((x) => x.net).map((x) => x.net!))];
  const largeurs = new Map(nets.map((n) => [n, largeurNet(n, p, r, secteur)]));
  const ctx: Contexte = { W, H, r, pads, nets, largeurs, secteur, faces: options.faces ?? p.carte.faces ?? 1 };
  const lg = new Map(nets.map((n) => [n, longueurEstimee(pads.filter((x) => x.net === n))]));
  const parLongueur = [...nets].sort((a, b) => lg.get(a)! - lg.get(b)!);
  const ordres: string[][] = [
    parLongueur,
    [...parLongueur].reverse(),
    [...nets].sort((a, b) => Number(largeurs.get(b)! > r.piste_mm) - Number(largeurs.get(a)! > r.piste_mm) || lg.get(a)! - lg.get(b)!),
  ];
  // quelques mélanges reproductibles
  let graine = 7;
  const hasard = () => ((graine = (graine * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < 4; i++) ordres.push([...parLongueur].sort(() => hasard() - 0.5));

  const g = options.grille ?? 0.25;
  const budget = options.budgetMs ?? 4000;
  // Carte 230 V (Florian, 6.12.2026) : pistes à au moins ecart_secteur_mm (3 mm) les unes des autres partout
  // où c'est possible. On essaie d'abord avec cet écart pour toutes les pistes, et on ne garde l'écart normal
  // pour la basse tension que s'il évite des ponts.
  if (secteur.size && r.ecart_mm < r.ecart_secteur_mm) {
    const large = essayerOrdres({ ...ctx, r: { ...r, ecart_mm: r.ecart_secteur_mm } }, [...ordres], parLongueur, g, budget / 2);
    if (!large.ponts.length) return { ...large, ecart_large: true };
    const normal = essayerOrdres(ctx, ordres, parLongueur, g, budget / 2);
    return normal.ponts.length < large.ponts.length ? normal : { ...large, ecart_large: true };
  }
  return essayerOrdres(ctx, ordres, parLongueur, g, budget);
}

function essayerOrdres(ctx: Contexte, ordres: string[][], parLongueur: string[], g: number, budget: number): ResultatRoutage {
  const t0 = Date.now();
  let meilleur: ResultatRoutage | null = null;
  let essais = 0;
  // ordres à essayer : d'abord les nets en échec du meilleur essai (ils passent avant que la place soit prise)
  const vus = new Set<string>();
  const suivant = (): string[] | undefined => {
    if (meilleur?.ponts.length) {
      const echecs = [...new Set(meilleur.ponts.map((x) => x.net))];
      const base = meilleur.ordre ?? parLongueur;
      const o = [...echecs, ...base.filter((n) => !echecs.includes(n))];
      if (!vus.has(o.join("\u0000"))) return o;
    }
    return ordres.shift();
  };
  for (let ordre = suivant(); ordre; ordre = suivant()) {
    vus.add(ordre.join("\u0000"));
    const res = { ...routerUneFois(ctx, ordre, g), ordre };
    essais++;
    if (!meilleur || meilleurQue(res, meilleur)) meilleur = res;
    if (meilleur.ponts.length === 0 && essais >= 2) break;
    if (Date.now() - t0 > budget) break;
  }
  return { ...meilleur!, essais };
}
