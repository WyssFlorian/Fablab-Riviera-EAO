// Export STEP (ISO 10303-21, AP214) et STL, sans bibliothèque (Florian, 13.12.2026) : le boîtier en format
// modifiable dans un logiciel de dessin 3D (Fusion 360, FreeCAD, Onshape : STEP ; Tinkercad : STL).
// Chaque volume devient un solide à faces planes (B-rep), arêtes partagées entre faces voisines.
import type { Maillage, P3 } from "./maillage.ts";

const nb = (x: number) => {
  const t = (Math.round(x * 10000) / 10000).toString();
  return t.includes(".") || t.includes("e") ? t : `${t}.`;
};
const txt = (s: string) => `'${s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7e]/g, "_").replace(/'/g, "''")}'`;

function sous(a: P3, b: P3): P3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function vect(a: P3, b: P3): P3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norme(a: P3): P3 {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/** Normale d'une boucle (méthode de Newell), sens trigonométrique = vers l'extérieur. */
function normale(pts: P3[]): P3 {
  const n: P3 = [0, 0, 0];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    n[0] += (a[1] - b[1]) * (a[2] + b[2]);
    n[1] += (a[2] - b[2]) * (a[0] + b[0]);
    n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return norme(n);
}

/** Faces d'un maillage : faces planes d'origine, ou ses triangles à défaut. */
function facesDe(m: Maillage): number[][][] {
  return m.faces ?? m.triangles.map((t) => [[...t]]);
}

/** Fichier STEP : un solide par volume, tous dans la même pièce (à combiner dans le logiciel de dessin). */
export function fichierStep(volumes: Maillage[], nomPiece: string, date = new Date()): string {
  const lignes: string[] = [];
  let id = 0;
  const e = (def: string) => {
    lignes.push(`#${++id}=${def};`);
    return `#${id}`;
  };
  const solides: string[] = [];
  for (const m of volumes) {
    const points = new Map<number, string>();
    const sommet = (i: number) => {
      let v = points.get(i);
      if (!v) {
        const [x, y, z] = m.sommets[i]!;
        v = e(`VERTEX_POINT('',${e(`CARTESIAN_POINT('',(${nb(x)},${nb(y)},${nb(z)}))`)})`);
        points.set(i, v);
      }
      return v;
    };
    const aretes = new Map<string, { ref: string; de: number }>();
    const arete = (a: number, b: number) => {
      const cle = a < b ? `${a}-${b}` : `${b}-${a}`;
      let x = aretes.get(cle);
      if (!x) {
        const [i, j] = a < b ? [a, b] : [b, a];
        const pa = m.sommets[i]!;
        const d = sous(m.sommets[j]!, pa);
        const l = Math.hypot(...d);
        const ligne = e(`LINE('',${e(`CARTESIAN_POINT('',(${nb(pa[0])},${nb(pa[1])},${nb(pa[2])}))`)},${e(`VECTOR('',${e(`DIRECTION('',(${norme(d).map(nb).join(",")}))`)},${nb(l)})`)})`);
        x = { ref: e(`EDGE_CURVE('',${sommet(i)},${sommet(j)},${ligne},.T.)`), de: i };
        aretes.set(cle, x);
      }
      return e(`ORIENTED_EDGE('',*,*,${x.ref},${x.de === a ? ".T." : ".F."})`);
    };
    const faces: string[] = [];
    for (const f of facesDe(m)) {
      const ext = f[0]!.map((i) => m.sommets[i]!);
      if (ext.length < 3) continue;
      const n = normale(ext);
      const ref = norme(sous(ext[1]!, ext[0]!));
      const plan = e(`PLANE('',${e(`AXIS2_PLACEMENT_3D('',${e(`CARTESIAN_POINT('',(${ext[0]!.map(nb).join(",")}))`)},${e(`DIRECTION('',(${n.map(nb).join(",")}))`)},${e(`DIRECTION('',(${norme(vect(vect(n, ref), n)).map(nb).join(",")}))`)})`)})`);
      const bornes = f.map((b, k) => {
        const boucle = e(`EDGE_LOOP('',(${b.map((a, i) => arete(a, b[(i + 1) % b.length]!)).join(",")}))`);
        return e(`${k === 0 ? "FACE_OUTER_BOUND" : "FACE_BOUND"}('',${boucle},.T.)`);
      });
      faces.push(e(`ADVANCED_FACE('',(${bornes.join(",")}),${plan},.T.)`));
    }
    solides.push(e(`MANIFOLD_SOLID_BREP(${txt(m.nom)},${e(`CLOSED_SHELL('',(${faces.join(",")}))`)})`));
  }
  // contexte : millimètres, produit unique
  const mm = e("(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))");
  const rad = e("(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))");
  const sr = e("(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())");
  const incert = e(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-04),${mm},'distance_accuracy_value','')`);
  const ctx = e(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${incert}))GLOBAL_UNIT_ASSIGNED_CONTEXT((${mm},${rad},${sr}))REPRESENTATION_CONTEXT('Context3D','3D Context with 1E-04 mm uncertainty'))`);
  const origine = e(`AXIS2_PLACEMENT_3D('',${e("CARTESIAN_POINT('',(0.,0.,0.))")},${e("DIRECTION('',(0.,0.,1.))")},${e("DIRECTION('',(1.,0.,0.))")})`);
  const rep = e(`ADVANCED_BREP_SHAPE_REPRESENTATION(${txt(nomPiece)},(${[origine, ...solides].join(",")}),${ctx})`);
  const appCtx = e("APPLICATION_CONTEXT('automotive design')");
  e(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${appCtx})`);
  const pctx = e(`PRODUCT_CONTEXT('',${appCtx},'mechanical')`);
  const produit = e(`PRODUCT(${txt(nomPiece)},${txt(nomPiece)},'',(${pctx}))`);
  const form = e(`PRODUCT_DEFINITION_FORMATION('','',${produit})`);
  const pdctx = e(`PRODUCT_DEFINITION_CONTEXT('part definition',${appCtx},'design')`);
  const pdef = e(`PRODUCT_DEFINITION('design','',${form},${pdctx})`);
  const pds = e(`PRODUCT_DEFINITION_SHAPE('','',${pdef})`);
  e(`SHAPE_DEFINITION_REPRESENTATION(${pds},${rep})`);
  e(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(${produit}))`);
  const horodatage = date.toISOString().slice(0, 19);
  return [
    "ISO-10303-21;",
    "HEADER;",
    "FILE_DESCRIPTION(('Fablab-Riviera EAO : boitier'),'2;1');",
    `FILE_NAME(${txt(nomPiece)},'${horodatage}',('Fablab-Riviera'),('Fablab-Riviera'),'EAO Fablab-Riviera','EAO Fablab-Riviera','');`,
    "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));",
    "ENDSEC;",
    "DATA;",
    ...lignes,
    "ENDSEC;",
    "END-ISO-10303-21;",
    "",
  ].join("\n");
}

/** STL binaire (Tinkercad, trancheurs) : tous les volumes dans un seul objet. */
export function fichierStl(volumes: Maillage[], titre: string): Uint8Array {
  const n = volumes.reduce((s, m) => s + m.triangles.length, 0);
  const buf = new ArrayBuffer(84 + 50 * n);
  const dv = new DataView(buf);
  const entete = new TextEncoder().encode(titre.normalize("NFD").replace(/[^\x20-\x7e]/g, "").slice(0, 79));
  new Uint8Array(buf, 0, 80).set(entete);
  dv.setUint32(80, n, true);
  let o = 84;
  for (const m of volumes)
    for (const [a, b, c] of m.triangles) {
      const [p, q, r] = [m.sommets[a]!, m.sommets[b]!, m.sommets[c]!];
      const nn = norme(vect(sous(q, p), sous(r, p)));
      for (const v of [nn, p, q, r]) {
        dv.setFloat32(o, v[0], true);
        dv.setFloat32(o + 4, v[1], true);
        dv.setFloat32(o + 8, v[2], true);
        o += 12;
      }
      dv.setUint16(o, 0, true);
      o += 2;
    }
  return new Uint8Array(buf);
}
