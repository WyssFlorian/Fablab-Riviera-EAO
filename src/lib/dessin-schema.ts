// Dessin du schéma en SVG, calculé depuis la netlist (aucune IA).
// Symboles selon IEC 60617 (résistance rectangulaire, borne = petit cercle, terre, masse…), couleurs des fils
// selon EN 60204-1 (à confirmer), cadre avec repères de zones et cartouche (IEC 61082-1 / ISO 7200).
// Les fils sont tracés d'un composant à l'autre (placement et routage automatiques, à angle droit) ;
// les connecteurs et borniers ne sont pas des boîtes : leurs bornes sont dessinées sur les fils.
import type { Composant, Net, Projet } from "./projet.ts";
import { composantsSchema, familleSymbole, supportsTenus } from "./schema.ts";
import { netsSecteur } from "./carte.ts";
import { bornesCompletes, brochageConnu, estPolarise, type Borne } from "./bornes.ts";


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

/** Corps d'un dipôle entre x et x+w, sur l'axe y (IEC 60617). */
function glyphe(famille: string, c: Composant, x: number, y: number, w: number, vertical = false): string {
  const t = COULEURS.trait;
  const m = x + w / 2;
  const trait = (d: string, e = 2) => `<path d="${d}" stroke="${t}" stroke-width="${e}" fill="none"/>`;
  const txt = `${c.designation} ${c.valeur ?? ""}`;
  // signe + dessiné en traits : il reste lisible quand le symbole est tourné
  const plus = (px: number, py: number) => `<path d="M${px - 3.5} ${py}h7M${px} ${py - 3.5}v7" stroke="${t}" stroke-width="1.4"/>`;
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
      return trait(`M${x} ${y}H${m - 4}M${m + 4} ${y}H${x + w}M${m - 4} ${y - 12}v24`) + (pol ? `<rect x="${m + 3}" y="${y - 12}" width="4" height="24" fill="${t}"/>${plus(m - 11, y - 11)}` : trait(`M${m + 4} ${y - 12}v24`));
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
      return trait(`M${x} ${y}H${m - 3}M${m + 4} ${y}H${x + w}M${m - 3} ${y - 13}v26`) + `<rect x="${m + 2}" y="${y - 7}" width="4" height="14" fill="${t}"/>${plus(m - 11, y - 11)}`;
    case "Y": // S00609 : quartz
      return trait(`M${x} ${y}H${m - 9}M${m + 9} ${y}H${x + w}M${m - 9} ${y - 10}v20M${m + 9} ${y - 10}v20`) + `<rect x="${m - 5}" y="${y - 12}" width="10" height="24" fill="none" stroke="${t}" stroke-width="2"/>`;
    case "BZ": // S01406 : avertisseur sonore
      return trait(`M${x} ${y}H${m - 6}M${m + 6} ${y}H${x + w}`) + `<path d="M${m - 10} ${y + 2}a10 10 0 0 1 20 0z" fill="none" stroke="${t}" stroke-width="2"/>` + trait(`M${m - 6} ${y}v2M${m + 6} ${y}v2`);
    case "M": // S00819 : moteur
      return trait(`M${x} ${y}H${m - 11}M${m + 11} ${y}H${x + w}`) + `<circle cx="${m}" cy="${y}" r="11" fill="none" stroke="${t}" stroke-width="2"/>` + (vertical ? "" : `<text x="${m}" y="${y + 4.5}" font-size="12" font-weight="700" text-anchor="middle" fill="${t}">M</text>`);
    default:
      return trait(`M${x} ${y}H${x + 4}M${x + w - 4} ${y}H${x + w}`) + `<rect x="${x + 4}" y="${y - 9}" width="${w - 8}" height="18" rx="2" fill="none" stroke="${t}" stroke-width="2"/>`;
  }
}

type Cote = "haut" | "bas";

/** Une borne d'un élément dessiné : sa position (dx depuis la gauche de l'élément) et son côté. */
interface Patte {
  b: Borne;
  net?: Net;
  cote: Cote;
  dx: number;
}

interface Element {
  c: Composant;
  largeur: number;
  hauteur: number;
  pattes: Patte[];
  dessin: (x: number, y: number) => string;
  /** Dipôle : échange ses bornes du haut et du bas (pour raccourcir les fils). */
  retourner?: () => void;
}

const DIPOLES = ["R", "RV", "C", "L", "D", "F", "SW", "BT", "Y", "BZ", "M"];
/** Familles dessinées comme bornes sur les fils, pas comme des composants. */
const CONNECTEURS = new Set(["J", "P", "X", "XT", "CN", "TB", "CON"]);
const MOT_CONNECTEUR = /connecteur|bornier|borne à vis|jack|fiche|prise|header|barrette|clip|cosse|faston|wago|domino/i;

export function estConnecteur(c: Composant): boolean {
  const f = familleSymbole(c);
  return CONNECTEURS.has(f) || (!DIPOLES.includes(f) && !["U", "Q", "K", "IC", "A"].includes(f) && MOT_CONNECTEUR.test(c.designation));
}

function cotePolarise(b: Borne): "avant" | "apres" {
  return /^(k|c|cathode|-|−)/i.test(b.nom) || /^(k|-|−)$/i.test(b.numero) ? "apres" : "avant";
}

/** -1 : plutôt en haut (alimentation, phase), 1 : plutôt en bas (0 V, neutre, terre). */
function poidsNet(n: Net | undefined, secteur: Set<string>): number {
  if (!n) return 0;
  const g = genreFil(n, secteur);
  if (g === "zero" || g === "terre" || g === "neutre") return 1;
  if (n.classe === "alimentation" || g === "puissance") return -1;
  return 0;
}

const tronque = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1) + "…" : t);

/** Marque d'une borne sans fil : « nc » si elle doit rester libre, sinon croix orange (à vérifier). */
function finPatte(px: number, py: number, s: number, b: Borne, net: Net | undefined): string {
  if (net) return "";
  if (b.type === "non_connectee") return `<text x="${px + 3}" y="${py - s * 3 + (s < 0 ? 9 : 0)}" font-size="8.5" fill="${COULEURS.discret}">nc</text>`;
  return `<path d="M${px - 4} ${py - 4}l8 8M${px - 4} ${py + 4}l8 -8" stroke="${COULEURS.libre}" stroke-width="2"><title>Borne libre : à vérifier</title></path>`;
}

function numero(x: number, y: number, b: Borne): string {
  if (!b.afficherNumero) return "";
  return `<text x="${x}" y="${y}" font-size="8.5" fill="${b.ajoutee ? COULEURS.libre : COULEURS.discret}"${b.ajoutee ? ' font-style="italic"' : ""}>${esc(b.numero)}</text>`;
}

function textes(c: Composant, x: number, y: number, n: number): string {
  const lignes = [[c.ref, "600", "12", COULEURS.texte], [c.valeur ?? "", "400", "10", COULEURS.texte], [tronque(c.designation, n), "400", "9", COULEURS.discret]].filter((l) => l[0]);
  return lignes.map(([t, poids, taille, couleur], i) => `<text x="${x}" y="${y + i * 12.5}" font-size="${taille}" font-weight="${poids}" fill="${couleur}">${esc(t!)}</text>`).join("") + `<title>${esc(`${c.ref} · ${c.designation}${c.valeur ? ` · ${c.valeur}` : ""}`)}</title>`;
}

/** Dipôle dessiné verticalement : une borne en haut, une en bas. */
function dipole(c: Composant, bornes: Borne[], net: (b: Borne) => Net | undefined, secteur: Set<string>): Element {
  const fam = familleSymbole(c);
  let [a, b] = bornes as [Borne, Borne];
  if (estPolarise(c)) {
    if (cotePolarise(a) === "apres") [a, b] = [b, a];
  } else if (poidsNet(net(a), secteur) > poidsNet(net(b), secteur)) [a, b] = [b, a];
  const px = 22;
  const h = 84;
  let inverse = false;
  const el: Element = {
    c,
    largeur: 108,
    hauteur: h,
    pattes: [{ b: a, net: net(a), cote: "haut", dx: px }, { b, net: net(b), cote: "bas", dx: px }],
    // un dipôle polarisé peut aussi être retourné : le symbole tourne avec lui (anode ou + en bas)
    retourner: () => {
      [a, b] = [b, a];
      inverse = !inverse;
      el.pattes = [{ b: a, net: net(a), cote: "haut", dx: px }, { b, net: net(b), cote: "bas", dx: px }];
    },
    dessin: (x, y) => {
      const X = x + px;
      const ym = y + h / 2;
      const t = COULEURS.trait;
      return `<g class="composant" data-ref="${esc(c.ref)}">` +
        `<path d="M${X} ${y}V${ym - 24}M${X} ${ym + 24}V${y + h}" stroke="${t}" stroke-width="2"/>` +
        `<g transform="rotate(${inverse ? -90 : 90} ${X} ${ym})">${glyphe(fam, c, X - 24, ym, 48, true)}</g>` +
        (fam === "M" ? `<text x="${X}" y="${ym + 4.5}" font-size="12" font-weight="700" text-anchor="middle" fill="${t}">M</text>` : "") +
        numero(X + 4, y + 11, a) + numero(X + 4, y + h - 4, b) +
        finPatte(X, y, -1, a, net(a)) + finPatte(X, y + h, 1, b, net(b)) +
        textes(c, x + 46, ym - 10, 11) + `</g>`;
    },
  };
  return el;
}

/** Transistor : base (grille) et collecteur (drain) en haut, émetteur (source) en bas ; PNP : émetteur en haut. */
function transistor(c: Composant, bornes: Borne[], net: (b: Borne) => Net | undefined, aConfirmer: boolean): Element {
  const role = (r: RegExp) => bornes.find((b) => r.test(b.nom) || r.test(b.numero));
  const mos = !!role(/^g(ate|rille)?$/i);
  const txt = `${c.designation} ${c.valeur ?? ""}`;
  const pnp = !mos && /pnp|BC5[56]\d|2N3906|S8550|TIP3[02]|TIP12[5-7]/i.test(txt);
  const canalP = mos && /canal p|p-ch|IRF9|IRF[45]\d{3}/i.test(txt);
  const entree = role(mos ? /^g(ate|rille)?$/i : /^b(ase)?$/i) ?? bornes[0]!;
  const collecteur = role(mos ? /^d(rain)?$/i : /^c(ollecteur|ollector)?$/i) ?? bornes.find((b) => b !== entree)!;
  const autre = bornes.find((b) => b !== entree && b !== collecteur)!;
  const [haut, bas] = pnp ? [autre, collecteur] : [collecteur, autre];
  const h = 88;
  return {
    c,
    largeur: 148,
    hauteur: h,
    pattes: [{ b: entree, net: net(entree), cote: "haut", dx: 14 }, { b: haut, net: net(haut), cote: "haut", dx: 64 }, { b: bas, net: net(bas), cote: "bas", dx: 64 }],
    dessin: (x, y) => {
      const t = COULEURS.trait;
      const P = (d: string, e = 2) => `<path d="${d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, a, b) => `${x + +a} ${y + +b}`)}" stroke="${t}" stroke-width="${e}" fill="none"/>`;
      const F = (pts: [number, number][]) => `<path d="M${pts.map(([a, b]) => `${x + a} ${y + b}`).join("L")}Z" fill="${t}"/>`;
      let sym = `<circle cx="${x + 52}" cy="${y + 44}" r="18" fill="none" stroke="${t}" stroke-width="1.5"/>`;
      if (mos) {
        sym += P("M14 0 L14 44 L40 44 M40 32 L40 56") + P("M45 30 L45 58", 2.5) + P("M45 36 L64 36 L64 0 M45 52 L64 52 L64 88 M45 44 L64 44 L64 52");
        sym += canalP ? F([[55, 44], [49, 41], [49, 47]]) : F([[46, 44], [52, 41], [52, 47]]);
      } else {
        sym += P("M14 0 L14 44 L44 44") + P("M44 32 L44 56", 2.5) + P("M44 38 L64 26 L64 0 M44 50 L64 62 L64 88");
        sym += pnp ? F([[50, 34.4], [57.8, 33.8], [54.2, 27.8]]) : F([[60, 59.6], [52.2, 59], [55.8, 53]]);
      }
      const nomB = (b: Borne, xx: number, yy: number, ancre = "start") => `<text x="${x + xx}" y="${y + yy}" font-size="8.5" text-anchor="${ancre}" fill="${COULEURS.discret}">${esc(b.nom)}${b.numero !== b.nom ? ` (${esc(b.numero)})` : ""}</text>`;
      return `<g class="composant" data-ref="${esc(c.ref)}">${sym}` + nomB(entree, 17, 12) + nomB(haut, 67, 12) + nomB(bas, 60, 84, "end") +
        finPatte(x + 14, y, -1, entree, net(entree)) + finPatte(x + 64, y, -1, haut, net(haut)) + finPatte(x + 64, y + h, 1, bas, net(bas)) +
        textes(c, x + 80, y + 34, 11) +
        (aConfirmer ? `<text x="${x + 80}" y="${y + 74}" font-size="8" fill="${COULEURS.libre}">brochage à</text><text x="${x + 80}" y="${y + 83}" font-size="8" fill="${COULEURS.libre}">confirmer</text>` : "") +
        `</g>`;
    },
  };
}

/** Circuit ou module : boîtier rectangulaire (IEC 60617-12), alimentation et entrées en haut, masse et sorties en bas. */
function boitier(c: Composant, bornes: Borne[], net: (b: Borne) => Net | undefined, secteur: Set<string>): Element {
  const haut: Borne[] = [];
  const bas: Borne[] = [];
  const libres: Borne[] = [];
  for (const b of bornes) {
    const w = poidsNet(net(b), secteur);
    if (b.type === "masse" || w > 0) bas.push(b);
    else if (b.type === "alimentation" || w < 0 || b.type === "entree") haut.push(b);
    else if (b.type === "sortie") bas.push(b);
    else libres.push(b);
  }
  for (const b of libres) (haut.length <= bas.length ? haut : bas).push(b);
  const tri = (l: Borne[]) => l.sort((a, b) => naturel(a.numero, b.numero));
  tri(haut);
  tri(bas);
  const PAS_B = 26;
  const longNom = (l: Borne[]) => Math.max(0, ...l.map((b) => (b.nom !== b.numero || !b.afficherNumero ? Math.min(b.nom.length, 9) : 0))) * 5.6;
  const hH = longNom(haut);
  const hB = longNom(bas);
  const connu = brochageConnu(c);
  const qualif = connu ? (connu.motif.exec(`${c.designation} ${c.valeur ?? ""}`)?.[0] ?? "") : "";
  const largeur = Math.max(130, Math.max(haut.length, bas.length) * PAS_B + 26);
  const corpsH = 10 + hH + 46 + hB + 10;
  const h = 14 + corpsH + 14;
  const dxDe = (i: number) => 26 + i * PAS_B;
  return {
    c,
    largeur,
    hauteur: h,
    pattes: [...haut.map((b, i) => ({ b, net: net(b), cote: "haut" as Cote, dx: dxDe(i) })), ...bas.map((b, i) => ({ b, net: net(b), cote: "bas" as Cote, dx: dxDe(i) }))],
    dessin: (x, y) => {
      const t = COULEURS.trait;
      const y0 = y + 14;
      const y1 = y + h - 14;
      let s = `<g class="composant" data-ref="${esc(c.ref)}"><rect x="${x + 8}" y="${y0}" width="${largeur - 16}" height="${corpsH}" fill="${COULEURS.corps}" stroke="${t}" stroke-width="2"/>`;
      const broche = (b: Borne, i: number, cote: Cote) => {
        const X = x + dxDe(i);
        const nomVisible = b.nom !== b.numero || !b.afficherNumero;
        const yN = cote === "haut" ? y0 + 6 : y1 - 6;
        return `<path d="M${X} ${cote === "haut" ? y : y1}V${cote === "haut" ? y0 : y + h}" stroke="${t}" stroke-width="2"/>` +
          (nomVisible ? `<text x="${X + 3}" y="${yN}" font-size="9" fill="${b.ajoutee ? COULEURS.discret : COULEURS.texte}" text-anchor="${cote === "haut" ? "end" : "start"}" transform="rotate(-90 ${X + 3} ${yN})">${esc(tronque(b.nom, 9))}</text>` : "") +
          numero(X + 3, cote === "haut" ? y + 10 : y + h - 3, b) +
          finPatte(X, cote === "haut" ? y : y + h, cote === "haut" ? -1 : 1, b, net(b));
      };
      haut.forEach((b, i) => (s += broche(b, i, "haut")));
      bas.forEach((b, i) => (s += broche(b, i, "bas")));
      const ym = y0 + 10 + hH + 12;
      const n = Math.floor((largeur - 24) / 5.6);
      s += `<text x="${x + 14}" y="${ym}" font-size="12" font-weight="600" fill="${t}">${esc(c.ref)}${qualif ? ` <tspan font-size="9.5" fill="${COULEURS.discret}">${esc(qualif)}</tspan>` : ""}</text>`;
      s += `<text x="${x + 14}" y="${ym + 13}" font-size="9.5" fill="${t}">${esc(tronque(c.valeur ?? "", n))}</text>`;
      s += `<text x="${x + 14}" y="${ym + 25}" font-size="9" fill="${COULEURS.discret}">${esc(tronque(c.designation, n))}</text>`;
      if (!bornes.length) s += `<text x="${x + 14}" y="${ym + 38}" font-size="10" fill="${COULEURS.libre}">bornes ?</text>`;
      return s + `<title>${esc(`${c.ref} · ${c.designation}`)}</title></g>`;
    },
  };
}

/**
 * Connecteur, bornier, cosse : pas de boîtier. Chaque borne est dessinée sur le fil qu'elle relie
 * (IEC 60617 : borne S00016 = petit cercle ; fiche et socle S00033), regroupées par un trait mixte.
 */
function connecteur(c: Composant, bornes: Borne[], net: (b: Borne) => Net | undefined, secteur: Set<string>): Element {
  const bornier = /bornier|borne à vis|vis|screw|wago|domino|cosse|faston|lug|terminal/i.test(c.designation);
  const versLeBas = bornes.length > 0 && bornes.every((b) => poidsNet(net(b), secteur) > 0);
  const s = versLeBas ? -1 : 1; // sens depuis le point de raccordement vers l'intérieur
  const PAS_C = 38;
  const etiquette = tronque(`${c.ref} ${c.designation}`, 30);
  const largeur = Math.max(bornes.length * PAS_C + 12, etiquette.length * 5.4 + 16, 60);
  const h = 76;
  const dxDe = (i: number) => 6 + PAS_C / 2 + i * PAS_C;
  return {
    c,
    largeur,
    hauteur: h,
    pattes: bornes.map((b, i) => ({ b, net: net(b), cote: (versLeBas ? "bas" : "haut") as Cote, dx: dxDe(i) })),
    dessin: (x, y) => {
      const t = COULEURS.trait;
      const Y = (k: number) => (s > 0 ? y + k : y + h - k);
      let r = `<g class="connecteur" data-ref="${esc(c.ref)}">` +
        `<rect x="${x + 2}" y="${Y(s > 0 ? 7 : 73)}" width="${largeur - 4}" height="${h - 10}" fill="none" stroke="${COULEURS.discret}" stroke-width="1" stroke-dasharray="8 3 2 3"/>`;
      bornes.forEach((b, i) => {
        const X = x + dxDe(i);
        let sym: string;
        if (bornier) sym = `<path d="M${X} ${Y(0)}V${Y(12)}" stroke="${t}" stroke-width="2"/><circle cx="${X}" cy="${Y(16)}" r="4" fill="${COULEURS.fond}" stroke="${t}" stroke-width="1.6"/>`;
        else
          sym = `<path d="M${X} ${Y(0)}V${Y(15)}" stroke="${t}" stroke-width="2"/>` +
            `<path d="M${X - 6} ${Y(21)}A6 6 0 0 ${s > 0 ? 1 : 0} ${X + 6} ${Y(21)}" fill="none" stroke="${t}" stroke-width="1.8"/>` +
            `<rect x="${X - 2}" y="${Math.min(Y(18), Y(30))}" width="4" height="12" fill="${t}"/>`;
        const nom = b.nom && b.nom !== b.numero ? tronque(b.nom, 7) : "";
        r += `<g class="borne" data-borne="${esc(b.numero)}">${sym}` +
          `<text x="${X}" y="${Y(42)}" font-size="8.5" text-anchor="middle" fill="${b.ajoutee ? COULEURS.libre : COULEURS.texte}">${esc(`${c.ref}:${b.numero}`)}</text>` +
          (nom ? `<text x="${X}" y="${Y(52)}" font-size="8" text-anchor="middle" fill="${COULEURS.discret}">${esc(nom)}</text>` : "") +
          finPatte(X, Y(0), -s, b, net(b)) + `</g>`;
      });
      if (!bornes.length) r += `<text x="${x + 8}" y="${Y(30)}" font-size="10" fill="${COULEURS.libre}">bornes ?</text>`;
      r += `<text x="${x + 8}" y="${Y(s > 0 ? 67 : 64)}" font-size="9" font-weight="600" fill="${COULEURS.discret}">${esc(etiquette)}</text>`;
      return r + `<title>${esc(`${c.ref} · ${c.designation} (connecteur : bornes sur les fils)`)}</title></g>`;
    },
  };
}

/**
 * Support (porte-fusible, support de circuit intégré) : rectangle trait-point-trait autour de la pièce
 * tenue, avec une borne (IEC 60617 S00016, petit cercle) là où chaque conducteur traverse le cadre.
 */
function encadrer(el: Element, support: Composant): Element {
  const marge = 7;
  const dessin = el.dessin;
  // modifié sur place : un dipôle retourné change ses pattes, le cadre doit suivre
  el.dessin = (x, y) => {
      const yH = y + marge;
      const yB = y + el.hauteur - marge;
      // étiquette courte, pour ne pas croiser le conducteur ; la désignation complète est dans l'infobulle
      const genre = /fusible/i.test(support.designation) ? "porte-fusible" : "support";
      const etiquette = tronque(`${support.ref} ${genre}`, Math.max(8, Math.floor((el.largeur - 10) / 4.8)));
      let r = dessin(x, y) +
        `<g class="support" data-ref="${esc(support.ref)}"><rect x="${x + 1}" y="${yH}" width="${el.largeur - 2}" height="${yB - yH}" fill="none" stroke="${COULEURS.discret}" stroke-width="1.2" stroke-dasharray="8 3 2 3"/>`;
      for (const pt of el.pattes) {
        const X = x + pt.dx;
        const Y = pt.cote === "haut" ? yH : yB;
        r += `<circle cx="${X}" cy="${Y}" r="3.5" fill="${COULEURS.fond}" stroke="${COULEURS.trait}" stroke-width="1.5"/>`;
      }
      r += `<text x="${x + el.largeur - 5}" y="${yB - 4}" font-size="8.5" text-anchor="end" fill="${COULEURS.discret}">${esc(etiquette)}</text>`;
      return r + `<title>${esc(`${support.ref} · ${support.designation} (tient ${el.c.ref})`)}</title></g>`;
  };
  return el;
}

function element(c: Composant, p: Projet, netDe: Map<string, Net>, secteur: Set<string>, support?: Composant): Element {
  const el = elementNu(c, p, netDe, secteur);
  return support ? encadrer(el, support) : el;
}

function elementNu(c: Composant, p: Projet, netDe: Map<string, Net>, secteur: Set<string>): Element {
  const fam = familleSymbole(c);
  const bornes = bornesCompletes(c, p);
  const net = (b: Borne) => netDe.get(`${c.ref}:${b.numero}`);
  if (estConnecteur(c)) return connecteur(c, bornes, net, secteur);
  if (bornes.length === 2 && DIPOLES.includes(fam)) return dipole(c, bornes, net, secteur);
  if (fam === "Q" && bornes.length === 3) return transistor(c, bornes, net, !!brochageConnu(c)?.aConfirmer);
  return boitier(c, bornes, net, secteur);
}

const ORDRE = ["J", "BT", "F", "SW", "U", "Q", "K", "R", "RV", "C", "L", "D", "Y", "BZ", "M"];

/**
 * Ordre de placement, en deux blocs : la partie secteur 230 V (bornier, fusible, contacts…) puis la basse tension.
 * Dans chaque bloc : connecteurs d'abord, puis chaque fois le composant qui partage le plus de nets avec les derniers placés.
 */
function ordonner(elements: Element[], secteur: Set<string>): Element[][] {
  const rang = (e: Element) => {
    const i = ORDRE.indexOf(familleSymbole(e.c));
    return i < 0 ? ORDRE.length : i;
  };
  const nets = (e: Element) => new Set(e.pattes.filter((x) => x.net && x.net.classe !== "masse" && x.net.classe !== "alimentation").map((x) => x.net!.nom));
  const estSecteur = (e: Element) => {
    const l = e.pattes.filter((x) => x.net);
    const n = l.filter((x) => secteur.has(x.net!.nom)).length;
    return estConnecteur(e.c) ? n > 0 : l.length > 0 && n * 2 > l.length;
  };
  const trier = (liste: Element[]) => {
    const base = [...liste].sort((a, b) => rang(a) - rang(b) || naturel(a.c.ref, b.c.ref));
    const res = base.filter((e) => estConnecteur(e.c));
    const reste = base.filter((e) => !estConnecteur(e.c));
    while (reste.length) {
      const recents = res.slice(-3).map(nets);
      let meilleur = 0;
      let score = -1;
      reste.forEach((e, i) => {
        const n = nets(e);
        const sc = recents.reduce((acc, r, k) => acc + [...n].filter((x) => r.has(x)).length * (k + 1), 0);
        if (sc > score) [meilleur, score] = [i, sc];
      });
      res.push(reste.splice(meilleur, 1)[0]!);
    }
    return res;
  };
  return [trier(elements.filter(estSecteur)), trier(elements.filter((e) => !estSecteur(e)))].filter((g) => g.length);
}

const LARGEUR_MAX = 1300;
const ESPACE = 22;
const VOIE = 14; // écart entre deux fils horizontaux d'un même canal
const TRONC = 12; // écart entre deux fils verticaux de liaison passés entre deux éléments

function rangVoie(n: Net, secteur: Set<string>): number {
  const g = genreFil(n, secteur);
  return { puissance: 0, dc: n.classe === "alimentation" ? 1 : 2, neutre: 3, zero: 4, terre: 5 }[g];
}

interface Chute { x: number; rangee: number; cote: Cote; canal: number; hauteur: number; net: Net }
interface Voie { net: Net; canal: number; x1: number; x2: number; y: number; terre: boolean }

/**
 * Range les voies d'un canal sur des pistes horizontales (algorithme « left-edge » avec contraintes
 * verticales) : deux nets qui ne se chevauchent pas partagent une piste ; quand une borne du dessus et
 * une borne du dessous sont alignées, le net du dessus passe plus haut, pour que les fils ne se superposent jamais.
 * Alimentation et phase en haut, signaux au milieu, neutre, 0 V et terre en bas.
 */
function pistesDuCanal(vs: Voie[], chutes: Chute[], secteur: Set<string>): Voie[][] {
  const groupe = (v: Voie) => Math.min(2, Math.floor((rangVoie(v.net, secteur) + 1) / 2));
  const dessus = new Map<Voie, Set<Voie>>(vs.map((v) => [v, new Set()]));
  const voieDe = (n: Net) => vs.find((v) => v.net === n)!;
  const venantDuHaut = chutes.filter((c) => c.cote === "bas");
  const venantDuBas = chutes.filter((c) => c.cote === "haut");
  for (const a of venantDuHaut) for (const b of venantDuBas) if (a.net !== b.net && Math.abs(a.x - b.x) < 6) dessus.get(voieDe(b.net))!.add(voieDe(a.net));
  const restant = [...vs].sort((a, b) => groupe(a) - groupe(b) || a.x1 - b.x1 || naturel(a.net.nom, b.net.nom));
  const placees = new Set<Voie>();
  const pistes: Voie[][] = [];
  while (restant.length) {
    const piste: Voie[] = [];
    let fin = -Infinity;
    let g = -1;
    for (const v of restant) {
      if (![...dessus.get(v)!].every((x) => placees.has(x))) continue;
      if (g >= 0 && groupe(v) !== g) continue;
      if (v.x1 <= fin + 10) continue;
      piste.push(v);
      fin = v.x2;
      g = groupe(v);
    }
    if (!piste.length) piste.push(restant[0]!); // contraintes circulaires : on force (rare)
    for (const v of piste) {
      placees.add(v);
      restant.splice(restant.indexOf(v), 1);
    }
    pistes.push(piste);
  }
  return pistes;
}

/** Rend le schéma complet en SVG autonome (utilisable tel quel comme fichier .svg), avec cadre et cartouche. */
export function dessinerSchema(p: Projet, maintenant = new Date(p.meta.modifie_le)): string {
  const netDe = new Map<string, Net>();
  for (const n of p.netlist.nets) for (const x of n.connexions) netDe.set(`${x.ref}:${x.broche}`, n);
  const secteur = netsSecteur(p);
  const supportDe = new Map([...supportsTenus(p)].map(([ref, tenu]) => [tenu.ref, p.composants.find((c) => c.ref === ref)!]));
  const blocs = ordonner(composantsSchema(p).map((c) => element(c, p, netDe, secteur, supportDe.get(c.ref))), secteur);

  // 1. rangées d'éléments ; la partie secteur a ses propres rangées, au-dessus
  const rangees: Element[][] = [];
  for (const bloc of blocs) {
    rangees.push([]);
    let largeurRangee = 0;
    for (const e of bloc) {
      if (rangees.at(-1)!.length && largeurRangee + e.largeur > LARGEUR_MAX) {
        rangees.push([]);
        largeurRangee = 0;
      }
      rangees.at(-1)!.push(e);
      largeurRangee += e.largeur + ESPACE;
    }
  }
  if (!rangees.length) rangees.push([]);

  // 1 bis. retourner les dipôles quand cela évite à un fil de changer de canal
  //        (sinon il faut une liaison verticale entre deux éléments, ce qui fait des détours)
  const cout = () => {
    const plages = new Map<string, number[]>();
    rangees.forEach((r, i) => r.forEach((e) => e.pattes.forEach((pt) => {
      if (!pt.net) return;
      const k = i + (pt.cote === "bas" ? 1 : 0);
      plages.set(pt.net.nom, [...(plages.get(pt.net.nom) ?? []), k]);
    })));
    let total = 0;
    for (const ks of plages.values()) total += Math.max(...ks) - Math.min(...ks);
    // préférence douce : alimentation en haut, 0 V en bas
    rangees.forEach((r) => r.forEach((e) => e.pattes.forEach((pt) => (total += 0.1 * poidsNet(pt.net, secteur) * (pt.cote === "haut" ? 1 : -1)))));
    return total;
  };
  for (let passe = 0; passe < 3; passe++) {
    let mieux = false;
    for (const e of rangees.flat()) {
      if (!e.retourner) continue;
      const avant = cout();
      e.retourner();
      if (cout() < avant - 1e-9) mieux = true;
      else e.retourner();
    }
    if (!mieux) break;
  }

  // 2. canaux : le canal r passe au-dessus de la rangée r. Une borne du haut se raccorde au canal r,
  //    une borne du bas au canal r + 1. Un net présent dans plusieurs canaux les relie par un fil
  //    vertical passé entre deux éléments de la rangée traversée, au plus près de ses bornes.
  const M = 8;
  const Z = 14;
  const interieur = M + Z;
  const canalDe = (r: number, pt: Patte) => r + (pt.cote === "bas" ? 1 : 0);
  const plage = new Map<string, [number, number]>();
  rangees.forEach((r, i) => r.forEach((e) => e.pattes.forEach((pt) => {
    if (!pt.net) return;
    const k = canalDe(i, pt);
    const v = plage.get(pt.net.nom);
    plage.set(pt.net.nom, v ? [Math.min(v[0], k), Math.max(v[1], k)] : [k, k]);
  })));
  const nets = p.netlist.nets.filter((n) => plage.has(n.nom));
  const provisoire = rangees.map((r) => {
    let x = 0;
    return r.map((e) => {
      const x0 = x;
      x += e.largeur + ESPACE;
      return x0;
    });
  });
  const cibles = new Map<string, number>();
  for (const n of nets) {
    const pos: number[] = [];
    rangees.forEach((r, i) => r.forEach((e, j) => e.pattes.forEach((pt) => pt.net === n && pos.push(provisoire[i]![j]! + pt.dx))));
    cibles.set(n.nom, pos.reduce((s, v) => s + v, 0) / pos.length);
  }
  // liaisons[k][g] : nets reliés verticalement dans l'espace g de la rangée k (g = 0 : avant le premier élément)
  const liaisons: Net[][][] = rangees.map((r) => Array.from({ length: r.length + 1 }, () => []));
  rangees.forEach((r, k) => {
    const xEspace = (g: number) => (g === 0 ? -ESPACE / 2 : provisoire[k]![g - 1]! + r[g - 1]!.largeur + ESPACE / 2);
    for (const n of nets) {
      const [a, b] = plage.get(n.nom)!;
      if (!(a <= k && k < b)) continue;
      const cible = cibles.get(n.nom)!;
      let g = 0;
      for (let i = 1; i <= r.length; i++) if (Math.abs(xEspace(i) - cible) < Math.abs(xEspace(g) - cible)) g = i;
      liaisons[k]![g]!.push(n);
    }
    for (const l of liaisons[k]!) l.sort((x, y) => cibles.get(x.nom)! - cibles.get(y.nom)!);
  });

  // positions x définitives : chaque espace s'élargit selon le nombre de fils qui y passent
  const chutes = new Map<string, Chute[]>();
  const xLiaison: { net: Net; x: number; rangee: number }[] = [];
  const xElement = new Map<Element, number>();
  const xDebut = interieur + 14;
  let largeurContenu = 0;
  rangees.forEach((r, i) => {
    let x = xDebut;
    for (let g = 0; g <= r.length; g++) {
      const l = liaisons[i]![g]!;
      const interne = g > 0 && g < r.length;
      const largeur = interne ? Math.max(ESPACE, l.length * TRONC + 16) : l.length ? l.length * TRONC + 12 : 0;
      const x0 = x + (largeur - (l.length - 1) * TRONC) / 2;
      l.forEach((n, j) => xLiaison.push({ net: n, x: x0 + j * TRONC, rangee: i }));
      x += largeur;
      const e = r[g];
      if (!e) break;
      xElement.set(e, x);
      for (const pt of e.pattes) {
        if (!pt.net) continue;
        const c = chutes.get(pt.net.nom) ?? [];
        c.push({ x: x + pt.dx, rangee: i, cote: pt.cote, canal: canalDe(i, pt), hauteur: e.hauteur, net: pt.net });
        chutes.set(pt.net.nom, c);
      }
      x += e.largeur;
    }
    largeurContenu = Math.max(largeurContenu, x);
  });

  // 3. voies : un fil horizontal par net et par canal
  const voies: Voie[] = [];
  const parCanal: Voie[][] = Array.from({ length: rangees.length + 1 }, () => []);
  for (const n of nets) {
    const l = chutes.get(n.nom)!;
    const [a, b] = plage.get(n.nom)!;
    for (let k = a; k <= b; k++) {
      const xs = [...l.filter((c) => c.canal === k).map((c) => c.x), ...xLiaison.filter((v) => v.net === n && (v.rangee === k || v.rangee === k - 1)).map((v) => v.x)];
      const x1 = Math.min(...xs);
      let x2 = Math.max(...xs);
      if (x1 === x2) x2 += 26; // net à une seule borne : court fil avec son nom
      const v: Voie = { net: n, canal: k, x1, x2, y: 0, terre: false };
      voies.push(v);
      parCanal[k]!.push(v);
    }
    // symbole de terre au bout de la voie la plus basse
    const g = genreFil(n, secteur);
    if (g === "zero" || g === "terre") voies.filter((x) => x.net === n).sort((x, y) => y.canal - x.canal)[0]!.terre = true;
  }
  const yRangee: number[] = [];
  let y = interieur + 10;
  parCanal.forEach((vs, k) => {
    const pistes = pistesDuCanal(vs, [...chutes.values()].flat().filter((c) => c.canal === k), secteur);
    pistes.forEach((l, i) => l.forEach((v) => (v.y = y + 16 + i * VOIE)));
    y += 16 + pistes.length * VOIE + (vs.some((v) => v.terre) ? 26 : 8);
    if (k < rangees.length) {
      yRangee[k] = y;
      y += Math.max(...rangees[k]!.map((e) => e.hauteur), 40);
    }
  });
  const yBasContenu = y + 6;

  // 4. fils : chutes, voies et liaisons verticales ; point de jonction là où trois fils se rejoignent
  const fils: string[] = [];
  for (const n of nets) {
    const g = genreFil(n, secteur);
    const segH: [number, number, number][] = voies.filter((v) => v.net === n).map((v) => [v.x1, v.x2, v.y]);
    const segV: [number, number, number][] = [];
    const yVoie = (k: number) => voies.find((v) => v.net === n && v.canal === k)!.y;
    for (const c of chutes.get(n.nom)!) {
      const yP = c.cote === "haut" ? yRangee[c.rangee]! : yRangee[c.rangee]! + c.hauteur;
      segV.push([c.x, Math.min(yP, yVoie(c.canal)), Math.max(yP, yVoie(c.canal))]);
    }
    for (const v of xLiaison.filter((l) => l.net === n)) segV.push([v.x, yVoie(v.rangee), yVoie(v.rangee + 1)]);
    let d = segH.map(([a, b, yy]) => `M${a} ${yy}H${b}`).join("") + segV.map(([xx, a, b]) => `M${xx} ${a}V${b}`).join("");
    let extra = "";
    for (const v of voies.filter((x) => x.net === n)) {
      // nom du net au-dessus de la voie, près de sa première borne
      const xs = chutes.get(n.nom)!.filter((c) => c.canal === v.canal).map((c) => c.x);
      const xNom = (xs.length ? Math.min(...xs) : v.x1) + 4;
      extra += `<text x="${xNom}" y="${v.y - 3.5}" font-size="8.5" font-family="ui-monospace, monospace" fill="${COULEURS.texte}" stroke="${COULEURS.fond}" stroke-width="3" paint-order="stroke">${esc(tronque(n.nom, 14))}</text>`;
      if (v.terre) {
        d += `M${v.x2} ${v.y}H${v.x2 + 14}`;
        extra += symboleTerre(v.x2 + 14, v.y, g === "terre");
      }
    }
    // jonctions
    const degre = (x: number, yy: number) => {
      let k = 0;
      for (const [a, b, y0] of segH) if (y0 === yy && a <= x && x <= b) k += a < x && x < b ? 2 : 1;
      for (const [x0, a, b] of segV) if (x0 === x && a <= yy && yy <= b) k += a < yy && yy < b ? 2 : 1;
      return k;
    };
    const points = new Set<string>();
    for (const [x0, a, b] of segV) for (const yy of [a, b, ...segH.map((s) => s[2]).filter((v) => v > a && v < b)]) if (degre(x0, yy) >= 3) points.add(`${x0},${yy}`);
    const f = FILS[g];
    fils.push(`<g class="net" data-net="${esc(n.nom)}" data-fil="${g}"><path d="${d}" stroke="${f.couleur}" stroke-width="2.2" fill="none" stroke-linecap="square"/>` +
      ("rayure" in f ? `<path d="${d}" stroke="${f.rayure}" stroke-width="2.2" stroke-dasharray="3 3" fill="none"/>` : "") +
      [...points].map((pt) => { const [a, b] = pt.split(","); return `<circle cx="${a}" cy="${b}" r="3.2" fill="${f.couleur}"/>`; }).join("") +
      extra + `<title>${esc(n.nom)} · ${esc(f.nom)}</title></g>`);
  }

  const morceaux = [...rangees.flatMap((r, i) => r.map((e) => e.dessin(xElement.get(e)!, yRangee[i]!))), ...fils];
  const largeurVoies = Math.max(0, ...voies.map((v) => v.x2 + (v.terre ? 30 : 6)));

  const wCartouche = 420;
  const hCartouche = 96;
  const wLegende = 400;
  const largeurUtile = Math.max(Math.max(largeurContenu, largeurVoies) - interieur + 14, wCartouche + wLegende + 24);
  const W = Math.ceil(largeurUtile + 2 * interieur);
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
    [["● jonction ; croisement sans point : pas relié", COULEURS.texte], ["○ borne à vis · ⊥ fiche et socle (connecteur)", COULEURS.texte], ["× borne libre : à vérifier", COULEURS.libre], ["orange : borne complétée par la page", COULEURS.libre], ["symbole de terre : 0 V ; cerclé : terre PE", COULEURS.texte]]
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
