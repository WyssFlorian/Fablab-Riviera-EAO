// Dessin du schéma en SVG, calculé depuis la netlist (aucune IA).
// Chaque composant est un symbole ; chaque broche porte l'étiquette de son net (comme les étiquettes de KiCad) :
// deux broches qui portent le même nom sont reliées. On évite ainsi un routage de fils illisible.
import type { Broche, Composant, Net, Projet } from "./projet.ts";
import { familleSymbole } from "./schema.ts";

const PAS = 20; // espacement des broches
const LONG_BROCHE = 20;
const LARGEUR_ETIQUETTE = 92;
const LARGEUR_MAX = 940;

export const COULEURS = { trait: "#1d1d1b", texte: "#1d1d1b", discret: "#6b6b66", masse: "#2f6f3e", alimentation: "#b3261e", signal: "#1f5fa8", libre: "#9a6a00", fond: "#ffffff" };

function esc(t: string): string {
  return t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function naturel(a: string, b: string): number {
  return a.localeCompare(b, "fr", { numeric: true });
}

const ORDRE = ["J", "BT", "F", "SW", "U", "Q", "K", "R", "RV", "C", "L", "D", "Y", "BZ", "M"];

interface Bloc {
  c: Composant;
  largeur: number;
  hauteur: number;
  dessin: (x: number, y: number) => string;
}

type Cote = "gauche" | "droite";

function etiquette(x: number, y: number, cote: Cote, net: Net | undefined, broche: Broche): string {
  if (!net) {
    if (broche.type === "non_connectee") return `<text x="${x + (cote === "gauche" ? -4 : 4)}" y="${y + 4}" font-size="11" fill="${COULEURS.discret}" text-anchor="${cote === "gauche" ? "end" : "start"}">nc</text>`;
    // broche libre : une croix orange, à vérifier
    return `<path d="M${x - 4} ${y - 4}l8 8M${x - 4} ${y + 4}l8 -8" stroke="${COULEURS.libre}" stroke-width="2"/>`;
  }
  const couleur = net.classe === "masse" ? COULEURS.masse : net.classe === "alimentation" ? COULEURS.alimentation : COULEURS.signal;
  const nom = esc(net.nom.length > 13 ? net.nom.slice(0, 12) + "…" : net.nom);
  const w = Math.min(LARGEUR_ETIQUETTE - 6, 10 + net.nom.length * 6.6);
  const x0 = cote === "gauche" ? x - w : x;
  return `<g class="net" data-net="${esc(net.nom)}"><rect x="${x0}" y="${y - 8}" width="${w}" height="16" rx="3" fill="${couleur}" fill-opacity="0.1" stroke="${couleur}"/>` +
    `<text x="${x0 + w / 2}" y="${y + 4}" font-size="11" font-family="ui-monospace, monospace" fill="${couleur}" text-anchor="middle">${nom}</text><title>${esc(net.nom)}</title></g>`;
}

function glyphe(famille: string, c: Composant, x: number, y: number, w: number): string {
  // y = axe horizontal du composant à deux broches ; x..x+w = corps
  const t = COULEURS.trait;
  const m = x + w / 2;
  switch (famille) {
    case "R":
    case "RV":
      return `<rect x="${x + 6}" y="${y - 7}" width="${w - 12}" height="14" fill="none" stroke="${t}" stroke-width="2"/>`;
    case "F":
      return `<rect x="${x + 6}" y="${y - 7}" width="${w - 12}" height="14" fill="none" stroke="${t}" stroke-width="2"/><path d="M${x} ${y}H${x + w}" stroke="${t}" stroke-width="1.5"/>`;
    case "C":
      return `<path d="M${x} ${y}H${m - 4}M${m + 4} ${y}H${x + w}M${m - 4} ${y - 12}v24M${m + 4} ${y - 12}v24" stroke="${t}" stroke-width="2" fill="none"/>`;
    case "L":
      return `<path d="M${x + 4} ${y}a6 6 0 0 1 12 0a6 6 0 0 1 12 0a6 6 0 0 1 12 0" stroke="${t}" stroke-width="2" fill="none"/>`;
    case "D": {
      const led = /\bled\b/i.test(c.designation);
      return `<path d="M${m - 9} ${y - 10}L${m + 7} ${y}L${m - 9} ${y + 10}Z" fill="none" stroke="${t}" stroke-width="2"/><path d="M${m + 7} ${y - 10}v20M${x} ${y}H${m - 9}M${m + 7} ${y}H${x + w}" stroke="${t}" stroke-width="2"/>` +
        (led ? `<path d="M${m} ${y - 13}l7 -8M${m + 5} ${y - 13}l7 -8" stroke="${t}" stroke-width="1.5"/><path d="M${m + 7} ${y - 21}l-4 1l3 3zM${m + 12} ${y - 21}l-4 1l3 3z" fill="${t}"/>` : "");
    }
    default:
      return `<rect x="${x + 4}" y="${y - 9}" width="${w - 8}" height="18" rx="2" fill="none" stroke="${t}" stroke-width="2"/>`;
  }
}

function brocheDiode(b: Broche): Cote {
  return /^(k|c|cathode|-)/i.test(b.nom) || /^(k|-)/i.test(b.numero) ? "droite" : "gauche";
}

function bloc(c: Composant, netDe: Map<string, Net>): Bloc {
  const fam = familleSymbole(c);
  const broches = c.broches ?? [];
  const libelle = [c.ref, c.valeur].filter(Boolean).join(" ");
  const sousTitre = c.designation.length > 30 ? c.designation.slice(0, 29) + "…" : c.designation;

  // Composant à deux broches : symbole horizontal.
  if (broches.length === 2 && ["R", "RV", "C", "L", "D", "F"].includes(fam)) {
    let [a, b] = broches as [Broche, Broche];
    if (fam === "D" && brocheDiode(a) === "droite") [a, b] = [b, a];
    const corps = 48;
    const largeur = LARGEUR_ETIQUETTE * 2 + LONG_BROCHE * 2 + corps;
    return {
      c,
      largeur,
      hauteur: 64,
      dessin: (x, y) => {
        const yc = y + 36;
        const xa = x + LARGEUR_ETIQUETTE;
        const xb = xa + LONG_BROCHE * 2 + corps;
        return `<g class="composant" data-ref="${esc(c.ref)}">` +
          `<text x="${x + largeur / 2}" y="${y + 12}" font-size="12" font-weight="600" text-anchor="middle" fill="${COULEURS.texte}">${esc(libelle)}</text>` +
          `<path d="M${xa} ${yc}h${LONG_BROCHE}M${xb - LONG_BROCHE} ${yc}h${LONG_BROCHE}" stroke="${COULEURS.trait}" stroke-width="2"/>` +
          glyphe(fam, c, xa + LONG_BROCHE, yc, corps) +
          `<text x="${xa + 2}" y="${yc - 5}" font-size="9" fill="${COULEURS.discret}">${esc(a.numero)}</text><text x="${xb - 2}" y="${yc - 5}" font-size="9" fill="${COULEURS.discret}" text-anchor="end">${esc(b.numero)}</text>` +
          etiquette(xa, yc, "gauche", netDe.get(`${c.ref}:${a.numero}`), a) +
          etiquette(xb, yc, "droite", netDe.get(`${c.ref}:${b.numero}`), b) +
          `<text x="${x + largeur / 2}" y="${y + 62}" font-size="10" text-anchor="middle" fill="${COULEURS.discret}">${esc(sousTitre)}</text></g>`;
      },
    };
  }

  // Autres : boîtier rectangulaire, broches réparties à gauche et à droite (ordre DIP).
  const nG = Math.ceil(broches.length / 2);
  const gauche = broches.slice(0, nG);
  const droite = broches.slice(nG).reverse();
  const lignes = Math.max(gauche.length, droite.length, 1);
  const maxNom = Math.max(4, ...broches.map((b) => Math.min(b.nom.length, 10)));
  const corps = Math.max(60, maxNom * 2 * 6.5 + 24);
  const largeur = LARGEUR_ETIQUETTE * 2 + LONG_BROCHE * 2 + corps;
  const hauteurCorps = lignes * PAS + 10;
  return {
    c,
    largeur,
    hauteur: hauteurCorps + 40,
    dessin: (x, y) => {
      const xa = x + LARGEUR_ETIQUETTE + LONG_BROCHE;
      const xb = xa + corps;
      const y0 = y + 20;
      let s = `<g class="composant" data-ref="${esc(c.ref)}"><text x="${x + largeur / 2}" y="${y + 13}" font-size="12" font-weight="600" text-anchor="middle" fill="${COULEURS.texte}">${esc(libelle)}</text>`;
      s += `<rect x="${xa}" y="${y0}" width="${corps}" height="${hauteurCorps}" rx="3" fill="#f6f4ee" stroke="${COULEURS.trait}" stroke-width="2"/>`;
      const broche = (b: Broche, i: number, cote: Cote) => {
        const yb = y0 + 15 + i * PAS;
        const xp = cote === "gauche" ? xa - LONG_BROCHE : xb + LONG_BROCHE;
        const nom = b.nom.length > 10 ? b.nom.slice(0, 9) + "…" : b.nom;
        return `<path d="M${xp} ${yb}H${cote === "gauche" ? xa : xb}" stroke="${COULEURS.trait}" stroke-width="2"/>` +
          `<text x="${cote === "gauche" ? xa + 5 : xb - 5}" y="${yb + 4}" font-size="10" fill="${COULEURS.texte}" text-anchor="${cote === "gauche" ? "start" : "end"}">${esc(nom)}</text>` +
          `<text x="${cote === "gauche" ? xa - 3 : xb + 3}" y="${yb - 4}" font-size="9" fill="${COULEURS.discret}" text-anchor="${cote === "gauche" ? "end" : "start"}">${esc(b.numero)}</text>` +
          etiquette(xp, yb, cote, netDe.get(`${c.ref}:${b.numero}`), b);
      };
      gauche.forEach((b, i) => (s += broche(b, i, "gauche")));
      droite.forEach((b, i) => (s += broche(b, i, "droite")));
      if (!broches.length) s += `<text x="${xa + corps / 2}" y="${y0 + 19}" font-size="10" text-anchor="middle" fill="${COULEURS.libre}">broches ?</text>`;
      s += `<text x="${x + largeur / 2}" y="${y0 + hauteurCorps + 15}" font-size="10" text-anchor="middle" fill="${COULEURS.discret}">${esc(sousTitre)}</text></g>`;
      return s;
    },
  };
}

/** Rend le schéma complet en SVG autonome (utilisable tel quel comme fichier .svg). */
export function dessinerSchema(p: Projet): string {
  const netDe = new Map<string, Net>();
  for (const n of p.netlist.nets) for (const x of n.connexions) netDe.set(`${x.ref}:${x.broche}`, n);
  const rang = (c: Composant) => {
    const i = ORDRE.indexOf(familleSymbole(c));
    return i < 0 ? ORDRE.length : i;
  };
  const composants = [...p.composants].sort((a, b) => rang(a) - rang(b) || naturel(a.ref, b.ref));
  const blocs = composants.map((c) => bloc(c, netDe));

  const marge = 16;
  const eh = 16;
  let x = marge;
  let y = 56;
  let hLigne = 0;
  let largeurTotale = 0;
  const morceaux: string[] = [];
  for (const b of blocs) {
    if (x > marge && x + b.largeur > LARGEUR_MAX) {
      x = marge;
      y += hLigne + eh;
      hLigne = 0;
    }
    morceaux.push(b.dessin(x, y));
    x += b.largeur + eh;
    largeurTotale = Math.max(largeurTotale, x);
    hLigne = Math.max(hLigne, b.hauteur);
  }
  const largeur = Math.max(largeurTotale + marge - eh, 420);
  const hauteur = y + hLigne + 40;
  const titre = esc(p.meta.titre);
  const legende =
    `<g font-size="10" fill="${COULEURS.discret}"><text x="${marge}" y="${hauteur - 14}">Deux broches qui portent la même étiquette sont reliées.` +
    ` <tspan fill="${COULEURS.alimentation}">■ alimentation</tspan> <tspan fill="${COULEURS.masse}">■ masse</tspan> <tspan fill="${COULEURS.signal}">■ signal</tspan> <tspan fill="${COULEURS.libre}">× broche libre</tspan></text></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.ceil(largeur)} ${Math.ceil(hauteur)}" width="${Math.ceil(largeur)}" height="${Math.ceil(hauteur)}" font-family="system-ui, sans-serif" role="img" aria-label="Schéma de ${titre}">` +
    `<rect width="100%" height="100%" fill="${COULEURS.fond}"/>` +
    `<text x="${marge}" y="26" font-size="16" font-weight="700" fill="${COULEURS.texte}">${titre}</text>` +
    `<text x="${marge}" y="44" font-size="11" fill="${COULEURS.discret}">Fablab-Riviera EAO · schéma à vérifier · ${p.composants.length} composants, ${p.netlist.nets.length} nets</text>` +
    morceaux.join("") +
    legende +
    `</svg>`;
}

/** Netlist lisible (texte), pour relire ou recopier à la main dans KiCad. */
export function netlistTexte(p: Projet): string {
  const lignes = [`# ${p.meta.titre} · netlist Fablab-Riviera EAO (à vérifier)`, ""];
  for (const n of [...p.netlist.nets].sort((a, b) => naturel(a.nom, b.nom))) {
    lignes.push(`${n.nom} (${n.classe ?? "signal"}) : ${n.connexions.map((x) => `${x.ref}.${x.broche}`).join(", ")}`);
  }
  return lignes.join("\n") + "\n";
}
