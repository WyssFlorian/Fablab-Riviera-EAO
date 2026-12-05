// Petites images de la liste de pièces : code d'identification (bagues de couleur, marquage chiffré,
// numéro imprimé) et silhouette du boîtier (DIP, TO-92, TO-220, DO-41, DO-35, LED).
// SVG écrits à la main, sans bibliothèque. Ce sont des repères : la fiche technique fait foi.
import type { Composant } from "./projet.ts";
import type { FicheInventaire } from "./pieces.ts";
import { boitierStandard } from "./complements.ts";
import { formaterValeur, genreDe, lireValeur } from "./valeurs.ts";

export interface Vignette {
  /** Image SVG (taille fixe en CSS). */
  svg: string;
  /** Description pour les lecteurs d'écran et la légende (« Bagues : rouge, rouge, rouge, or »). */
  texte: string;
  /** Code court affiché sous l'image (« 104 », « rouge-rouge-rouge-or »), si utile. */
  code?: string;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ---------- code des couleurs (CEI 60062) ----------

export const COULEURS = ["noir", "marron", "rouge", "orange", "jaune", "vert", "bleu", "violet", "gris", "blanc"] as const;
const TEINTE: Record<string, string> = {
  noir: "#111", marron: "#7b3f00", rouge: "#d42020", orange: "#f28c00", jaune: "#ffd500", vert: "#1f9a3a",
  bleu: "#1f5fd1", violet: "#8a3fc7", gris: "#8c8c8c", blanc: "#f7f7f7", or: "#c9a227", argent: "#c4c4c4",
};
const MULTIPLICATEUR: Record<number, string> = { [-2]: "argent", [-1]: "or" };

/**
 * Bagues d'une valeur (en ohms, ou en µH pour une inductance) : 2 chiffres significatifs (4 bagues)
 * ou 3 chiffres (5 bagues) si la valeur l'exige ou si `cinq` est demandé. Rien si la valeur sort du code.
 */
export function bagues(valeur: number, tolerance: string, cinq = false): string[] | undefined {
  if (!(valeur > 0) || !Number.isFinite(valeur)) return undefined;
  for (const n of cinq ? [3] : [2, 3]) {
    const exposant = Math.floor(Math.log10(valeur) + 1e-9) - (n - 1);
    const chiffres = Math.round(valeur / 10 ** exposant);
    if (Math.abs(chiffres * 10 ** exposant - valeur) / valeur > 1e-6) continue;
    if (exposant < -2 || exposant > 9) return undefined;
    const ch = String(chiffres).padStart(n, "0").split("").map((d) => COULEURS[Number(d)]!);
    return [...ch, MULTIPLICATEUR[exposant] ?? COULEURS[exposant]!, tolerance];
  }
  return undefined;
}

function dessinAxial(couleurs: string[], corps: string): string {
  const n = couleurs.length;
  const pas = n === 5 ? 4.4 : 5.2;
  const x0 = 20;
  const bandes = couleurs
    .map((c, i) => {
      const derniere = i === n - 1;
      const x = derniere ? 45 : x0 + i * pas;
      return `<rect x="${x}" y="9" width="3" height="14" fill="${TEINTE[c]}"/>`;
    })
    .join("");
  return `<svg viewBox="0 0 72 32" aria-hidden="true"><line x1="2" y1="16" x2="70" y2="16" stroke="#9aa0a6" stroke-width="1.6"/><rect x="15" y="9" width="42" height="14" rx="5" fill="${corps}" stroke="#6b5b3e" stroke-width=".6"/>${bandes}</svg>`;
}

// ---------- condensateurs ----------

/** Code à 3 chiffres d'un condensateur céramique ou film (en pF) : « 104 » = 100 nF, « 22 » = 22 pF. */
export function codeCondensateur(farads: number): string | undefined {
  const pf = farads * 1e12;
  if (!(pf >= 1) || pf > 9.9e9) return undefined;
  if (pf < 100) return Number(pf.toPrecision(2)).toString().replace(".", "R");
  const exposant = Math.floor(Math.log10(pf) + 1e-9) - 1;
  const chiffres = Math.round(pf / 10 ** exposant);
  if (chiffres >= 100) return undefined;
  return `${chiffres}${exposant}`;
}

const texteCourt = (s: string) => s.replace(/\s+/g, "").replace("µ", "µ");

function dessinCeramique(code: string): string {
  return `<svg viewBox="0 0 72 32" aria-hidden="true"><line x1="31" y1="22" x2="29" y2="31" stroke="#9aa0a6" stroke-width="1.6"/><line x1="41" y1="22" x2="43" y2="31" stroke="#9aa0a6" stroke-width="1.6"/><ellipse cx="36" cy="13" rx="14" ry="11" fill="#e2a33a" stroke="#9c6a14" stroke-width=".6"/><text x="36" y="16.5" text-anchor="middle" font-size="9" font-family="sans-serif" font-weight="700" fill="#3b2500">${esc(code)}</text></svg>`;
}

function dessinFilm(code: string): string {
  return `<svg viewBox="0 0 72 32" aria-hidden="true"><line x1="30" y1="22" x2="30" y2="31" stroke="#9aa0a6" stroke-width="1.6"/><line x1="42" y1="22" x2="42" y2="31" stroke="#9aa0a6" stroke-width="1.6"/><rect x="20" y="3" width="32" height="20" rx="3" fill="#d9c45a" stroke="#8a7a20" stroke-width=".6"/><text x="36" y="16.5" text-anchor="middle" font-size="9" font-family="sans-serif" font-weight="700" fill="#2b2400">${esc(code)}</text></svg>`;
}

function dessinElectrolytique(valeur: string): string {
  return `<svg viewBox="0 0 72 32" aria-hidden="true"><line x1="31" y1="26" x2="31" y2="31" stroke="#9aa0a6" stroke-width="1.6"/><line x1="41" y1="26" x2="41" y2="31" stroke="#9aa0a6" stroke-width="1.6"/><rect x="18" y="2" width="36" height="24" rx="3" fill="#1d3b8f" stroke="#0e1f4d" stroke-width=".6"/><rect x="44" y="2" width="7" height="24" fill="#c9d3ea"/><text x="47.5" y="11" text-anchor="middle" font-size="7" font-family="sans-serif" font-weight="700" fill="#1d3b8f">−</text><text x="47.5" y="21" text-anchor="middle" font-size="7" font-family="sans-serif" font-weight="700" fill="#1d3b8f">−</text><text x="31" y="17" text-anchor="middle" font-size="7.5" font-family="sans-serif" font-weight="700" fill="#fff">${esc(valeur)}</text></svg>`;
}

// ---------- boîtiers ----------

/** Numéro imprimé sur la pièce (LM358N, BC337, 1N4007), lu dans la valeur, la référence ou la désignation. */
export function marquage(c: Composant, f?: FicheInventaire): string | undefined {
  const motif = /\b(?:[A-Z]{1,4}\d{2,5}[A-Z0-9]{0,6}|\d{1,2}[A-Z]{1,2}\d{2,4}[A-Z]{0,3})\b/;
  for (const t of [c.valeur, c.reference, f?.reference, c.designation, f?.nom]) {
    if (!t) continue;
    const m = motif.exec(t.replace(/\(.*?\)/g, " "));
    if (m && !/^(DIP|DIL|TO|DO|SOT|SOIC|LED)\d/i.test(m[0]) && !/^\d+[pnuµkMRVAW]$/i.test(m[0])) return m[0];
  }
  return undefined;
}

/** Boîtier reconnu : nom normalisé et nombre de broches (DIP). */
export function boitierDe(c: Composant, f?: FicheInventaire): { nom: string; broches?: number } | undefined {
  const texte = [c.empreinte, c.designation, c.valeur, c.reference, f?.nom, f?.valeur, f?.reference].filter(Boolean).join(" ");
  if (/support|socket/i.test(c.designation)) return undefined;
  const std = boitierStandard(texte);
  if (std) {
    const dip = /^DIP-(\d+)$/.exec(std.nom);
    if (dip) return { nom: "DIP", broches: Number(dip[1]) };
    if (std.nom.startsWith("LED") && !NON_LED.test(texte)) return { nom: std.nom };
    if (["TO-92", "TO-220", "DO-41"].includes(std.nom)) return { nom: std.nom };
  }
  if (/\b1N41(48|49)\b|\bDO-?35\b/i.test(texte)) return { nom: "DO-35" };
  if (/\bLM(675|1875|3875|3886|1876)T\b/i.test(texte)) return { nom: "TO-220", broches: /3875|3886|1876/.test(texte) ? 11 : 5 };
  const connu = Object.entries(BROCHES_DIP).find(([k]) => new RegExp(`\\b(?:[A-Z]{0,3})${k}[A-Z]{0,3}\\b`, "i").test(texte));
  if (connu && /^U\d/.test(c.ref) && !/TO-?220|TO-?92|CMS|SOIC/i.test(texte)) return { nom: "DIP", broches: connu[1] };
  if (/\b78L\d\d\b|\b(BC5[45]\d|BC33[78]|BC32[78]|2N(2222|3904|3906|7000)|BS170)/i.test(texte)) return { nom: "TO-92" };
  if (/\b(L?78\d\d|LM317|LM7\d{3}|TIP\d{2,3}|IRF\w{3,})\b/i.test(texte)) return { nom: "TO-220" };
  if (/\bLED\b/i.test(texte) && /^D\d/.test(c.ref) && !NON_LED.test(texte)) return { nom: "LED 5 mm" };
  const n = c.broches?.length ?? 0;
  if (/^U\d/.test(c.ref) && /circuit|ampli|pilote|minuterie|timer|compteur|porte|NE555|LM\d|CD40|74/i.test(texte) && n >= 4 && n <= 40 && n % 2 === 0 && !/module|carte|arduino|esp|écran|afficheur/i.test(texte))
    return { nom: "DIP", broches: n };
  return undefined;
}

/** Broches des circuits courants en boîtier DIP (quand la pièce ne donne ni boîtier ni broches). */
const BROCHES_DIP: Record<string, number> = {
  "555": 8, "556": 14, "741": 8, "358": 8, "318": 8, "393": 8, "386": 8, "311": 8, "072": 8, "082": 8, "TL071": 8, "TL074": 14,
  "324": 14, "339": 14, "3914": 18, "3915": 18, "3916": 18, "3161": 16, "3637": 18, "4017": 16, "4013": 14, "4011": 14,
  "4049": 16, "4066": 14, "4093": 14, "74HC595": 16, "ULN2003": 16, "ULN2803": 18, "L293": 16, "PC817": 4, "MOC30": 6,
};

const NON_LED = /barre|bargraph|bande|ruban|strip|matrice|afficheur|pilote|driver|segments|filament|COB|ampoule|projecteur|kit|WS28|SK68|APA10|G4|E27|GU10|module|anneau|panneau|spot/i;

const teinteLed = (t: string) =>
  /rouge|red/i.test(t) ? "#e03a3a" : /vert|green/i.test(t) ? "#38b24a" : /jaune|yellow/i.test(t) ? "#f2c81e" : /bleu|blue/i.test(t) ? "#3a74e0" : /orange/i.test(t) ? "#f28c00" : "#e8eef5";

function pattesTO220(n: number): string {
  let l = "";
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? 36 : 25 + (i * 22) / (n - 1);
    l += `<line x1="${x.toFixed(1)}" y1="22" x2="${x.toFixed(1)}" y2="31.5" stroke="#b8bcc2" stroke-width="${n > 5 ? 1 : 1.6}"/>`;
  }
  return l;
}

function dessinBoitier(b: { nom: string; broches?: number }, texte: string, couleurLed: string): string {
  const t = esc(texte);
  const police = (lg: number, max: number) => Math.min(max, Math.max(5, (lg * 1.7) / Math.max(texte.length, 1)));
  if (b.nom === "DIP") {
    const parCote = (b.broches ?? 8) / 2;
    const larg = Math.min(64, 8 + parCote * 3.6);
    const x0 = 36 - larg / 2;
    const pas = (larg - 6) / Math.max(parCote - 1, 1);
    let pattes = "";
    for (let i = 0; i < parCote; i++) {
      const x = x0 + 3 + i * pas - 1;
      pattes += `<rect x="${x.toFixed(1)}" y="2" width="2" height="5" fill="#b8bcc2"/><rect x="${x.toFixed(1)}" y="25" width="2" height="5" fill="#b8bcc2"/>`;
    }
    return `<svg viewBox="0 0 72 32" aria-hidden="true">${pattes}<rect x="${x0}" y="6" width="${larg}" height="20" rx="1.5" fill="#1b1b1b" stroke="#555" stroke-width=".6"/><path d="M${x0} 12.5 a3.5 3.5 0 0 1 0 7" fill="#444"/><circle cx="${x0 + 3}" cy="22.5" r="1.1" fill="#666"/><text x="${36 + 1.5}" y="18.5" text-anchor="middle" font-size="${police(larg - 6, 7.5).toFixed(1)}" font-family="sans-serif" fill="#e6e6e6">${t}</text></svg>`;
  }
  if (b.nom === "TO-92")
    return `<svg viewBox="0 0 72 32" aria-hidden="true"><line x1="30" y1="20" x2="30" y2="31" stroke="#b8bcc2" stroke-width="1.4"/><line x1="36" y1="20" x2="36" y2="31" stroke="#b8bcc2" stroke-width="1.4"/><line x1="42" y1="20" x2="42" y2="31" stroke="#b8bcc2" stroke-width="1.4"/><path d="M24 21 V9 a12 8 0 0 1 24 0 V21 Z" fill="#1b1b1b" stroke="#555" stroke-width=".6"/><text x="36" y="16" text-anchor="middle" font-size="${police(22, 6.5).toFixed(1)}" font-family="sans-serif" fill="#e6e6e6">${t}</text></svg>`;
  if (b.nom === "TO-220")
    return `<svg viewBox="0 0 72 32" aria-hidden="true"><rect x="22" y="0.5" width="28" height="9" fill="#c4c8ce" stroke="#888" stroke-width=".5"/><circle cx="36" cy="4.6" r="2.3" fill="var(--bg, #fff)" stroke="#888" stroke-width=".5"/>${pattesTO220(b.broches ?? 3)}<rect x="22" y="9" width="28" height="14" fill="#1b1b1b" stroke="#555" stroke-width=".6"/><text x="36" y="18.5" text-anchor="middle" font-size="${police(26, 6.5).toFixed(1)}" font-family="sans-serif" fill="#e6e6e6">${t}</text></svg>`;
  if (b.nom === "DO-41" || b.nom === "DO-35") {
    const verre = b.nom === "DO-35";
    return `<svg viewBox="0 0 72 32" aria-hidden="true"><line x1="2" y1="12" x2="70" y2="12" stroke="#9aa0a6" stroke-width="1.4"/><rect x="${verre ? 24 : 20}" y="${verre ? 7 : 5}" width="${verre ? 24 : 32}" height="${verre ? 10 : 14}" rx="${verre ? 4 : 2}" fill="${verre ? "#e88a3a" : "#1b1b1b"}" fill-opacity="${verre ? 0.85 : 1}" stroke="#555" stroke-width=".5"/><rect x="${verre ? 42 : 45}" y="${verre ? 7 : 5}" width="${verre ? 3 : 4}" height="${verre ? 10 : 14}" fill="${verre ? "#111" : "#c4c4c4"}"/><text x="36" y="29" text-anchor="middle" font-size="6.5" font-family="sans-serif" fill="currentColor">${t}</text></svg>`;
  }
  if (b.nom.startsWith("LED")) {
    const f = teinteLed(couleurLed);
    return `<svg viewBox="0 0 72 32" aria-hidden="true"><line x1="32" y1="18" x2="32" y2="31.5" stroke="#b8bcc2" stroke-width="1.4"/><line x1="40" y1="18" x2="40" y2="28" stroke="#b8bcc2" stroke-width="1.4"/><path d="M28 19 V8 a8 7 0 0 1 16 0 V19 Z" fill="${f}" fill-opacity=".85" stroke="#666" stroke-width=".5"/><rect x="26.5" y="17.5" width="19" height="2.5" fill="${f}" stroke="#666" stroke-width=".5"/><line x1="45.5" y1="17.5" x2="45.5" y2="20" stroke="#222" stroke-width="1"/></svg>`;
  }
  return "";
}

const DETAILS_BOITIER: Record<string, string> = {
  DIP: "encoche et point = broche 1",
  "TO-92": "face plate vers soi, broches de gauche à droite selon la fiche technique",
  "TO-220": "face imprimée vers soi, semelle métallique derrière",
  "DO-41": "la bague claire marque la cathode",
  "DO-35": "la bague noire marque la cathode",
  LED: "patte longue = anode (+), méplat côté cathode (−)",
};

// ---------- vignette d'une pièce ----------

/** Image du code ou du boîtier d'une pièce de la liste, ou rien si on ne sait pas la dessiner. */
export function vignette(c: Composant, f?: FicheInventaire): Vignette | undefined {
  const texte = [c.designation, c.valeur, f?.nom, f?.valeur].filter(Boolean).join(" ");
  if (/CMS|SMD|\b0[468]0[35]\b|\b1206\b/i.test(texte)) return undefined; // pas de code couleur en CMS
  const genre = genreDe(c);
  if (genre === "resistance" && !/puissance|ciment|bobin[ée]e|réseau/i.test(texte)) {
    const v = lireValeur(c.valeur, "resistance") ?? lireValeur(f?.valeur, "resistance");
    if (v === undefined) return undefined;
    const metal = /m[ée]tal|1\s?%/i.test(texte);
    const b = bagues(v, metal ? "marron" : "or", metal);
    if (!b) return undefined;
    const code = b.join("-");
    return {
      svg: dessinAxial(b, metal ? "#8fb8e0" : "#e6cf9e"),
      texte: `Bagues : ${b.join(", ")} (${formaterValeur(v, "resistance")}, ${metal ? "± 1 %" : "± 5 %"}). Lire en partant de la bague la plus proche d'une extrémité.`,
      code,
    };
  }
  if (genre === "condensateur") {
    const v = lireValeur(c.valeur, "condensateur") ?? lireValeur(f?.valeur, "condensateur");
    if (v === undefined || /haute tension|micro-?ondes|\b[1-9]\d{3}\s?V\b/i.test(texte)) return undefined;
    const electro = /[ée]lectrolytique|chimique|electrolytic|tantale/i.test(texte) || (v >= 1e-6 && !/c[ée]ramique|film|MKT|MKP|polyester|MLCC/i.test(texte));
    if (electro) {
      const val = texteCourt(formaterValeur(v, "condensateur"));
      return { svg: dessinElectrolytique(val), texte: `Valeur imprimée : ${formaterValeur(v, "condensateur")}. Bande « − » = patte négative (la plus courte).`, code: val };
    }
    const code = codeCondensateur(v);
    if (!code) return undefined;
    const film = /film|MKT|MKP|polyester/i.test(texte);
    return {
      svg: film ? dessinFilm(code) : dessinCeramique(code),
      texte: `Marquage : ${code} (${formaterValeur(v, "condensateur")}${code.length === 3 ? ` : ${code.slice(0, 2)} suivi de ${code[2]} zéro${code[2] === "1" ? "" : "s"}, en pF` : ""}).`,
      code,
    };
  }
  if (genre === "inductance" && /axial|couleur/i.test(texte)) {
    const v = lireValeur(c.valeur, "inductance") ?? lireValeur(f?.valeur, "inductance");
    const b = v !== undefined ? bagues(v * 1e6, "argent") : undefined;
    if (!b || !v) return undefined;
    return { svg: dessinAxial(b, "#7fae7f"), texte: `Bagues : ${b.join(", ")} (${formaterValeur(v, "inductance")}, valeur en µH).`, code: b.join("-") };
  }
  const b = boitierDe(c, f);
  if (!b) return undefined;
  const num = marquage(c, f) ?? "";
  const svg = dessinBoitier(b, num, texte);
  if (!svg) return undefined;
  const nom = b.nom === "DIP" ? `DIP-${b.broches}` : b.broches ? `${b.nom} (${b.broches} broches)` : b.nom;
  const detail = DETAILS_BOITIER[b.nom.startsWith("LED") ? "LED" : b.nom];
  return { svg, texte: `Boîtier ${nom}${num ? `, marquage ${num}` : ""}${detail ? ` : ${detail}` : ""}.`, code: num ? undefined : nom };
}

// ---------- fiches d'inventaire ----------

const REF_FAMILLE: [RegExp, string][] = [
  [/^R[ée]sistances/i, "R1"],
  [/^Condensateurs/i, "C1"],
  [/^Inductances/i, "L1"],
  [/^Circuits int[ée]gr[ée]s|^R[ée]gulateurs/i, "U1"],
  [/^Semi-conducteurs/i, "Q1"],
  [/^Affichage/i, "D1"],
];

/** Vignette d'une fiche d'inventaire (même dessin que dans la liste de pièces). Pas de pièce isolée dans un lot de valeurs. */
export function vignetteFiche(f: FicheInventaire): Vignette | undefined {
  const ref = REF_FAMILLE.find(([re]) => re.test(f.famille))?.[1];
  if (!ref) return undefined;
  return vignette({ ref, designation: f.nom, valeur: f.valeur, reference: f.reference, quantite: 1, source: "inventaire", inventaire_id: f.id }, f);
}
