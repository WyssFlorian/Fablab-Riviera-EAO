// G-code pour la CNC Wegstr du Fablab, calculé dans la page (jamais écrit par l'IA).
// Même méthode que le moteur de l'atelier (carte du canon, gravée avec succès) :
// isolation à la fraise V autour du cuivre gonflé, perçages un fichier par foret, détourage avec attaches.
//
// Repère machine : X+ vers la droite, Y+ vers l'arrière, X0 Y0 au coin avant gauche de la plaque, Z0 sur le cuivre (palpeur).
// La face usinée est toujours en haut : la face du dessous (cuivre habituel) est donc vue en miroir gauche-droite,
// x_machine = largeur - x ; la face du dessus (double face) est usinée telle quelle, x_machine = x.
// Double face : deux trous de repère sur l'axe de retournement (x = largeur / 2), hors de la carte ;
// on retourne la plaque gauche-droite sur deux goupilles, sans refaire X0 Y0.
//
// Logiciel « Wegstr CNC » : seulement G0 G1 G2 G3 G4 G73 G81–G83 M0 M2 M3 M5 M6 M30 ; pas de commentaire,
// ni G21, ni G90, ni G17, ni S, ni T. Chaque fichier commence par « G0 Z2.00 » / « M3 »
// et finit par « G0 Z2.00 » / « M5 » / « G0 X0 Y0 » / « M30 ». Avance jamais au-delà de 170 mm/min.
import type { Projet } from "./projet.ts";
import { composantsPlaces, toutesPastilles, netsSecteur, regles, trousFixation, type PastillePlacee } from "./carte.ts";
import { distSegments } from "./drc.ts";

export interface ReglagesCNC {
  /** Largeur de coupe de la fraise V à la profondeur choisie (mm). */
  v_largeur: number;
  /** Profondeur d'isolation (mm, négative). */
  iso_z: number;
  /** Passes d'isolation, recouvrement 20 %. */
  iso_passes: number;
  /** Avance en coupe (mm/min, plafonnée à 170). */
  avance_xy: number;
  /** Avance de plongée (mm/min). */
  avance_z: number;
  z_securite: number;
  /** Profondeur de perçage : époxy 1,5 mm + marge. */
  percage_z: number;
  fraise_detourage: number;
  detourage_z: number;
  detourage_passe: number;
  /** 4 attaches au milieu des côtés. */
  attache_largeur: number;
  attache_z: number;
  /** Double face : distance des trous de repère au bord de la carte, et leur diamètre. */
  repere_marge: number;
  repere_diametre: number;
  /** Profondeur des trous de repère : traversent la plaque et entrent dans la planche martyre. */
  repere_z: number;
}

/** Valeurs éprouvées sur la Wegstr de l'atelier (canon, rév. 3) ; repères double face à confirmer par un essai. */
export const REGLAGES_CNC: ReglagesCNC = {
  v_largeur: 0.2,
  iso_z: -0.08,
  iso_passes: 2,
  avance_xy: 120,
  avance_z: 40,
  z_securite: 2,
  percage_z: -1.8,
  fraise_detourage: 1,
  detourage_z: -1.7,
  detourage_passe: 0.35,
  attache_largeur: 1.5,
  attache_z: -1.2,
  repere_marge: 5,
  repere_diametre: 1,
  repere_z: -2.5,
};

/** Bornes de chaque réglage : au-delà, la fraise casse, la machine frotte la plaque ou le calcul ne finit pas. */
export const LIMITES_CNC: Record<keyof ReglagesCNC, { min: number; max: number; libelle: string }> = {
  v_largeur: { min: 0.05, max: 1, libelle: "Largeur de la fraise V au fond" },
  iso_z: { min: -0.5, max: -0.02, libelle: "Profondeur d'isolation" },
  iso_passes: { min: 1, max: 6, libelle: "Passes d'isolation" },
  avance_xy: { min: 20, max: 170, libelle: "Avance" },
  avance_z: { min: 5, max: 170, libelle: "Avance de plongée" },
  z_securite: { min: 1, max: 20, libelle: "Hauteur de sécurité" },
  percage_z: { min: -3, max: -1, libelle: "Profondeur de perçage" },
  fraise_detourage: { min: 0.5, max: 3, libelle: "Diamètre de la fraise de détourage" },
  detourage_z: { min: -3, max: -1, libelle: "Profondeur de détourage" },
  detourage_passe: { min: 0.05, max: 1, libelle: "Profondeur par passe de détourage" },
  attache_largeur: { min: 0, max: 10, libelle: "Largeur des attaches" },
  attache_z: { min: -3, max: 0, libelle: "Profondeur aux attaches" },
  repere_marge: { min: 1, max: 30, libelle: "Distance des trous de repère" },
  repere_diametre: { min: 0.5, max: 4, libelle: "Diamètre des trous de repère" },
  repere_z: { min: -5, max: -1, libelle: "Profondeur des trous de repère" },
};

/** Contrôles manuels de l'étape 5 (cases à cocher). */
export const CONTROLES_CNC = {
  plaque: "Plaque collée à plat sur la martyre, cuivre en haut",
  air: "Premier fichier essayé dans l'air (Z0 pris 10 mm au-dessus de la plaque)",
  surface: "Relevé de surface fait avant chaque isolation",
  goupilles: "Double face : plaque retournée sur les deux goupilles, X0 Y0 inchangés",
  multimetre: "Carte gravée contrôlée au multimètre : pas de court-circuit entre pistes voisines",
};

export const AVANCE_MAX = 170;
export const INSTRUCTIONS_WEGSTR = new Set(["G0", "G1", "G2", "G3", "G4", "G73", "G81", "G82", "G83", "M0", "M2", "M3", "M5", "M6", "M30"]);

type P = [number, number];

/** Nombre sans zéros inutiles, comme le moteur de l'atelier (« 0.08 », « -1.8 », « 120 »). */
export function n3(v: number): string {
  const s = v.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
  return s === "-0" || s === "" ? "0" : s;
}

class GCode {
  readonly l: string[];
  private readonly r: ReglagesCNC;
  constructor(r: ReglagesCNC) {
    this.r = r;
    this.l = [`G0 Z${r.z_securite.toFixed(2)}`, "M3"];
  }
  rapide(x: number, y: number): void {
    this.l.push(`G0 X${n3(x)} Y${n3(y)}`);
  }
  descendre(z: number, avance = this.r.avance_z): void {
    this.l.push(`G1 Z${n3(z)} F${n3(Math.min(avance, AVANCE_MAX))}`);
  }
  monter(): void {
    this.l.push(`G0 Z${this.r.z_securite.toFixed(2)}`);
  }
  ligne(x: number, y: number, z?: number): void {
    this.l.push(`G1 X${n3(x)} Y${n3(y)}${z !== undefined ? ` Z${n3(z)}` : ""} F${n3(Math.min(this.r.avance_xy, AVANCE_MAX))}`);
  }
  fin(): string {
    this.l.push(`G0 Z${this.r.z_securite.toFixed(2)}`, "M5", "G0 X0 Y0", "M30");
    return this.l.join("\n") + "\n";
  }
}

// ------------------------------------------------------------------ géométrie du cuivre

interface Disque {
  x: number;
  y: number;
  r: number;
}
interface Capsule {
  a: P;
  b: P;
  r: number;
}

function distSegment(px: number, py: number, a: P, b: P): number {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const l = vx * vx + vy * vy;
  const t = l ? Math.max(0, Math.min(1, ((px - a[0]) * vx + (py - a[1]) * vy) / l)) : 0;
  return Math.hypot(a[0] + t * vx - px, a[1] + t * vy - py);
}

export type FaceCuivre = "dessous" | "dessus";

/** Cuivre d'une face : toutes les pastilles (traversantes) et les pistes de cette face. */
function cuivreFace(p: Projet, face: FaceCuivre, garder: (net: string | undefined) => boolean = () => true): { disques: Disque[]; capsules: Capsule[] } {
  const pads = toutesPastilles(p).filter((q) => garder(q.net));
  const disques = pads.map((q) => ({ x: q.x, y: q.y, r: q.diametre / 2 }));
  const capsules: Capsule[] = [];
  for (const t of p.carte.pistes) {
    if ((t.face ?? "dessous") !== face || !garder(t.net)) continue;
    for (let i = 1; i < t.points.length; i++) capsules.push({ a: t.points[i - 1] as P, b: t.points[i] as P, r: t.largeur_mm / 2 });
  }
  return { disques, capsules };
}

/**
 * Contours du cuivre gonflé de `decalage`, limité à la carte (retrait de 0,05 mm), en coordonnées du projet.
 * Champ de distance signé sur une grille fine, puis courbes de niveau (marching squares) avec interpolation.
 */
export function contoursIsolation(p: Projet, face: FaceCuivre, decalage: number, pas = 0.05, zone?: { nets: Set<string>; eviter: number }): P[][] {
  const W = p.carte.largeur_mm ?? 0;
  const H = p.carte.hauteur_mm ?? 0;
  const nx = Math.ceil(W / pas) + 3;
  const ny = Math.ceil(H / pas) + 3;
  // 40 × 40 cm au pas de 0,05 mm : bien au-delà de la Wegstr, et la mémoire du navigateur suit encore
  if (!(nx * ny <= 64e6)) throw new Error(`Carte de ${W} × ${H} mm : trop grande pour calculer le G-code. Réduis-la à l'étape 4.`);
  const X = (i: number) => (i - 1) * pas;
  const Y = (j: number) => (j - 1) * pas;
  const f = champCuivre(cuivreFace(p, face, zone ? (n) => zone.nets.has(n ?? "") : undefined), decalage, pas, nx, ny, X, Y, 3 * pas);
  if (zone) {
    // fraisage d'isolement 230 V : la fraise reste à `eviter` du reste du cuivre (basse tension)
    const autre = champCuivre(cuivreFace(p, face, (n) => !zone.nets.has(n ?? "")), zone.eviter, pas, nx, ny, X, Y, zone.eviter + 3 * pas);
    for (let c = 0; c < f.length; c++) if (-autre[c]! > f[c]!) f[c] = -autre[c]!;
  }
  // intersection avec la carte : max des deux champs
  const m = 0.05;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const b = Math.max(m - X(i), X(i) - (W - m), m - Y(j), Y(j) - (H - m));
      const c = j * nx + i;
      if (b > f[c]!) f[c] = b;
    }
  return niveauZero(f, nx, ny, X, Y);
}

/** Champ de distance signé au cuivre gonflé de `decalage` (négatif dedans), calculé jusqu'à `portee` au-delà. */
function champCuivre({ disques, capsules }: { disques: Disque[]; capsules: Capsule[] }, decalage: number, pas: number, nx: number, ny: number, X: (i: number) => number, Y: (j: number) => number, portee: number): Float32Array {
  const INF = 1e6;
  const f = new Float32Array(nx * ny).fill(INF);
  const borner = (x0: number, x1: number, y0: number, y1: number) => [
    Math.max(0, Math.floor(x0 / pas)),
    Math.min(nx - 1, Math.ceil(x1 / pas) + 2),
    Math.max(0, Math.floor(y0 / pas)),
    Math.min(ny - 1, Math.ceil(y1 / pas) + 2),
  ] as const;
  for (const d of disques) {
    const R = d.r + decalage + portee;
    const [i0, i1, j0, j1] = borner(d.x - R, d.x + R, d.y - R, d.y + R);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const v = Math.hypot(X(i) - d.x, Y(j) - d.y) - d.r - decalage;
        const c = j * nx + i;
        if (v < f[c]!) f[c] = v;
      }
  }
  for (const s of capsules) {
    const R = s.r + decalage + portee;
    const [i0, i1, j0, j1] = borner(Math.min(s.a[0], s.b[0]) - R, Math.max(s.a[0], s.b[0]) + R, Math.min(s.a[1], s.b[1]) - R, Math.max(s.a[1], s.b[1]) + R);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const v = distSegment(X(i), Y(j), s.a, s.b) - s.r - decalage;
        const c = j * nx + i;
        if (v < f[c]!) f[c] = v;
      }
  }
  return f;
}

/** Courbes de niveau 0 du champ (marching squares), assemblées en anneaux fermés. */
function niveauZero(f: Float32Array, nx: number, ny: number, X: (i: number) => number, Y: (j: number) => number): P[][] {
  // sommets des segments repérés par l'arête de grille qu'ils coupent : clé unique par arête
  const cleH = (i: number, j: number) => 2 * (j * nx + i); // arête horizontale (i,j)-(i+1,j)
  const cleV = (i: number, j: number) => 2 * (j * nx + i) + 1; // arête verticale (i,j)-(i,j+1)
  const point = new Map<number, P>();
  const interp = (k: number): P => {
    let pt = point.get(k);
    if (pt) return pt;
    const c = k >> 1;
    const i = c % nx;
    const j = (c - i) / nx;
    const a = f[c]!;
    if (k & 1) {
      const b = f[c + nx]!;
      pt = [X(i), Y(j) + ((Y(j + 1) - Y(j)) * a) / (a - b)];
    } else {
      const b = f[c + 1]!;
      pt = [X(i) + ((X(i + 1) - X(i)) * a) / (a - b), Y(j)];
    }
    point.set(k, pt);
    return pt;
  };
  const suivant = new Map<number, number>();
  const lier = (a: number, b: number) => suivant.set(a, b);
  for (let j = 0; j < ny - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const c = j * nx + i;
      // dedans = cuivre gonflé (valeur négative) ; segments orientés, dedans à gauche
      const v0 = f[c]! < 0 ? 1 : 0; // (i, j)
      const v1 = f[c + 1]! < 0 ? 1 : 0; // (i+1, j)
      const v2 = f[c + nx + 1]! < 0 ? 1 : 0; // (i+1, j+1)
      const v3 = f[c + nx]! < 0 ? 1 : 0; // (i, j+1)
      const cas = v0 | (v1 << 1) | (v2 << 2) | (v3 << 3);
      if (cas === 0 || cas === 15) continue;
      const bas = cleH(i, j);
      const droite = cleV(i + 1, j);
      const haut = cleH(i, j + 1);
      const gauche = cleV(i, j);
      switch (cas) {
        case 1: lier(gauche, bas); break;
        case 2: lier(bas, droite); break;
        case 3: lier(gauche, droite); break;
        case 4: lier(droite, haut); break;
        case 5: lier(gauche, haut); lier(droite, bas); break;
        case 6: lier(bas, haut); break;
        case 7: lier(gauche, haut); break;
        case 8: lier(haut, gauche); break;
        case 9: lier(haut, bas); break;
        case 10: lier(haut, droite); lier(bas, gauche); break;
        case 11: lier(haut, droite); break;
        case 12: lier(droite, gauche); break;
        case 13: lier(droite, bas); break;
        case 14: lier(bas, gauche); break;
      }
    }
  const anneaux: P[][] = [];
  const vus = new Set<number>();
  for (const depart of suivant.keys()) {
    if (vus.has(depart)) continue;
    const anneau: P[] = [];
    let k: number | undefined = depart;
    while (k !== undefined && !vus.has(k)) {
      vus.add(k);
      anneau.push(interp(k));
      k = suivant.get(k);
    }
    // les anneaux minuscules viennent des pincements entre deux cuivres presque jointifs : rien à graver
    const perimetre = anneau.reduce((t, q, i) => t + Math.hypot(q[0] - anneau[(i + 1) % anneau.length]![0], q[1] - anneau[(i + 1) % anneau.length]![1]), 0);
    if (anneau.length >= 3 && perimetre >= 0.5) {
      anneau.push(anneau[0]!);
      anneaux.push(simplifierAnneau(anneau, 0.01));
    }
  }
  return anneaux;
}

/** Douglas-Peucker : retire les points à moins de `tol` mm de la ligne. */
function simplifierAnneau(pts: P[], tol: number): P[] {
  if (pts.length <= 3) return pts;
  const garde = new Uint8Array(pts.length);
  garde[0] = 1;
  garde[pts.length - 1] = 1;
  const pile: [number, number][] = [[0, pts.length - 1]];
  // un anneau fermé : le premier et le dernier point sont égaux, on coupe d'abord au point le plus éloigné
  let loin = 0;
  let dmax = -1;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.hypot(pts[i]![0] - pts[0]![0], pts[i]![1] - pts[0]![1]);
    if (d > dmax) {
      dmax = d;
      loin = i;
    }
  }
  if (loin) {
    garde[loin] = 1;
    pile.length = 0;
    pile.push([0, loin], [loin, pts.length - 1]);
  }
  while (pile.length) {
    const [a, b] = pile.pop()!;
    let k = -1;
    let d = tol;
    for (let i = a + 1; i < b; i++) {
      const di = distSegment(pts[i]![0], pts[i]![1], pts[a]!, pts[b]!);
      if (di > d) {
        d = di;
        k = i;
      }
    }
    if (k >= 0) {
      garde[k] = 1;
      pile.push([a, k], [k, b]);
    }
  }
  return pts.filter((_, i) => garde[i]);
}

export interface DefautIsolation {
  face: FaceCuivre;
  /** Les deux nets qui resteraient reliés par le cuivre. */
  a: string;
  b: string;
  /** Place entre les deux cuivres (mm). */
  ecart: number;
  x: number;
  y: number;
}

/**
 * Nets que l'isolation ne séparerait pas : la fraise V (à la largeur réglée) ne passe pas entre leurs cuivres,
 * leurs contours se confondent et aucun trajet ne les coupe. Le plus petit écart de chaque paire de nets, au pas
 * de la grille près (0,05 mm). Une pastille sans net compte comme un net à part.
 */
export function defautsIsolation(p: Projet, r: ReglagesCNC = reglagesCNC(p)): DefautIsolation[] {
  const pire = new Map<string, DefautIsolation>();
  const besoin = r.v_largeur + 0.05 - 1e-6;
  const faces: FaceCuivre[] = p.carte.faces === 2 && p.carte.pistes.some((t) => t.face === "dessus") ? ["dessous", "dessus"] : ["dessous"];
  for (const face of faces) {
    const formes: { net: string; a: P; b: P; r: number }[] = toutesPastilles(p).map((q) => ({ net: q.net ?? `pastille ${q.ref}.${q.broche ?? q.n}`, a: [q.x, q.y], b: [q.x, q.y], r: q.diametre / 2 }));
    for (const t of p.carte.pistes) {
      if ((t.face ?? "dessous") !== face) continue;
      for (let i = 1; i < t.points.length; i++) formes.push({ net: t.net, a: t.points[i - 1] as P, b: t.points[i] as P, r: t.largeur_mm / 2 });
    }
    const boites = formes.map((f) => [Math.min(f.a[0], f.b[0]) - f.r, Math.min(f.a[1], f.b[1]) - f.r, Math.max(f.a[0], f.b[0]) + f.r, Math.max(f.a[1], f.b[1]) + f.r] as const);
    for (let i = 0; i < formes.length; i++)
      for (let j = i + 1; j < formes.length; j++) {
        const f = formes[i]!;
        const g = formes[j]!;
        const u = boites[i]!;
        const v = boites[j]!;
        if (f.net === g.net || u[0] - v[2] >= besoin || v[0] - u[2] >= besoin || u[1] - v[3] >= besoin || v[1] - u[3] >= besoin) continue;
        const ecart = Math.max(0, distSegments(f.a, f.b, g.a, g.b) - f.r - g.r);
        if (ecart >= besoin) continue;
        const [a, b] = [f.net, g.net].sort() as [string, string];
        const cle = `${face}|${a}|${b}`;
        if (ecart < (pire.get(cle)?.ecart ?? Infinity)) pire.set(cle, { face, a, b, ecart, x: Math.min(u[2], v[2]), y: Math.min(u[3], v[3]) });
      }
  }
  return [...pire.values()].sort((x, y) => x.ecart - y.ecart);
}

// ------------------------------------------------------------------ fichiers G-code

export function isolation(p: Projet, r: ReglagesCNC, face: FaceCuivre = "dessous"): string {
  const W = p.carte.largeur_mm ?? 0;
  const mx = (x: number) => (face === "dessous" ? W - x : x);
  const g = new GCode(r);
  for (let k = 0; k < r.iso_passes; k++) {
    const decalage = r.v_largeur / 2 + k * r.v_largeur * 0.8;
    for (const anneau of contoursIsolation(p, face, decalage)) {
      g.rapide(mx(anneau[0]![0]), anneau[0]![1]);
      g.descendre(r.iso_z);
      for (const [x, y] of anneau.slice(1)) g.ligne(mx(x), y);
      g.monter();
    }
  }
  return g.fin();
}

/**
 * Carte 230 V (Florian, 6.12.2026) : fraisage d'isolement autour du cuivre du secteur, à la fraise de détourage,
 * à fleur de cuivre. Il enlève le cuivre resté entre les pistes sur tout l'écart secteur (3 mm), pour éviter
 * qu'une bavure ou un îlot de cuivre ne fasse un court-circuit. La fraise reste à distance du cuivre basse tension.
 * Rien si la face n'a pas de cuivre du secteur. Profondeur et recouvrement à confirmer par un essai.
 */
export function isolement230(p: Projet, r: ReglagesCNC, face: FaceCuivre = "dessous"): string | undefined {
  const nets = netsSecteur(p);
  if (!nets.size) return undefined;
  const W = p.carte.largeur_mm ?? 0;
  const mx = (x: number) => (face === "dessous" ? W - x : x);
  const rf = r.fraise_detourage / 2;
  const premier = r.v_largeur + rf; // la fraise recouvre l'isolation à la fraise V
  const dernier = Math.max(premier, regles(p).ecart_secteur_mm - rf);
  const n = Math.max(1, Math.ceil((dernier - premier) / (0.8 * r.fraise_detourage)));
  const z = Math.min(r.iso_z, -0.1);
  const g = new GCode(r);
  let rien = true;
  for (let k = 0; k <= n; k++) {
    const decalage = premier + ((dernier - premier) * k) / n;
    for (const anneau of contoursIsolation(p, face, decalage, 0.05, { nets, eviter: rf + 0.25 })) {
      if (anneau.length < 3) continue;
      rien = false;
      g.rapide(mx(anneau[0]![0]), anneau[0]![1]);
      g.descendre(z);
      for (const [x, y] of anneau.slice(1)) g.ligne(mx(x), y);
      g.ligne(mx(anneau[0]![0]), anneau[0]![1]);
      g.monter();
    }
    if (premier === dernier) break;
  }
  return rien ? undefined : g.fin();
}

const pastilles = (p: Projet): PastillePlacee[] => toutesPastilles(p);
const cleForet = (d: number) => Math.round(d * 100) / 100;

/** Un fichier par foret, trous en serpentin par rangées de 2,54 mm (vus côté dessous, comme l'isolation du dessous). */
export function percages(p: Projet, r: ReglagesCNC): Map<number, string> {
  const W = p.carte.largeur_mm ?? 0;
  const res = new Map<number, string>();
  const pads = pastilles(p);
  for (const d of [...new Set(pads.map((q) => cleForet(q.percage)))].sort((a, b) => a - b)) {
    const rangs = new Map<number, P[]>();
    for (const q of pads.filter((x) => cleForet(x.percage) === d)) {
      const k = Math.round(q.y / 2.54);
      rangs.set(k, [...(rangs.get(k) ?? []), [W - q.x, q.y]]);
    }
    const g = new GCode(r);
    [...rangs.keys()]
      .sort((a, b) => a - b)
      .forEach((k, i) => {
        const rang = [...rangs.get(k)!].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        if (i % 2) rang.reverse();
        for (const [x, y] of rang) {
          g.rapide(x, y);
          g.descendre(r.percage_z);
          g.monter();
        }
      });
    res.set(d, g.fin());
  }
  return res;
}

/** Double face : deux trous de repère sur l'axe de retournement, devant et derrière la carte. */
export function reperes(p: Projet, r: ReglagesCNC): P[] {
  const W = p.carte.largeur_mm ?? 0;
  const H = p.carte.hauteur_mm ?? 0;
  return [
    [W / 2, -r.repere_marge],
    [W / 2, H + r.repere_marge],
  ];
}

export function percageReperes(p: Projet, r: ReglagesCNC): string {
  const g = new GCode(r);
  for (const [x, y] of reperes(p, r)) {
    g.rapide(x, y);
    // plusieurs plongées pour dégager les copeaux de la planche martyre
    for (let z = -0.6; z > r.repere_z; z -= 0.6) {
      g.descendre(z);
      g.monter();
      g.rapide(x, y);
    }
    g.descendre(r.repere_z);
    g.monter();
  }
  return g.fin();
}

/**
 * Trous de fixation (3,1 mm) fraisés en cercles avec la fraise de détourage, avant le contour : pas de foret de 3,1 mm
 * à trouver, et la carte tient encore à la plaque. Le centre est vidé d'abord, pour ne pas laisser de chute sous la fraise.
 */
function fraiserTrous(g: GCode, p: Projet, r: ReglagesCNC, mx: (x: number) => number): void {
  const f = r.fraise_detourage;
  for (const t of trousFixation(p)) {
    const rayons: number[] = [];
    for (let ray = Math.max(0, (t.diametre - f) / 2); ; ray -= 0.8 * f) {
      rayons.unshift(Math.max(0, ray));
      if (ray <= f / 2) break;
    }
    const dernier = rayons[rayons.length - 1]!;
    g.rapide(mx(t.x + rayons[0]!), t.y);
    for (let z = 0; z > r.detourage_z + 1e-9; ) {
      // d'une passe à l'autre, la fraise revient au premier cercle dans la matière déjà enlevée
      if (z < 0 && dernier !== rayons[0]) g.ligne(mx(t.x + rayons[0]!), t.y);
      z = Math.max(r.detourage_z, z - r.detourage_passe);
      g.descendre(z);
      for (const ray of rayons) {
        if (!ray) continue;
        for (let i = 0; i <= 36; i++) g.ligne(mx(t.x + ray * Math.cos((i * Math.PI) / 18)), t.y + ray * Math.sin((i * Math.PI) / 18));
      }
    }
    g.monter();
  }
}

/** Trous de fixation, puis rectangle extérieur décalé du rayon de la fraise, descente par passes, 4 attaches au milieu des côtés. */
export function detourage(p: Projet, r: ReglagesCNC, miroir = true): string {
  const W = p.carte.largeur_mm ?? 0;
  const H = p.carte.hauteur_mm ?? 0;
  const m = r.fraise_detourage / 2;
  const mx = (x: number) => (miroir ? W - x : x);
  const coins: P[] = [
    [-m, -m],
    [W + m, -m],
    [W + m, H + m],
    [-m, H + m],
    [-m, -m],
  ];
  const pts: P[] = [];
  for (let k = 1; k < coins.length; k++) {
    const [x0, y0] = coins[k - 1]!;
    const [x1, y1] = coins[k]!;
    const n = Math.max(1, Math.floor(Math.hypot(x1 - x0, y1 - y0) / 0.5));
    for (let i = 0; i < n; i++) pts.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
  }
  pts.push(coins[coins.length - 1]!);
  const attaches: P[] = [
    [W / 2, -m],
    [W + m, H / 2],
    [W / 2, H + m],
    [-m, H / 2],
  ];
  const dansAttache = (x: number, y: number) => attaches.some((a) => Math.hypot(a[0] - x, a[1] - y) <= r.attache_largeur / 2 + m);
  const g = new GCode(r);
  fraiserTrous(g, p, r, mx);
  g.rapide(mx(pts[0]![0]), pts[0]![1]);
  let z = 0;
  while (z > r.detourage_z + 1e-9) {
    z = Math.max(r.detourage_z, z - r.detourage_passe);
    g.descendre(z);
    for (const [x, y] of pts.slice(1)) g.ligne(mx(x), y, dansAttache(x, y) ? Math.max(z, r.attache_z) : z);
  }
  g.monter();
  return g.fin();
}

/** Plus basse descente admise (trou de repère le plus profond) : au-delà, la fraise attaque la table. */
const Z_MIN = LIMITES_CNC.repere_z.min;

/** Problèmes qui feraient échouer le chargement dans le logiciel Wegstr (ou dépasseraient la machine). */
export function verifierWegstr(gcode: string, r: ReglagesCNC = REGLAGES_CNC): string[] {
  const pb: string[] = [];
  const lignes = gcode.split("\n");
  let z = Infinity;
  if (!(r.z_securite >= LIMITES_CNC.z_securite.min)) pb.push(`hauteur de sécurité ${n3(r.z_securite)} mm : la fraise toucherait la plaque pendant les déplacements`);
  lignes.forEach((ligne, k) => {
    if (!ligne.trim()) return;
    const i = k + 1;
    if (/[(;%]/.test(ligne)) pb.push(`ligne ${i} : commentaire interdit`);
    for (const m of ligne.matchAll(/\b([GM])(\d+)\b/g)) {
      const code = m[1]! + String(Number(m[2]));
      if (!INSTRUCTIONS_WEGSTR.has(code)) pb.push(`ligne ${i} : ${m[0]} non accepté par le logiciel Wegstr`);
    }
    if (/\b[ST]\d/.test(ligne)) pb.push(`ligne ${i} : S ou T non accepté (broche fixe)`);
    const f = /F([\d.]+)/.exec(ligne);
    if (f && Number(f[1]) > AVANCE_MAX) pb.push(`ligne ${i} : avance ${f[1]} au-delà de ${AVANCE_MAX} mm/min`);
    if (f && !(Number(f[1]) > 0)) pb.push(`ligne ${i} : avance nulle, la machine s'arrêterait dans la matière`);
    if (/NaN|Infinity|undefined/.test(ligne)) pb.push(`ligne ${i} : valeur illisible`);
    const hauteur = /Z(-?[\d.]+)/.exec(ligne);
    if (hauteur) z = Number(hauteur[1]);
    if (z < Z_MIN) pb.push(`ligne ${i} : plongée à ${n3(z)} mm, plus bas que ${n3(Z_MIN)} mm`);
    if (/^G0\b/.test(ligne) && z <= 0) pb.push(`ligne ${i} : déplacement rapide dans la matière`);
  });
  const l = lignes.filter((x) => x.trim());
  const zs = `G0 Z${r.z_securite.toFixed(2)}`;
  if (l[0] !== zs || l[1] !== "M3" || l.slice(-4).join("|") !== [zs, "M5", "G0 X0 Y0", "M30"].join("|")) pb.push("en-tête ou fin différents de ceux attendus par la Wegstr");
  return pb;
}

export interface FichierCNC {
  nom: string;
  outil: string;
  /** Ce que le membre fait à la machine avant de lancer ce fichier. */
  consigne: string;
  contenu: string;
}

const mm = (v: number) => `${v.toLocaleString("fr-CH", { maximumFractionDigits: 2 })} mm`;

const permis = (cle: keyof ReglagesCNC, v: unknown): v is number => typeof v === "number" && v >= LIMITES_CNC[cle].min && v <= LIMITES_CNC[cle].max;

/** Lit les réglages enregistrés dans le projet : une valeur absente ou hors limites reprend la valeur éprouvée, une avance est plafonnée. */
export function reglagesCNC(p: Projet): ReglagesCNC {
  const r = { ...REGLAGES_CNC };
  for (const cle of Object.keys(LIMITES_CNC) as (keyof ReglagesCNC)[]) {
    const v = p.fabrication.reglages_cnc?.[cle];
    if (permis(cle, v)) r[cle] = v;
    else if (/^avance_/.test(cle) && Number(v) > AVANCE_MAX) r[cle] = AVANCE_MAX; // plafonnée, pas écartée
  }
  r.iso_passes = Math.round(r.iso_passes);
  return r;
}

/** Réglages du fichier écartés parce qu'ils sortent des limites, en clair. */
export function reglagesEcartes(p: Projet): string[] {
  const utilises = reglagesCNC(p);
  return (Object.keys(LIMITES_CNC) as (keyof ReglagesCNC)[]).flatMap((cle) => {
    const v = p.fabrication.reglages_cnc?.[cle];
    const l = LIMITES_CNC[cle];
    return v === undefined || permis(cle, v) ? [] : [`${l.libelle} : ${v} (admis de ${l.min} à ${l.max}), remplacé par ${utilises[cle]}`];
  });
}

/** Tous les fichiers, dans l'ordre où on les lance. */
export function fichiersCNC(p: Projet, base: string, r: ReglagesCNC = reglagesCNC(p)): FichierCNC[] {
  const double = p.carte.faces === 2 && p.carte.pistes.some((t) => t.face === "dessus");
  const res: FichierCNC[] = [];
  let n = 1;
  if (double)
    res.push({
      nom: `${base}-0-reperes.nc`,
      outil: `foret ${mm(r.repere_diametre)}`,
      consigne: `Plaque plus grande que la carte d'au moins ${mm(r.repere_marge + 3)} devant et derrière, côté cuivre du dessous en haut, collée sur la planche martyre. Prends X0 Y0 là où ira le coin avant gauche de la carte, et Z0 au palpeur. Ces deux trous traversent la plaque et entrent dans la martyre : ils recevront les goupilles du retournement. Ne bouge plus la martyre jusqu'à la fin.`,
      contenu: percageReperes(p, r),
    });
  res.push({
    nom: `${base}-${n++}-isolation${double ? "-dessous" : ""}.nc`,
    outil: `fraise V (${mm(r.v_largeur)} de large à ${mm(-r.iso_z)})`,
    consigne: double ? "Change de fraise, refais seulement le zéro Z au palpeur, puis le relevé de surface." : "Plaque collée à plat, cuivre en haut. X0 Y0 au coin avant gauche de la carte, Z0 au palpeur, puis relevé de surface.",
    contenu: isolation(p, r, "dessous"),
  });
  const consigne230 = "Conseillé pour le 230 V : fraise de détourage, refais seulement le zéro Z au palpeur. Elle enlève le cuivre à fleur sur 3 mm autour des pistes du secteur, pour qu'aucun îlot ni bavure de cuivre ne relie la phase, le neutre et la basse tension. Profondeur à confirmer par un essai.";
  const iso230 = isolement230(p, r, "dessous");
  if (iso230) res.push({ nom: `${base}-${n++}-isolement-230V${double ? "-dessous" : ""}.nc`, outil: `fraise ${mm(r.fraise_detourage)}`, consigne: consigne230, contenu: iso230 });
  for (const [d, contenu] of percages(p, r))
    res.push({ nom: `${base}-${n}-percage-${d.toFixed(1)}mm.nc`, outil: `foret ${mm(d)}`, consigne: "Change de foret et refais seulement le zéro Z au palpeur.", contenu });
  n++;
  if (double)
    res.push({
      nom: `${base}-${n++}-isolation-dessus.nc`,
      outil: `fraise V (${mm(r.v_largeur)} de large à ${mm(-r.iso_z)})`,
      consigne: "Retourne la plaque de gauche à droite (l'avant reste devant), enfile-la sur les deux goupilles plantées dans les trous de repère. Ne touche pas à X0 Y0 ; refais le zéro Z au palpeur et le relevé de surface.",
      contenu: isolation(p, r, "dessus"),
    });
  const iso230d = double ? isolement230(p, r, "dessus") : undefined;
  if (iso230d) res.push({ nom: `${base}-${n++}-isolement-230V-dessus.nc`, outil: `fraise ${mm(r.fraise_detourage)}`, consigne: consigne230, contenu: iso230d });
  res.push({
    nom: `${base}-${n}-detourage.nc`,
    outil: `fraise ${mm(r.fraise_detourage)}`,
    consigne: `Fraise de détourage, zéro Z au palpeur. ${trousFixation(p).length ? "Elle ouvre d'abord les 4 trous de fixation de 3,1 mm, puis découpe le contour. " : ""}Aspire la poussière de fibre de verre. Les attaches se coupent à la pince coupante, puis on lime.`,
    contenu: detourage(p, r, !double),
  });
  return res;
}

/** Durée approchée d'un fichier (minutes), avec les avances programmées et des rapides à 170 mm/min. */
export function dureeMinutes(gcode: string): number {
  let x = 0;
  let y = 0;
  let z = 0;
  let t = 0;
  for (const l of gcode.split("\n")) {
    const g = /^G([01])\b/.exec(l);
    if (!g) continue;
    const nx = /X(-?[\d.]+)/.exec(l);
    const ny = /Y(-?[\d.]+)/.exec(l);
    const nz = /Z(-?[\d.]+)/.exec(l);
    const f = /F([\d.]+)/.exec(l);
    const X = nx ? Number(nx[1]) : x;
    const Y = ny ? Number(ny[1]) : y;
    const Z = nz ? Number(nz[1]) : z;
    const v = g[1] === "0" ? AVANCE_MAX : Number(f?.[1] ?? AVANCE_MAX);
    t += Math.hypot(X - x, Y - y, Z - z) / v;
    x = X;
    y = Y;
    z = Z;
  }
  return t;
}

/** « …-2-percage-0.8mm.nc » → « 2 · Perçage 0.8 mm » : libellé court du fichier, le nom complet reste dessous. */
export function libelleFichierCnc(nom: string): string {
  const m = /-(\d+)-((?:reperes|isolation|isolement|percage|detourage)[^/]*)\.nc$/.exec(nom);
  if (!m) return nom;
  const mots: Record<string, string> = { percage: "Perçage", isolation: "Isolation", isolement: "Isolement", detourage: "Détourage", reperes: "Trous de repère", dessous: "dessous", dessus: "dessus" };
  const texte = m[2]
    .split("-")
    .map((w) => mots[w] ?? w.replace(/^(\d+(?:\.\d+)?)mm$/, "$1 mm"))
    .join(" ");
  return `${m[1]} · ${texte.charAt(0).toUpperCase()}${texte.slice(1)}`;
}
