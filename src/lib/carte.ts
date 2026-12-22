// Étape 4 : géométrie de la carte et placement automatique des composants.
// Coordonnées en mm, vues de dessus, origine en bas à gauche de la carte (y vers le haut), comme le format de projet.
import type { Composant, Net, Projet } from "./projet.ts";
import { brochesVersPastilles, choisirEmpreinte, type Empreinte } from "./empreintes.ts";
import { familleSymbole, supportsTenus } from "./schema.ts";
import { concerneSecteur } from "./pre-etude.ts";

export interface Regles {
  piste_mm: number;
  piste_alim_mm: number;
  ecart_mm: number;
  ecart_secteur_mm: number;
  marge_bord_mm: number;
}

/** Valeurs de départ pour la gravure à l'outil en V (à confirmer par les essais du Fablab). */
export const REGLES_DEFAUT: Regles = { piste_mm: 0.8, piste_alim_mm: 1.2, ecart_mm: 0.4, ecart_secteur_mm: 3, marge_bord_mm: 1 };

export function regles(p: Projet): Regles {
  return { ...REGLES_DEFAUT, ...(p.carte.regles ?? {}) };
}

/** Marge par défaut entre le bord de la carte et les composants, en format auto (mm). */
export const MARGE_AUTO = 3;

/** Format choisi pour la carte : auto par défaut ; la marge ne descend pas sous la marge au bord du cuivre. */
export function formatCarte(p: Projet): { auto: boolean; marge: number } {
  const f = p.carte.format;
  return { auto: f?.auto ?? true, marge: Math.max(regles(p).marge_bord_mm, f?.marge_mm ?? MARGE_AUTO) };
}

/**
 * Trous de fixation (Florian, 22.12.2026) : 3,1 mm aux 4 coins, pour des vis M3. Le centre est à 4 mm des deux bords ;
 * la tête de la vis (Ø 6 mm) doit rester libre : ni composant, ni piste, ni pastille dessous.
 */
export const TROU_FIXATION = { diametre: 3.1, bord: 4, tete: 6 } as const;
/** Distance minimale entre le centre du trou et le corps d'un composant : demi-tête de vis + 0,5 mm. */
const LIBRE_TROU = TROU_FIXATION.tete / 2 + 0.5;

export interface TrouFixation {
  x: number;
  y: number;
  diametre: number;
}

function coinsTrous(W: number, H: number): TrouFixation[] {
  const { bord: b, diametre } = TROU_FIXATION;
  return [[b, b], [W - b, b], [W - b, H - b], [b, H - b]].map(([x, y]) => ({ x: arrondi(x!), y: arrondi(y!), diametre }));
}

/** Trous de fixation de la carte, dans ses coordonnées (origine en bas à gauche) ; vide si l'option n'est pas choisie. */
export function trousFixation(p: Projet): TrouFixation[] {
  const { largeur_mm: W, hauteur_mm: H, trous_fixation } = p.carte;
  return trous_fixation && W && H ? coinsTrous(W, H) : [];
}

const distRect = (x: number, y: number, b: Rect) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));

/** Vrai si le composant (son encombrement) gêne la vis d'un des trous. */
export function gene(trous: readonly TrouFixation[], b: Rect): boolean {
  return trous.some((t) => distRect(t.x, t.y, b) < LIBRE_TROU - 1e-6);
}

/**
 * Carte au plus juste autour des composants : `marge` de chaque côté, agrandie du strict nécessaire quand les trous de
 * fixation n'ont pas la place dans les coins. Rend la taille et le décalage à appliquer aux composants.
 */
export function cadreAuto(boites: readonly Rect[], marge: number, trous: boolean): { W: number; H: number; dx: number; dy: number } {
  const x0 = Math.min(...boites.map((b) => b.x0));
  const y0 = Math.min(...boites.map((b) => b.y0));
  const l = Math.max(...boites.map((b) => b.x1)) - x0;
  const h = Math.max(...boites.map((b) => b.y1)) - y0;
  const haut = (v: number) => Math.ceil(v * 10 - 1e-6) / 10; // au dixième de mm
  const cadre = (ax: number, ay: number) => {
    const W = haut(l + 2 * (marge + ax));
    const H = haut(h + 2 * (marge + ay));
    return { W, H, dx: (W - l) / 2 - x0, dy: (H - h) / 2 - y0 };
  };
  if (!trous) return cadre(0, 0);
  const libre = (c: ReturnType<typeof cadre>) => {
    // les têtes de vis ne se touchent pas entre elles
    if (Math.min(c.W, c.H) < 2 * TROU_FIXATION.bord + TROU_FIXATION.tete) return false;
    const t = coinsTrous(c.W, c.H);
    return !boites.some((b) => gene(t, { x0: b.x0 + c.dx, x1: b.x1 + c.dx, y0: b.y0 + c.dy, y1: b.y1 + c.dy }));
  };
  const max = TROU_FIXATION.bord + LIBRE_TROU + TROU_FIXATION.tete;
  let mieux: ReturnType<typeof cadre> | null = null;
  for (let ax = 0; ax <= max; ax += 0.25)
    for (let ay = 0; ay <= max; ay += 0.25) {
      const c = cadre(ax, ay);
      if (mieux && c.W * c.H >= mieux.W * mieux.H) break;
      if (libre(c)) mieux = c;
    }
  return mieux ?? cadre(max, max);
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface PastillePlacee {
  ref: string;
  /** Numéro de la pastille dans l'empreinte. */
  n: number;
  broche?: string;
  net?: string;
  x: number;
  y: number;
  diametre: number;
  percage: number;
}

export interface ComposantPlace {
  c: Composant;
  empreinte: Empreinte;
  x: number;
  y: number;
  rotation: number;
  pastilles: PastillePlacee[];
  /** Encombrement du corps et des pastilles, sur la carte. */
  boite: Rect;
}

function tourner(x: number, y: number, rotation: number): [number, number] {
  const a = (rotation * Math.PI) / 180;
  const c = Math.round(Math.cos(a) * 1e9) / 1e9;
  const s = Math.round(Math.sin(a) * 1e9) / 1e9;
  return [x * c - y * s, x * s + y * c];
}

/** Les empreintes sont dessinées avec y vers le bas (comme une fiche technique) : on retourne y pour la carte. */
function versCarte(px: number, py: number, x: number, y: number, rotation: number): [number, number] {
  const [rx, ry] = tourner(px, -py, rotation);
  return [x + rx, y + ry];
}

export function placerComposant(c: Composant, x: number, y: number, rotation: number, netDe: Map<string, Net>, empreinte = choisirEmpreinte(c)): ComposantPlace {
  const broches = brochesVersPastilles(c, empreinte);
  const brocheDe = new Map<number, string>();
  for (const [b, pad] of broches) brocheDe.set(pad.n, b);
  const pastilles = empreinte.pastilles.map((pad) => {
    const [px, py] = versCarte(pad.x, pad.y, x, y, rotation);
    const broche = brocheDe.get(pad.n);
    const pp: PastillePlacee = { ref: c.ref, n: pad.n, x: arrondi(px), y: arrondi(py), diametre: pad.diametre, percage: pad.percage };
    if (broche !== undefined) {
      pp.broche = broche;
      const net = netDe.get(`${c.ref}:${broche}`);
      if (net) pp.net = net.nom;
    }
    return pp;
  });
  const coins = [
    [empreinte.corps.x0, empreinte.corps.y0],
    [empreinte.corps.x1, empreinte.corps.y0],
    [empreinte.corps.x0, empreinte.corps.y1],
    [empreinte.corps.x1, empreinte.corps.y1],
  ].map(([a, b]) => versCarte(a!, b!, x, y, rotation));
  const xs = [...coins.map((k) => k[0]), ...pastilles.flatMap((p) => [p.x - p.diametre / 2, p.x + p.diametre / 2])];
  const ys = [...coins.map((k) => k[1]), ...pastilles.flatMap((p) => [p.y - p.diametre / 2, p.y + p.diametre / 2])];
  return { c, empreinte, x, y, rotation, pastilles, boite: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } };
}

/**
 * Sens d'une pièce sur la carte. Carte programmable : la prise USB est au bout opposé à la broche 1 (dernière broche de
 * la première rangée). Embase : l'entrée est du côté où le corps dépasse des pattes.
 */
export function orientationPiece(q: ComposantPlace): [number, number] {
  const moitie = q.pastilles.filter((x) => x.n <= q.pastilles.length / 2);
  const [un, bout] = [moitie[0], moitie.at(-1)];
  let [dx, dy] = un && bout && q.pastilles.length >= 10 ? [bout.x - un.x, bout.y - un.y] : [0, 0];
  if (!dx && !dy) {
    const m = (v: "x" | "y") => q.pastilles.reduce((s, x) => s + x[v], 0) / (q.pastilles.length || 1);
    [dx, dy] = [(q.boite.x0 + q.boite.x1) / 2 - m("x"), (q.boite.y0 + q.boite.y1) / 2 - m("y")];
  }
  return Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy) || 1];
}

export function arrondi(v: number, pas = 1e-4): number {
  return Math.round(v / pas) * pas;
}

export function indexNets(p: Projet): Map<string, Net> {
  const m = new Map<string, Net>();
  for (const n of p.netlist.nets) for (const x of n.connexions) m.set(`${x.ref}:${x.broche}`, n);
  if (p.netlist.nets.length)
    for (const x of raccordsFils(p).connexions) {
      const n = p.netlist.nets.find((k) => k.nom === x.net);
      if (n) m.set(`${x.ref}:${x.broche}`, n);
    }
  return m;
}

/**
 * Composants du schéma (avec broches) qui vont sur la carte. Un fusible tenu par un porte-fusible
 * n'a pas d'empreinte à lui (c'est le porte-fusible qui est soudé) ; un support de circuit intégré
 * prend la place du circuit, qui ne compte qu'une fois.
 */
export function composantsCarte(p: Projet): Composant[] {
  const r = raccordsFils(p);
  return [...composantsAvecBroches(p).filter((c) => !r.deportes.has(c.ref)), ...r.borniers];
}

/** Pièces du schéma que la personne peut poser sur la carte ou relier par des fils (étape 4). */
export function piecesAPoser(p: Projet): Composant[] {
  const relies = new Set(p.netlist.nets.flatMap((n) => n.connexions.map((x) => x.ref)));
  return composantsAvecBroches(p).filter((c) => relies.has(c.ref) && poseFilsPossible(c));
}

/** Change la pose d'une pièce ; le placement et le routage d'avant ne valent plus. */
export function changerPose(p: Projet, ref: string, fils: boolean): boolean {
  const c = p.composants.find((x) => x.ref === ref);
  if (!c) return false;
  c.pose = fils ? "fils" : "carte";
  const avait = p.carte.placements.length > 0;
  p.carte.placements = [];
  p.carte.pistes = [];
  p.carte.ponts = [];
  return avait;
}

function composantsAvecBroches(p: Projet): Composant[] {
  const ecartes = new Set<string>();
  for (const [support, tenu] of supportsTenus(p)) ecartes.add(/fusible/i.test(tenu.designation) || /^F\d/.test(tenu.ref) ? tenu.ref : support);
  return p.composants.filter((c) => c.broches?.length && !ecartes.has(c.ref));
}

// ------------------------------------------------------------------ pièces déportées par fils
// Retour d'un testeur (11.12.2026) : piles, LED WS2812, potentiomètre, boutons… ne vont pas toujours sur la carte.
// Une pièce « par fils » n'a pas d'empreinte : la page met à sa place un bornier (repère X1, X2…) où arrivent ses fils,
// sauf si le schéma a déjà un connecteur sur la carte pour ces liaisons.

/** Appareil 230 V à bornes à vis ou monté en façade : raccordé par des fils, pas soudé sur une carte. */
const A_BORNES = /relais statique|\bSSR\b|contacteur|\bprise\b|\bfiche\b|interrupteur (à bascule|rond|de panneau|à levier secteur|lumineux)|porte-fusible de panneau|bornier de terre|\bwago\b|\blampe\b|\bampoule\b|\bplaque\b|r[ée]sistance chauffante|\bmoteur\b|ventilateur 230|transformateur (de|sur) (rail|panneau)|bo[iî]tier rail|disjoncteur|embase (secteur|IEC|C1[34])/i;
const POUR_CI = /pour circuit imprim[ée]|\bCI\b|\bPCB\b/i;

export function aBornesAVis(c: Composant): boolean {
  const nom = c.designation.replace(/\([^)]*\)/g, " ");
  return A_BORNES.test(nom) && !POUR_CI.test(nom);
}

/** Pièces reliées par des fils sauf avis contraire : moteurs, rubans de LED, haut-parleurs… */
// Les piles ne sont pas cochées d'office (Florian, 11.12.2026) : un support de pile peut être soudé sur la carte.
const DEPORTE = /\bmoteur|haut-parleur|ventilateur|ruban|bande (de )?LED|anneau (de )?LED|matrice (de )?LED|WS281\d|SK6812|NeoPixel|\bsonde\b|panneau solaire|[ée]lectrovanne|\bpompe\b|\bservo/i;

/** Choix par défaut quand la personne n'a rien choisi. */
export function deporteParDefaut(c: Composant): boolean {
  // le nom sans ses précisions entre parenthèses : « Diode 1N4007 (roue libre du ventilateur) » reste sur la carte
  const nom = c.designation.replace(/\([^)]*\)/g, " ");
  if (estConnecteur(c) || /^(clip|support|porte|diode|r[ée]sistance|condensateur|transistor|relais\b(?! statique))/i.test(nom.trim())) return aBornesAVis(c);
  if (COMMANDE.test(nom) && !REGLAGE_CARTE.test(`${nom} ${c.valeur ?? ""}`)) return true;
  return aBornesAVis(c) || (DEPORTE.test(nom) && !POUR_CI.test(nom));
}

// Florian (12.12.2026) : interrupteurs et potentiomètres se montent par fils par défaut, sur la façade du boîtier.
const COMMANDE = /^(interrupteur|inverseur|commutateur|potentiom[eè]tre)/i;
const REGLAGE_CARTE = /ajustable|trimmer|multitours|\bdip\b|pour circuit imprim[ée]|\bCI\b|\bPCB\b|\bSMD\b/i;

/** Puissance lue dans le nom (« 1/4 W », « 0,5 W », « 2 W »), en watts. */
function puissanceW(t: string): number | undefined {
  const f = /(\d+)\s*\/\s*(\d+)\s*W\b/i.exec(t);
  if (f) return Number(f[1]) / Number(f[2]);
  const m = /(\d+(?:[.,]\d+)?)\s*W\b/i.exec(t);
  return m ? Number(m[1]!.replace(",", ".")) : undefined;
}

/**
 * Florian (11.12.2026) : pas de montage par fils pour les résistances de moins de 1 W, les diodes
 * et les composants à plus de 4 pattes (circuits intégrés…). Les LED restent possibles (témoin en façade).
 */
export function poseFilsPossible(c: Composant): boolean {
  const nom = c.designation.replace(/\([^)]*\)/g, " ").trim();
  if ((c.broches?.length ?? 0) > 4) return false;
  if (/^diode|^\d?N\d{4}|^zener|^schottky|pont de diodes/i.test(nom) && !/\bLED\b/i.test(nom)) return false;
  if (/^r[ée]sistance/i.test(nom) && !/chauffante/i.test(nom) && (puissanceW(`${nom} ${c.valeur ?? ""}`) ?? 0.25) < 1) return false;
  return true;
}

/**
 * Pièce reliée par des fils : choisie « par fils », déportée par défaut, ou (avec la liste du projet) pile ou accu
 * sans choix de pose quand une autre pile, un autre accu ou leur boîtier est déjà relié par des fils. Les accus d'un
 * boîtier de piles sont dans le boîtier : seule sa sortie arrive sur la carte (projet du feu, 17.12.2026 : le second
 * 18650 ajouté par Claude recevait un bornier à lui).
 */
export function estDeporte(c: Composant, tous?: readonly Composant[]): boolean {
  if (!poseFilsPossible(c)) return false;
  if (c.pose) return c.pose === "fils";
  if (deporteParDefaut(c)) return true;
  return !!tous && estPileOuBoitier(c) && tous.some((k) => k !== c && estPileOuBoitier(k) && estDeporte(k));
}

/** Pile, accu ou boîtier/support de piles (« Boîtier 2×18650 avec interrupteur »). */
const PILE = /^(pile|accu|batterie|cellule)|\b(18650|14500|21700|LiPo|Li-ion)\b|bo[iî]tier (de |à |pour )?(\d\s*[×x]\s*)?(piles?|accus?|18650|AA)/i;
export const estPileOuBoitier = (c: Composant): boolean => /^BT\d/.test(c.ref) || PILE.test(c.designation.replace(/\([^)]*\)/g, " "));

const CONNECTEUR = /connecteur|bornier|borne à vis|barrette|header|\bjack\b|wago|embase/i;
const estConnecteur = (c: Composant) => /^(J|X)\d/.test(c.ref) || CONNECTEUR.test(c.designation);

export interface GroupeFils {
  /** Pièces déportées reliées entre elles (piles en série, par exemple). */
  refs: string[];
  /** Bornier ajouté par la page (X1…), s'il en faut un. */
  bornier?: string;
  /** Connecteurs du schéma déjà sur la carte, où arrivent les autres fils. */
  connecteurs: string[];
  /** Liaisons qui partent de la carte vers ces pièces. */
  nets: string[];
}

export interface RaccordsFils {
  deportes: Set<string>;
  borniers: Composant[];
  /** Broches des borniers ajoutés, avec leur net. */
  connexions: { ref: string; broche: string; net: string }[];
  groupes: GroupeFils[];
}

export function raccordsFils(p: Projet): RaccordsFils {
  const base = composantsAvecBroches(p);
  const deportes = new Set(base.filter((c) => estDeporte(c, base)).map((c) => c.ref));
  const res: RaccordsFils = { deportes, borniers: [], connexions: [], groupes: [] };
  if (!deportes.size) return res;
  const parRef = new Map(base.map((c) => [c.ref, c]));
  const surCarte = (ref: string) => parRef.has(ref) && !deportes.has(ref);
  const netsDe = new Map<string, Set<string>>();
  for (const n of p.netlist.nets) for (const x of n.connexions) netsDe.set(x.ref, (netsDe.get(x.ref) ?? new Set()).add(n.nom));
  // groupes : pièces déportées reliées entre elles par une liaison qui ne passe pas par la carte (piles en série)
  const parent = new Map([...deportes].map((r) => [r, r]));
  const racine = (r: string): string => (parent.get(r) === r ? r : racine(parent.get(r)!));
  for (const n of p.netlist.nets) {
    if (n.connexions.some((x) => surCarte(x.ref))) continue;
    const ds = [...new Set(n.connexions.map((x) => x.ref).filter((r) => deportes.has(r)))];
    for (const d of ds.slice(1)) parent.set(racine(d), racine(ds[0]!));
  }
  const groupes = new Map<string, string[]>();
  for (const r of deportes) groupes.set(racine(r), [...(groupes.get(racine(r)) ?? []), r]);
  const pris = new Set(p.composants.map((c) => c.ref));
  let numero = 1;
  const secteur = netsSecteur(p);
  const liste = [...groupes.values()].map((refs) => {
    refs.sort((a, b) => a.localeCompare(b, "fr", { numeric: true }));
    const netsGroupe = new Set(refs.flatMap((r) => [...(netsDe.get(r) ?? [])]));
    // liaisons qui vont jusqu'à la carte (une liaison entre pièces déportées seulement reste un fil, hors carte)
    const nets = p.netlist.nets.filter((n) => netsGroupe.has(n.nom) && n.connexions.some((x) => surCarte(x.ref))).map((n) => n.nom);
    return { refs, nets };
  });
  // Un connecteur du schéma déjà sur la carte sert au groupe dont il couvre le mieux les liaisons
  // (bornier des piles : il couvre toutes celles des piles, mais pas le signal de la LED).
  const connecteurDe = new Map<string, number>();
  // une prise d'alimentation (jack, USB, prise secteur) n'accueille pas de fils : elle n'est jamais un raccord
  const entreeAlim = (c: Composant) => /\bjack\b|embase (dc|d'alimentation)|coaxial|\busb\b|\biec\b|prise secteur/i.test(c.designation);
  for (const k of base.filter((c) => surCarte(c.ref) && estConnecteur(c) && !entreeAlim(c))) {
    const nk = netsDe.get(k.ref) ?? new Set<string>();
    let meilleur = -1;
    let score = 0;
    liste.forEach((g, i) => {
      const communs = g.nets.filter((n) => nk.has(n)).length;
      if (!communs) return;
      const mots = g.refs.flatMap((r) => [r, (parRef.get(r)!.designation.match(/^\p{L}+/u)?.[0] ?? "").slice(0, 4)]).filter((m) => m.length > 1);
      const nomme = mots.some((m) => new RegExp(`\\b${m}`, "i").test(k.designation)) ? 1 : 0;
      const sc = communs / g.nets.length + nomme;
      if (sc > score) [meilleur, score] = [i, sc];
    });
    if (meilleur >= 0) connecteurDe.set(k.ref, meilleur);
  }
  liste.forEach(({ refs, nets }, i) => {
    const connecteurs = [...connecteurDe].filter(([, g]) => g === i).map(([k]) => k);
    const couverts = new Set(connecteurs.flatMap((k) => [...(netsDe.get(k) ?? [])]));
    const g: GroupeFils = { refs, connecteurs, nets };
    const broches = nets.filter((n) => !couverts.has(n));
    if (broches.length) {
      while (pris.has(`X${numero}`)) numero++;
      const ref = `X${numero++}`;
      g.bornier = ref;
      const pas5 = broches.some((n) => secteur.has(n)) ? ", pas 5 mm" : "";
      res.borniers.push({
        ref,
        designation: `Bornier à vis ${broches.length} point${broches.length > 1 ? "s" : ""}${pas5} (fils vers ${refs.join(", ")})`,
        quantite: 1,
        source: "a_definir",
        broches: broches.map((n, i) => ({ numero: String(i + 1), nom: n, type: "passive" })),
      });
      broches.forEach((n, i) => res.connexions.push({ ref, broche: String(i + 1), net: n }));
    }
    res.groupes.push(g);
  });
  return res;
}

/** Liaisons vues depuis la carte : sans les pièces déportées, avec les borniers ajoutés. */
export function netsCarte(p: Projet): Net[] {
  const r = raccordsFils(p);
  return p.netlist.nets.map((n) => ({
    ...n,
    connexions: [...n.connexions.filter((x) => !r.deportes.has(x.ref)), ...r.connexions.filter((x) => x.net === n.nom).map(({ ref, broche }) => ({ ref, broche }))],
  }));
}

/** Composants placés d'après p.carte.placements (ceux sans placement sont ignorés). */
export function composantsPlaces(p: Projet): ComposantPlace[] {
  const netDe = indexNets(p);
  const parRef = new Map(composantsCarte(p).map((c) => [c.ref, c]));
  const res: ComposantPlace[] = [];
  for (const pl of p.carte.placements) {
    const c = parRef.get(pl.ref);
    if (c) res.push(placerComposant(c, pl.x, pl.y, pl.rotation ?? 0, netDe));
  }
  return res;
}

// Florian (12.12.2026) : le fil d'un pont ne se soude pas dans la pastille d'une patte de composant. La page
// ajoute, quand elle trouve la place, un trou à lui et un petit bout de piste ; le fil se soude seul et ne gêne
// pas la pose des composants soudés ensuite.
export const PASTILLE_PONT = { diametre: 1.9, percage: 0.8 } as const;

/** Pastilles propres aux ponts (« Pont 1 », extrémités 1 et 2). */
export function pastillesPonts(p: Projet): PastillePlacee[] {
  const res: PastillePlacee[] = [];
  (p.carte.ponts ?? []).forEach((pt, i) => {
    if (pt.trou_de) res.push({ ref: `Pont ${i + 1}`, n: 1, net: pt.net, x: pt.de[0], y: pt.de[1], ...PASTILLE_PONT });
    if (pt.trou_a) res.push({ ref: `Pont ${i + 1}`, n: 2, net: pt.net, x: pt.a[0], y: pt.a[1], ...PASTILLE_PONT });
  });
  return res;
}

/** Toutes les pastilles percées de la carte : pattes des composants et trous des ponts. */
export function toutesPastilles(p: Projet): PastillePlacee[] {
  return [...composantsPlaces(p).flatMap((c) => c.pastilles), ...pastillesPonts(p)];
}

/** Nets du secteur 230 V : par leur nom, ou reliés à un fusible. */
export function netsSecteur(p: Projet): Set<string> {
  const res = new Set<string>();
  if (!concerneSecteur(p)) return res;
  const fusibles = new Set(p.composants.filter((c) => /^F\d/.test(c.ref)).map((c) => c.ref));
  for (const n of p.netlist.nets) {
    // AC1, AC2 au secondaire d'un transformateur : c'est de la basse tension alternative
    const secondaire = /^(AC|VAC)/i.test(n.nom) && n.connexions.some((x) => /sec/i.test(p.composants.find((c) => c.ref === x.ref)?.broches?.find((b) => b.numero === x.broche)?.nom ?? ""));
    if ((/^(L|N|PE|PHASE|NEUTRE|TERRE|LIGNE|AC\w*|VAC\w*|230\w*|SECTEUR\w*|MAINS\w*)(_\d+)?$/i.test(n.nom) && !secondaire) || n.connexions.some((x) => fusibles.has(x.ref))) res.add(n.nom);
  }
  // Le secteur passe aussi par les contacts d'un relais (COM, NO, NC) et par les autres bornes d'un bornier secteur.
  const contact = (ref: string, broche: string) => {
    const c = p.composants.find((x) => x.ref === ref);
    if (!c) return false;
    if (/^(J|X|P|XT|TB|CN)\d/.test(ref)) return true;
    const nom = c.broches?.find((b) => b.numero === broche)?.nom ?? broche;
    return /^K\d/.test(ref) && /^(COM|NO|NC|C|11|12|14)$/i.test(nom);
  };
  for (let change = true; change; ) {
    change = false;
    const refs = new Set(p.netlist.nets.filter((n) => res.has(n.nom)).flatMap((n) => n.connexions.filter((x) => contact(x.ref, x.broche)).map((x) => x.ref)));
    for (const n of p.netlist.nets)
      if (!res.has(n.nom) && n.connexions.some((x) => refs.has(x.ref) && contact(x.ref, x.broche))) {
        res.add(n.nom);
        change = true;
      }
  }
  return res;
}

export function estAlim(n: Net | undefined): boolean {
  return !!n && (n.classe === "alimentation" || n.classe === "masse");
}

/** Largeur de piste d'un net selon les règles. */
export function largeurNet(nom: string, p: Projet, r = regles(p), secteur = netsSecteur(p)): number {
  const n = p.netlist.nets.find((x) => x.nom === nom);
  const base = estAlim(n) ? r.piste_alim_mm : r.piste_mm;
  return secteur.has(nom) ? Math.max(base, 1.5) : base;
}

// ---------------------------------------------------------------------------
// Placement automatique

const ESPACE = 2.2; // espace libre entre deux composants, pour laisser passer une piste
const PAS_GRILLE = 1.27;

function chevauche(a: Rect, b: Rect, marge: number): boolean {
  return a.x0 < b.x1 + marge && b.x0 < a.x1 + marge && a.y0 < b.y1 + marge && b.y0 < a.y1 + marge;
}

/**
 * Place voulue pour une pièce (réagencement d'après le boîtier, Florian 13.12.2026) : point de la carte
 * où l'attire son ouverture ; « bord » demande en plus que son corps (côté fiche) regarde ce bord.
 */
export interface Cible {
  ref: string;
  x: number;
  y: number;
  poids: number;
  bord?: "gauche" | "droite" | "haut" | "bas";
}

export interface OptionsPlacement {
  cibles?: Cible[];
  /** Taille de carte imposée (sinon : format choisi dans le projet). */
  taille?: { largeur: number; hauteur: number };
  /** Format auto : surface de départ rapportée à celle des composants ; plus petit = pièces plus serrées. */
  aisance?: number;
  /** Format auto : largeur / hauteur de la surface de départ. */
  proportion?: number;
}

export interface ResultatPlacement {
  largeur: number;
  hauteur: number;
  placements: Projet["carte"]["placements"];
  /** Composants qui n'ont pas trouvé de place (carte trop petite). */
  horsCarte: string[];
}

/**
 * Place les composants un par un : le plus relié d'abord, puis chaque suivant là où ses liaisons
 * vers les composants déjà posés sont les plus courtes. Connecteurs, borniers et fusibles vont au bord.
 */
export function placerAutomatiquement(p: Projet, r = regles(p), o: OptionsPlacement = {}): ResultatPlacement {
  const comps = composantsCarte(p);
  const netDe = indexNets(p);
  const empreintes = new Map(comps.map((c) => [c.ref, choisirEmpreinte(c)]));
  const cibles = new Map((o.cibles ?? []).map((x) => [x.ref, x]));
  const f = formatCarte(p);
  const { largeur_max_mm: Wmax, hauteur_max_mm: Hmax } = p.besoins.contraintes;
  // taille fixe : celle demandée, sinon celle de la carte, sinon le maximum du cahier des charges
  const taille =
    o.taille ??
    (f.auto ? undefined : p.carte.largeur_mm && p.carte.hauteur_mm ? { largeur: p.carte.largeur_mm, hauteur: p.carte.hauteur_mm } : Wmax && Hmax ? { largeur: Wmax, hauteur: Hmax } : undefined);
  const fixe = !!taille;
  const marge = fixe ? r.marge_bord_mm + 1 : 0;

  const surfaces = comps.map((c) => {
    const b = placerComposant(c, 0, 0, 0, netDe, empreintes.get(c.ref)).boite;
    return (b.x1 - b.x0 + ESPACE) * (b.y1 - b.y0 + ESPACE);
  });
  const aire = surfaces.reduce((a, b) => a + b, 0) * (o.aisance ?? 2.4);
  const proportion = o.proportion ?? 4 / 3;
  let W = taille ? taille.largeur : Math.max(20, Math.sqrt(aire * proportion));
  let H = taille ? taille.hauteur : Math.max(16, W / proportion);

  const nets = netsCarte(p);
  const liens = (ref: string) => new Set(comps.filter((c) => c.ref !== ref).filter((c) => nets.some((n) => n.connexions.some((x) => x.ref === ref) && n.connexions.some((x) => x.ref === c.ref))).map((c) => c.ref));
  const voisins = new Map(comps.map((c) => [c.ref, liens(c.ref)]));
  /** Embase pour une fiche : son entrée doit regarder un bord de la carte. */
  const aEntree = (c: Composant) => /jack|embase|usb/i.test(c.designation) && !["U", "XS"].includes(c.ref.replace(/\d+$/, ""));
  const auBord = (c: Composant) => ["J", "X", "BT", "F", "M"].includes(familleSymbole(c));

  const trous = fixe && p.carte.trous_fixation ? coinsTrous(W, H) : [];
  const ESSAIS = 9;
  for (let essai = 0; essai < ESSAIS; essai++) {
    const poses: ComposantPlace[] = [];
    const horsCarte: string[] = [];
    const reste = [...comps];
    while (reste.length) {
      // le prochain : le plus relié aux composants posés, puis le plus de broches
      reste.sort((a, b) => {
        const la = [...voisins.get(a.ref)!].filter((x) => poses.some((q) => q.c.ref === x)).length;
        const lb = [...voisins.get(b.ref)!].filter((x) => poses.some((q) => q.c.ref === x)).length;
        // réagencement : les pièces attirées par une ouverture se posent d'abord, à leur place
        const ca = cibles.get(a.ref)?.poids ?? 0;
        const cb = cibles.get(b.ref)?.poids ?? 0;
        return cb - ca || lb - la || (b.broches?.length ?? 0) - (a.broches?.length ?? 0) || a.ref.localeCompare(b.ref, "fr", { numeric: true });
      });
      const c = reste.shift()!;
      const e = empreintes.get(c.ref)!;
      let meilleur: { cp: ComposantPlace; cout: number } | null = null;
      for (const rot of [0, 90, 180, 270]) {
        const modele = placerComposant(c, 0, 0, rot, netDe, e);
        const bw = modele.boite;
        const sens = orientationPiece(modele);
        for (let gx = marge - bw.x0; gx + bw.x1 <= W - marge + 1e-9; gx += PAS_GRILLE) {
          for (let gy = marge - bw.y0; gy + bw.y1 <= H - marge + 1e-9; gy += PAS_GRILLE) {
            const boite = { x0: bw.x0 + gx, y0: bw.y0 + gy, x1: bw.x1 + gx, y1: bw.y1 + gy };
            if (poses.some((q) => chevauche(q.boite, boite, ESPACE)) || gene(trous, boite)) continue;
            let cout = 0;
            const pads = modele.pastilles.map((pp) => ({ ...pp, x: pp.x + gx, y: pp.y + gy }));
            for (const pp of pads) {
              if (!pp.net) continue;
              const autres = poses.flatMap((q) => q.pastilles).filter((q) => q.net === pp.net);
              if (!autres.length) continue;
              const d = Math.min(...autres.map((q) => Math.abs(q.x - pp.x) + Math.abs(q.y - pp.y)));
              cout += d;
            }
            if (!poses.length) cout = cibles.size ? 0 : Math.abs((boite.x0 + boite.x1) / 2 - W / 2) + Math.abs((boite.y0 + boite.y1) / 2 - H / 2);
            const cible = cibles.get(c.ref);
            if (cible) {
              const cx = (boite.x0 + boite.x1) / 2;
              const cy = (boite.y0 + boite.y1) / 2;
              cout += cible.poids * (Math.abs(cx - cible.x) + Math.abs(cy - cible.y));
              if (cible.bord) {
                // le corps (côté fiche) doit être plus près du bord que les pattes
                const px = pads.reduce((s, q) => s + q.x, 0) / (pads.length || 1);
                const py = pads.reduce((s, q) => s + q.y, 0) / (pads.length || 1);
                const vers = (x: number, y: number) => (cible.bord === "gauche" ? x : cible.bord === "droite" ? W - x : cible.bord === "haut" ? H - y : y);
                if (vers(cx, cy) > vers(px, py) - 0.2) cout += 8;
              }
            } else if (aEntree(c)) {
              const [vx, vy] = sens;
              cout += 4 * (vx > 0 ? W - boite.x1 : vx < 0 ? boite.x0 : vy > 0 ? H - boite.y1 : boite.y0);
            } else if (auBord(c)) cout += 1.5 * Math.min(boite.x0, boite.y0, W - boite.x1, H - boite.y1);
            if (rot % 180) cout += 0.01; // à coût égal, garder l'orientation de la fiche technique
            if (!meilleur || cout < meilleur.cout - 1e-9) meilleur = { cp: placerComposant(c, arrondi(gx, 0.001), arrondi(gy, 0.001), rot, netDe, e), cout };
          }
        }
      }
      if (meilleur) poses.push(meilleur.cp);
      else horsCarte.push(c.ref);
    }
    if (horsCarte.length && !fixe && essai < ESSAIS - 1) {
      W *= 1.12;
      H *= 1.12;
      continue;
    }
    // Format auto : la carte se resserre autour des composants, à la marge choisie.
    if (!fixe && poses.length) {
      const c = cadreAuto(poses.map((q) => q.boite), f.marge, !!p.carte.trous_fixation);
      W = c.W;
      H = c.H;
      for (const q of poses) {
        q.x += c.dx;
        q.y += c.dy;
      }
    }
    return {
      largeur: Math.round(W * 100) / 100,
      hauteur: Math.round(H * 100) / 100,
      placements: poses.map((q) => ({ ref: q.c.ref, x: arrondi(q.x, 0.001), y: arrondi(q.y, 0.001), rotation: q.rotation })),
      horsCarte,
    };
  }
  throw new Error("placement impossible");
}
