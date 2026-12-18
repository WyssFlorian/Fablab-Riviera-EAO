// Extrait de la bibliothèque officielle KiCad (kicad-footprints) les cotes des empreintes nommées dans
// src/lib/kicad-regles.ts, et écrit src/lib/kicad-bibliotheque.ts (données sous CC BY-SA 4.0, voir l'en-tête).
// Usage : node scripts/kicad-extraire.ts   (télécharge les fichiers .kicad_mod depuis gitlab.com, tag VERSION_KICAD)
import { writeFileSync } from "node:fs";
import { GABARITS_N, REGLES_KICAD, VERSION_KICAD, nomPourN } from "../src/lib/kicad-regles.ts";

type S = string | S[];

/** Lecteur d'expressions S (format .kicad_mod). */
function lireS(texte: string): S {
  let i = 0;
  const pile: S[][] = [[]];
  while (i < texte.length) {
    const c = texte[i]!;
    if (c === "(") {
      pile.push([]);
      i++;
    } else if (c === ")") {
      const fini = pile.pop()!;
      pile[pile.length - 1]!.push(fini);
      i++;
    } else if (/\s/.test(c)) i++;
    else if (c === '"') {
      let j = i + 1;
      let s = "";
      while (texte[j] !== '"') {
        if (texte[j] === "\\") j++;
        s += texte[j];
        j++;
      }
      pile[pile.length - 1]!.push(s);
      i = j + 1;
    } else {
      let j = i;
      while (j < texte.length && !/[\s()]/.test(texte[j]!)) j++;
      pile[pile.length - 1]!.push(texte.slice(i, j));
      i = j;
    }
  }
  return pile[0]![0]!;
}

const enfants = (n: S, nom: string): S[][] => (Array.isArray(n) ? (n.filter((x) => Array.isArray(x) && x[0] === nom) as S[][]) : []);
const un = (n: S, nom: string): S[] | undefined => enfants(n, nom)[0];
const num = (v: S | undefined): number => Number(v);
const r3 = (v: number) => Math.round(v * 1000) / 1000;

interface Pastille { n: string; x: number; y: number; percage: number; l: number; h: number; forme: string }

function boite(pts: [number, number][]): [number, number, number, number] | undefined {
  if (!pts.length) return undefined;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [r3(Math.min(...xs)), r3(Math.min(...ys)), r3(Math.max(...xs)), r3(Math.max(...ys))];
}

/** Points d'un calque (lignes, rectangles, cercles, arcs, polygones) pour l'encombrement. */
function pointsCalque(fp: S, calque: string): [number, number][] {
  const pts: [number, number][] = [];
  const xy = (n?: S[]) => (n ? ([num(n[1]), num(n[2])] as [number, number]) : undefined);
  for (const type of ["fp_line", "fp_rect", "fp_arc", "fp_circle", "fp_poly"]) {
    for (const e of enfants(fp, type)) {
      if (un(e, "layer")?.[1] !== calque) continue;
      if (type === "fp_circle") {
        const c = xy(un(e, "center"))!;
        const b = xy(un(e, "end"))!;
        const r = Math.hypot(b[0] - c[0], b[1] - c[1]);
        pts.push([c[0] - r, c[1] - r], [c[0] + r, c[1] + r]);
      } else if (type === "fp_poly") {
        for (const p of enfants(un(e, "pts") ?? [], "xy")) pts.push(xy(p)!);
      } else {
        for (const k of ["start", "mid", "end"]) {
          const p = xy(un(e, k));
          if (p) pts.push(p);
        }
      }
    }
  }
  return pts;
}

async function lire(nom: string, version: string) {
  const [lib, fp] = nom.split(":");
  const url = `https://gitlab.com/kicad/libraries/kicad-footprints/-/raw/${version}/${encodeURIComponent(lib + ".pretty").replace(/%2E/g, ".")}/${encodeURIComponent(fp + ".kicad_mod").replace(/%2C/g, ",")}`;
  const rep = await fetch(url);
  if (!rep.ok) throw new Error(`${nom} (${version}) : HTTP ${rep.status}`);
  const s = lireS(await rep.text());
  const pastilles: Pastille[] = [];
  const trous: { x: number; y: number; diametre: number }[] = [];
  let cms = false;
  for (const p of enfants(s, "pad")) {
    const [, n, type, forme] = p as string[];
    const at = un(p, "at")!;
    const taille = un(p, "size")!;
    const drill = un(p, "drill");
    // perçage ovale « (drill oval 1 1.5) » : on garde le petit côté
    const d = drill ? (drill[1] === "oval" ? Math.min(num(drill[2]), num(drill[3] ?? drill[2])) : num(drill[1])) : 0;
    if (type === "np_thru_hole") trous.push({ x: r3(num(at[1])), y: r3(num(at[2])), diametre: r3(d) });
    else if (type === "thru_hole") pastilles.push({ n: String(n), x: r3(num(at[1])), y: r3(num(at[2])), percage: r3(d), l: r3(num(taille[1])), h: r3(num(taille[2])), forme: String(forme) });
    else if (type === "smd") {
      cms = true;
      pastilles.push({ n: String(n), x: r3(num(at[1])), y: r3(num(at[2])), percage: 0, l: r3(num(taille[1])), h: r3(num(taille[2])), forme: String(forme) });
    }
  }
  const descr = (un(s, "descr")?.[1] as string | undefined) ?? "";
  return {
    description: descr.slice(0, 160),
    ...(version !== VERSION_KICAD ? { version } : {}),
    pastilles,
    ...(trous.length ? { trous } : {}),
    ...(cms ? { cms: true } : {}),
    contour: boite(pointsCalque(s, "F.Fab")) ?? boite(pointsCalque(s, "F.SilkS")),
    encombrement: boite(pointsCalque(s, "F.CrtYd")),
  };
}

// Noms concrets à extraire
const voulus = new Map<string, string>();
for (const r of REGLES_KICAD) {
  if (!r.empreinte) continue;
  const v = r.version ?? VERSION_KICAD;
  if (r.empreinte.includes("$1")) {
    const tailles = r.empreinte.includes("15.24") ? [40] : [4, 6, 8, 14, 16, 18, 20, 24, 28];
    for (const n of tailles) voulus.set(r.empreinte.replace("$1", String(n)), v);
  } else if (r.empreinte.includes("{n")) {
    for (const n of GABARITS_N[r.empreinte] ?? []) voulus.set(nomPourN(r.empreinte, n)!, v);
  } else voulus.set(r.empreinte, v);
}

const donnees: Record<string, unknown> = {};
for (const [nom, v] of [...voulus].sort()) {
  donnees[nom] = await lire(nom, v);
  process.stdout.write(".");
}
const entete = `// FICHIER GÉNÉRÉ par scripts/kicad-extraire.ts : ne pas modifier à la main.
// Cotes extraites de la bibliothèque officielle d'empreintes KiCad (https://gitlab.com/kicad/libraries/kicad-footprints),
// tag ${VERSION_KICAD} (sauf mention « version »). © contributeur·ices de la bibliothèque KiCad.
// Ces données sont sous licence Creative Commons CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/legalcode),
// avec l'exception de la bibliothèque KiCad : les cartes conçues avec ces données ne sont pas soumises à la licence.
// Cette collection extraite reste sous CC BY-SA 4.0 (voir LICENCE.md) ; le reste du code du dépôt est sous MIT.
// Unités : mm, repère KiCad (y vers le bas). contour = calque F.Fab (corps), encombrement = calque F.CrtYd.
`;
writeFileSync(
  new URL("../src/lib/kicad-bibliotheque.ts", import.meta.url),
  `${entete}import type { EmpreinteBruteKicad } from "./kicad.ts";\n\nexport const VERSION_BIBLIOTHEQUE = ${JSON.stringify(VERSION_KICAD)};\n\nexport const BIBLIOTHEQUE_KICAD: Record<string, EmpreinteBruteKicad> = {\n${Object.entries(donnees).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join("\n")}\n};\n`,
);
console.log(`\n${Object.keys(donnees).length} empreinte(s) → src/lib/kicad-bibliotheque.ts`);
