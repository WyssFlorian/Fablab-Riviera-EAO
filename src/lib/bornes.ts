// Bornes affichées sur le schéma : on complète automatiquement les broches manquantes.
// - Brochages connus (NE555, LM358, 78xx, transistors courants…) : toutes les broches du boîtier, avec leur nom.
// - Dipôles (résistance, fusible, condensateur non polarisé, inductance, quartz, interrupteur) : deux bornes sans numéro.
// - Pièces polarisées : + et − (condensateur chimique, pile), A et K (diode, LED).
// - Toute broche citée dans la netlist mais absente de la pièce est ajoutée.
// Les brochages des transistors varient selon le fabricant : à confirmer avec la fiche technique.
import type { Broche, Composant, Projet } from "./projet.ts";
import { familleSymbole } from "./schema.ts";

export interface Borne extends Broche {
  /** Faux pour les bornes d'un dipôle non polarisé : on dessine la borne sans numéro ni nom. */
  afficherNumero: boolean;
  /** Vrai si la borne a été complétée par la page (pas donnée par Claude ni par la personne). */
  ajoutee: boolean;
}

type Def = [numero: string, nom: string, type: Broche["type"]];

interface Brochage {
  motif: RegExp;
  broches: Def[];
  aConfirmer?: boolean;
  /** Familles de référence admises (par défaut : toutes sauf les composants simples). */
  familles?: string[];
}

const B = (...noms: [string, Broche["type"]][]): Def[] => noms.map(([nom, type], i) => [String(i + 1), nom, type]);

/** Brochages de boîtiers courants (numérotation du fabricant, boîtier DIP ou TO). */
export const BROCHAGES: Brochage[] = [
  { motif: /\b(NE|LM|TLC|ICM7)?555\b/i, broches: B(["GND", "masse"], ["TRIG", "entree"], ["OUT", "sortie"], ["RESET", "entree"], ["CTRL", "passive"], ["THR", "entree"], ["DIS", "sortie"], ["VCC", "alimentation"]) },
  {
    motif: /\b(LM358|LM2904|LM393|TL072|TL082|NE5532|MCP6002)\b/i,
    broches: B(["OUT1", "sortie"], ["IN1-", "entree"], ["IN1+", "entree"], ["GND", "masse"], ["IN2+", "entree"], ["IN2-", "entree"], ["OUT2", "sortie"], ["VCC", "alimentation"]),
  },
  { motif: /\b(UA|LM)741\b/i, broches: B(["OFS1", "passive"], ["IN-", "entree"], ["IN+", "entree"], ["V-", "alimentation"], ["OFS2", "passive"], ["OUT", "sortie"], ["V+", "alimentation"], ["NC", "non_connectee"]) },
  { motif: /\b(L|LM|MC|UA)?78(0[5-9]|1[25]|24)\b/i, broches: B(["IN", "alimentation"], ["GND", "masse"], ["OUT", "sortie"]) },
  { motif: /\b(L|LM|MC|UA)?79(0[5-9]|1[25])\b/i, broches: B(["GND", "masse"], ["IN", "alimentation"], ["OUT", "sortie"]) },
  { motif: /\bLM317\b/i, broches: B(["ADJ", "entree"], ["OUT", "sortie"], ["IN", "alimentation"]) },
  { motif: /\bATtiny(25|45|85)\b/i, broches: B(["PB5", "bidirectionnelle"], ["PB3", "bidirectionnelle"], ["PB4", "bidirectionnelle"], ["GND", "masse"], ["PB0", "bidirectionnelle"], ["PB1", "bidirectionnelle"], ["PB2", "bidirectionnelle"], ["VCC", "alimentation"]) },
  { motif: /\b(PC817|EL817|4N2[5-8]|4N35)\b/i, broches: B(["A", "entree"], ["K", "entree"], ["E", "sortie"], ["C", "sortie"]) },
  {
    // Arduino Nano : numérotation des 30 broches des deux barrettes (vue de dessus, USB en haut)
    motif: /\bArduino Nano\b|\bNano (V3|ATmega328)/i,
    broches: B(["D1/TX", "bidirectionnelle"], ["D0/RX", "bidirectionnelle"], ["RESET", "entree"], ["GND", "masse"], ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n): [string, Broche["type"]] => [`D${n}`, "bidirectionnelle"]),
      ["D13", "bidirectionnelle"], ["3V3", "sortie"], ["AREF", "entree"], ...[0, 1, 2, 3, 4, 5, 6, 7].map((n): [string, Broche["type"]] => [`A${n}`, "bidirectionnelle"]), ["5V", "alimentation"], ["RESET", "entree"], ["GND", "masse"], ["VIN", "alimentation"]),
    aConfirmer: true,
  },
  { motif: /\b(BC5[45][6-9]|BC3[23][78])\w?\b/i, broches: B(["C", "passive"], ["B", "entree"], ["E", "passive"]), aConfirmer: true },
  { motif: /\b(2N2222A?|2N3904|2N3906|PN2222A?|S8050|S8550)\b/i, broches: B(["E", "passive"], ["B", "entree"], ["C", "passive"]), aConfirmer: true },
  { motif: /\b(TIP1[2-4][0-7]|TIP3[12]C?|BD13[5-9]|BD14[0-2])\b/i, broches: B(["B", "entree"], ["C", "passive"], ["E", "passive"]), aConfirmer: true },
  { motif: /\b(IRF[ZL]?\w*\d+N?|IRL[ZB]?\d+\w*|BUZ11|2N7000|BS170)\b/i, broches: B(["G", "entree"], ["D", "passive"], ["S", "passive"]), aConfirmer: true },
  // Modules et pièces courantes du Fablab : bornes par défaut, pour qu'aucune pièce ne reste sans bornes sur le schéma.
  { motif: /\bDS18B20\b/i, broches: B(["GND", "masse"], ["DQ", "bidirectionnelle"], ["VDD", "alimentation"]), aConfirmer: true },
  { motif: /\b(lcd|[ée]cran|oled|afficheur)\b.*\bi2c\b|\bi2c\b.*\b(lcd|[ée]cran|oled|afficheur)\b|\bSSD1306\b/i, broches: B(["GND", "masse"], ["VCC", "alimentation"], ["SDA", "bidirectionnelle"], ["SCL", "entree"]), aConfirmer: true },
  { motif: /\bKY-?040\b|encodeur rotatif/i, broches: B(["CLK", "sortie"], ["DT", "sortie"], ["SW", "sortie"], ["+", "alimentation"], ["GND", "masse"]), aConfirmer: true, familles: ["U", "SW"] },
  { motif: /\bLM2596\b|\bMP1584\b|\bXL4015\b|convertisseur (dc-?dc|abaisseur|[ée]l[ée]vateur)|\b(buck|boost)\b/i, broches: B(["IN+", "alimentation"], ["IN-", "masse"], ["OUT+", "sortie"], ["OUT-", "masse"]), aConfirmer: true },
  { motif: /relais statique|\bSSR-?\d/i, broches: B(["CHARGE_1", "passive"], ["CHARGE_2", "passive"], ["IN+", "entree"], ["IN-", "masse"]), aConfirmer: true, familles: ["K", "U"] },
  { motif: /pont de diodes|graetz|redresseur en pont|\b(KBP|DB|GBU|KBU)\d{2,4}\b|\bW0[1-9]M?\b/i, broches: B(["AC1", "passive"], ["AC2", "passive"], ["+", "sortie"], ["-", "masse"]), aConfirmer: true, familles: ["D", "U"] },
  { motif: /\btransfo(rmateur)?\b/i, broches: B(["PRIMAIRE_A", "passive"], ["PRIMAIRE_B", "passive"], ["SECONDAIRE_A", "passive"], ["SECONDAIRE_B", "passive"]), aConfirmer: true, familles: ["T", "L", "U"] },
];

/** Familles de composants simples : leur désignation peut citer un circuit (« découplage de l'Arduino ») sans en être un. */
const SANS_BROCHAGE = new Set(["R", "RV", "C", "L", "D", "F", "SW", "BT", "Y", "BZ", "M", "J", "P", "X"]);

export function brochageConnu(c: Composant): Brochage | undefined {
  const fam = familleSymbole(c);
  const t = `${c.designation} ${c.valeur ?? ""}`;
  return BROCHAGES.find((b) => (b.familles ? b.familles.includes(fam) : !SANS_BROCHAGE.has(fam)) && b.motif.test(t));
}

/** Familles dont les deux bornes n'ont pas besoin de numéro. */
const DIPOLES = new Set(["R", "F", "L", "Y", "SW", "BZ", "M"]);

export function estPolarise(c: Composant): boolean {
  const f = familleSymbole(c);
  if (f === "D" || f === "BT") return true;
  if (f === "C") return /[ée]lectrolyt|chimique|polaris|tantale/i.test(`${c.designation} ${c.valeur ?? ""}`) || (c.broches ?? []).some((b) => /^[+-]$/.test(b.numero) || /^[+-]$/.test(b.nom));
  return false;
}

function deuxBornesSansNumero(c: Composant): boolean {
  const f = familleSymbole(c);
  return (DIPOLES.has(f) || (f === "C" && !estPolarise(c))) && (c.broches?.length ?? 2) === 2;
}

const naturel = (a: string, b: string) => a.localeCompare(b, "fr", { numeric: true });

/** Bornes à dessiner pour un composant, complétées si besoin. */
export function bornesCompletes(c: Composant, p?: Projet): Borne[] {
  const cites = new Set<string>();
  for (const n of p?.netlist.nets ?? []) for (const x of n.connexions) if (x.ref === c.ref) cites.add(x.broche);
  const fam = familleSymbole(c);
  const sansNumero = deuxBornesSansNumero(c);
  const res: Borne[] = (c.broches ?? []).map((b) => ({ ...b, afficherNumero: !sansNumero, ajoutee: false }));

  if (!res.length) {
    const connu = brochageConnu(c);
    let defs: Def[] = [];
    if (connu) defs = connu.broches;
    else if (fam === "D") defs = [["A", "A", "passive"], ["K", "K", "passive"]];
    else if (fam === "BT" || (fam === "C" && estPolarise(c))) defs = [["+", "+", "passive"], ["-", "−", "passive"]];
    else if (DIPOLES.has(fam) || fam === "C") defs = [["1", "1", "passive"], ["2", "2", "passive"]];
    else if (fam === "RV") defs = [["1", "1", "passive"], ["2", "curseur", "passive"], ["3", "3", "passive"]];
    // les broches citées dans la netlist gardent leur numéro : on adopte la définition seulement si elle les couvre
    if (defs.length && [...cites].every((n) => defs.some((d) => d[0] === n))) {
      for (const [numero, nom, type] of defs) res.push({ numero, nom, type, afficherNumero: !deuxBornesSansNumero({ ...c, broches: defs.map(([n2, nom2]) => ({ numero: n2, nom: nom2 })) }), ajoutee: true });
    }
  } else {
    // broches du boîtier oubliées : on les ajoute, non reliées
    const connu = brochageConnu(c);
    if (connu && res.every((b) => /^\d+$/.test(b.numero)))
      for (const [numero, nom, type] of connu.broches) if (!res.some((b) => b.numero === numero)) res.push({ numero, nom, type: type === "alimentation" || type === "masse" ? type : "non_connectee", afficherNumero: true, ajoutee: true });
  }
  for (const n of cites) if (!res.some((b) => b.numero === n)) res.push({ numero: n, nom: n, type: "passive", afficherNumero: true, ajoutee: true });
  if (res.some((b) => b.ajoutee) && res.every((b) => /^\d+$/.test(b.numero))) res.sort((a, b) => naturel(a.numero, b.numero));
  return res;
}
