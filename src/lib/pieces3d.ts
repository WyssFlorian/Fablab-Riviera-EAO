// Formes 3D des pièces dans les vues du boîtier (Florian, 22.12.2026 : « que les images affichées correspondent à la
// réalité »). Chaque pièce est dessinée avec son allure réelle (LED ronde et colorée, résistance couchée, bouton avec
// sa collerette, presse-étoupe avec son câble…) à l'intérieur de son encombrement. Dessin seulement : rien de tout
// cela n'est imprimé. Tailles courantes, à confirmer sur la pièce.
import type { Composant } from "./projet.ts";
import { cercle, extruder, pave, rectangle, type Maillage, type P2, type P3, type Repere } from "./maillage.ts";
import type { GroupeApercu } from "./apercu3d.ts";

export type Couleur = [number, number, number];
export type Volume = { m: Maillage; c: Couleur };

const NOIR: Couleur = [52, 54, 58];
const METAL: Couleur = [200, 203, 208];
const LAITON: Couleur = [214, 178, 92];
const PLAQUE_BLEUE: Couleur = [38, 84, 160];
const VERT_BORNIER: Couleur = [70, 160, 90];
const BEIGE: Couleur = [222, 196, 150];
const BLANC: Couleur = [240, 240, 236];
const GRIS: Couleur = [150, 153, 158];

const COULEURS_LED: [RegExp, Couleur][] = [
  [/roug/i, [228, 52, 44]],
  [/vert/i, [54, 184, 84]],
  [/jaun|ambre/i, [246, 200, 40]],
  [/orang/i, [244, 140, 40]],
  [/bleu/i, [60, 120, 232]],
  [/blanc|rgb/i, [246, 246, 240]],
];
/** Couleur de la LED d'après sa désignation. */
export function couleurLed(t: string): Couleur {
  return COULEURS_LED.find(([r]) => r.test(t))?.[1] ?? [228, 52, 44];
}

/** Repère droit : u, v dans le plan de base, w = axe de la pièce. */
const axeZ = (x: number, y: number, z: number): Repere => ({ origine: [x, y, z], u: [1, 0, 0], v: [0, 1, 0], w: [0, 0, 1] });
const axeX = (x: number, y: number, z: number): Repere => ({ origine: [x, y, z], u: [0, 1, 0], v: [0, 0, 1], w: [1, 0, 0] });
const axeY = (x: number, y: number, z: number): Repere => ({ origine: [x, y, z], u: [0, 0, 1], v: [1, 0, 0], w: [0, 1, 0] });

const rond = (r: Repere, d: number, w0: number, w1: number, n = 24): Maillage => extruder("pièce", cercle(0, 0, d / 2, n), [], w0, w1, r);
const anneau = (r: Repere, d: number, di: number, w0: number, w1: number): Maillage => extruder("pièce", cercle(0, 0, d / 2, 28), [cercle(0, 0, di / 2, 28)], w0, w1, r);
const bloc = (r: Repere, l: number, h: number, w0: number, w1: number, u = 0, v = 0): Maillage => extruder("pièce", rectangle(u - l / 2, v - h / 2, u + l / 2, v + h / 2), [], w0, w1, r);
const hexagone = (r: Repere, plats: number, w0: number, w1: number): Maillage => extruder("pièce", cercle(0, 0, plats / Math.sqrt(3), 6), [], w0, w1, r);

/** Calotte (demi-sphère aplatie) de diamètre d et de hauteur h, posée en w0. */
function calotte(r: Repere, d: number, w0: number, h: number): Maillage {
  const [n, m] = [24, 6];
  const au = (u: number, v: number, w: number): P3 => [0, 1, 2].map((i) => r.origine[i]! + u * r.u[i]! + v * r.v[i]! + w * r.w[i]!) as P3;
  const sommets: P3[] = [];
  for (let j = 0; j < m; j++) {
    const a = (j / m) * (Math.PI / 2);
    for (const [u, v] of cercle(0, 0, (d / 2) * Math.cos(a), n)) sommets.push(au(u, v, w0 + h * Math.sin(a)));
  }
  const haut = sommets.push(au(0, 0, w0 + h)) - 1;
  const bas = sommets.push(au(0, 0, w0)) - 1;
  const triangles: Maillage["triangles"] = [];
  for (let i = 0; i < n; i++) {
    const k = (i + 1) % n;
    triangles.push([bas, k, i]);
    for (let j = 0; j + 1 < m; j++) triangles.push([j * n + i, j * n + k, (j + 1) * n + k], [j * n + i, (j + 1) * n + k, (j + 1) * n + i]);
    triangles.push([(m - 1) * n + i, (m - 1) * n + k, haut]);
  }
  const det = r.u[0] * (r.v[1] * r.w[2] - r.v[2] * r.w[1]) - r.u[1] * (r.v[0] * r.w[2] - r.v[2] * r.w[0]) + r.u[2] * (r.v[0] * r.w[1] - r.v[1] * r.w[0]);
  return { nom: "pièce", sommets, triangles: det < 0 ? triangles.map(([a, b, c]) => [a, c, b]) : triangles };
}

/** Pièce soudée sur la carte, dessinée dans sa boîte (min, max) ; z minimal = dessus de la carte. */
export function piecesSurCarte(c: Composant, min: P3, max: P3, vers: [number, number] = [0, 1]): Volume[] {
  const t = `${c.designation} ${c.valeur ?? ""}`;
  const [lx, ly, h] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const [cx, cy, z] = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2]];
  const enX = lx >= ly;
  const [long, court] = enX ? [lx, ly] : [ly, lx];
  const couche = (w: number) => (enX ? axeX(min[0], cy, z + w) : axeY(cx, min[1], z + w));
  const boite = (coul: Couleur, z0 = z, z1 = max[2], retrait = 0): Volume => ({ m: pave("pièce", min[0] + retrait, min[1] + retrait, z0, max[0] - retrait, max[1] - retrait, z1), c: coul });
  const base = axeZ(cx, cy, z);

  if (/barre de \d* ?led|bargraph/i.test(t) && !/pilote|driver|support/i.test(t)) return [boite([60, 62, 66], z), { m: pave("pièce", min[0] + 1.2, min[1] + 1.2, max[2], max[0] - 1.2, max[1] - 1.2, max[2] + 0.2), c: couleurLed(t) }];
  if (/afficheur|7 segments|[ée]cran|lcd|oled/i.test(t) && !/pilote|driver/i.test(t)) return [boite(NOIR), { m: pave("pièce", min[0] + 1.5, min[1] + 1.5, max[2], max[0] - 1.5, max[1] - 1.5, max[2] + 0.2), c: [140, 30, 30] }];
  if (/\bled\b/i.test(t) && !/r[ée]sistance|ruban|pilote|driver|module/i.test(t)) {
    const d = /\b3\s*mm\b/i.test(t) ? 3 : 5;
    const corps = d === 3 ? 5.3 : 8.6;
    const zb = max[2] - corps;
    const coul = couleurLed(t);
    const pattes = zb > z + 0.3 ? [-1.27, 1.27].map((u): Volume => ({ m: pave("pièce", cx + (enX ? u : 0) - 0.25, cy + (enX ? 0 : u) - 0.25, z, cx + (enX ? u : 0) + 0.25, cy + (enX ? 0 : u) + 0.25, zb), c: METAL })) : [];
    return [...pattes, { m: rond(axeZ(cx, cy, zb), d + 0.8, 0, 1), c: coul }, { m: rond(axeZ(cx, cy, zb), d, 1, corps - d / 2), c: coul }, { m: calotte(axeZ(cx, cy, zb), d, corps - d / 2, d / 2), c: coul }];
  }
  if (/arduino|nano|uno|esp\d*|wemos|nodemcu|pico|pro mini/i.test(t) && !/support|barrette/i.test(t)) {
    // barrettes femelles, plaquette, puce et prise USB au bout de la carte
    const zp = Math.max(z + 2, max[2] - 5.6);
    const e = 2.5;
    const cote = (s: number): Maillage => (enX ? pave("pièce", min[0], s < 0 ? min[1] : max[1] - e, z, max[0], s < 0 ? min[1] + e : max[1], zp) : pave("pièce", s < 0 ? min[0] : max[0] - e, min[1], z, s < 0 ? min[0] + e : max[0], max[1], zp));
    const puce = enX ? pave("pièce", cx - 4, cy - 3.5, zp + 1.6, cx + 4, cy + 3.5, zp + 2.8) : pave("pièce", cx - 3.5, cy - 4, zp + 1.6, cx + 3.5, cy + 4, zp + 2.8);
    const usb = enX ? (vers[0] < 0 ? pave("pièce", min[0] - 1, cy - 4, zp + 1.6, min[0] + 8, cy + 4, zp + 5) : pave("pièce", max[0] - 8, cy - 4, zp + 1.6, max[0] + 1, cy + 4, zp + 5)) : vers[1] < 0 ? pave("pièce", cx - 4, min[1] - 1, zp + 1.6, cx + 4, min[1] + 8, zp + 5) : pave("pièce", cx - 4, max[1] - 8, zp + 1.6, cx + 4, max[1] + 1, zp + 5);
    return [{ m: cote(-1), c: NOIR }, { m: cote(1), c: NOIR }, boite(PLAQUE_BLEUE, zp, zp + 1.6), { m: puce, c: NOIR }, { m: usb, c: METAL }];
  }
  if (/r[ée]sistance|\bdiode\b/i.test(t)) {
    const diode = /diode/i.test(t);
    const d = Math.min(2.6, Math.max(1.8, court));
    if (long < 5) return [{ m: rond(base, d, 0.3, 6.6), c: diode ? NOIR : BEIGE }];
    const corps = Math.min(6.5, long * 0.65);
    const r = couche(d / 2 + 0.2);
    const milieu = long / 2;
    return [
      { m: rond(r, 0.6, 0.8, long - 0.8, 8), c: METAL },
      { m: rond(r, d, milieu - corps / 2, milieu + corps / 2, 16), c: diode ? NOIR : BEIGE },
      { m: anneau(r, d + 0.15, d - 0.2, milieu + (diode ? corps / 2 - 1.2 : 0.3), milieu + (diode ? corps / 2 - 0.5 : 1)), c: diode ? METAL : [150, 70, 40] },
    ];
  }
  if (/chimique|[ée]lectrolytique/i.test(t)) return [{ m: rond(base, court, 0.3, h), c: [44, 58, 98] }, { m: rond(base, court - 1.2, h, h + 0.1), c: METAL }];
  if (/condensateur/i.test(t)) return [{ m: extruder("pièce", cercle(0, 3.4, Math.min(long, 6) / 2, 20), [], -1.2, 1.2, enX ? { origine: [cx, cy, z], u: [1, 0, 0], v: [0, 0, 1], w: [0, 1, 0] } : { origine: [cx, cy, z], u: [0, 1, 0], v: [0, 0, 1], w: [1, 0, 0] }), c: [226, 150, 60] }];
  if (/fusible/i.test(t) && /r[ée]armable|ptc/i.test(t)) return [{ m: extruder("pièce", cercle(0, Math.min(h, 11) / 2 + 0.5, Math.min(long, h) / 2, 24), [], -1.4, 1.4, enX ? { origine: [cx, cy, z], u: [1, 0, 0], v: [0, 0, 1], w: [0, 1, 0] } : { origine: [cx, cy, z], u: [0, 1, 0], v: [0, 0, 1], w: [1, 0, 0] }), c: [240, 196, 60] }];
  if (/bornier|borne/i.test(t) || /^X\d/.test(c.ref)) {
    const n = Math.max(1, Math.round(long / 5.08));
    const vis = Array.from({ length: n }, (_, i): Volume => {
      const a = (long * (i + 0.5)) / n;
      return { m: rond(axeZ(enX ? min[0] + a : cx, enX ? cy : min[1] + a, max[2]), 3, 0, 0.2, 16), c: METAL };
    });
    return [boite(VERT_BORNIER), ...vis];
  }
  if (/jack|embase|coaxial/i.test(t)) {
    // entrée ronde du côté où regarde l'embase
    const d = Math.min(6.3, h - 2, court - 2);
    const r = vers[0] ? axeX(vers[0] > 0 ? max[0] : min[0], cy, (z + max[2]) / 2) : axeY(cx, vers[1] > 0 ? max[1] : min[1], (z + max[2]) / 2);
    return d > 2 ? [boite(NOIR), { m: anneau(r, d, d * 0.7, -0.15, 0.15), c: METAL }] : [boite(NOIR)];
  }
  if (/barrette m[âa]le|barrette/i.test(t)) {
    if (/femelle/i.test(t)) return [boite(NOIR, z, Math.min(max[2], z + 8.5))];
    const n = Math.max(1, Math.round(long / 2.54));
    const pins = Array.from({ length: n }, (_, i): Volume => {
      const a = (long * (i + 0.5)) / n;
      const [x, y] = [enX ? min[0] + a : cx, enX ? cy : min[1] + a];
      return { m: pave("pièce", x - 0.32, y - 0.32, z + 2.5, x + 0.32, y + 0.32, z + 8.5), c: LAITON };
    });
    return [boite(NOIR, z, z + 2.5), ...pins];
  }
  if (/transistor|to-?92|ds18b20|lm35/i.test(t) && long < 8) return [{ m: extruder("pièce", cercle(0, 0, 2.3, 20).filter(([, y]) => y > -1.4), [], 2.5, 7, axeZ(cx, cy, z)), c: NOIR }];
  if (/r[ée]gulateur|to-?220|78\d\d|lm317/i.test(t)) return [boite(NOIR, z + 3, z + 12, 0.4), { m: enX ? pave("pièce", min[0] + 0.4, max[1] - 1.6, z + 3, max[0] - 0.4, max[1] - 0.4, max[2]) : pave("pièce", max[0] - 1.6, min[1] + 0.4, z + 3, max[0] - 0.4, max[1] - 0.4, max[2]), c: METAL }];
  if (/buzzer|pi[ée]zo/i.test(t)) return [{ m: rond(base, Math.min(lx, ly), 0, h), c: NOIR }, { m: rond(base, 2.2, h, h + 0.1), c: METAL }];
  if (/ntc|thermistance/i.test(t)) return [...[-1.2, 1.2].map((u): Volume => ({ m: pave("pièce", cx + u - 0.25, cy - 0.25, z, cx + u + 0.25, cy + 0.25, max[2] - 2), c: METAL })), { m: calotte(axeZ(cx, cy, max[2]), 3.6, -3, 3), c: NOIR }];
  if (/relais/i.test(t)) return [boite([40, 90, 180])];
  if (/cosse/i.test(t)) return [{ m: pave("pièce", cx - (enX ? long / 2 : 0.4), cy - (enX ? 0.4 : long / 2), z, cx + (enX ? long / 2 : 0.4), cy + (enX ? 0.4 : long / 2), max[2]), c: METAL }];
  if (/potentiom|bouton|poussoir|interrupteur/i.test(t)) return [boite(GRIS, z, z + h * 0.7), { m: rond(base, Math.min(6, court * 0.6), h * 0.7, h), c: NOIR }];
  if (/dip|circuit int|ampli-?op|pilote|driver|\blm\d|\bne555|support/i.test(t)) return [boite(NOIR, z + 0.5, max[2]), { m: rond(axeZ(min[0] + (enX ? 1.6 : lx / 2), min[1] + (enX ? ly / 2 : 1.6), max[2]), 1.4, 0, 0.1, 12), c: GRIS }];
  if (/module/i.test(t)) return [boite(PLAQUE_BLEUE, z, z + Math.min(h, 1.6)), boite(NOIR, z + Math.min(h, 1.6), max[2], Math.min(lx, ly) * 0.2)];
  return [boite([176, 178, 172])];
}

export interface PieceFacade {
  /** Repère de la face, (u, v) au centre de l'ouverture, w vers l'extérieur, origine sur la surface extérieure. */
  r: Repere;
  /** Épaisseur traversée (couvercle ou paroi). */
  e: number;
  l: number;
  h: number;
  /** Encombrement derrière la face. */
  prof: number;
  forme: "rectangle" | "rond" | "grille" | "tactile";
  /** Nom de l'ouverture : dit quelle pièce dessiner quand elle n'est liée à aucune référence. */
  nom?: string;
  sortie?: string;
  cable?: number;
  module?: P2;
}

/** Pièce montée à travers le couvercle ou une paroi : ce qui dépasse dehors et ce qui descend dedans. */
export function piecesEnFacade(c: Composant | undefined, f: PieceFacade): Volume[] {
  const t = c ? `${c.designation} ${c.valeur ?? ""}` : (f.nom ?? "");
  const { r, e, prof } = f;
  const dessous = -e - prof;
  const cable = (w0: number, w1: number): Volume => ({ m: rond(r, f.cable ?? 5, w0, w1, 16), c: NOIR });
  if (f.sortie === "presse_etoupe") {
    const plats = f.l * 1.45;
    return [{ m: hexagone(r, plats, 0.01, 5), c: GRIS }, { m: rond(r, f.l * 1.15, 5, 11), c: GRIS }, { m: calotte(r, f.l * 1.15, 11, 3.5), c: GRIS }, { m: rond(r, f.l, -e - 8, 0), c: GRIS }, { m: hexagone(r, plats, -e - 4.5, -e - 0.01), c: GRIS }, cable(-e - prof, 32)];
  }
  if (f.sortie === "connecteur") return [{ m: anneau(r, f.l * 1.35, f.l * 0.75, 0.01, 3), c: METAL }, { m: anneau(r, f.l * 0.98, f.l * 0.72, 3, 9), c: METAL }, { m: rond(r, f.l * 0.72, 3, 4), c: NOIR }, { m: rond(r, f.l * 0.95, dessous, 0), c: METAL }];
  if (f.sortie === "encoche") return [cable(-e - 14, 32)];
  if (f.sortie?.startsWith("prise_")) {
    const male = f.sortie !== "prise_femelle";
    const contacts = [-7, 0, 7].map((u): Volume => ({ m: bloc(r, 2, 5, -10, male ? -1 : -9.9, u, u === 0 ? 2 : -2), c: METAL }));
    return [{ m: extruder("pièce", rectangle(-f.l / 2 - 3, -f.h / 2 - 2, f.l / 2 + 3, f.h / 2 + 2), [rectangle(-12, -8, 12, 8)], 0.01, 2.5, r), c: NOIR }, { m: bloc(r, f.l - 0.4, f.h - 0.4, dessous, -10), c: NOIR }, ...contacts];
  }
  if (f.forme === "tactile") return [{ m: bloc(r, Math.min(f.l, 15), Math.min(f.l, 11), -e - 1.6, -e - 0.01), c: PLAQUE_BLEUE }];
  if (f.forme === "grille") {
    if (/ventilateur/i.test(t)) return [{ m: extruder("pièce", rectangle(-f.l / 2 - 2, -f.h / 2 - 2, f.l / 2 + 2, f.h / 2 + 2), [cercle(0, 0, f.l / 2, 32)], dessous, -e - 0.01, r), c: NOIR }, { m: rond(r, f.l * 0.4, dessous, -e - 1), c: GRIS }];
    if (/capteur|dht|bme|sht/i.test(t)) return [{ m: bloc(r, f.l * 0.7, f.l, dessous, -e - 0.5), c: BLANC }];
    return [{ m: rond(r, f.l * 0.96, dessous, -e - 0.01, 32), c: NOIR }];
  }
  if (/lcd|oled|ssd1306|1602|2004|afficheur|7 segments|tm1637|max7219|[ée]cran/i.test(t)) {
    const [ml, mh] = f.module ?? [f.l + 6, f.h + 6];
    const oled = /oled|ssd1306/i.test(t);
    const seg = /afficheur|7 segments|tm1637|max7219/i.test(t);
    const actif: Volume = { m: bloc(r, f.l * 0.9, f.h * 0.7, -0.55, -0.5), c: oled ? [40, 60, 90] : seg ? [150, 28, 28] : [150, 200, 80] };
    return [{ m: bloc(r, f.l - 0.6, f.h - 0.6, -e - 5, -0.6), c: NOIR }, actif, { m: bloc(r, ml, mh, -e - 6.6, -e - 5), c: seg || oled ? PLAQUE_BLEUE : VERT_BORNIER }];
  }
  if (/interrupteur|inverseur|commutateur/i.test(t)) {
    if (f.forme === "rectangle") return [{ m: extruder("pièce", rectangle(-f.l / 2 - 1.5, -f.h / 2 - 1.5, f.l / 2 + 1.5, f.h / 2 + 1.5), [rectangle(-f.l / 2 + 2, -f.h / 2 + 1.5, f.l / 2 - 2, f.h / 2 - 1.5)], 0.01, 2, r), c: NOIR }, { m: extruder("pièce", [[-f.l / 2 + 2, 0], [f.l / 2 - 2, 0], [f.l / 2 - 2, 1.5], [-f.l / 2 + 2, 5]], [], -f.h / 2 + 1.6, f.h / 2 - 1.6, { origine: r.origine, u: r.u, v: r.w, w: r.v }), c: [196, 44, 40] }, { m: bloc(r, f.l - 0.4, f.h - 0.4, dessous, 0), c: NOIR }];
    return [{ m: hexagone(r, 8, 0.01, 2), c: METAL }, { m: rond(r, 5.8, -e - 1, 4), c: METAL }, { m: rond({ ...r, w: incline(r, 0.3) }, 2.8, 3, 13), c: METAL }, { m: bloc(r, 12, 7, dessous, -e - 0.01), c: [40, 90, 180] }];
  }
  if (/\bpir\b|hc-?sr50\d|d[ée]tecteur de (mouvement|pr[ée]sence)/i.test(t)) return [{ m: calotte(r, f.l - 0.6, -e, 11 + e), c: BLANC }, { m: bloc(r, 32, 24, -e - 1.6, -e - 0.01), c: VERT_BORNIER }];
  if (/potentiom/i.test(t)) return [{ m: hexagone(r, 10, 0.01, 2), c: METAL }, { m: rond(r, 15, 2.6, 14, 24), c: NOIR }, { m: bloc(r, 0.9, 6, 14, 14.1, 0, 4), c: BLANC }, { m: rond(r, 6.8, -e, 2.6), c: METAL }, { m: rond(r, 16.5, -e - Math.min(prof, 9), -e - 0.01), c: METAL }];
  if (/bouton|poussoir/i.test(t)) {
    const coul: Couleur = /vert/i.test(t) ? [54, 170, 84] : /noir/i.test(t) ? [70, 72, 76] : /bleu/i.test(t) ? [60, 120, 220] : [208, 46, 40];
    return [{ m: anneau(r, f.l + 3, f.l * 0.78, 0.01, 2), c: GRIS }, { m: rond(r, f.l * 0.74, 0, 4.5), c: coul }, { m: rond(r, f.l - 0.4, -e - prof * 0.7, 0), c: NOIR }, { m: rond(r, f.l * 0.5, dessous, -e - prof * 0.7), c: METAL }];
  }
  if (/\bled\b/i.test(t)) {
    const d = f.l < 5 ? 3 : 5;
    return [{ m: anneau(r, f.l + 1.8, d + 0.1, 0.01, 1.2), c: NOIR }, ...tete(r, d, couleurLed(t)), { m: rond(r, f.l - 0.2, -e - 2.5, -0.01), c: NOIR }];
  }
  // 28BYJ-48 : corps Ø 28 sous la face, deux pattes percées, axe Ø 5 décalé de 8 mm
  if (/28byj/i.test(t) && f.module) {
    const ecart = (f.module[0] - 4) / 2;
    const pattes = extruder("pièce", rectangle(-ecart - 3.5, -3.5, ecart + 3.5, 3.5), [], -e - 0.9, -e - 0.01, r);
    return [{ m: rond(r, 28, dessous, -e - 0.01, 32), c: METAL }, { m: pattes, c: METAL }, { m: rond({ ...r, origine: decale(r, 0, 8) }, 9, -e, -e + 1.5, 24), c: METAL }, { m: rond({ ...r, origine: decale(r, 0, 8) }, 5, -e, -e + 9, 20), c: LAITON }];
  }
  if (/transducteur|ultrason/i.test(t)) return [{ m: rond(r, f.l - 0.3, dessous, 0.6, 32), c: METAL }, { m: rond(r, f.l - 4, 0.6, 0.7, 32), c: [70, 72, 78] }];
  if (/moteur|28byj/i.test(t)) return [{ m: rond(r, 28, dessous, -e - 0.01, 32), c: METAL }, { m: rond(r, 5, -e, 8, 20), c: LAITON }];
  if (/jack|embase/i.test(t)) return [{ m: anneau(r, f.l + 3, f.l * 0.7, 0.01, 1.5), c: METAL }, { m: rond(r, f.l - 0.3, dessous, -1), c: NOIR }];
  if (!c) return []; // simple découpe (accès, fenêtre, passage de cordons)
  if (f.forme === "rond") return [{ m: rond(r, f.l * 0.9, dessous, -e), c: GRIS }];
  return [{ m: bloc(r, f.l * 0.95, f.h * 0.95, dessous, -e), c: GRIS }];
}

/** Origine déplacée de (u, v) dans le plan de la face. */
const decale = (r: Repere, u: number, v: number): P3 => [0, 1, 2].map((i) => r.origine[i]! + u * r.u[i]! + v * r.v[i]!) as P3;

/** Tête de LED qui dépasse de la face. */
function tete(r: Repere, d: number, c: Couleur): Volume[] {
  return [{ m: rond(r, d, -2, d * 0.6), c }, { m: calotte(r, d, d * 0.6, d / 2), c }];
}

/** Axe du levier d'un interrupteur, penché sur le côté. */
function incline(r: Repere, a: number): P3 {
  return [0, 1, 2].map((i) => r.w[i]! * Math.cos(a) + r.v[i]! * Math.sin(a)) as P3;
}

/** Collerette du support de LED, sur le couvercle. */
export const supportLed = (r: Repere, trou: number): Maillage => anneau(r, trou + 1.8, trou < 5 ? 3.1 : 5.1, 0.01, 1.2);

/** Vis à tête cylindrique (couvercle), six pans creux. */
export function vis(x: number, y: number, z: number, d: number): Volume[] {
  const r = axeZ(x, y, z);
  return [{ m: extruder("vis", cercle(0, 0, d * 0.92, 24), [cercle(0, 0, d * 0.45, 6)], 0.01, d, r), c: METAL }, { m: rond(r, d * 0.88, 0, d * 0.35, 6), c: GRIS }];
}

/** Piles rondes couchées dans leur support, ou module (plaquette et composants), dans une boîte (min, max). */
export function pieceLogee(min: P3, max: P3, nom: string, cellules?: { n: number; d: number; l: number }): Volume[] {
  const cx = (min[0] + max[0]) / 2;
  if (cellules) {
    const { n, d, l } = cellules;
    const pas = (max[1] - min[1]) / n;
    const zc = min[2] + 1.6 + d / 2;
    const coul: Couleur = /18650/.test(nom) ? [60, 150, 200] : [70, 130, 90];
    const support = [
      pave("support", min[0], min[1], min[2], max[0], max[1], min[2] + 1.5),
      pave("support", min[0], min[1], min[2], min[0] + 2, max[1], min[2] + d * 0.8),
      pave("support", max[0] - 2, min[1], min[2], max[0], max[1], min[2] + d * 0.8),
      pave("support", min[0], min[1], min[2], max[0], min[1] + 1.2, min[2] + d * 0.6),
      pave("support", min[0], max[1] - 1.2, min[2], max[0], max[1], min[2] + d * 0.6),
    ].map((m): Volume => ({ m, c: NOIR }));
    const piles = Array.from({ length: n }, (_, i): Volume[] => {
      const r = axeX(cx - l / 2, min[1] + pas * (i + 0.5), zc);
      return [{ m: rond(r, d, 0, l, 28), c: coul }, { m: rond(r, d * 0.4, i % 2 ? -1.2 : l, i % 2 ? 0 : l + 1.2, 16), c: METAL }];
    });
    return [...support, ...piles.flat()];
  }
  if (/9 V/.test(nom)) return [{ m: pave("pile", min[0], min[1], min[2], max[0], max[1], max[2]), c: [70, 72, 78] }];
  const h = max[2] - min[2];
  const [lx, ly] = [max[0] - min[0], max[1] - min[1]];
  return [
    { m: pave("module", min[0], min[1], min[2] + 0.5, max[0], max[1], min[2] + 2.1), c: PLAQUE_BLEUE },
    { m: pave("module", min[0] + lx * 0.3, min[1] + ly * 0.25, min[2] + 2.1, min[0] + lx * 0.65, min[1] + ly * 0.75, min[2] + h), c: NOIR },
    { m: pave("module", min[0] + 1, min[1] + ly * 0.2, min[2] + 2.1, min[0] + 3.5, max[1] - ly * 0.2, min[2] + Math.min(h, 5)), c: METAL },
    { m: pave("module", max[0] - 3.5, min[1] + ly * 0.2, min[2] + 2.1, max[0] - 1, max[1] - ly * 0.2, min[2] + Math.min(h, 5)), c: METAL },
  ];
}

/** Regroupe les volumes par couleur pour l'aperçu. */
export function groupes(vs: Volume[], dz = 0): GroupeApercu[] {
  const m = new Map<string, GroupeApercu>();
  for (const v of vs) {
    const cle = v.c.join(",");
    const g = m.get(cle) ?? { volumes: [], couleur: v.c, dz };
    g.volumes.push(v.m);
    m.set(cle, g);
  }
  return [...m.values()];
}
