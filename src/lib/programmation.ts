// Étape 7 « Programmation » (phase 3e, « go » de Florian le 12.12.2026).
// La page lit le schéma : carte programmable, broches utilisées et ce qui y est branché. Elle en tire un
// programme de test sans bibliothèque (« test de vie »), puis Claude écrit le programme complet à partir des
// fonctions de la pré-étude, avec les mêmes noms de broches. Le membre téléverse avec l'IDE Arduino.
import type { Net, Projet } from "./projet.ts";
import { cocher } from "./schema.ts";

export interface CarteProgrammable {
  ref: string;
  type: "nano" | "uno" | "pro-mini" | "esp32" | "esp8266" | "attiny" | "pico";
  nom: string;
  /** Réglages de l'IDE Arduino, dans l'ordre. */
  ide: string[];
}

const CARTES: { motif: RegExp; type: CarteProgrammable["type"]; nom: string; ide: string[] }[] = [
  {
    motif: /\bnano\b(?!.*\b(esp|rp2040|33|every)\b)/i,
    type: "nano",
    nom: "Arduino Nano (ATmega328P)",
    ide: [
      "Outils → Type de carte → Arduino AVR Boards → Arduino Nano.",
      "Outils → Processeur : « ATmega328P ». Si le téléversement échoue (« not in sync »), choisis « ATmega328P (Old Bootloader) » : c'est le cas de beaucoup de clones (à confirmer avec la carte du tiroir).",
      "Les clones à puce CH340 demandent parfois un pilote USB sous Windows (à confirmer sur le PC de l'atelier).",
      "Outils → Port : le port COM (Windows) ou /dev/cu.usbserial (Mac) qui apparaît quand tu branches la carte.",
    ],
  },
  { motif: /\barduino uno\b|\buno r3\b/i, type: "uno", nom: "Arduino Uno", ide: ["Outils → Type de carte → Arduino AVR Boards → Arduino Uno.", "Outils → Port : celui qui apparaît quand tu branches la carte."] },
  { motif: /\bpro mini\b/i, type: "pro-mini", nom: "Arduino Pro Mini", ide: ["Outils → Type de carte → Arduino Pro or Pro Mini, puis le processeur (5 V 16 MHz ou 3,3 V 8 MHz, à lire sur la carte).", "Il faut un adaptateur USB-série (FTDI) pour téléverser."] },
  { motif: /\besp-?32\b/i, type: "esp32", nom: "ESP32", ide: ["Installe d'abord les cartes ESP32 (Gestionnaire de cartes → « esp32 » par Espressif).", "Outils → Type de carte → ESP32 Dev Module (à confirmer selon le module).", "Outils → Port. Si le téléversement attend (« Connecting… »), garde le bouton BOOT appuyé."] },
  { motif: /\besp-?8266\b|wemos|d1 mini|nodemcu/i, type: "esp8266", nom: "ESP8266", ide: ["Installe d'abord les cartes ESP8266 (Gestionnaire de cartes → « esp8266 »).", "Outils → Type de carte → LOLIN(WEMOS) D1 mini ou NodeMCU 1.0 (à confirmer selon le module).", "Outils → Port."] },
  { motif: /\battiny\s?(25|45|85)\b/i, type: "attiny", nom: "ATtiny", ide: ["Il faut un programmateur (un Arduino en « Arduino as ISP ») et les cartes ATtiny (à confirmer avec un·e animateur·ice)."] },
  { motif: /raspberry pi pico|\bpico\b|rp2040/i, type: "pico", nom: "Raspberry Pi Pico", ide: ["Installe les cartes « Raspberry Pi Pico/RP2040 » (Gestionnaire de cartes).", "Garde le bouton BOOTSEL appuyé en branchant la carte la première fois."] },
];

/** Carte programmable du projet (la première trouvée), ou rien : un circuit sans programme. */
export function carteProgrammable(p: Projet): CarteProgrammable | undefined {
  for (const c of p.composants) {
    if (/support|barrette|shield|c[âa]ble|bo[iî]tier/i.test(c.designation)) continue;
    const t = CARTES.find((x) => x.motif.test(`${c.designation} ${c.valeur ?? ""}`));
    if (t) return { ref: c.ref, type: t.type, nom: t.nom, ide: t.ide };
  }
  return undefined;
}

export type Role = "entree" | "analogique" | "sortie" | "ruban" | "son" | "i2c" | "afficheur" | "serie" | "autre";

export interface BrocheProgramme {
  /** Nom sur la carte : D6, A4… */
  broche: string;
  /** Écriture dans le code : 6, A4. */
  arduino: string;
  constante: string;
  net: string;
  role: Role;
  /** Ce qui est branché au bout : « R1 broche 1 → D1 broche DIN (ruban) ». */
  vers: string;
  /** Pour une entrée : résistance de tirage interne (bouton relié à la masse). */
  pullup?: boolean;
}

const estMasse = (n: Net) => n.classe === "masse" || /^(GND|0V|MASSE|VSS)$/i.test(n.nom);
const NON_PROG = /^(GND|5V|3V3|3\.3V|VIN|VCC|RESET|RST|AREF|IOREF|EN)$/i;

type TypeCarte = CarteProgrammable["type"];

/**
 * Wemos D1 mini et NodeMCU : le « D5 » imprimé sur la carte est le GPIO14, pas la broche 5.
 * Brochage de ces deux cartes (fichier pins_arduino.h du cœur ESP8266).
 */
const GPIO_ESP8266: Record<string, number> = { D0: 16, D1: 5, D2: 4, D3: 0, D4: 2, D5: 14, D6: 12, D7: 13, D8: 15, D9: 3, D10: 1 };

/** Broches de la liaison série USB, à laisser libres (numéros du code). */
const SERIE: Partial<Record<TypeCarte, string[]>> = { nano: ["0", "1"], uno: ["0", "1"], "pro-mini": ["0", "1"], esp32: ["1", "3"], esp8266: ["1", "3"] };
const estAVR = (t: TypeCarte) => t === "nano" || t === "uno" || t === "pro-mini";

/** Numéro à écrire dans le code pour une broche du schéma. */
function nomArduino(nom: string, type: TypeCarte): string | undefined {
  const m = /^(?:GPIO|IO)?(D?)(\d{1,2})\b|^(A\d)\b/i.exec(nom.split("/")[0]!.trim());
  if (!m) return undefined;
  if (m[3]) return m[3].toUpperCase();
  const n = Number(m[2]);
  // une broche imprimée « D… » que la carte n'a pas : rien plutôt qu'un numéro faux
  if (type === "esp8266" && m[1]) return GPIO_ESP8266[`D${n}`]?.toString();
  return String(n);
}

function texteBroche(p: Projet, ref: string, numero: string): string {
  const c = p.composants.find((x) => x.ref === ref);
  const nom = c?.broches?.find((b) => b.numero === numero)?.nom;
  return `${ref} broche ${numero}${nom && nom !== numero ? ` (${nom})` : ""}`;
}

function role(p: Projet, mcu: string, type: TypeCarte, net: Net, broche: string, arduino: string, vus = new Set<string>()): { role: Role; pullup?: boolean } {
  if ((estAVR(type) && /^A[45]$/i.test(broche)) || /\b(SDA|SCL)\b/i.test(net.nom)) return { role: "i2c" };
  if (SERIE[type]?.includes(arduino)) return { role: "serie" };
  const autres = net.connexions.filter((x) => x.ref !== mcu);
  for (const x of autres) {
    const c = p.composants.find((k) => k.ref === x.ref);
    if (!c) continue;
    const d = `${c.designation} ${c.valeur ?? ""}`;
    if (/poussoir|bouton|interrupteur|switch|fin de course/i.test(d)) {
      const autre = c.broches?.find((b) => b.numero !== x.broche && b.type !== "non_connectee");
      const n2 = autre && p.netlist.nets.find((n) => n.connexions.some((k) => k.ref === c.ref && k.broche === autre.numero));
      return { role: "entree", pullup: !!n2 && estMasse(n2) };
    }
    if (/ws281|sk6812|neopixel|ruban.*adressable|adressable/i.test(d)) return { role: "ruban" };
    if (/buzzer|piezo|piézo|haut-parleur/i.test(d)) return { role: "son" };
    if (/tm1637|max7219|afficheur|[ée]cran|lcd|oled/i.test(d)) return { role: "afficheur" };
    if (/potentiom|thermistance|ntc|ldr|photor[ée]sist|capteur/i.test(d) && /^A\d$/i.test(broche)) return { role: "analogique" };
  }
  // une résistance en série : on regarde de l'autre côté (DIN d'un ruban derrière 330 Ω, base d'un transistor…)
  for (const x of autres) {
    const c = p.composants.find((k) => k.ref === x.ref);
    if (!c || !/^R\d/.test(c.ref) || vus.has(c.ref)) continue;
    const autre = c.broches?.find((b) => b.numero !== x.broche);
    const n2 = autre && p.netlist.nets.find((n) => n.connexions.some((k) => k.ref === c.ref && k.broche === autre.numero));
    if (n2 && !estMasse(n2)) {
      const r = role(p, mcu, type, n2, broche, arduino, new Set([...vus, c.ref]));
      if (r.role !== "autre") return r;
    }
  }
  if (autres.some((x) => /^(D|LED|Q|K|BZ|M)\d/.test(x.ref))) return { role: "sortie" };
  if (/^A\d$/i.test(broche)) return { role: "analogique" };
  return { role: "autre" };
}

function constante(net: string, pris: Set<string>): string {
  let base = `PIN_${net.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "")}`;
  if (/^PIN_(N|NET)_?\d*$/.test(base) || base === "PIN_") base = "PIN_SIGNAL";
  let nom = base;
  for (let i = 2; pris.has(nom); i++) nom = `${base}_${i}`;
  pris.add(nom);
  return nom;
}

/** Broches de la carte programmable reliées au schéma, avec le rôle déduit de ce qui y est branché. */
export function brochesProgramme(p: Projet): BrocheProgramme[] {
  const carte = carteProgrammable(p);
  const c = carte && p.composants.find((x) => x.ref === carte.ref);
  if (!carte || !c?.broches) return [];
  const pris = new Set<string>();
  const res: BrocheProgramme[] = [];
  for (const b of c.broches) {
    const nom = b.nom.split("/")[0]!.trim();
    if (NON_PROG.test(nom) || b.type === "masse" || b.type === "alimentation") continue;
    const arduino = nomArduino(b.nom, carte.type);
    if (!arduino) continue;
    const net = p.netlist.nets.find((n) => n.connexions.some((x) => x.ref === c.ref && x.broche === b.numero));
    if (!net || estMasse(net) || net.classe === "alimentation") continue;
    const r = role(p, c.ref, carte.type, net, nom, arduino);
    const vers = net.connexions.filter((x) => x.ref !== c.ref).map((x) => texteBroche(p, x.ref, x.broche)).join(", ");
    res.push({ broche: nom.toUpperCase(), arduino, constante: r.role === "i2c" ? `I2C_${/A4|SDA/i.test(nom + net.nom) ? "SDA" : "SCL"}` : constante(net.nom, pris), net: net.nom, role: r.role, vers, ...(r.pullup !== undefined ? { pullup: r.pullup } : {}) });
  }
  return res;
}

export interface Bibliotheque {
  nom: string;
  inclure: string;
  pour: string;
}

/** Bibliothèques probables d'après les pièces (nom à chercher dans le gestionnaire de bibliothèques, à confirmer). */
export function bibliothequesProbables(p: Projet): Bibliotheque[] {
  const t = p.composants.map((c) => `${c.designation} ${c.valeur ?? ""}`).join(" | ");
  const res: Bibliotheque[] = [];
  if (/ws281|sk6812|neopixel|adressable/i.test(t)) res.push({ nom: "Adafruit NeoPixel", inclure: "Adafruit_NeoPixel.h", pour: "ruban LED adressable" });
  if (/ds3231|ds1307|pcf8523|horloge temps r[ée]el|\brtc\b/i.test(t)) res.push({ nom: "RTClib (Adafruit)", inclure: "RTClib.h", pour: "module horloge" });
  if (/tm1637|afficheur 7 segments 4 chiffres|7 segments.*4 chiffres/i.test(t)) res.push({ nom: "TM1637 (Avishay Orpaz)", inclure: "TM1637Display.h", pour: "afficheur 4 chiffres TM1637 (puce à confirmer sur le module)" });
  if (/ssd1306|oled/i.test(t)) res.push({ nom: "Adafruit SSD1306 et Adafruit GFX", inclure: "Adafruit_SSD1306.h", pour: "écran OLED" });
  if (/lcd.*i2c|i2c.*lcd/i.test(t)) res.push({ nom: "LiquidCrystal I2C", inclure: "LiquidCrystal_I2C.h", pour: "écran LCD I2C" });
  if (/ds18b20/i.test(t)) res.push({ nom: "OneWire et DallasTemperature", inclure: "DallasTemperature.h", pour: "sonde DS18B20" });
  if (/\bservo\b/i.test(t)) res.push({ nom: "Servo (déjà dans l'IDE)", inclure: "Servo.h", pour: "servomoteur" });
  return res;
}

const ROLE_TEXTE: Record<Role, string> = {
  entree: "entrée (bouton)",
  analogique: "entrée analogique",
  sortie: "sortie",
  ruban: "données du ruban LED",
  son: "son (tone)",
  i2c: "bus I2C (Wire)",
  afficheur: "afficheur",
  serie: "liaison série USB : à laisser libre",
  autre: "à définir",
};
export const texteRole = (r: Role) => ROLE_TEXTE[r];

/** Nom du fichier .ino : l'IDE Arduino veut un dossier du même nom. */
export function nomCroquis(p: Projet, suffixe = ""): string {
  const base = p.meta.titre.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "carte";
  return `fablab_riviera_${base}${suffixe}`;
}

function entete(p: Projet, carte: CarteProgrammable, titre: string): string[] {
  return [
    `// ${titre}`,
    `// Projet : ${p.meta.titre}`,
    `// Carte : ${carte.nom} (${carte.ref}) — Fablab-Riviera EAO, licence CC BY-SA 4.0`,
    "// Broches reprises du schéma : si tu changes le câblage, change aussi ces lignes.",
    "",
  ];
}

function definitions(broches: BrocheProgramme[]): string[] {
  return broches
    .filter((b) => b.role !== "i2c" && b.role !== "serie")
    .map((b) => `const uint8_t ${b.constante} = ${b.arduino};${" ".repeat(Math.max(1, 24 - b.constante.length - b.arduino.length))}// ${b.broche} → ${b.vers} (${texteRole(b.role)})`);
}

/**
 * « Test de vie » : sans bibliothèque. La LED de la carte clignote, le moniteur série affiche l'état des
 * boutons, le buzzer fait un bip au démarrage. Il dit que la carte est vivante et que les boutons sont bien reliés.
 */
export function programmeTest(p: Projet): string | undefined {
  const carte = carteProgrammable(p);
  if (!carte) return undefined;
  const br = brochesProgramme(p);
  const entrees = br.filter((b) => b.role === "entree");
  const sons = br.filter((b) => b.role === "son");
  const sorties = br.filter((b) => b.role === "sortie");
  const l: string[] = [...entete(p, carte, "Test de vie : la LED de la carte clignote, le moniteur série (9600 bauds) affiche les boutons"), ...definitions(br), ""];
  l.push("void setup() {", "  Serial.begin(9600);", "  pinMode(LED_BUILTIN, OUTPUT);");
  for (const b of entrees) l.push(`  pinMode(${b.constante}, ${b.pullup ? "INPUT_PULLUP" : "INPUT"});`);
  for (const b of [...sorties, ...sons]) l.push(`  pinMode(${b.constante}, OUTPUT);`);
  for (const b of br.filter((x) => x.role === "ruban")) l.push(`  pinMode(${b.constante}, OUTPUT);  // ruban : testé avec le programme complet (bibliothèque)`);
  for (const b of sons) l.push(`  tone(${b.constante}, 2000, 150);  // bip de démarrage`);
  l.push('  Serial.println(F("Carte vivante : test de vie Fablab-Riviera"));', "}", "");
  l.push("void loop() {", "  digitalWrite(LED_BUILTIN, HIGH);", "  delay(250);", "  digitalWrite(LED_BUILTIN, LOW);", "  delay(250);");
  if (entrees.length) {
    l.push("  // appuyé = LOW avec INPUT_PULLUP (bouton relié à la masse)");
    l.push(`  Serial.print(F("Boutons :"));`);
    for (const b of entrees) l.push(`  Serial.print(F(" ${b.constante.replace(/^PIN_/, "")}=")); Serial.print(digitalRead(${b.constante}) == ${b.pullup ? "LOW" : "HIGH"} ? F("appuyé") : F("relâché"));`);
    l.push("  Serial.println();");
  }
  for (const b of br.filter((x) => x.role === "analogique")) l.push(`  Serial.print(F("${b.constante.replace(/^PIN_/, "")} = ")); Serial.println(analogRead(${b.constante}));`);
  l.push("}", "");
  return l.join("\n");
}

/** Broches à ne pas toucher, selon la carte. */
function reglesBroches(type: TypeCarte | undefined): string[] {
  if (type === "esp8266")
    return [
      "- Les constantes ci-dessus sont des numéros GPIO (sur cette carte, « D5 » est le GPIO14) : garde ces numéros.",
      "- Ne touche pas aux GPIO1 (TX) et GPIO3 (RX), la liaison série USB. GPIO0 (D3), GPIO2 (D4) et GPIO15 (D8) décident du démarrage : si le schéma les utilise, dis-le dans les conseils de test.",
    ];
  if (type === "esp32") return ["- Ne touche pas aux GPIO1 (TX) et GPIO3 (RX) : liaison série USB."];
  return type && !estAVR(type) ? [] : ["- Ne touche pas aux broches D0 et D1 (liaison série USB)."];
}

/** Invite pour Claude : le programme complet, avec les broches du schéma. */
export function construireInviteProgramme(p: Projet): string {
  const carte = carteProgrammable(p);
  const br = brochesProgramme(p);
  const libs = bibliothequesProbables(p);
  const fonctions = p.besoins.fonctions.filter((f) => f.trim());
  return [
    "Tu écris le programme Arduino (C++, un seul fichier .ino) d'une carte électronique faite au Fablab-Riviera (Suisse romande).",
    "Public : membres débutants. Commentaires en français, simples, tutoiement. Le code doit compiler tel quel dans l'IDE Arduino 2.",
    "",
    `Projet : ${p.meta.titre}`,
    `Description : ${p.besoins.description.trim()}`,
    fonctions.length ? `Fonctions à programmer :\n${fonctions.map((f) => `- ${f}`).join("\n")}` : "",
    p.besoins.questions_reponses.length ? `Précisions :\n${p.besoins.questions_reponses.map((q) => `- ${q.question} → ${q.reponse}`).join("\n")}` : "",
    "",
    `Carte : ${carte?.nom ?? "carte programmable"} (${carte?.ref ?? "?"}).`,
    "Broches reliées sur le schéma (n'en utilise pas d'autres, garde exactement ces noms de constantes) :",
    ...br.map((b) => `- ${b.constante} = ${b.arduino} (${b.broche}) : ${texteRole(b.role)} ; branché à ${b.vers}${b.role === "entree" ? (b.pullup ? " ; bouton vers la masse → INPUT_PULLUP, appuyé = LOW" : " ; résistance de tirage externe à vérifier") : ""}`),
    "Autres pièces du projet :",
    ...p.composants.filter((c) => c.ref !== carte?.ref).map((c) => `- ${c.ref} : ${c.designation}${c.valeur ? ` (${c.valeur})` : ""}`),
    "",
    libs.length ? `Bibliothèques probables (à utiliser si elles conviennent) : ${libs.map((b) => `${b.nom} (#include <${b.inclure}>)`).join(" ; ")}.` : "N'utilise pas de bibliothèque externe si ce n'est pas nécessaire.",
    "Règles :",
    "- Pas de delay() long dans loop() : les boutons doivent rester réactifs (utilise millis()). Anti-rebond des boutons.",
    "- Un ruban LED adressable : limite la luminosité (setBrightness) pour ne pas dépasser le courant de l'alimentation ; dis-le en commentaire.",
    "- Valeurs incertaines (nombre de LED, adresse I2C, durées) : constantes en haut du fichier avec un commentaire « à confirmer ».",
    ...reglesBroches(carte?.type),
    "",
    "Réponds avec :",
    "1. Le programme complet dans un seul bloc ```cpp ... ```, écrit directement dans ta réponse (pas de fichier à télécharger).",
    "2. Une ligne « Bibliothèques : » avec les noms exacts à installer depuis le gestionnaire de bibliothèques (ou « aucune »).",
    "3. Trois à six lignes « Comment tester : » pour vérifier chaque fonction une par une.",
  ]
    .filter((x) => x !== "")
    .join("\n");
}

export interface ReponseProgramme {
  ok: boolean;
  code?: string;
  bibliotheques: string[];
  conseils: string;
  erreurs: string[];
  avertissements: string[];
}

/** Lit la réponse de Claude : code, bibliothèques, et vérifie les broches utilisées. */
export function lireReponseProgramme(p: Projet, texte: string): ReponseProgramme {
  const bloc = /```(?:cpp|c\+\+|arduino|ino|c)?\s*\n([\s\S]*?)```/i.exec(texte);
  // Programme copié seul (bouton « copier » d'un bloc de code ou d'un fichier sur claude.ai) : accepté tel quel.
  const seul = !bloc && /\bvoid\s+setup\s*\(/.test(texte) && /\bvoid\s+loop\s*\(/.test(texte);
  const code = seul ? texte.trim() : bloc?.[1]?.trim();
  const erreurs: string[] = [];
  const avertissements: string[] = [];
  if (!code) erreurs.push("Pas de programme dans la réponse : colle toute la réponse de Claude, ou seulement le programme (avec setup() et loop()).");
  else {
    if (!/\bvoid\s+setup\s*\(/.test(code) || !/\bvoid\s+loop\s*\(/.test(code)) erreurs.push("Le programme n'a pas de setup() et loop().");
    const type = carteProgrammable(p)?.type;
    // sur une Wemos ou une NodeMCU, le code peut écrire « D5 » : la bibliothèque le traduit en GPIO14
    const numero = (x: string) => (type === "esp8266" && GPIO_ESP8266[x.toUpperCase()]?.toString()) || x.toUpperCase();
    const br = brochesProgramme(p);
    const absentes = br.filter((b) => b.role !== "i2c" && b.role !== "serie" && !code.includes(b.constante));
    if (absentes.length) avertissements.push(`Broches du schéma absentes du programme : ${absentes.map((b) => `${b.constante} (${b.broche})`).join(", ")}. À vérifier.`);
    for (const b of br) {
      const m = new RegExp(`\\b${b.constante}\\s*=\\s*([AD]?\\d+)`).exec(code);
      if (m && numero(m[1]!) !== b.arduino.toUpperCase()) avertissements.push(`${b.constante} vaut ${m[1]} dans le programme, mais ${b.arduino} sur le schéma : corrige le programme.`);
    }
    const ledCarte = type === "esp8266" || type === "esp32" ? "2" : "13";
    const permis = new Set(br.map((b) => b.arduino.toUpperCase()));
    const litteraux = [...code.matchAll(/\b(?:pinMode|digitalWrite|digitalRead|analogRead|analogWrite|tone)\s*\(\s*([AD]?\d+)\b/g)].map((m) => m[1]!).filter((x) => !permis.has(numero(x)) && numero(x) !== ledCarte).map((x) => x.toUpperCase());
    if (litteraux.length) avertissements.push(`Broches écrites en chiffres qui ne sont pas au schéma : ${[...new Set(litteraux)].join(", ")}.`);
  }
  const horsCode = seul ? "" : texte.replace(/```[\s\S]*?```/g, "");
  // la ligne « Bibliothèques : » hors du code, sinon celle d'un commentaire du programme
  const ligne = (/biblioth[èe]ques?\s*:\s*(.+)/i.exec(horsCode) ?? /biblioth[èe]ques?[^:\n]*:\s*(.+)/i.exec(code ?? ""))?.[1]?.replace(/\*\/.*$/, "").replace(/\.\s.*$/, "").replace(/\.$/, "") ?? "";
  const bibliotheques = /^\s*aucune/i.test(ligne) ? [] : ligne.split(/[;,]| et /).map((x) => x.replace(/[*`_]/g, "").trim()).filter((x) => x && x.length < 80);
  const conseils = horsCode.trim();
  return { ok: !erreurs.length, ...(code ? { code } : {}), bibliotheques, conseils, erreurs, avertissements };
}

export function enregistrerProgramme(p: Projet, code: string, bibliotheques: string[], par: "ia" | "membre", date = new Date()): void {
  const carte = carteProgrammable(p);
  p.programme = { carte: carte?.nom ?? "carte programmable", code: code.slice(0, 200000), bibliotheques: bibliotheques.slice(0, 20), par, date: date.toISOString() };
  p.historique.push({ date: date.toISOString(), etape: "programmation", action: par === "ia" ? "Programme écrit par Claude" : "Programme modifié par le membre", par });
}

export const PREPARER_IDE = "Carte et port choisis dans l'IDE Arduino";
export const TEST_DE_VIE = "Test de vie téléversé : la LED de la carte clignote, le moniteur série répond";
export const PROGRAMME_TELEVERSE = "Programme complet téléversé sans erreur";

export function controlesProgrammation(p: Projet): string[] {
  return [PREPARER_IDE, TEST_DE_VIE, PROGRAMME_TELEVERSE, ...p.besoins.fonctions.filter((f) => f.trim()).map((f) => `Fonction testée : ${f.trim()}`)];
}

/** Coche un contrôle de l'étape 7. */
export const cocherProgrammation = (p: Projet, libelle: string, ok: boolean) => cocher(p, libelle, ok, "programmation");

