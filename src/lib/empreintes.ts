// Empreintes traversantes pour une carte simple face gravée à la CNC du Fablab.
// Toutes les pastilles sont rondes (plus simples à isoler à la fraise) ; la broche 1 est repérée par la sérigraphie.
// Les cotes viennent des boîtiers standard ; celles marquées « approx » sont à confirmer avec la pièce en main.
import type { Composant, Dimensions, Montage } from "./projet.ts";
import { familleSymbole } from "./schema.ts";
import { correspondanceKicad, empreinteBrute, nomCourtKicad, type EmpreinteKicad } from "./kicad.ts";
import { nomPourN } from "./kicad-regles.ts";

export interface Pastille {
  /** Numéro de la pastille dans l'empreinte, de 1 à n. */
  n: number;
  x: number;
  y: number;
  diametre: number;
  percage: number;
}

export interface Empreinte {
  nom: string;
  pastilles: Pastille[];
  /** Encombrement du corps, relatif à la pastille 1 (mm). */
  corps: { x0: number; y0: number; x1: number; y1: number };
  /** Vrai si les cotes sont supposées : à vérifier sur la pièce. */
  approx: boolean;
}

const PAS = 2.54;

function pad(n: number, x: number, y: number, percage = 0.8): Pastille {
  // Pastilles plus petites au pas de 2,54 mm pour laisser l'écart d'isolation.
  return { n, x, y, percage, diametre: percage >= 1.2 ? 2.8 : percage >= 1 ? 2.2 : 1.9 };
}

function encadrer(pastilles: Pastille[], marge = 1.2): Empreinte["corps"] {
  const xs = pastilles.map((p) => p.x);
  const ys = pastilles.map((p) => p.y);
  return { x0: Math.min(...xs) - marge, y0: Math.min(...ys) - marge, x1: Math.max(...xs) + marge, y1: Math.max(...ys) + marge };
}

/** Rangées de broches : 2 colonnes (x distincts) = rangées verticales, 2 lignes = rangées horizontales. */
function sensDesRangees(pastilles: Pastille[]): "x" | "y" | undefined {
  if (pastilles.length < 4) return undefined;
  const r = (v: number) => Math.round(v * 100);
  const xs = new Set(pastilles.map((p) => r(p.x)));
  const ys = new Set(pastilles.map((p) => r(p.y)));
  if (xs.size === 2 && ys.size > 2) return "y";
  if (ys.size === 2 && xs.size > 2) return "x";
  return undefined;
}

/**
 * Corps de longueur × largeur centré sur les pastilles. La longueur suit les rangées de broches (carte ESP, DIP…),
 * sinon le plus grand côté des pastilles.
 */
function corpsCentre(pastilles: Pastille[], longueur: number, largeur: number): Empreinte["corps"] {
  const c = encadrer(pastilles, 1.2);
  const cx = (c.x0 + c.x1) / 2;
  const cy = (c.y0 + c.y1) / 2;
  const sens = sensDesRangees(pastilles) ?? (c.x1 - c.x0 >= c.y1 - c.y0 ? "x" : "y");
  const [lx, ly] = sens === "x" ? [longueur, largeur] : [largeur, longueur];
  return { x0: cx - lx / 2, y0: cy - ly / 2, x1: cx + lx / 2, y1: cy + ly / 2 };
}

export function axiale(entraxe: number, percage = 0.8, nom = `Axial ${entraxe} mm`, corps = 2.4): Empreinte {
  const p = [pad(1, 0, 0, percage), pad(2, entraxe, 0, percage)];
  return { nom, pastilles: p, corps: { x0: 1.6, y0: -corps / 2 - 0.4, x1: entraxe - 1.6, y1: corps / 2 + 0.4 }, approx: false };
}

export function radiale(entraxe: number, diametreCorps: number, percage = 0.8, nom = `Radial ${entraxe} mm`): Empreinte {
  const p = [pad(1, 0, 0, percage), pad(2, entraxe, 0, percage)];
  const r = diametreCorps / 2;
  return { nom, pastilles: p, corps: { x0: entraxe / 2 - r, y0: -r, x1: entraxe / 2 + r, y1: r }, approx: false };
}

export function enLigne(n: number, pas = PAS, percage = 0.8, nom = `Ligne ${n} × ${pas} mm`, profondeur = 2.5): Empreinte {
  // au pas de 2,54 mm, une pastille de 2,2 mm ne laisse que 0,34 mm : on la réduit pour garder 0,5 mm d'isolation
  const p = Array.from({ length: n }, (_, i) => pad(i + 1, i * pas, 0, percage)).map((q) => ({ ...q, diametre: Math.min(q.diametre, Math.max(percage + 0.8, pas - 0.5)) }));
  const c = encadrer(p);
  return { nom, pastilles: p, corps: { ...c, y0: -profondeur, y1: profondeur }, approx: false };
}

export function dip(n: number, ecart = 7.62): Empreinte {
  const m = n / 2;
  const p: Pastille[] = [];
  for (let i = 0; i < m; i++) p.push(pad(i + 1, 0, i * PAS));
  for (let i = 0; i < m; i++) p.push(pad(m + i + 1, ecart, (m - 1 - i) * PAS));
  return { nom: `DIP-${n}`, pastilles: p, corps: { x0: 1.2, y0: -1.3, x1: ecart - 1.2, y1: (m - 1) * PAS + 1.3 }, approx: false };
}

/** Deux rangées de broches (module type Arduino Nano). */
export function module(n: number, ecart: number): Empreinte {
  const e = dip(n, ecart);
  return { ...e, nom: `Module ${n} broches, rangées à ${ecart} mm`, corps: { x0: -1.5, y0: -2.5, x1: ecart + 1.5, y1: (n / 2 - 1) * PAS + 2.5 }, approx: true };
}

/**
 * Mini module convertisseur (abaisseur, élévateur, chargeur) : 4 pastilles aux coins, entrée d'un côté
 * (1 = IN+, 2 = IN−), sortie de l'autre (3 = OUT+, 4 = OUT−). Cotes d'un module courant de 22 × 17 mm,
 * toujours à vérifier avec la pièce (les modules varient d'un vendeur à l'autre).
 */
export function moduleConvertisseur(): Empreinte {
  const L = 19.05;
  const H = 12.7;
  const p = [pad(1, 0, H, 1.0), pad(2, 0, 0, 1.0), pad(3, L, H, 1.0), pad(4, L, 0, 1.0)];
  return { nom: "Module convertisseur 4 pastilles (22 × 17 mm)", pastilles: p, corps: { x0: (L - 22) / 2, y0: (H - 17) / 2, x1: (L + 22) / 2, y1: (H + 17) / 2 }, approx: true };
}

/** Convertisseur ou chargeur tout fait (petite carte), pas un circuit intégré. */
const CONVERTISSEUR = /convertisseur|abaisseur|[ée]l[ée]vateur|step.?(up|down)|\bbuck\b|\bboost\b|\bMP1584|\bMT3608|\bLM2596|\bXL\d{4}|\bTP4056|chargeur/i;

function poussoir(): Empreinte {
  const p = [pad(1, 0, 0, 1), pad(2, 6.5, 0, 1), pad(3, 0, 4.5, 1), pad(4, 6.5, 4.5, 1)];
  return { nom: "Bouton poussoir 6 × 6 mm", pastilles: p, corps: { x0: 0.25, y0: -0.75, x1: 6.25, y1: 5.25 }, approx: false };
}

/**
 * Embase jack DC 5,5 × 2,1 mm pour circuit imprimé : cotes de « BarrelJack_Horizontal » (KiCad), à comparer avec la pièce.
 * L'entrée de la fiche est à gauche (x négatif), dans l'axe des pattes 1 et 2 ; la patte 3 est sur le côté.
 */
function jackDC(): Empreinte {
  const p = [pad(1, 0, 0, 1.3), pad(2, -6, 0, 1.3), pad(3, -3, 4.7, 1.3)];
  return { nom: "Embase jack DC 5,5 × 2,1 mm", pastilles: p, corps: { x0: -13.7, y0: -4.5, x1: 0.8, y1: 4.5 }, approx: true };
}

function to220(): Empreinte {
  const e = enLigne(3, PAS, 1.0, "TO-220 vertical", 2.4);
  return { ...e, corps: { x0: -2.5, y0: -3.2, x1: 7.6, y1: 1.6 } };
}

/**
 * Choisit l'empreinte d'un composant d'après son champ « empreinte », sinon d'après sa famille et ses broches,
 * puis l'ajuste aux dimensions lues sur la fiche technique ou la page de commande quand on les a.
 */
/** Bornier au pas de 5 mm : désignation qui le dit, ou bornier du secteur 230 V. */
const BORNIER_5MM = /pas (de )?5([,.]0)? ?mm|\b5([,.]0)? ?mm|secteur|230 ?V/i;

export function choisirEmpreinte(c: Composant): Empreinte {
  const m = c.montage ? empreinteDepuisMontage(c.montage, c.designation, c.dimensions) : undefined;
  if (m) return m;
  const base = empreinteStandard(c);
  const e = c.dimensions ? ajusterAuxDimensions(base, c.dimensions) : base;
  // Empreinte KiCad (Florian, 17.12.2026) : prise quand elle est sûre, ou pour une carte module (Wemos…) quand
  // celle de la page n'est qu'une supposition (elle reste alors « à vérifier »). Jamais un CMS ni un nombre de
  // pastilles différent.
  const k = empreinteKicadComposant(c);
  if (k.empreinte && (k.confiance === "sure" || (e.approx && k.empreinte.startsWith("Module:")))) {
    const kc = empreinteDepuisKicad(k.empreinte, c.broches?.length, c.dimensions);
    if (kc) return { ...kc, approx: k.confiance !== "sure" };
  }
  return e;
}

/**
 * Empreinte KiCad d'une pièce du projet : celle de sa fiche (nombre de broches appliqué à une barrette ou un
 * support), sinon celle que la correspondance trouve d'après sa désignation, sa valeur, sa référence et son boîtier.
 */
export function empreinteKicadComposant(c: Composant): EmpreinteKicad {
  const n = c.broches?.length || undefined;
  const texte = [c.designation, c.valeur, c.reference, c.empreinte].filter(Boolean).join(" ");
  if (c.kicad?.empreinte?.includes("{n")) {
    const nom = n ? nomPourN(c.kicad.empreinte, n) : undefined;
    return nom ? { ...c.kicad, empreinte: nom } : c.kicad;
  }
  if (c.kicad) return c.kicad;
  // boîtier indiqué directement par son nom KiCad (« Package_DIP:DIP-8_W7.62mm ») : à vérifier
  if (c.empreinte && empreinteBrute(c.empreinte)) return { empreinte: c.empreinte, confiance: "a_verifier", raison: "empreinte KiCad indiquée dans le projet" };
  return correspondanceKicad(texte, undefined, n);
}

/**
 * Empreinte de la page tirée d'une empreinte KiCad extraite : pastilles aux positions de KiCad (origine = broche 1),
 * perçages de KiCad, diamètres réduits comme ailleurs pour la gravure. Le corps vient des dimensions de la pièce,
 * sinon du contour KiCad (calque F.Fab). Rien si l'empreinte manque, est en CMS ou n'a pas `n` pastilles.
 */
export function empreinteDepuisKicad(nom: string, n?: number, d?: Dimensions): Empreinte | undefined {
  const b = empreinteBrute(nom);
  if (!b || b.cms || !b.pastilles.length) return undefined;
  if (n && b.pastilles.length !== n) return undefined;
  const p1 = b.pastilles.find((p) => p.n === "1") ?? b.pastilles[0]!;
  const numeros = b.pastilles.every((p) => /^\d+$/.test(p.n)) && new Set(b.pastilles.map((p) => p.n)).size === b.pastilles.length;
  const brutes = b.pastilles.map((p, i) => pad(numeros ? Number(p.n) : i + 1, r3(p.x - p1.x), r3(p.y - p1.y), p.percage || 0.8));
  const pastilles = brutes.map((q) => {
    const proche = Math.min(...brutes.filter((r) => r !== q).map((r) => Math.hypot(r.x - q.x, r.y - q.y)), Infinity);
    return { ...q, diametre: Math.min(q.diametre, Math.max(q.percage + 0.4, proche - 0.5)) };
  });
  let corps = encadrer(pastilles, 1.2);
  if (d?.longueur_mm && d.largeur_mm) corps = corpsCentre(pastilles, d.longueur_mm, d.largeur_mm);
  else if (b.contour) {
    const [x0, y0, x1, y1] = b.contour;
    corps = { x0: r3(x0 - p1.x), y0: r3(y0 - p1.y), x1: r3(x1 - p1.x), y1: r3(y1 - p1.y) };
  }
  return { nom: `KiCad ${nomCourtKicad(nom)}`, pastilles, corps, approx: false };
}

const r3 = (v: number) => Math.round(v * 1000) / 1000 + 0;

/**
 * Empreinte tirée des points de montage relevés dans l'inventaire : une pastille par broche, aux positions de la
 * fiche technique. Le corps vient des dimensions (centré sur les broches), sinon il encadre les pastilles.
 */
export function empreinteDepuisMontage(m: Montage, nom = "Pièce de l'inventaire", d?: Dimensions): Empreinte | undefined {
  if (!m.broches?.length) return undefined;
  const brutes = m.broches.map((b, i) => pad(/^\d+$/.test(b.nom) ? Number(b.nom) : i + 1, b.x, b.y, b.percage ?? 0.8));
  // Pastilles rapprochées (pas de 2,54 mm ou moins) : on réduit le diamètre pour garder 0,5 mm d'isolation.
  const pastilles = brutes.map((q) => {
    const proche = Math.min(...brutes.filter((r) => r !== q).map((r) => Math.hypot(r.x - q.x, r.y - q.y)), Infinity);
    return { ...q, diametre: Math.min(q.diametre, Math.max(q.percage + 0.4, proche - 0.5)) };
  });
  const corps = d?.longueur_mm && d.largeur_mm ? corpsCentre(pastilles, d.longueur_mm, d.largeur_mm) : encadrer(pastilles, 1.2);
  return { nom: `${nom.slice(0, 60)} (points de montage de l'inventaire)`, pastilles, corps, approx: false };
}

/** Empreinte recalculée avec les cotes de la pièce : pas, écart entre rangées, perçage, corps. */
export function ajusterAuxDimensions(base: Empreinte, d: Dimensions): Empreinte {
  const n = base.pastilles.length;
  const percage = d.diametre_percage_mm ?? base.pastilles[0]?.percage ?? 0.8;
  let pastilles = base.pastilles.map((q) => pad(q.n, q.x, q.y, percage));
  const pas = d.pas_mm;
  if (d.entraxe_rangees_mm && n >= 4 && n % 2 === 0) {
    const m = n / 2;
    const pp = pas ?? PAS;
    pastilles = [];
    for (let i = 0; i < m; i++) pastilles.push(pad(i + 1, 0, i * pp, percage));
    for (let i = 0; i < m; i++) pastilles.push(pad(m + i + 1, d.entraxe_rangees_mm, (m - 1 - i) * pp, percage));
  } else if (pas && n >= 2 && sensDesRangees(base.pastilles) === "y") {
    // pas connu sans écart entre rangées, mais l'empreinte de base a deux rangées (carte ESP, DIP) : on les garde
    const xs = base.pastilles.map((q) => q.x);
    const ecart = Math.max(...xs) - Math.min(...xs);
    const m = n / 2;
    pastilles = [];
    for (let i = 0; i < m; i++) pastilles.push(pad(i + 1, 0, i * pas, percage));
    for (let i = 0; i < m; i++) pastilles.push(pad(m + i + 1, ecart, (m - 1 - i) * pas, percage));
  } else if (pas && n >= 2) {
    // pas connu sans écart entre rangées : une seule rangée de broches
    pastilles = pastilles.map((q, i) => pad(q.n, i * pas, 0, percage));
  }
  // pastilles serrées au pas donné : diamètre réduit pour garder l'écart minimal entre deux pastilles
  const pasReel = pas ?? (d.entraxe_rangees_mm ? PAS : 0);
  if (pasReel) pastilles = pastilles.map((q) => ({ ...q, diametre: Math.min(q.diametre, Math.max(q.percage + 0.8, pasReel - 0.5)) }));
  let corps = encadrer(pastilles, 1.2);
  if (d.longueur_mm && d.largeur_mm) {
    corps = corpsCentre(pastilles, d.longueur_mm, d.largeur_mm);
  } else if (!pas && !d.entraxe_rangees_mm) {
    corps = base.corps;
  }
  // deux rangées gardées de l'empreinte supposée : leur écart n'est pas sûr
  const deuxRangeesSupposees = !d.entraxe_rangees_mm && base.approx && sensDesRangees(base.pastilles) === "y";
  const brochesSures = !deuxRangeesSupposees && (!!pas || !!d.entraxe_rangees_mm || !base.approx || n <= 2);
  return {
    nom: `${base.nom} (cotes de la fiche)`,
    pastilles,
    corps,
    approx: !(d.longueur_mm && d.largeur_mm && brochesSures),
  };
}

function empreinteStandard(c: Composant): Empreinte {
  const n = Math.max(1, c.broches?.length ?? 2);
  const t = `${c.designation} ${c.valeur ?? ""} ${c.empreinte ?? ""}`;
  const e = (c.empreinte ?? "").toUpperCase();
  const dipN = e.match(/DIP-?(\d+)/);
  if (dipN && Number(dipN[1]) % 2 === 0) return dip(Number(dipN[1]), Number(dipN[1]) > 28 ? 15.24 : 7.62);
  if (/TO-?220/.test(e) || /\b(78\d\d|LM317|IRF\w+|TIP\d+|L78)/i.test(t)) return to220();
  if (/TO-?92/.test(e)) return enLigne(3, PAS, 0.8, "TO-92", 2.2);

  const fam = familleSymbole(c);
  const approx = (x: Empreinte): Empreinte => ({ ...x, approx: true });
  switch (fam) {
    case "R":
      return axiale(10.16, 0.8, "Résistance axiale 10,16 mm");
    case "RV":
      return approx(enLigne(n, 5, 1.0, "Potentiomètre", 5));
    case "C":
      return /[ée]lectrolyt|chimique|polaris/i.test(t) ? radiale(2.54, 6.3, 0.8, "Condensateur chimique Ø6,3 mm") : radiale(5.08, 5, 0.8, "Condensateur céramique 5,08 mm");
    case "L":
      return approx(axiale(10.16, 0.8, "Inductance axiale"));
    case "D":
      // barre de LED (bargraph) ou afficheur : deux rangées de broches
      if (n > 2 && n % 2 === 0) return approx(dip(n, 7.62));
      return /\bled\b/i.test(t) ? radiale(2.54, 5.8, 0.8, "LED 5 mm") : axiale(10.16, 1.0, "Diode axiale (DO-41)", 2.8);
    case "F":
      return /5\s?[x×]\s?20|porte/i.test(t) ? approx(axiale(22.6, 1.3, "Porte-fusible 5 × 20 mm", 9)) : approx(axiale(10.16, 1.0, "Fusible"));
    case "SW":
      return n === 4 ? poussoir() : approx(enLigne(n, 5.08, 1.0, "Interrupteur", 3));
    case "J":
    case "X":
      if (/jack\s*dc|dc\s*jack|jack.*(5,5|5\.5)|coaxial/i.test(t) && n === 3) return jackDC();
      if (/bornier|wago|vis/i.test(t))
        // bornier 230 V (Florian, 6.12.2026) : pas de 5 mm entre les bornes
        return BORNIER_5MM.test(t) ? enLigne(n, 5, 1.3, `Bornier ${n} points 5 mm`, 4) : enLigne(n, 5.08, 1.3, `Bornier ${n} points 5,08 mm`, 4);
      return enLigne(n, PAS, 1.0, `Connecteur ${n} broches 2,54 mm`);
    case "BT":
    case "M":
      return enLigne(n, 5.08, 1.3, `Bornier ${n} points 5,08 mm`, 4);
    case "Q":
      return n === 3 ? enLigne(3, PAS, 0.8, "TO-92", 2.2) : approx(enLigne(n, PAS));
    case "Y":
      return approx(radiale(4.88, 4.7, 0.8, "Quartz HC-49"));
    case "BZ":
      return approx(radiale(7.6, 12, 0.8, "Buzzer Ø12 mm"));
    case "K":
      return approx(n >= 4 && n % 2 === 0 ? dip(n, 12.7) : enLigne(n, 5.08, 1.0, "Relais", 8));
    case "U":
      if (/arduino nano/i.test(t) && n === 30) return module(30, 15.24);
      if (CONVERTISSEUR.test(t)) return n === 4 ? moduleConvertisseur() : approx(enLigne(n, PAS, 1.0, `Module convertisseur ${n} broches`, 8));
      if (/module|esp|arduino|capteur|hc-|dht|nodemcu|wemos|d1 mini/i.test(t)) {
        // carte à microcontrôleur (NodeMCU, ESP32…) : deux rangées de broches, jamais une seule rangée de 10 cm.
        // Écarts courants, à confirmer avec la pièce : ESP32 DevKit 25,4 mm, NodeMCU 22,86 mm (v3 « LoLin » : 27,94 mm).
        if (n >= 10 && n % 2 === 0) return approx(module(n, /esp32/i.test(t) ? 25.4 : /esp|nodemcu|wemos/i.test(t) ? 22.86 : 15.24));
        return approx(enLigne(n, PAS, 1.0, `Module ${n} broches 2,54 mm`, 6));
      }
      if (n >= 4 && n % 2 === 0) return dip(n, n > 28 ? 15.24 : 7.62);
      return n === 3 ? approx(to220()) : approx(enLigne(n, PAS));
    default:
      return approx(enLigne(n, PAS));
  }
}

/** Associe chaque broche du composant à une pastille de son empreinte. */
export function brochesVersPastilles(c: Composant, e: Empreinte): Map<string, Pastille> {
  const res = new Map<string, Pastille>();
  const broches = c.broches ?? [];
  const parN = new Map(e.pastilles.map((p) => [p.n, p]));
  const numeriques = broches.every((b) => /^\d+$/.test(b.numero) && parN.has(Number(b.numero)));
  if (numeriques) {
    for (const b of broches) res.set(b.numero, parN.get(Number(b.numero))!);
    return res;
  }
  // Diode et LED : pastille 1 = cathode, comme dans KiCad.
  if (familleSymbole(c) === "D" && broches.length === 2) {
    const k = broches.find((b) => /^(k|c|-)$/i.test(b.numero) || /cathode|^k$/i.test(b.nom));
    if (k) {
      const a = broches.find((b) => b !== k)!;
      res.set(k.numero, parN.get(1)!);
      res.set(a.numero, parN.get(2)!);
      return res;
    }
  }
  broches.forEach((b, i) => {
    const p = parN.get(i + 1);
    if (p) res.set(b.numero, p);
  });
  return res;
}
