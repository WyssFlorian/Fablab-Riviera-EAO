// Correspondance entre une pièce (nom, valeur, référence) et l'empreinte de la bibliothèque officielle KiCad.
// Demande de Florian (17.12.2026) : chaque fiche de l'inventaire porte l'empreinte KiCad courante, et chaque
// nouvelle pièce la reçoit à l'ajout. Règle : une pièce sans empreinte sûre est marquée « à vérifier », jamais
// devinée. « sure » = le boîtier découle de la référence (BC547 → TO-92, 1N4007 → DO-41, LM358N → DIP-8) ;
// « a_verifier » = choix probable, à confirmer avec la pièce en main ; « sans_objet » = pièce qui ne se soude pas
// sur la carte (outil, pile, câble, fixation).
// Ce fichier ne contient que des noms d'empreintes (pas de données de la bibliothèque) : code sous MIT.

export type ConfianceKicad = "sure" | "a_verifier" | "sans_objet";

export interface RegleKicad {
  motif: RegExp;
  /** « Bibliothèque:Empreinte » ; {n} = nombre de broches de la pièce (barrette, support, bornier). */
  empreinte?: string;
  confiance: ConfianceKicad;
  raison?: string;
  /** La règle ne s'applique pas si ce motif est aussi trouvé. */
  sauf?: RegExp;
  /** Tag de la bibliothèque, si l'empreinte n'existe plus dans la version de référence. */
  version?: string;
}

/** Version de la bibliothèque officielle (celle de KiCad installé sur le PC de l'atelier). */
export const VERSION_KICAD = "10.0.8";

/** Nombres de broches extraits pour les empreintes à {n} (barrettes, supports, borniers). */
export const GABARITS_N: Record<string, number[]> = {
  "Connector_PinHeader_2.54mm:PinHeader_1x{n:02}_P2.54mm_Vertical": Array.from({ length: 20 }, (_, i) => i + 1),
  "Connector_PinSocket_2.54mm:PinSocket_1x{n:02}_P2.54mm_Vertical": Array.from({ length: 20 }, (_, i) => i + 1),
  "Package_DIP:DIP-{n}_W7.62mm_Socket": [4, 6, 8, 14, 16, 18, 20, 22, 24, 28],
  "TerminalBlock_Phoenix:TerminalBlock_Phoenix_MKDS-1,5-{n}-5.08_1x{n:02}_P5.08mm_Horizontal": [2, 3, 4, 5, 6, 7, 8],
};

/** Nom concret d'une empreinte à gabarit pour n broches (ou undefined si n n'est pas extrait). */
export function nomPourN(gabarit: string, n: number): string | undefined {
  if (!gabarit.includes("{n")) return gabarit;
  if (!GABARITS_N[gabarit]?.includes(n)) return undefined;
  return gabarit.replace(/\{n:02\}/g, String(n).padStart(2, "0")).replace(/\{n\}/g, String(n));
}

const R_QUART = "Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal";
const TO92 = "Package_TO_SOT_THT:TO-92_Inline_Wide";
const TO92_RAISON = "TO-92 en ligne, pattes écartées au pas de 2,54 mm (variante « Wide », plus facile à graver que le pas de 1,27 mm)";
const TO220 = "Package_TO_SOT_THT:TO-220-3_Vertical";
const TO126 = "Package_TO_SOT_THT:TO-126-3_Vertical";

/** Modules et pièces soudées qui citent un moteur, une sonde ou une batterie : pas « hors carte ». */
const HORS_CARTE_SAUF = /\b(modules?|cartes?|shields?|drivers?|pilotes?|chargeurs?|voltm[èe]tres?|thermom[èe]tres?|afficheurs?|variateurs?)\b|PCB|pour CI\b|circuit imprim|à souder/i;

const MODULE_RAISON = "module ou carte : pas d'empreinte dans la bibliothèque officielle KiCad ; relever ses broches (points de montage) ou le poser sur une barrette femelle 2,54 mm";

/**
 * Règles dans l'ordre : la première qui correspond l'emporte. Les motifs lisent le nom, la valeur, la référence
 * (et pour une pièce du projet, sa désignation et son boîtier).
 */
export const REGLES_KICAD: RegleKicad[] = [
  // --- cartes à microcontrôleur connues ---
  { motif: /\b(arduino|funduino)\s+nano\b|\bnano\s?(3|v3)\b/i, empreinte: "Module:Arduino_Nano", confiance: "sure" },
  { motif: /\bwemos\b.*\bd1\s?mini\b|\bd1\s?mini\b/i, empreinte: "Module:WEMOS_D1_mini_light", confiance: "a_verifier", version: "8.0.0", raison: "empreinte retirée de la bibliothèque officielle depuis KiCad 9 (reprise de KiCad 8) ; contrôler les deux rangées de 8 broches sur la carte (v4 USB-C)" },
  { motif: /\barduino\s+uno\b|\bprotoshield\s+uno\b/i, empreinte: "Module:Arduino_UNO_R3", confiance: "a_verifier", raison: "empreinte de shield Arduino Uno : seulement si la carte se pose sur l'Arduino" },

  // --- accessoires mécaniques (avant les boîtiers TO-220 qu'ils nomment) ---
  { motif: /dissipateur|radiateur|isolants? mica|\bmicas?\b|capots?|entretoises?|pâte thermique/i, confiance: "sans_objet", raison: "accessoire mécanique : pas d'empreinte sur la carte" },

  // --- lots de pièces différentes : à choisir pièce par pièce ---
  { motif: /assortiment|coffret|\bvrac\b|\bdivers\b|m[ée]lang|\bkits?\b|valeurs interm[ée]diaires|\d+ (à|et) \d+ mod[èe]les|toutes tailles|à contrôler|à vérifier\)|non identifi/i, confiance: "a_verifier", raison: "lot de pièces différentes : empreinte à choisir pour chaque pièce" },

  // --- diodes ---
  { motif: /\b1N400[1-7]\b|\b1N47\d\dA?\b|\bBA15[789]\b/i, empreinte: "Diode_THT:D_DO-41_SOD81_P10.16mm_Horizontal", confiance: "sure" },
  { motif: /\b1N4148\b|\b1N914\b/i, empreinte: "Diode_THT:D_DO-35_SOD27_P7.62mm_Horizontal", confiance: "sure" },
  { motif: /\b1N540[0-8]\b/i, empreinte: "Diode_THT:D_DO-201AD_P15.24mm_Horizontal", confiance: "sure" },
  { motif: /\bDB10[1-7]\b|\bDB20[1-7]\b/i, empreinte: "Diode_THT:Diode_Bridge_DIP-4_W7.62mm_P5.08mm", confiance: "a_verifier", raison: "pont de diodes en boîtier DB (4 pattes) : pas et écart à contrôler sur la pièce" },

  // --- transistors, régulateurs : boîtier donné par la référence ---
  { motif: /\bBC(54[6-9]|55\d|56\d|32[78]|33[78]|23[789]|30[789]|18[234]|51[67]|63[5-9]|640)[A-C]?\b|\bMPSA\d\d\b|\bBF42[23]\b|\b2N(3904|3906|7000|4401|4403|5401|5551)\b|\bBS170\b/i, empreinte: TO92, confiance: "sure", raison: TO92_RAISON },
  { motif: /\b(MC)?7[89]L\d\d(A?C?P)?\b|\bLM334Z\b/i, empreinte: TO92, confiance: "sure", raison: TO92_RAISON },
  { motif: /\bBD(13[5-9]|140|23[3-8]|67[5-9]|68[0-2])A?\b/i, empreinte: TO126, confiance: "sure" },
  { motif: /\b(LM)?3[1-5][07]K\b|\bLM39[56]K\b|\bLM338K\b|\b2N(3055|3771|3772)\b|\bMJ(2955|15003|15004)\b/i, empreinte: "Package_TO_SOT_THT:TO-3", confiance: "sure", raison: "boîtier métal TO-3 : se monte en général sur un dissipateur et se relie par fils" },
  { motif: /\bBC(107|108|109|177|178|179)[A-C]?\b|\b2N(2222A?|2907A?)\b/i, empreinte: "Package_TO_SOT_THT:TO-18-3", confiance: "sure", raison: "boîtier métal TO-18 (2N2222A et 2N2907A existent aussi en TO-92 : regarder la pièce)" },
  { motif: /\bBC14[01](-\d+)?\b|\b2N(2219A?|1711|2904A?|2905A?|3440|4033|2102)\b/i, empreinte: "Package_TO_SOT_THT:TO-39-3", confiance: "sure", raison: "boîtier métal TO-39" },
  { motif: /\bLM335AH\b|\bLM335H\b/i, empreinte: "Package_TO_SOT_THT:TO-46-3", confiance: "sure", raison: "boîtier métal TO-46" },
  { motif: /\bBTA41\b|\bTO-?3P\b/i, empreinte: "Package_TO_SOT_THT:TO-3P-3_Vertical", confiance: "sure" },
  { motif: /\bG4PC50|IRG4PC|\bTO-?247\b|\bMBR\d{4}PT\b/i, empreinte: "Package_TO_SOT_THT:TO-247-3_Vertical", confiance: "sure" },
  { motif: /\bLM(675|1875)T\b/i, empreinte: "Package_TO_SOT_THT:TO-220-5_Vertical", confiance: "a_verifier", raison: "TO-220 à 5 pattes, souvent décalées (« staggered ») : contrôler la pièce" },
  {
    motif: /\b(L|LM|MC|UA|KA)?78(\d\d|S\d\d|M\d\d)(A?C?T|CV|C?V)\b|\bLM78\d\d\b|\bLM3[1-5][07]T\b|\bLM32[03]T(-[\d.]+)?\b|\bLM340T\d+\b|\bL78S\d\dCV\b|\bMC78M?\d\dC?T\b|\bTIP\d+[A-C]?\b|\bIRF[A-Z]?\d+N?\b|\bBUZ(11A?|71)\b|\bBD(24[1-4]|65[0-3])[A-C]?\b|\bBDX3[34][A-C]?\b|\bD4[45]H11\b|\bIRG4BC\w*\b|\bTO-?220\b/i,
    empreinte: TO220,
    confiance: "sure",
  },
  { motif: /\bAMS1117\b|\bSOT-?223\b/i, empreinte: "Package_TO_SOT_SMD:SOT-223-3_TabPin2", confiance: "a_verifier", raison: "composant CMS (monté en surface) : la gravure du Fablab vise les pièces traversantes ; prendre plutôt un module ou un régulateur TO-220" },

  // --- circuits intégrés DIP : boîtier écrit ou suffixe connu ---
  { motif: /\b(?:P?DIP|DIL)[\s-]?(4|6|8|14|16|18|20|24|28)\b/i, empreinte: "Package_DIP:DIP-$1_W7.62mm", confiance: "sure" },
  { motif: /\b(?:P?DIP|DIL)[\s-]?(40)\b/i, empreinte: "Package_DIP:DIP-$1_W15.24mm", confiance: "sure" },
  { motif: /\b(LM358|LM393|LM311|LM318|NE555|LM555|TL07[12]|TL08[12]|UA741|LM741)(N|P|CN|AN)\b/i, empreinte: "Package_DIP:DIP-8_W7.62mm", confiance: "sure" },
  { motif: /\b(LM556C?N|NE556N|LM324N|LM339N|TL074CN|TL084CN|74HC\d+N|CD40\d\dBE)\b/i, empreinte: "Package_DIP:DIP-14_W7.62mm", confiance: "sure" },
  { motif: /\b(CA3161E|74HC595N|74HC164N|ULN2003AN?)\b/i, empreinte: "Package_DIP:DIP-16_W7.62mm", confiance: "sure" },
  { motif: /\b(LM391[456]N(-\d)?|UC3637N|ULN2803AN?)\b/i, empreinte: "Package_DIP:DIP-18_W7.62mm", confiance: "sure" },
  { motif: /\bPIC16F877A?\b|\bATmega(16|32|644|1284)P?-PU\b/i, empreinte: "Package_DIP:DIP-40_W15.24mm", confiance: "sure" },
  { motif: /\bATmega(8|88|168|328)P?-PU\b/i, empreinte: "Package_DIP:DIP-28_W7.62mm", confiance: "sure" },
  { motif: /\bMOC30[2-8]\d\b|\b4N(25|35)\b/i, empreinte: "Package_DIP:DIP-6_W7.62mm", confiance: "sure" },
  { motif: /\bPC817\b/i, empreinte: "Package_DIP:DIP-4_W7.62mm", confiance: "sure" },

  // --- pièces qui ne se soudent pas sur la carte ---
  { motif: /\bpiles?\b|\baccus?\b|\bbatteries?\b|\b18650\b|\bLiPo\b|\bCR\d{4}\b|\bLR\d+\b|\bAG\d+\b/i, confiance: "sans_objet", sauf: HORS_CARTE_SAUF, raison: "pile ou accu : reliée par un support, un boîtier ou des fils" },
  { motif: /\bmoteurs?\b|motor[ée]ducteur|\bpompes?\b|servomoteur|actionneur|actuateur|ventilateur|blower|engrenage|courroie|accouplement|corps de chauffe|peltier|projecteur|ampoule|douille|panneau solaire|presse-[ée]toupe|cosses?\b|embouts?|wago|dominos?|fiches? (secteur|banane|jack|dc)|prolongateur|prise multiple|sondes?\b|thermocouple|haut-parleur|klaxon|avertisseur/i, confiance: "sans_objet", sauf: HORS_CARTE_SAUF, raison: "pièce reliée par des fils ou montée en façade : pas d'empreinte sur la carte (un bornier ou un connecteur la relie)" },

  // --- barrettes, supports, borniers : nombre de broches selon le projet ---
  { motif: /barrettes?.*\b1[,.]27\s?mm|\b1[,.]27\s?mm.*barrette/i, confiance: "a_verifier", raison: "barrette au pas de 1,27 mm : trop fine pour la gravure du Fablab ; Connector_PinHeader_1.27mm si besoin" },
  { motif: /barrettes?\b.*\bfemelles?\b|\bfemelles?\b.*barrettes?\b|pin ?socket/i, empreinte: "Connector_PinSocket_2.54mm:PinSocket_1x{n:02}_P2.54mm_Vertical", confiance: "sure", raison: "barrette sécable : nombre de broches selon le projet (PinSocket_1xNN)" },
  { motif: /barrettes?\b.*\b(m[âa]les?|broches)\b|pin ?header/i, empreinte: "Connector_PinHeader_2.54mm:PinHeader_1x{n:02}_P2.54mm_Vertical", confiance: "sure", raison: "barrette sécable : nombre de broches selon le projet (PinHeader_1xNN)" },
  { motif: /supports? de circuits? int[ée]gr[ée]s?|support DIP|supports? (de )?CI\b/i, empreinte: "Package_DIP:DIP-{n}_W7.62mm_Socket", confiance: "sure", raison: "support DIP : nombre de broches selon le circuit (DIP-NN_W7.62mm_Socket ; W15.24mm pour un DIP-40)" },
  { motif: /\bZIF\b/i, confiance: "a_verifier", raison: "support ZIF : empreinte du fabricant, à relever sur la pièce" },
  { motif: /bornier.*5[,.]08|5[,.]08.*bornier/i, empreinte: "TerminalBlock_Phoenix:TerminalBlock_Phoenix_MKDS-1,5-{n}-5.08_1x{n:02}_P5.08mm_Horizontal", confiance: "a_verifier", raison: "bornier au pas de 5,08 mm : empreinte Phoenix MKDS de même pas, perçage à comparer avec la pièce" },
  { motif: /bornier|borne(s)? à souder|barrettes? de bornes/i, confiance: "a_verifier", raison: "bornier : pas (5,00 ou 5,08 mm) et perçage à mesurer sur la pièce" },

  // --- passifs courants ---
  { motif: /r[ée]sistances?\b.*(puissance|c[ée]ramique|aluminium|\b[1-9]\d?\s?W\b)/i, confiance: "a_verifier", raison: "résistance de puissance : taille selon le modèle, à mesurer" },
  { motif: /r[ée]sistances?\b.*\b(1\/4\s?W|0[.,]25\s?W)/i, empreinte: R_QUART, confiance: "sure" },
  { motif: /^r[ée]sistances?\s[\d,.]+\s?[kMm]?(Ω|ohm)/i, empreinte: R_QUART, confiance: "a_verifier", raison: "résistance 1/4 W supposée (6,3 × 2,5 mm, pas de 10,16 mm) : vérifier la taille du corps" },
  { motif: /condensateurs?\b.*c[ée]ramique|condensateurs? multicouches?/i, empreinte: "Capacitor_THT:C_Disc_D5.0mm_W2.5mm_P5.00mm", confiance: "a_verifier", raison: "condensateur céramique : pas de 5 mm supposé (souvent 2,54 mm aussi), à mesurer" },
  { motif: /condensateurs?\b.*([ée]lectrolytique|chimique)/i, confiance: "a_verifier", raison: "condensateur électrolytique : diamètre et pas selon la valeur (CP_Radial_D…), à mesurer" },
  { motif: /condensateurs?/i, confiance: "a_verifier", raison: "condensateur : boîtier selon le modèle, à mesurer" },
  { motif: /^LEDs?\b.*\b5\s?mm\b|\bLED rouge 5 mm\b/i, empreinte: "LED_THT:LED_D5.0mm", confiance: "sure" },
  { motif: /^LEDs?\b.*\b3\s?mm\b/i, empreinte: "LED_THT:LED_D3.0mm", confiance: "sure" },
  { motif: /\bRK097N?\b.*interrupteur|interrupteur.*\bRK097/i, empreinte: "Potentiometer_THT:Potentiometer_Alps_RK097_Single_Horizontal_Switch", confiance: "a_verifier", raison: "potentiomètre type Alps RK097 avec interrupteur : brochage du clone à comparer" },
  { motif: /\bRK09[7K]/i, empreinte: "Potentiometer_THT:Potentiometer_Alps_RK09K_Single_Vertical", confiance: "a_verifier", raison: "potentiomètre type Alps RK09 : brochage du clone à comparer" },
  { motif: /\b6\s?[x×]\s?6\s?mm\b.*(bouton|poussoir)|(bouton|poussoir).*\b6\s?[x×]\s?6\b/i, empreinte: "Button_Switch_THT:SW_PUSH_6mm", confiance: "sure" },
  { motif: /\bDC-?005\b|embase.*(jack )?DC.*5[,.]5/i, empreinte: "Connector_BarrelJack:BarrelJack_Horizontal", confiance: "a_verifier", raison: "embase DC 5,5 × 2,1 mm : empreinte générique de KiCad, à comparer avec les pattes du DC-005" },

  // --- modules et cartes : pas d'empreinte officielle ---
  { motif: /\bmodules?\b|\bcartes?\b|\bshields?\b|\bcapteurs?\b|\bdrivers?\b|\bconvertisseurs?\b|\bchargeurs?\b|\b[ée]crans?\b|\bafficheurs?\b|\bvoltm[èe]tres?\b|\bvariateurs?\b|\bt[ée]l[ée]commandes?\b|\bd[ée]tecteurs?\b|\bthermom[èe]tres?\b|\bESP(8266|32)?\b|\bNodeMCU\b|\bLOLIN\b|\bArduino\b|\bHC-\w+|\bKY-\d+/i, confiance: "a_verifier", raison: MODULE_RAISON },
];

/** Familles de l'inventaire qui ne se soudent jamais sur la carte. */
export const FAMILLES_SANS_OBJET = /^(outils|bo[iî]tiers|fixation|c[âa]blage|domotique)/i;
