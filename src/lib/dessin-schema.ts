// Dessin du schéma en SVG, calculé depuis la netlist (aucune IA).
// Symboles selon IEC 60617 (résistance rectangulaire, borne = petit cercle, terre, masse…), couleurs des fils
// selon EN 60204-1 (à confirmer), cadre avec repères de zones et cartouche (IEC 61082-1 / ISO 7200).
// Chaque borne porte un court fil coloré et un renvoi au nom de son net : deux renvois identiques sont reliés.
import type { Composant, Net, Projet } from "./projet.ts";
import { familleSymbole } from "./schema.ts";
import { netsSecteur } from "./carte.ts";
import { bornesCompletes, brochageConnu, estPolarise, type Borne } from "./bornes.ts";

const PAS = 20; // espacement des broches
const LONG_BROCHE = 20;
const FIL = 16; // fil coloré entre la borne et le renvoi
const LARGEUR_RENVOI = 104; // fil + étiquette + symbole de terre
const LARGEUR_MAX = 940;

export const COULEURS = { trait: "#1d1d1b", texte: "#1d1d1b", discret: "#6b6b66", libre: "#c26a00", fond: "#ffffff", cadre: "#1d1d1b", corps: "#f6f4ee" };

/** Couleurs des conducteurs selon EN 60204-1 (§ 13.2.4, à confirmer avec le texte de la norme). */
export const FILS = {
  puissance: { nom: "Circuit de puissance, phase secteur", couleur: "#1d1d1b" },
  dc: { nom: "Commande en courant continu (+ et signaux)", couleur: "#1c3f94" },
  zero: { nom: "Commande en courant continu, 0 V", couleur: "#1c3f94", rayure: "#ffffff" },
  neutre: { nom: "Neutre N", couleur: "#4fa3e0" },
  terre: { nom: "Terre de protection PE", couleur: "#2f9a3e", rayure: "#f2c500" },
} as const;
export type GenreFil = keyof typeof FILS;

function esc(t: string): string {
  return t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
const naturel = (a: string, b: string) => a.localeCompare(b, "fr", { numeric: true });
const VERSION = typeof __VERSION_EAO__ === "string" ? __VERSION_EAO__ : "V.1.dev";

export function genreFil(net: Net, secteur: Set<string>): GenreFil {
  if (/^(PE|TERRE|EARTH)(_\d+)?$/i.test(net.nom)) return "terre";
  if (/^(N|NEUTRE|NEUTRAL)(_\d+)?$/i.test(net.nom)) return "neutre";
  if (secteur.has(net.nom)) return "puissance";
  if (net.classe === "masse") return "zero";
  return "dc";
}

function fil(x1: number, y: number, x2: number, g: GenreFil): string {
  const f = FILS[g];
  const base = `<path d="M${x1} ${y}H${x2}" stroke="${f.couleur}" stroke-width="3"/>`;
  return "rayure" in f ? base + `<path d="M${x1} ${y}H${x2}" stroke="${f.rayure}" stroke-width="3" stroke-dasharray="3 3"/>` : base;
}

/** Symbole de terre (IEC 60617 S00200) ; entouré d'un cercle pour la terre de protection (S00201). */
function symboleTerre(x: number, y: number, protection: boolean): string {
  const t = COULEURS.trait;
  return `<g class="terre"><path d="M${x} ${y}v6M${x - 7} ${y + 6}h14M${x - 4.5} ${y + 9}h9M${x - 2} ${y + 12}h4" stroke="${t}" stroke-width="1.5"/>${protection ? `<circle cx="${x}" cy="${y + 8}" r="9" fill="none" stroke="${t}" stroke-width="1.2"/>` : ""}</g>`;
}

type Cote = "gauche" | "droite";

/** Borne (petit cercle), fil coloré et renvoi vers le net. x = position de la borne. */
function raccord(x: number, y: number, cote: Cote, net: Net | undefined, b: Borne, secteur: Set<string>): string {
  const s = cote === "gauche" ? -1 : 1;
  const borne = `<circle class="borne" cx="${x}" cy="${y}" r="2.6" fill="${COULEURS.fond}" stroke="${COULEURS.trait}" stroke-width="1.4"/>`;
  if (!net) {
    if (b.type === "non_connectee")
      return borne + `<text x="${x + s * 6}" y="${y + 4}" font-size="10" fill="${COULEURS.discret}" text-anchor="${cote === "gauche" ? "end" : "start"}">nc</text>`;
    // borne libre : croix orange, à vérifier
    return borne + `<path d="M${x + s * 8 - 4} ${y - 4}l8 8M${x + s * 8 - 4} ${y + 4}l8 -8" stroke="${COULEURS.libre}" stroke-width="2"/><title>Borne libre : à vérifier</title>`;
  }
  const g = genreFil(net, secteur);
  const nom = esc(net.nom.length > 11 ? net.nom.slice(0, 10) + "…" : net.nom);
  const w = Math.min(76, 12 + Math.min(net.nom.length, 11) * 6.4);
  const xf = x + s * FIL;
  const x0 = cote === "gauche" ? xf - w : xf;
  const terre = g === "terre" || g === "zero" ? symboleTerre(cote === "gauche" ? x0 - 8 : x0 + w + 8, y, g === "terre") : "";
  const relierTerre = terre ? `<path d="M${cote === "gauche" ? x0 : x0 + w} ${y}h${s * 8}" stroke="${COULEURS.trait}" stroke-width="1.2"/>` : "";
  return `<g class="net" data-net="${esc(net.nom)}" data-fil="${g}">${fil(x + s * 2.6, y, xf, g)}${borne}` +
    `<path d="M${x0} ${y - 8}h${w}v16h${-w}z" fill="${COULEURS.fond}" stroke="${COULEURS.trait}" stroke-width="1"/>` +
    `<text x="${x0 + w / 2}" y="${y + 4}" font-size="10.5" font-family="ui-monospace, monospace" fill="${COULEURS.texte}" text-anchor="middle">${nom}</text>${relierTerre}${terre}<title>${esc(net.nom)} · ${esc(FILS[g].nom)}</title></g>`;
}

/** Corps d'un dipôle entre x et x+w, sur l'axe y (IEC 60617). */
function glyphe(famille: string, c: Composant, x: number, y: number, w: number): string {
  const t = COULEURS.trait;
  const m = x + w / 2;
  const trait = (d: string, e = 2) => `<path d="${d}" stroke="${t}" stroke-width="${e}" fill="none"/>`;
  const txt = `${c.designation} ${c.valeur ?? ""}`;
  switch (famille) {
    case "R": // S00555 : résistance
      return trait(`M${x} ${y}H${x + 8}M${x + w - 8} ${y}H${x + w}`) + `<rect x="${x + 8}" y="${y - 6}" width="${w - 16}" height="12" fill="none" stroke="${t}" stroke-width="2"/>`;
    case "RV": // S00557 : résistance variable
      return trait(`M${x} ${y}H${x + 8}M${x + w - 8} ${y}H${x + w}`) + `<rect x="${x + 8}" y="${y - 6}" width="${w - 16}" height="12" fill="none" stroke="${t}" stroke-width="2"/>` + trait(`M${x + 8} ${y + 11}L${x + w - 8} ${y - 11}`, 1.5) + `<path d="M${x + w - 8} ${y - 11}l-7 2l4 4z" fill="${t}"/>`;
    case "F": // S00362 : fusible
      return trait(`M${x} ${y}H${x + w}`, 1.5) + `<rect x="${x + 8}" y="${y - 6}" width="${w - 16}" height="12" fill="none" stroke="${t}" stroke-width="2"/>`;
    case "C": {
      // S00567 / S00571 : condensateur, polarisé avec le signe +
      const pol = estPolarise(c);
      return trait(`M${x} ${y}H${m - 4}M${m + 4} ${y}H${x + w}M${m - 4} ${y - 12}v24`) + (pol ? `<rect x="${m + 3}" y="${y - 12}" width="4" height="24" fill="${t}"/><text x="${m - 12}" y="${y - 8}" font-size="11" fill="${t}">+</text>` : trait(`M${m + 4} ${y - 12}v24`));
    }
    case "L": // S00583 : inductance
      return trait(`M${x} ${y}H${x + 6}a6 6 0 0 1 12 0a6 6 0 0 1 12 0a6 6 0 0 1 12 0H${x + w}`);
    case "D": {
      // S00641 : diode ; LED avec flèches sortantes (S00654) ; Zener à barre coudée
      const led = /\bled\b/i.test(txt);
      const zener = /zener|\bZD\b|BZX/i.test(txt);
      return `<path d="M${m - 9} ${y - 10}L${m + 7} ${y}L${m - 9} ${y + 10}Z" fill="${COULEURS.fond}" stroke="${t}" stroke-width="2"/>` +
        trait(`${zener ? `M${m + 3} ${y - 12}l4 2v20l4 2` : `M${m + 7} ${y - 10}v20`}M${x} ${y}H${m - 9}M${m + 7} ${y}H${x + w}`) +
        (led ? trait(`M${m} ${y - 13}l7 -8M${m + 5} ${y - 13}l7 -8`, 1.5) + `<path d="M${m + 7} ${y - 21}l-4 1l3 3zM${m + 12} ${y - 21}l-4 1l3 3z" fill="${t}"/>` : "");
    }
    case "SW": // S00227 : contact à fermeture
      return trait(`M${x} ${y}H${m - 10}M${m + 10} ${y}H${x + w}M${m - 10} ${y}L${m + 9} ${y - 11}M${m + 10} ${y}v-5`);
    case "BT": // S00898 : pile ou accumulateur
      return trait(`M${x} ${y}H${m - 3}M${m + 4} ${y}H${x + w}M${m - 3} ${y - 13}v26`) + `<rect x="${m + 2}" y="${y - 7}" width="4" height="14" fill="${t}"/><text x="${m - 13}" y="${y - 9}" font-size="11" fill="${t}">+</text>`;
    case "Y": // S00609 : quartz
      return trait(`M${x} ${y}H${m - 9}M${m + 9} ${y}H${x + w}M${m - 9} ${y - 10}v20M${m + 9} ${y - 10}v20`) + `<rect x="${m - 5}" y="${y - 12}" width="10" height="24" fill="none" stroke="${t}" stroke-width="2"/>`;
    case "BZ": // S01406 : avertisseur sonore
      return trait(`M${x} ${y}H${m - 6}M${m + 6} ${y}H${x + w}`) + `<path d="M${m - 10} ${y + 2}a10 10 0 0 1 20 0z" fill="none" stroke="${t}" stroke-width="2"/>` + trait(`M${m - 6} ${y}v2M${m + 6} ${y}v2`);
    case "M": // S00819 : moteur
      return trait(`M${x} ${y}H${m - 11}M${m + 11} ${y}H${x + w}`) + `<circle cx="${m}" cy="${y}" r="11" fill="none" stroke="${t}" stroke-width="2"/><text x="${m}" y="${y + 4.5}" font-size="12" font-weight="700" text-anchor="middle" fill="${t}">M</text>`;
    default:
      return trait(`M${x} ${y}H${x + 4}M${x + w - 4} ${y}H${x + w}`) + `<rect x="${x + 4}" y="${y - 9}" width="${w - 8}" height="18" rx="2" fill="none" stroke="${t}" stroke-width="2"/>`;
  }
}

interface Bloc {
  c: Composant;
  largeur: number;
  hauteur: number;
  dessin: (x: number, y: number) => string;
}

const DIPOLES = ["R", "RV", "C", "L", "D", "F", "SW", "BT", "Y", "BZ", "M"];

function cotePolarise(b: Borne): Cote {
  return /^(k|c|cathode|-|−)/i.test(b.nom) || /^(k|-|−)$/i.test(b.numero) ? "droite" : "gauche";
}

function textesComposant(c: Composant, x: number, y: number, largeur: number, yBas: number): string {
  const libelle = [c.ref, c.valeur].filter(Boolean).join(" ");
  const sousTitre = c.designation.length > 32 ? c.designation.slice(0, 31) + "…" : c.designation;
  return `<text x="${x + largeur / 2}" y="${y + 12}" font-size="12" font-weight="600" text-anchor="middle" fill="${COULEURS.texte}">${esc(libelle)}</text>` +
    `<text x="${x + largeur / 2}" y="${yBas}" font-size="10" text-anchor="middle" fill="${COULEURS.discret}">${esc(sousTitre)}</text>`;
}

function numero(x: number, y: number, b: Borne, ancre: "start" | "end"): string {
  if (!b.afficherNumero) return "";
  return `<text x="${x}" y="${y}" font-size="9" fill="${b.ajoutee ? COULEURS.libre : COULEURS.discret}" text-anchor="${ancre}"${b.ajoutee ? ' font-style="italic"' : ""}>${esc(b.numero)}</text>`;
}

function bloc(c: Composant, p: Projet, netDe: Map<string, Net>, secteur: Set<string>): Bloc {
  const fam = familleSymbole(c);
  const bornes = bornesCompletes(c, p);
  const net = (b: Borne) => netDe.get(`${c.ref}:${b.numero}`);

  // Dipôle : symbole horizontal.
  if (bornes.length === 2 && DIPOLES.includes(fam)) {
    let [a, b] = bornes as [Borne, Borne];
    if (estPolarise(c) && cotePolarise(a) === "droite") [a, b] = [b, a];
    const corps = 48;
    const largeur = LARGEUR_RENVOI * 2 + LONG_BROCHE * 2 + corps;
    return {
      c,
      largeur,
      hauteur: 68,
      dessin: (x, y) => {
        const yc = y + 38;
        const xa = x + LARGEUR_RENVOI;
        const xb = xa + LONG_BROCHE * 2 + corps;
        return `<g class="composant" data-ref="${esc(c.ref)}">` +
          textesComposant(c, x, y, largeur, y + 66) +
          `<path d="M${xa + 2.6} ${yc}H${xa + LONG_BROCHE}M${xb - LONG_BROCHE} ${yc}H${xb - 2.6}" stroke="${COULEURS.trait}" stroke-width="2"/>` +
          glyphe(fam, c, xa + LONG_BROCHE, yc, corps) +
          numero(xa + 5, yc - 5, a, "start") + numero(xb - 5, yc - 5, b, "end") +
          raccord(xa, yc, "gauche", net(a), a, secteur) +
          raccord(xb, yc, "droite", net(b), b, secteur) +
          `</g>`;
      },
    };
  }

  // Transistor à trois bornes : base (ou grille) à gauche, collecteur et émetteur (drain, source) à droite.
  const connu = brochageConnu(c);
  if (fam === "Q" && bornes.length === 3) {
    const role = (r: RegExp) => bornes.find((b) => r.test(b.nom) || r.test(b.numero));
    const mos = !!role(/^g(ate|rille)?$/i);
    const entree = role(mos ? /^g(ate|rille)?$/i : /^b(ase)?$/i) ?? bornes[0]!;
    const haut = role(mos ? /^d(rain)?$/i : /^c(ollecteur|ollector)?$/i) ?? bornes.find((b) => b !== entree)!;
    const bas = bornes.find((b) => b !== entree && b !== haut)!;
    const pnp = /pnp|BC5[56]\d|2N3906|S8550|TIP3[02]|TIP12[5-7]|canal p|p-ch/i.test(`${c.designation} ${c.valeur ?? ""}`);
    const corps = 44;
    const largeur = LARGEUR_RENVOI * 2 + LONG_BROCHE * 2 + corps;
    return {
      c,
      largeur,
      hauteur: connu?.aConfirmer ? 108 : 96,
      dessin: (x, y) => {
        const t = COULEURS.trait;
        const ym = y + 52;
        const xa = x + LARGEUR_RENVOI;
        const xb = xa + LONG_BROCHE * 2 + corps;
        const cx = xa + LONG_BROCHE + 22;
        const yh = ym - PAS;
        const yb = ym + PAS;
        const tr = (d: string, e = 2) => `<path d="${d}" stroke="${t}" stroke-width="${e}" fill="none"/>`;
        let sym = `<circle cx="${cx}" cy="${ym}" r="17" fill="none" stroke="${t}" stroke-width="1.5"/>`;
        if (mos) {
          sym += tr(`M${xa + 2.6} ${ym}H${cx - 8}V${ym + 8}M${cx - 4} ${ym - 10}v20M${cx - 4} ${ym - 7}H${cx + 8}V${yh}H${xb - 2.6}M${cx - 4} ${ym + 7}H${cx + 8}V${yb}H${xb - 2.6}M${cx - 4} ${ym}H${cx + 8}V${ym + 7}`);
          sym += `<path d="M${cx - 3} ${ym}l6 -3v6z" fill="${t}"/>`;
        } else {
          sym += tr(`M${xa + 2.6} ${ym}H${cx - 6}M${cx - 6} ${ym - 10}v20`, 2.5) + tr(`M${cx - 6} ${ym - 5}L${cx + 8} ${yh + 6}V${yh}H${xb - 2.6}M${cx - 6} ${ym + 5}L${cx + 8} ${yb - 6}V${yb}H${xb - 2.6}`);
          // flèche de l'émetteur : sortante (NPN) ou entrante (PNP)
          sym += pnp ? `<path d="M${cx - 5} ${ym + 6}l7 1l-3 5z" fill="${t}"/>` : `<path d="M${cx + 8} ${yb - 6}l-7 -1l3 -5z" fill="${t}"/>`;
        }
        const nomBorne = (b: Borne, xx: number, yy: number, ancre: "start" | "end") => `<text x="${xx}" y="${yy}" font-size="9" fill="${COULEURS.discret}" text-anchor="${ancre}">${esc(b.nom)}${b.numero !== b.nom ? ` (${esc(b.numero)})` : ""}</text>`;
        return `<g class="composant" data-ref="${esc(c.ref)}">` + textesComposant(c, x, y, largeur, y + 94) + sym +
          nomBorne(entree, xa + 5, ym - 5, "start") + nomBorne(haut, xb - 5, yh - 5, "end") + nomBorne(bas, xb - 5, yb - 5, "end") +
          raccord(xa, ym, "gauche", net(entree), entree, secteur) + raccord(xb, yh, "droite", net(haut), haut, secteur) + raccord(xb, yb, "droite", net(bas), bas, secteur) +
          (connu?.aConfirmer ? `<text x="${x + largeur / 2}" y="${y + 106}" font-size="9" text-anchor="middle" fill="${COULEURS.libre}">brochage à confirmer (fiche technique)</text>` : "") +
          `</g>`;
      },
    };
  }

  // Autres : boîtier rectangulaire (IEC 60617-12), bornes à gauche et à droite dans l'ordre DIP.
  const nG = Math.ceil(bornes.length / 2);
  const gauche = bornes.slice(0, nG);
  const droite = bornes.slice(nG).reverse();
  const lignes = Math.max(gauche.length, droite.length, 1);
  const maxNom = Math.max(4, ...bornes.map((b) => Math.min(b.nom.length, 10)));
  const corps = Math.max(64, maxNom * 2 * 6.5 + 24);
  const largeur = LARGEUR_RENVOI * 2 + LONG_BROCHE * 2 + corps;
  const hauteurCorps = lignes * PAS + 22;
  return {
    c,
    largeur,
    hauteur: hauteurCorps + 40,
    dessin: (x, y) => {
      const xa = x + LARGEUR_RENVOI + LONG_BROCHE;
      const xb = xa + corps;
      const y0 = y + 20;
      let s = `<g class="composant" data-ref="${esc(c.ref)}">` + textesComposant(c, x, y, largeur, y0 + hauteurCorps + 15);
      s += `<rect x="${xa}" y="${y0}" width="${corps}" height="${hauteurCorps}" fill="${COULEURS.corps}" stroke="${COULEURS.trait}" stroke-width="2"/>`;
      // qualificatif en haut du boîtier : référence du circuit (IEC 60617-12)
      const qualif = connu ? (connu.motif.exec(`${c.designation} ${c.valeur ?? ""}`)?.[0] ?? "") : "";
      s += `<text x="${xa + corps / 2}" y="${y0 + 13}" font-size="9.5" font-weight="600" text-anchor="middle" fill="${COULEURS.discret}">${esc(qualif.slice(0, 14))}</text>`;
      const broche = (b: Borne, i: number, cote: Cote) => {
        const yb = y0 + 26 + i * PAS;
        const xp = cote === "gauche" ? xa - LONG_BROCHE : xb + LONG_BROCHE;
        const nom = b.nom.length > 10 ? b.nom.slice(0, 9) + "…" : b.nom;
        return `<path d="M${cote === "gauche" ? xp + 2.6 : xp - 2.6} ${yb}H${cote === "gauche" ? xa : xb}" stroke="${COULEURS.trait}" stroke-width="2"/>` +
          (nom !== b.numero || !b.afficherNumero ? `<text x="${cote === "gauche" ? xa + 5 : xb - 5}" y="${yb + 4}" font-size="10" fill="${b.ajoutee ? COULEURS.discret : COULEURS.texte}" text-anchor="${cote === "gauche" ? "start" : "end"}">${esc(nom)}</text>` : "") +
          numero(cote === "gauche" ? xa - 4 : xb + 4, yb - 4, b, cote === "gauche" ? "end" : "start") +
          raccord(xp, yb, cote, net(b), b, secteur);
      };
      gauche.forEach((b, i) => (s += broche(b, i, "gauche")));
      droite.forEach((b, i) => (s += broche(b, i, "droite")));
      if (!bornes.length) s += `<text x="${xa + corps / 2}" y="${y0 + 30}" font-size="10" text-anchor="middle" fill="${COULEURS.libre}">bornes ?</text>`;
      return s + `</g>`;
    },
  };
}

const ORDRE = ["J", "BT", "F", "SW", "U", "Q", "K", "R", "RV", "C", "L", "D", "Y", "BZ", "M"];

/** Rend le schéma complet en SVG autonome (utilisable tel quel comme fichier .svg), avec cadre et cartouche. */
export function dessinerSchema(p: Projet, maintenant = new Date(p.meta.modifie_le)): string {
  const netDe = new Map<string, Net>();
  for (const n of p.netlist.nets) for (const x of n.connexions) netDe.set(`${x.ref}:${x.broche}`, n);
  const secteur = netsSecteur(p);
  const rang = (c: Composant) => {
    const i = ORDRE.indexOf(familleSymbole(c));
    return i < 0 ? ORDRE.length : i;
  };
  const composants = [...p.composants].sort((a, b) => rang(a) - rang(b) || naturel(a.ref, b.ref));
  const blocs = composants.map((c) => bloc(c, p, netDe, secteur));

  // cadre : marge extérieure, bande des repères de zones, puis la zone de dessin
  const M = 8;
  const Z = 14;
  const interieur = M + Z;
  const eh = 14;
  let x = interieur + 12;
  let y = interieur + 12;
  let hLigne = 0;
  let largeurContenu = 0;
  const morceaux: string[] = [];
  for (const b of blocs) {
    if (x > interieur + 12 && x + b.largeur > interieur + 12 + LARGEUR_MAX) {
      x = interieur + 12;
      y += hLigne + eh;
      hLigne = 0;
    }
    morceaux.push(b.dessin(x, y));
    x += b.largeur + eh;
    largeurContenu = Math.max(largeurContenu, x - eh - interieur - 12);
    hLigne = Math.max(hLigne, b.hauteur);
  }
  const wCartouche = 420;
  const hCartouche = 96;
  const wLegende = 400;
  const largeurUtile = Math.max(largeurContenu + 24, wCartouche + wLegende + 24);
  const W = Math.ceil(largeurUtile + 2 * interieur);
  const yBasContenu = y + hLigne + 16;
  const H = Math.ceil(yBasContenu + hCartouche + interieur);

  // repères de zones : colonnes numérotées, lignes en lettres (IEC 61082-1)
  const nCol = Math.max(2, Math.round((W - 2 * interieur) / 120));
  const nLig = Math.max(2, Math.round((H - 2 * interieur) / 120));
  const pasC = (W - 2 * interieur) / nCol;
  const pasL = (H - 2 * interieur) / nLig;
  let zones = "";
  for (let i = 0; i < nCol; i++) {
    const cx = interieur + (i + 0.5) * pasC;
    zones += `<text x="${cx}" y="${M + 10.5}" font-size="9" text-anchor="middle">${i + 1}</text><text x="${cx}" y="${H - M - 3.5}" font-size="9" text-anchor="middle">${i + 1}</text>`;
    if (i) zones += `<path d="M${interieur + i * pasC} ${M}v${Z}M${interieur + i * pasC} ${H - M - Z}v${Z}" stroke="${COULEURS.cadre}" stroke-width="0.8"/>`;
  }
  for (let j = 0; j < nLig; j++) {
    const cy = interieur + (j + 0.5) * pasL + 3;
    const l = String.fromCharCode(65 + (j % 26));
    zones += `<text x="${M + Z / 2}" y="${cy}" font-size="9" text-anchor="middle">${l}</text><text x="${W - M - Z / 2}" y="${cy}" font-size="9" text-anchor="middle">${l}</text>`;
    if (j) zones += `<path d="M${M} ${interieur + j * pasL}h${Z}M${W - M - Z} ${interieur + j * pasL}h${Z}" stroke="${COULEURS.cadre}" stroke-width="0.8"/>`;
  }
  const cadre = `<g class="cadre" fill="${COULEURS.texte}"><rect x="${M}" y="${M}" width="${W - 2 * M}" height="${H - 2 * M}" fill="none" stroke="${COULEURS.cadre}" stroke-width="1"/>` +
    `<rect x="${interieur}" y="${interieur}" width="${W - 2 * interieur}" height="${H - 2 * interieur}" fill="none" stroke="${COULEURS.cadre}" stroke-width="1.6"/>${zones}</g>`;

  // cartouche en bas à droite
  const xc = W - interieur - wCartouche;
  const yc = H - interieur - hCartouche;
  const date = Number.isNaN(maintenant.getTime()) ? "" : maintenant.toLocaleDateString("fr-CH", { day: "2-digit", month: "2-digit", year: "numeric" });
  const titre = p.meta.titre.length > 44 ? p.meta.titre.slice(0, 43) + "…" : p.meta.titre;
  const champ = (cx: number, cy: number, etiquette: string, valeur: string, taille = 11, gras = false) =>
    `<text x="${cx + 4}" y="${cy + 9}" font-size="7.5" fill="${COULEURS.discret}">${esc(etiquette)}</text><text x="${cx + 4}" y="${cy + 21}" font-size="${taille}"${gras ? ' font-weight="700"' : ""} fill="${COULEURS.texte}">${esc(valeur)}</text>`;
  const l1 = yc + 30;
  const l2 = yc + 56;
  const l3 = yc + 78;
  const cartouche = `<g class="cartouche"><rect x="${xc}" y="${yc}" width="${wCartouche}" height="${hCartouche}" fill="${COULEURS.fond}" stroke="${COULEURS.cadre}" stroke-width="1.6"/>` +
    `<path d="M${xc} ${l1}h${wCartouche}M${xc} ${l2}h${wCartouche}M${xc} ${l3}h${wCartouche}M${xc + 300} ${yc}v${l1 - yc}M${xc + 140} ${l1}v${l2 - l1}M${xc + 250} ${l1}v${l2 - l1}M${xc + 330} ${l1}v${l3 - l1}" stroke="${COULEURS.cadre}" stroke-width="0.8"/>` +
    champ(xc, yc + 2, "Titre", titre, 13.5, true) +
    champ(xc + 300, yc + 2, "Organisme", "Fablab-Riviera", 11, true) +
    champ(xc, l1, "Auteur·ice", p.meta.auteur || "à compléter") +
    champ(xc + 140, l1, "Date", date) +
    champ(xc + 250, l1, "Logiciel", `EAO ${VERSION}`) +
    champ(xc + 330, l1, "Feuille", "1 / 1") +
    `<text x="${xc + 4}" y="${l2 + 14}" font-size="9" fill="${COULEURS.texte}">Symboles IEC 60617 · couleurs des fils EN 60204-1 (à confirmer)</text>` +
    `<text x="${xc + 334}" y="${l2 + 14}" font-size="8" fill="${COULEURS.discret}">${esc(p.meta.id.slice(0, 18))}</text>` +
    `<text x="${xc + 4}" y="${l3 + 13}" font-size="8.5" fill="${COULEURS.discret}">Schéma à vérifier par un·e animateur·ice · licence CC BY-SA 4.0</text></g>`;

  // légende des fils, à gauche du cartouche
  const xl = interieur + 10;
  const lignesLegende = (Object.keys(FILS) as GenreFil[]).map((g, i) => {
    const yy = yc + 22 + i * 14;
    return `${fil(xl, yy, xl + 26, g)}<text x="${xl + 32}" y="${yy + 3.5}" font-size="9" fill="${COULEURS.texte}">${esc(FILS[g].nom)}</text>`;
  });
  const legende = `<g class="legende"><text x="${xl}" y="${yc + 9}" font-size="9" font-weight="600" fill="${COULEURS.texte}">Couleurs des fils (EN 60204-1)</text>${lignesLegende.join("")}` +
    [["○ borne · renvois de même nom = reliés", COULEURS.texte], ["× borne libre : à vérifier", COULEURS.libre], ["orange : borne complétée par la page", COULEURS.libre], ["symbole de terre : 0 V ; cerclé : terre PE", COULEURS.texte]]
      .map(([t, c], i) => `<text x="${xl + 236}" y="${yc + 25.5 + i * 14}" font-size="8.5" fill="${c}">${esc(t!)}</text>`)
      .join("") +
    `<text x="${xl + 236}" y="${yc + 9}" font-size="9" font-weight="600" fill="${COULEURS.texte}">Lecture</text></g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui, sans-serif" role="img" aria-label="Schéma de ${esc(p.meta.titre)}">` +
    `<rect width="100%" height="100%" fill="${COULEURS.fond}"/>${cadre}${morceaux.join("")}${legende}${cartouche}</svg>`;
}

/** Netlist lisible (texte), pour relire ou recopier à la main dans KiCad. */
export function netlistTexte(p: Projet): string {
  const lignes = [`# ${p.meta.titre} · netlist Fablab-Riviera EAO (à vérifier)`, ""];
  for (const n of [...p.netlist.nets].sort((a, b) => naturel(a.nom, b.nom))) {
    lignes.push(`${n.nom} (${n.classe ?? "signal"}) : ${n.connexions.map((x) => `${x.ref}.${x.broche}`).join(", ")}`);
  }
  return lignes.join("\n") + "\n";
}
