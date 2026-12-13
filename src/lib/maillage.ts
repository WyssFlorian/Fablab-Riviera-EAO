// Géométrie 3D sans bibliothèque : extrusion de polygones à trous, triangulation, export 3MF.
// Chaque pièce est un volume fermé ; les volumes d'une même partie (fond, couvercle) se recouvrent
// et le logiciel de tranchage les réunit (composants d'un objet 3MF).

export type P2 = [number, number];
export type P3 = [number, number, number];

export interface Maillage {
  nom: string;
  sommets: P3[];
  triangles: [number, number, number][];
  /**
   * Faces planes d'origine (extrusions) : chaque face = boucles d'indices de sommets, la première extérieure,
   * les suivantes des trous ; sens trigonométrique vu de l'extérieur. Sert à l'export STEP modifiable.
   */
  faces?: number[][][];
}

/** Repère d'une extrusion : point = origine + u·U + v·V + w·W (w = épaisseur). */
export interface Repere {
  origine: P3;
  u: P3;
  v: P3;
  w: P3;
}

export const REPERE_XY: Repere = { origine: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], w: [0, 0, 1] };

const aire = (pts: P2[]) => pts.reduce((s, a, i) => { const b = pts[(i + 1) % pts.length]!; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;

export function cercle(cx: number, cy: number, r: number, n = 32): P2[] {
  return Array.from({ length: n }, (_, i) => [cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n)] as P2);
}

export function rectangle(x0: number, y0: number, x1: number, y1: number): P2[] {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}

/** Rectangle aux angles arrondis (sens trigonométrique). */
export function rectArrondi(x0: number, y0: number, x1: number, y1: number, r: number, n = 8): P2[] {
  r = Math.max(0, Math.min(r, (x1 - x0) / 2 - 1e-3, (y1 - y0) / 2 - 1e-3));
  if (r < 0.05) return rectangle(x0, y0, x1, y1);
  const coins: [number, number, number][] = [[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]];
  const res: P2[] = [];
  for (const [cx, cy, a0] of coins)
    for (let i = 0; i <= n; i++) {
      const a = ((a0 + (90 * i) / n) * Math.PI) / 180;
      res.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  return res;
}

/** Secteur d'anneau (coin arrondi d'une paroi), angles en degrés, sens trigonométrique. */
export function secteurAnneau(cx: number, cy: number, rExt: number, rInt: number, a0: number, a1: number, n = 10): P2[] {
  const ext: P2[] = [];
  const int: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    ext.push([cx + rExt * Math.cos(a), cy + rExt * Math.sin(a)]);
    int.push([cx + rInt * Math.cos(a), cy + rInt * Math.sin(a)]);
  }
  return rInt > 0.01 ? [...ext, ...int.reverse()] : [[cx, cy], ...ext];
}

function cross(o: P2, a: P2, b: P2): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function dansTriangle(p: P2, a: P2, b: P2, c: P2): boolean {
  const d1 = cross(a, b, p);
  const d2 = cross(b, c, p);
  const d3 = cross(c, a, p);
  return d1 >= -1e-9 && d2 >= -1e-9 && d3 >= -1e-9;
}

function segmentsCoupent(a: P2, b: P2, c: P2, d: P2): boolean {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
}

/**
 * Triangule un polygone à trous (contour et trous sans croisement). Rend des triangles d'indices dans la liste
 * [...contour, ...trous[0], ...trous[1]…], orientés dans le sens trigonométrique.
 */
export function trianguler(contour: P2[], trous: P2[][]): [number, number, number][] {
  const pts: P2[] = [];
  const anneau = (ring: P2[], sens: 1 | -1): number[] => {
    const debut = pts.length;
    pts.push(...ring);
    const idx = ring.map((_, i) => debut + i);
    return Math.sign(aire(ring)) === sens ? idx : idx.reverse();
  };
  let poly = anneau(contour, 1);
  const lesTrous = trous.map((t) => anneau(t, -1));
  // pont entre chaque trou et le contour, du trou le plus à droite au plus à gauche
  lesTrous.sort((a, b) => Math.max(...b.map((i) => pts[i]![0])) - Math.max(...a.map((i) => pts[i]![0])));
  const restants = [...lesTrous];
  for (const trou of lesTrous) {
    restants.shift();
    const k = trou.reduce((m, i, j) => (pts[i]![0] > pts[trou[m]!]![0] ? j : m), 0);
    const M = pts[trou[k]!]!;
    const aretes: [P2, P2][] = [];
    const ajouter = (ring: number[]) => ring.forEach((i, j) => aretes.push([pts[i]!, pts[ring[(j + 1) % ring.length]!]!]));
    ajouter(poly);
    ajouter(trou);
    restants.forEach(ajouter);
    const candidats = poly.map((i, pos) => ({ i, pos, d: (pts[i]![0] - M[0]) ** 2 + (pts[i]![1] - M[1]) ** 2 })).sort((a, b) => a.d - b.d);
    let choisi = candidats[0]!;
    for (const c of candidats) {
      const V = pts[c.i]!;
      if (aretes.some(([a, b]) => segmentsCoupent(M, V, a, b))) continue;
      // le pont doit partir vers l'intérieur du contour au sommet V
      const prev = pts[poly[(c.pos - 1 + poly.length) % poly.length]!]!;
      const next = pts[poly[(c.pos + 1) % poly.length]!]!;
      const convexe = cross(prev, V, next) >= 0;
      const g1 = cross(prev, V, M);
      const g2 = cross(V, next, M);
      if (convexe ? g1 >= -1e-9 && g2 >= -1e-9 : g1 >= -1e-9 || g2 >= -1e-9) {
        choisi = c;
        break;
      }
    }
    const tour = [...trou.slice(k), ...trou.slice(0, k), trou[k]!];
    poly = [...poly.slice(0, choisi.pos + 1), ...tour, ...poly.slice(choisi.pos)];
  }
  // découpage des oreilles
  const res: [number, number, number][] = [];
  const idx = [...poly];
  let garde = 0;
  while (idx.length > 3 && garde < 100000) {
    garde++;
    let coupe = false;
    for (let j = 0; j < idx.length; j++) {
      const ia = idx[(j - 1 + idx.length) % idx.length]!;
      const ib = idx[j]!;
      const ic = idx[(j + 1) % idx.length]!;
      const a = pts[ia]!;
      const b = pts[ib]!;
      const c = pts[ic]!;
      const cr = cross(a, b, c);
      if (cr < -1e-9) continue;
      let vide = true;
      if (cr > 1e-9)
        for (const k of idx) {
          if (k === ia || k === ib || k === ic) continue;
          const q = pts[k]!;
          if ((q[0] === a[0] && q[1] === a[1]) || (q[0] === b[0] && q[1] === b[1]) || (q[0] === c[0] && q[1] === c[1])) continue;
          if (dansTriangle(q, a, b, c)) {
            vide = false;
            break;
          }
        }
      if (!vide) continue;
      if (ia !== ib && ib !== ic && ia !== ic) res.push([ia, ib, ic]);
      idx.splice(j, 1);
      coupe = true;
      break;
    }
    if (!coupe) {
      // arrondis numériques : on coupe le sommet le plus convexe
      let best = 0;
      let bv = -Infinity;
      for (let j = 0; j < idx.length; j++) {
        const v = cross(pts[idx[(j - 1 + idx.length) % idx.length]!]!, pts[idx[j]!]!, pts[idx[(j + 1) % idx.length]!]!);
        if (v > bv) {
          bv = v;
          best = j;
        }
      }
      res.push([idx[(best - 1 + idx.length) % idx.length]!, idx[best]!, idx[(best + 1) % idx.length]!]);
      idx.splice(best, 1);
    }
  }
  if (idx.length === 3) res.push([idx[0]!, idx[1]!, idx[2]!]);
  return res;
}

function placer(r: Repere, u: number, v: number, w: number): P3 {
  return [0, 1, 2].map((k) => r.origine[k]! + u * r.u[k]! + v * r.v[k]! + w * r.w[k]!) as P3;
}

function determinant(r: Repere): number {
  const [a, b, c] = [r.u, r.v, r.w];
  return a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
}

/** Extrude un polygone à trous de w0 à w1 dans le repère donné : volume fermé, faces vers l'extérieur. */
export function extruder(nom: string, contour: P2[], trous: P2[][], w0: number, w1: number, r: Repere = REPERE_XY): Maillage {
  const ext = aire(contour) > 0 ? contour : [...contour].reverse();
  const tr = trous.map((t) => (aire(t) < 0 ? t : [...t].reverse()));
  const anneaux = [ext, ...tr];
  const plat = anneaux.flat();
  const n = plat.length;
  const sommets: P3[] = [...plat.map(([u, v]) => placer(r, u, v, w0)), ...plat.map(([u, v]) => placer(r, u, v, w1))];
  const triangles: [number, number, number][] = [];
  // la triangulation réoriente les anneaux : on la refait sur les anneaux déjà orientés pour garder les indices
  const caps = trianguler(ext, tr);
  for (const [a, b, c] of caps) {
    triangles.push([a + n, b + n, c + n]); // dessus (w1)
    triangles.push([a, c, b]); // dessous (w0)
  }
  let debut = 0;
  for (const ring of anneaux) {
    for (let i = 0; i < ring.length; i++) {
      const a = debut + i;
      const b = debut + ((i + 1) % ring.length);
      triangles.push([a, b, b + n], [a, b + n, a + n]);
    }
    debut += ring.length;
  }
  // faces planes : dessus (w1), dessous (w0), et un quadrilatère par côté
  const boucles: number[][] = [];
  debut = 0;
  for (const ring of anneaux) {
    boucles.push(ring.map((_, i) => debut + i));
    debut += ring.length;
  }
  const faces: number[][][] = [boucles.map((b) => b.map((i) => i + n)), boucles.map((b) => [...b].reverse())];
  for (const b of boucles) for (let i = 0; i < b.length; i++) {
    const a = b[i]!;
    const c = b[(i + 1) % b.length]!;
    faces.push([[a, c, c + n, a + n]]);
  }
  const inverse = (determinant(r) < 0) !== (w1 < w0);
  return {
    nom,
    sommets,
    triangles: inverse ? triangles.map(([a, b, c]) => [a, c, b]) : triangles,
    faces: inverse ? faces.map((f) => f.map((b) => [...b].reverse())) : faces,
  };
}

/** Pavé aligné sur les axes. */
export function pave(nom: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Maillage {
  return extruder(nom, rectangle(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)), [], Math.min(z0, z1), Math.max(z0, z1));
}

/** Tube vertical (trou de rayon rInt, plein si 0). */
export function tube(nom: string, cx: number, cy: number, rExt: number, rInt: number, z0: number, z1: number, n = 32): Maillage {
  return extruder(nom, cercle(cx, cy, rExt, n), rInt > 0 ? [cercle(cx, cy, rInt, Math.max(12, Math.round(n * 0.75)))] : [], z0, z1);
}

/** Retourne une partie (rotation de 180° autour de l'axe X) pour l'imprimer face extérieure sur le plateau. */
export function retourner(m: Maillage, zMax: number, yMax: number): Maillage {
  return { ...m, sommets: m.sommets.map(([x, y, z]) => [x, yMax - y, zMax - z] as P3) };
}

export function deplacer(m: Maillage, dx: number, dy: number, dz: number): Maillage {
  return { ...m, sommets: m.sommets.map(([x, y, z]) => [x + dx, y + dy, z + dz] as P3) };
}

/** Volume (mm³) d'un maillage fermé, positif si les faces regardent vers l'extérieur. */
export function volume(m: Maillage): number {
  let v = 0;
  for (const [a, b, c] of m.triangles) {
    const [p, q, r] = [m.sommets[a]!, m.sommets[b]!, m.sommets[c]!];
    v += (p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6;
  }
  return v;
}

/** Vrai si chaque arête est partagée par exactement deux triangles, en sens opposés (volume fermé). */
export function estFerme(m: Maillage): boolean {
  const cle = (i: number) => m.sommets[i]!.map((x) => x.toFixed(5)).join(",");
  const aretes = new Map<string, number>();
  for (const t of m.triangles) {
    const [a, b, c] = t.map(cle) as [string, string, string];
    if (a === b || b === c || a === c) continue;
    for (const [p, q] of [[a, b], [b, c], [c, a]] as [string, string][]) aretes.set(`${p}|${q}`, (aretes.get(`${p}|${q}`) ?? 0) + 1);
  }
  for (const [k, n] of aretes) {
    const [p, q] = k.split("|");
    if (n !== 1 || aretes.get(`${q}|${p}`) !== 1) return false;
  }
  return true;
}

// ---------- 3MF (archive ZIP sans compression) ----------

const TABLE_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(d: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of d) c = TABLE_CRC[(c ^ x) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Archive ZIP « stockée » (sans compression) : suffisant pour 3MF et lisible partout. */
export function zip(fichiers: { nom: string; donnees: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const morceaux: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let decalage = 0;
  for (const f of fichiers) {
    const nom = enc.encode(f.nom);
    const crc = crc32(f.donnees);
    const tete = new DataView(new ArrayBuffer(30));
    tete.setUint32(0, 0x04034b50, true);
    tete.setUint16(4, 20, true);
    tete.setUint16(6, 0x0800, true);
    tete.setUint32(14, crc, true);
    tete.setUint32(18, f.donnees.length, true);
    tete.setUint32(22, f.donnees.length, true);
    tete.setUint16(26, nom.length, true);
    morceaux.push(new Uint8Array(tete.buffer), nom, f.donnees);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, f.donnees.length, true);
    c.setUint32(24, f.donnees.length, true);
    c.setUint16(28, nom.length, true);
    c.setUint32(42, decalage, true);
    central.push(new Uint8Array(c.buffer), nom);
    decalage += 30 + nom.length + f.donnees.length;
  }
  const tailleCentral = central.reduce((s, x) => s + x.length, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true);
  fin.setUint16(8, fichiers.length, true);
  fin.setUint16(10, fichiers.length, true);
  fin.setUint32(12, tailleCentral, true);
  fin.setUint32(16, decalage, true);
  const tout = [...morceaux, ...central, new Uint8Array(fin.buffer)];
  const res = new Uint8Array(tout.reduce((s, x) => s + x.length, 0));
  let o = 0;
  for (const x of tout) {
    res.set(x, o);
    o += x.length;
  }
  return res;
}

const xml = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const nb = (x: number) => (Math.round(x * 1000) / 1000).toString();

/** Modèle 3MF : une pièce imprimable par entrée, faite de volumes qui se recouvrent (réunis au tranchage). */
export function modele3mf(pieces: { nom: string; volumes: Maillage[] }[], titre: string): string {
  let id = 1;
  const objets: string[] = [];
  const items: string[] = [];
  for (const piece of pieces) {
    const ids: number[] = [];
    for (const m of piece.volumes) {
      const v = m.sommets.map(([x, y, z]) => `<vertex x="${nb(x)}" y="${nb(y)}" z="${nb(z)}"/>`).join("");
      const t = m.triangles.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join("");
      objets.push(`<object id="${id}" name="${xml(m.nom)}" type="model"><mesh><vertices>${v}</vertices><triangles>${t}</triangles></mesh></object>`);
      ids.push(id++);
    }
    objets.push(`<object id="${id}" name="${xml(piece.nom)}" type="model"><components>${ids.map((i) => `<component objectid="${i}"/>`).join("")}</components></object>`);
    items.push(`<item objectid="${id}"/>`);
    id++;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="fr-CH" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Title">${xml(titre)}</metadata>
<metadata name="Designer">Fablab-Riviera EAO</metadata>
<metadata name="LicenseTerms">CC BY-SA 4.0</metadata>
<resources>${objets.join("\n")}</resources>
<build>${items.join("")}</build>
</model>`;
}

export function fichier3mf(pieces: { nom: string; volumes: Maillage[] }[], titre: string): Uint8Array {
  const enc = new TextEncoder();
  return zip([
    {
      nom: "[Content_Types].xml",
      donnees: enc.encode(
        `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`,
      ),
    },
    {
      nom: "_rels/.rels",
      donnees: enc.encode(
        `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`,
      ),
    },
    { nom: "3D/3dmodel.model", donnees: enc.encode(modele3mf(pieces, titre)) },
  ]);
}
