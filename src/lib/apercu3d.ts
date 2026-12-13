// Aperçu 3D en SVG (sans bibliothèque) : projection axonométrique, faces triées de la plus loin à la plus proche.
import type { Maillage, P3 } from "./maillage.ts";

export interface GroupeApercu {
  volumes: Maillage[];
  /** Couleur de base « r,g,b ». */
  couleur: [number, number, number];
  /** Décalage vertical (vue éclatée), mm. */
  dz?: number;
  /** Opacité (parois en transparence dans la vue des composants). */
  opacite?: number;
}

/** SVG de l'aperçu ; azimut et élévation en degrés. */
export function apercuSvg(groupes: GroupeApercu[], azimut = -35, elevation = 28, largeur = 640, hauteur = 420, titre = "Aperçu 3D du boîtier"): string {
  const a = (azimut * Math.PI) / 180;
  const e = (elevation * Math.PI) / 180;
  const [ca, sa, ce, se] = [Math.cos(a), Math.sin(a), Math.cos(e), Math.sin(e)];
  // centre de l'ensemble
  let min: P3 = [Infinity, Infinity, Infinity];
  let max: P3 = [-Infinity, -Infinity, -Infinity];
  for (const g of groupes)
    for (const m of g.volumes)
      for (const [x, y, z0] of m.sommets) {
        const z = z0 + (g.dz ?? 0);
        min = [Math.min(min[0], x), Math.min(min[1], y), Math.min(min[2], z)];
        max = [Math.max(max[0], x), Math.max(max[1], y), Math.max(max[2], z)];
      }
  const c: P3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const vue = ([x, y, z]: P3): P3 => {
    const X = x - c[0];
    const Y = y - c[1];
    const Z = z - c[2];
    const x1 = X * ca - Y * sa;
    const y1 = X * sa + Y * ca;
    // écran : u à droite, v vers le haut, d vers l'observateur (repère direct)
    return [x1, Z * ce + y1 * se, Z * se - y1 * ce];
  };
  const lumiere: P3 = [-0.45, -0.55, 0.7];
  const faces: { d: number; pts: string; fill: string; op?: number }[] = [];
  let umin = Infinity;
  let umax = -Infinity;
  let vmin = Infinity;
  let vmax = -Infinity;
  for (const g of groupes)
    for (const m of g.volumes) {
      const proj = m.sommets.map(([x, y, z]) => vue([x, y, z + (g.dz ?? 0)]));
      for (const [u, v] of proj) {
        umin = Math.min(umin, u);
        umax = Math.max(umax, u);
        vmin = Math.min(vmin, v);
        vmax = Math.max(vmax, v);
      }
      for (const [i, j, k] of m.triangles) {
        const [p, q, r] = [proj[i]!, proj[j]!, proj[k]!];
        // face tournée vers l'observateur (repère écran direct : u, v, vers l'observateur)
        const nz = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
        if (nz <= 1e-9) continue;
        const [P, Q, R] = [m.sommets[i]!, m.sommets[j]!, m.sommets[k]!];
        const n: P3 = [
          (Q[1] - P[1]) * (R[2] - P[2]) - (Q[2] - P[2]) * (R[1] - P[1]),
          (Q[2] - P[2]) * (R[0] - P[0]) - (Q[0] - P[0]) * (R[2] - P[2]),
          (Q[0] - P[0]) * (R[1] - P[1]) - (Q[1] - P[1]) * (R[0] - P[0]),
        ];
        const l = Math.hypot(...n) || 1;
        const ecl = 0.55 + 0.45 * Math.max(0, (n[0] * lumiere[0] + n[1] * lumiere[1] + n[2] * lumiere[2]) / l);
        const [cr, cg, cb] = g.couleur.map((x) => Math.round(x * ecl));
        faces.push({
          d: Math.max(p[2], q[2], r[2]) * 0.3 + ((p[2] + q[2] + r[2]) / 3) * 0.7,
          pts: [p, q, r].map(([u, v]) => `${u.toFixed(2)},${(-v).toFixed(2)}`).join(" "),
          fill: `rgb(${cr},${cg},${cb})`,
          ...(g.opacite !== undefined && g.opacite < 1 ? { op: g.opacite } : {}),
        });
      }
    }
  faces.sort((x, y) => x.d - y.d); // les plus loin d'abord
  const marge = 6;
  const vb = `${(umin - marge).toFixed(1)} ${(-vmax - marge).toFixed(1)} ${(umax - umin + 2 * marge).toFixed(1)} ${(vmax - vmin + 2 * marge).toFixed(1)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${largeur}" height="${hauteur}" role="img" aria-label="${titre}">${faces
    .map((f) => (f.op !== undefined ? `<polygon points="${f.pts}" fill="${f.fill}" fill-opacity="${f.op}"/>` : `<polygon points="${f.pts}" fill="${f.fill}" stroke="${f.fill}" stroke-width="0.15" stroke-linejoin="round"/>`))
    .join("")}</svg>`;
}
