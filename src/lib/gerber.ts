// Fichiers de fabrication calculés depuis la géométrie de la carte (jamais par l'IA) :
// cuivre du dessous et contour en Gerber RS-274X, perçages en Excellon.
import type { Projet } from "./projet.ts";
import { composantsPlaces, toutesPastilles, trousFixation } from "./carte.ts";

const LOGICIEL = `Fablab-Riviera,EAO,${typeof __VERSION_EAO__ === "string" ? __VERSION_EAO__ : "V.1.dev"}`;

/** Coordonnée Gerber au format 4.6 (millionièmes de mm). */
function c(v: number): string {
  return String(Math.round(v * 1e6));
}

function mm(v: number): string {
  return v.toFixed(3);
}

function entete(fonction: string, extra: string[] = []): string[] {
  return [
    "G04 Fablab-Riviera EAO : fichier calcule par la page, a verifier*",
    `%TF.GenerationSoftware,${LOGICIEL}*%`,
    `%TF.FileFunction,${fonction}*%`,
    ...extra,
    "%FSLAX46Y46*%",
    "%MOMM*%",
    "%LPD*%",
  ];
}

class Ouvertures {
  private parDiametre = new Map<string, number>();
  code(d: number): number {
    const k = mm(d);
    let n = this.parDiametre.get(k);
    if (n === undefined) {
      n = 10 + this.parDiametre.size;
      this.parDiametre.set(k, n);
    }
    return n;
  }
  definitions(): string[] {
    return [...this.parDiametre].map(([d, n]) => `%ADD${n}C,${d}*%`);
  }
}

/** Cuivre d'une face (B_Cu dessous par défaut, F_Cu dessus), vu de dessus comme le veut la norme Gerber. */
export function gerberCuivre(p: Projet, face: "dessous" | "dessus" = "dessous"): string {
  const ap = new Ouvertures();
  const corps: string[] = ["G01*"];
  for (const t of p.carte.pistes) {
    if ((t.face ?? "dessous") !== face) continue;
    corps.push(`D${ap.code(t.largeur_mm)}*`);
    t.points.forEach((pt, i) => corps.push(`X${c(pt[0])}Y${c(pt[1])}${i ? "D01" : "D02"}*`));
  }
  for (const pad of toutesPastilles(p)) {
    corps.push(`D${ap.code(pad.diametre)}*`);
    corps.push(`X${c(pad.x)}Y${c(pad.y)}D03*`);
  }
  const couche = p.carte.faces === 2 ? (face === "dessus" ? "Copper,L1,Top" : "Copper,L2,Bot") : "Copper,L1,Bot";
  return [...entete(couche, ["%TF.FilePolarity,Positive*%"]), ...ap.definitions(), ...corps, "M02*", ""].join("\n");
}

/** Contour de la carte (Edge_Cuts). */
export function gerberContour(p: Projet): string {
  const W = p.carte.largeur_mm ?? 0;
  const H = p.carte.hauteur_mm ?? 0;
  return [
    ...entete("Profile,NP"),
    "%ADD10C,0.100*%",
    "G01*",
    "D10*",
    `X${c(0)}Y${c(0)}D02*`,
    `X${c(W)}Y${c(0)}D01*`,
    `X${c(W)}Y${c(H)}D01*`,
    `X${c(0)}Y${c(H)}D01*`,
    `X${c(0)}Y${c(0)}D01*`,
    "M02*",
    "",
  ].join("\n");
}

/** Perçages (Excellon, mm), un outil par diamètre. */
export function excellon(p: Projet): string {
  return percer(toutesPastilles(p));
}

/** Trous de fixation, dans leur propre fichier : ils ne portent pas de cuivre (non métallisés). */
export function excellonFixation(p: Projet): string {
  return percer(trousFixation(p).map((t) => ({ x: t.x, y: t.y, percage: t.diametre })));
}

function percer(trous: { x: number; y: number; percage: number }[]): string {
  const diametres = [...new Set(trous.map((t) => t.percage.toFixed(3)))].sort((a, b) => Number(a) - Number(b));
  const lignes = ["M48", "; Fablab-Riviera EAO : percages calcules par la page, a verifier", "; FORMAT={-:-/ absolute / metric / decimal}", "FMAT,2", "METRIC,TZ"];
  diametres.forEach((d, i) => lignes.push(`T${i + 1}C${d}`));
  lignes.push("%", "G90", "G05");
  diametres.forEach((d, i) => {
    lignes.push(`T${i + 1}`);
    for (const t of trous.filter((x) => x.percage.toFixed(3) === d)) lignes.push(`X${t.x.toFixed(3)}Y${t.y.toFixed(3)}`);
  });
  lignes.push("T0", "M30", "");
  return lignes.join("\n");
}

export interface FichierFabrication {
  nom: string;
  type: "gerber" | "excellon";
  contenu: string;
  description: string;
}

export function fichiersFabrication(p: Projet, base: string): FichierFabrication[] {
  const dessus: FichierFabrication[] =
    p.carte.faces === 2 ? [{ nom: `${base}-F_Cu.gbr`, type: "gerber", contenu: gerberCuivre(p, "dessus"), description: "Cuivre (dessus, côté composants) : pistes et pastilles" }] : [];
  return [
    ...dessus,
    { nom: `${base}-B_Cu.gbr`, type: "gerber", contenu: gerberCuivre(p), description: "Cuivre (dessous) : pistes et pastilles" },
    { nom: `${base}-Edge_Cuts.gbr`, type: "gerber", contenu: gerberContour(p), description: "Contour de la carte (détourage)" },
    { nom: `${base}-PTH.drl`, type: "excellon", contenu: excellon(p), description: "Perçages (Excellon)" },
    ...(trousFixation(p).length ? [{ nom: `${base}-NPTH.drl`, type: "excellon" as const, contenu: excellonFixation(p), description: "Trous de fixation 3,1 mm aux 4 coins (Excellon)" }] : []),
  ];
}
