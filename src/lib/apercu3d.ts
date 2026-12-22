// Aperçu 3D sans bibliothèque : projection axonométrique calculée pixel par pixel (tampon de profondeur).
// Florian (22.12.2026) : les images doivent correspondre à la géométrie réelle. L'ancien dessin triait les triangles
// de la plus loin à la plus proche : il montrait à tort des colonnes à travers les parois et des trous dans le couvercle.
import type { Maillage, P3, Repere } from "./maillage.ts";
import { enBase64, png } from "./png.ts";

export interface GroupeApercu {
  volumes: Maillage[];
  /** Couleur de base « r,g,b ». */
  couleur: [number, number, number];
  /** Décalage vertical (vue éclatée), mm. */
  dz?: number;
  /** Opacité (parois en transparence dans la vue des composants). */
  opacite?: number;
}

/** Repère écrit sur l'image ; caché quand la face qui le porte est tournée de l'autre côté. */
export interface Etiquette {
  texte: string;
  p: P3;
  normale?: P3;
}

/** Cote dessinée entre deux points. */
export interface CoteApercu {
  texte: string;
  a: P3;
  b: P3;
}

export interface OptionsApercu {
  etiquettes?: Etiquette[];
  cotes?: CoteApercu[];
  /** Pixels par unité de largeur : 2 pour une image nette, 1 pendant qu'on fait tourner la vue. */
  finesse?: number;
}

const FOND: P3 = [255, 255, 255];

interface Camera {
  vue: (p: P3) => P3;
  tourner: (v: P3) => P3;
  echelle: number;
}

/** Cadrage constant quand on tourne la vue : la boîte ne change pas de taille. */
function camera(groupes: GroupeApercu[], azimut: number, elevation: number, largeur: number, hauteur: number, marge: [number, number]): Camera {
  const a = (azimut * Math.PI) / 180;
  const e = (elevation * Math.PI) / 180;
  const [ca, sa, ce, se] = [Math.cos(a), Math.sin(a), Math.cos(e), Math.sin(e)];
  const min: P3 = [Infinity, Infinity, Infinity];
  const max: P3 = [-Infinity, -Infinity, -Infinity];
  for (const g of groupes)
    for (const m of g.volumes)
      for (const s of m.sommets)
        for (let i = 0; i < 3; i++) {
          const x = s[i]! + (i === 2 ? (g.dz ?? 0) : 0);
          if (x < min[i]!) min[i] = x;
          if (x > max[i]!) max[i] = x;
        }
  if (min[0] > max[0]) [min[0], min[1], min[2], max[0], max[1], max[2]] = [0, 0, 0, 1, 1, 1];
  const c: P3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const tourner = ([X, Y, Z]: P3): P3 => {
    const x1 = X * ca - Y * sa;
    const y1 = X * sa + Y * ca;
    // écran : u à droite, v vers le haut, d vers l'observateur (repère direct)
    return [x1, Z * ce + y1 * se, Z * se - y1 * ce];
  };
  const r = Math.hypot(max[0] - min[0], max[1] - min[1]) / 2;
  const demiH = r * Math.abs(se) + ((max[2] - min[2]) / 2) * Math.abs(ce);
  const echelle = Math.min((largeur / 2 - marge[0]) / r, (hauteur / 2 - marge[1]) / Math.max(demiH, 1));
  return { vue: ([x, y, z]) => tourner([x - c[0], y - c[1], z - c[2]]), tourner, echelle };
}

/** Une couche de pixels : profondeur, triangle visible, et par triangle sa normale et sa couleur. */
interface Couche {
  prof: Float32Array;
  tri: Int32Array;
  normales: number[];
  couleurs: number[];
}

function remplir(groupes: GroupeApercu[], cam: Camera, L: number, H: number, s: number): Couche {
  const prof = new Float32Array(L * H).fill(-Infinity);
  const tri = new Int32Array(L * H).fill(-1);
  const normales: number[] = [];
  const couleurs: number[] = [];
  // lumière attachée à l'observateur, en haut à gauche : les faces visibles restent toujours lisibles
  const lum: P3 = [-0.37, 0.58, 0.73];
  for (const g of groupes)
    for (const m of g.volumes) {
      const pr = m.sommets.map(([x, y, z]) => {
        const [u, v, d] = cam.vue([x, y, z + (g.dz ?? 0)]);
        return [L / 2 + u * s, H / 2 - v * s, d * s] as P3;
      });
      for (const [i, j, k] of m.triangles) {
        const [p, q, r] = [pr[i]!, pr[j]!, pr[k]!];
        // normale dans le repère écran (y vers le bas) ; seules les faces tournées vers l'observateur sont vues
        const [ax, ay, az, bx, by, bz] = [q[0] - p[0], q[1] - p[1], q[2] - p[2], r[0] - p[0], r[1] - p[1], r[2] - p[2]];
        const nz = -(ax * by - ay * bx);
        if (nz <= 1e-6) continue;
        const nx = -(ay * bz - az * by);
        const ny = az * bx - ax * bz;
        const l = Math.hypot(nx, ny, nz);
        const n: P3 = [nx / l, ny / l, nz / l]; // y vers le haut
        const id = normales.length / 3;
        normales.push(...n);
        const ecl = 0.5 + 0.52 * Math.max(0, n[0] * lum[0] + n[1] * lum[1] + n[2] * lum[2]);
        for (const c of g.couleur) couleurs.push(Math.min(255, Math.round(c * ecl)));
        const x0 = Math.max(0, Math.ceil(Math.min(p[0], q[0], r[0]) - 0.5));
        const x1 = Math.min(L - 1, Math.floor(Math.max(p[0], q[0], r[0]) - 0.5));
        const y0 = Math.max(0, Math.ceil(Math.min(p[1], q[1], r[1]) - 0.5));
        const y1 = Math.min(H - 1, Math.floor(Math.max(p[1], q[1], r[1]) - 0.5));
        const dzx = (az * by - ay * bz) / (ax * by - ay * bx);
        const dzy = (ax * bz - az * bx) / (ax * by - ay * bx);
        for (let y = y0; y <= y1; y++) {
          // bornes du triangle sur cette ligne
          let g0 = x0;
          let g1 = x1;
          const Y = y + 0.5;
          for (const [a, b] of [[p, q], [q, r], [r, p]] as const) {
            // intérieur : (b − a) × (pt − a) ≤ 0 (sens des aiguilles d'une montre à l'écran)
            const dx = b[0] - a[0];
            const dy = b[1] - a[1];
            const reste = dx * (Y - a[1]);
            if (Math.abs(dy) < 1e-9) {
              if (reste > 1e-6) g1 = -1;
              continue;
            }
            const lim = a[0] + reste / dy - 0.5;
            if (dy > 0) g0 = Math.max(g0, Math.ceil(lim - 1e-6));
            else g1 = Math.min(g1, Math.floor(lim + 1e-6));
          }
          let z = p[2] + dzx * (g0 + 0.5 - p[0]) + dzy * (Y - p[1]);
          for (let x = g0, o = y * L + g0; x <= g1; x++, o++, z += dzx)
            if (z > prof[o]!) {
              prof[o] = z;
              tri[o] = id;
            }
        }
      }
    }
  return { prof, tri, normales, couleurs };
}

/** Trait entre deux pixels voisins : contour, arête vive ou marche ; pas entre deux triangles d'une même face. */
function arete(c: Couche, a: number, b: number, dx: number, dy: number, seuil: number): boolean {
  const [i, j] = [c.tri[a]!, c.tri[b]!];
  if (i === j) return false;
  if (i < 0 || j < 0) return true;
  const n = c.normales;
  const [ax, ay, az, bx, by, bz] = [n[3 * i]!, n[3 * i + 1]!, n[3 * i + 2]!, n[3 * j]!, n[3 * j + 1]!, n[3 * j + 2]!];
  if (ax * bx + ay * by + az * bz < 0.85) return true;
  // profondeur attendue au pixel voisin si la face continuait
  const pente = az > 0.05 ? (-ax * dx + ay * dy) / az : 0;
  const pente2 = bz > 0.05 ? (-bx * dx + by * dy) / bz : 0;
  const ecart = c.prof[b]! - c.prof[a]!;
  return Math.min(Math.abs(ecart - pente), Math.abs(ecart - pente2)) > seuil;
}

/** Pixels RVB de la scène (image de L × H pixels). */
export function pixels(groupes: GroupeApercu[], cam: Camera, L: number, H: number, s: number): Uint8Array {
  const rvb = new Uint8Array(L * H * 3).fill(255);
  const poser = (c: Couche, op: number, devant?: Couche) => {
    const seuil = 0.45 * s;
    for (let y = 0, o = 0; y < H; y++)
      for (let x = 0; x < L; x++, o++) {
        if (devant && devant.prof[o]! > c.prof[o]!) continue;
        const trait = (x + 1 < L && arete(c, o, o + 1, 1, 0, seuil)) || (y + 1 < H && arete(c, o, o + L, 0, 1, seuil));
        const t = c.tri[o]!;
        if (t < 0 && !trait) continue;
        for (let k = 0; k < 3; k++) {
          const base = t < 0 ? FOND[k]! : c.couleurs[3 * t + k]!;
          const v = trait ? base * 0.42 : base;
          const f = trait ? Math.min(1, op * 1.6) : op;
          rvb[3 * o + k] = Math.round(rvb[3 * o + k]! * (1 - f) + v * f);
        }
      }
  };
  const opaque = remplir(groupes.filter((g) => (g.opacite ?? 1) >= 1), cam, L, H, s);
  poser(opaque, 1);
  for (const g of groupes) if ((g.opacite ?? 1) < 1) poser(remplir([g], cam, L, H, s), g.opacite!, opaque);
  return rvb;
}

const echap = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Image d'une face vue exactement de face (esquisse) : (u, v) en mm dans le repère de la face, y vers le haut. */
export function imageFace(groupes: GroupeApercu[], r: Repere, zone: { u0: number; v0: number; u1: number; v1: number }, pxParMm = 5): string {
  const [L, H] = [Math.max(2, Math.round((zone.u1 - zone.u0) * pxParMm)), Math.max(2, Math.round((zone.v1 - zone.v0) * pxParMm))];
  const dans = (v: P3): P3 => [v[0] * r.u[0] + v[1] * r.u[1] + v[2] * r.u[2], v[0] * r.v[0] + v[1] * r.v[1] + v[2] * r.v[2], v[0] * r.w[0] + v[1] * r.w[1] + v[2] * r.w[2]];
  const [mu, mv] = [(zone.u0 + zone.u1) / 2, (zone.v0 + zone.v1) / 2];
  const vue = (p: P3): P3 => {
    const [u, v, w] = dans([p[0] - r.origine[0], p[1] - r.origine[1], p[2] - r.origine[2]]);
    return [u - mu, v - mv, w];
  };
  return `data:image/png;base64,${enBase64(png(pixels(groupes, { vue, tourner: dans, echelle: 1 }, L, H, pxParMm), L, H))}`;
}

/** Image de l'aperçu, dans un SVG qui porte aussi les repères et les cotes ; azimut et élévation en degrés. */
export function apercuSvg(groupes: GroupeApercu[], azimut = -35, elevation = 28, largeur = 640, hauteur = 420, titre = "Aperçu 3D du boîtier", options: OptionsApercu = {}): string {
  const f = options.finesse ?? 2;
  const [L, H] = [Math.round(largeur * f), Math.round(hauteur * f)];
  const cam = camera(groupes, azimut, elevation, largeur, hauteur, options.cotes?.length ? [66, 36] : [10, 10]);
  const image = enBase64(png(pixels(groupes, cam, L, H, cam.echelle * f), L, H));
  const ecran = (p: P3): [number, number] => {
    const [u, v] = cam.vue(p);
    return [largeur / 2 + u * cam.echelle, hauteur / 2 - v * cam.echelle];
  };
  const n = (x: number) => x.toFixed(1);
  const dessus: string[] = [];
  for (const c of options.cotes ?? []) {
    const [ax, ay] = ecran(c.a);
    const [bx, by] = ecran(c.b);
    const long = Math.hypot(bx - ax, by - ay);
    if (long < 24) continue; // cote vue en bout
    // écartée de l'objet, du côté opposé au centre de l'image
    const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
    let [nx, ny] = [-(by - ay) / long, (bx - ax) / long];
    if (nx * (mx - largeur / 2) + ny * (my - hauteur / 2) < 0) [nx, ny] = [-nx, -ny];
    const d = 14;
    dessus.push(
      `<g class="cote-3d" fill="#33475a" font-family="sans-serif" font-size="13" font-weight="600"><path fill="none" stroke="#33475a" stroke-width="1" d="M${n(ax + nx * 3)} ${n(ay + ny * 3)}L${n(ax + nx * (d + 3))} ${n(ay + ny * (d + 3))}M${n(bx + nx * 3)} ${n(by + ny * 3)}L${n(bx + nx * (d + 3))} ${n(by + ny * (d + 3))}M${n(ax + nx * d)} ${n(ay + ny * d)}L${n(bx + nx * d)} ${n(by + ny * d)}"/><text x="${n(mx + nx * (d + 10))}" y="${n(my + ny * (d + 10) + 4)}" text-anchor="${Math.abs(nx) < 0.35 ? "middle" : nx > 0 ? "start" : "end"}">${echap(c.texte)}</text></g>`,
    );
  }
  for (const e of options.etiquettes ?? []) {
    if (e.normale && cam.tourner(e.normale)[2] < 0.15) continue;
    const [x, y] = ecran(e.p);
    dessus.push(`<text class="repere-3d" font-family="sans-serif" font-size="12" font-weight="700" fill="#14202b" stroke="#fff" stroke-width="3" paint-order="stroke" x="${n(x)}" y="${n(y)}" text-anchor="middle">${echap(e.texte)}</text>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${largeur} ${hauteur}" width="${largeur}" height="${hauteur}" role="img" aria-label="${echap(titre)}"><image href="data:image/png;base64,${image}" width="${largeur}" height="${hauteur}"/>${dessus.join("")}</svg>`;
}
