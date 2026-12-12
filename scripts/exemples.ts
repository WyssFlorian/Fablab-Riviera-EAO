// Construit les projets d'exemple de la page d'accueil, remplis jusqu'à l'étape 6 « Montage et tests »
// (pré-étude, pièces, schéma, carte placée et routée, contrôles des étapes 4 et 5 cochés) pour tester sans tout ressaisir.
// Usage : node scripts/exemples.ts  (écrit exemples/exemple-1-*.json et exemples/exemple-2-*.json)
// Demandes de Florian, 5.12.2026 et 12.12.2026 (« jusqu'à la phase montage »).
import { readFileSync, writeFileSync } from "node:fs";
import type { Broche, Composant, Net, Projet } from "../src/lib/projet.ts";
import { validerProjet } from "../src/lib/projet.ts";
import { IMPRESSION, ISOLEMENT_SECTEUR, changerFaces, doubleFaceConseillee, placerEtRouter } from "../src/lib/etape-carte.ts";
import { cocher, controlerERC } from "../src/lib/schema.ts";
import { concerneSecteur } from "../src/lib/pre-etude.ts";
import { CONTROLES_CNC } from "../src/lib/gcode.ts";
import { controlerDRC } from "../src/lib/drc.ts";

const DATE = "2026-12-05T08:00:00Z";
const ici = (f: string) => new URL(`../exemples/${f}`, import.meta.url);

type T = Broche["type"];
const b = (numero: string, nom: string, type: T = "passive"): Broche => ({ numero, nom, type });
const deux = (): Broche[] => [b("1", "1"), b("2", "2")];
const stock = (ref: string, designation: string, inventaire_id: string, broches: Broche[], valeur?: string, quantite = 1): Composant => ({
  ref, designation, ...(valeur ? { valeur } : {}), quantite, source: "inventaire", inventaire_id, broches,
});
const web = (ref: string, designation: string, broches: Broche[], valeur?: string): Composant => ({
  ref, designation, ...(valeur ? { valeur } : {}), quantite: 1, source: "web", broches,
});

/** LM3914 : broche 1 = LED1, 18…10 = LED2…LED10. */
function lm3914(ref: string): Composant {
  const br = [b("1", "L1", "sortie"), b("2", "V-", "masse"), b("3", "V+", "alimentation"), b("4", "RLO", "entree"), b("5", "SIG", "entree"),
    b("6", "RHI", "entree"), b("7", "REFOUT", "sortie"), b("8", "REFADJ", "entree"), b("9", "MODE", "entree")];
  for (let i = 10; i <= 18; i++) br.push(b(String(i), `L${20 - i}`, "sortie"));
  return { ...web(ref, "Pilote de barre de LED LM3914 (DIP-18)", br, "LM3914N"), fiche_technique: "https://www.ti.com/lit/ds/symlink/lm3914.pdf" };
}

/** Barre de 10 LED : anodes 1 à 10, cathodes 20 à 11 (segment i : anode i, cathode 21 - i). */
function barre(ref: string, couleur: string): Composant {
  const br: Broche[] = [];
  for (let i = 1; i <= 10; i++) br.push(b(String(i), `A${i}`));
  for (let i = 11; i <= 20; i++) br.push(b(String(i), `K${21 - i}`));
  return stock(ref, `Barre de 10 LED (bargraph) ${couleur}`, "at-139-barres-de-led-bargraph", br);
}

function thermostat(): Projet {
  const composants: Composant[] = [
    stock("J1", "Embase jack DC 5,5 × 2,1 mm pour circuit imprimé", "v2-t3-157", [b("1", "+5V", "alimentation"), b("2", "GND", "masse"), b("3", "SW", "non_connectee")]),
    stock("SW1", "Interrupteur à levier miniature ON-OFF", "v2-t3-168", [b("1", "1"), b("2", "2"), b("3", "3", "non_connectee")]),
    stock("C1", "Condensateur électrolytique 470 µF 16 V", "v2-t2-048", [b("1", "+"), b("2", "-")], "470 µF"),
    stock("C2", "Condensateur céramique", "v2-t2-145", deux(), "100 nF"),
    stock("TH1", "Thermistance NTC 10 kΩ (B 3950)", "v2-t2-058", deux(), "10 kΩ"),
    stock("R1", "Résistance 1/4 W", "v2-t2-094", deux(), "2,2 kΩ"),
    stock("R2", "Résistance 1/4 W", "v2-t2-090", deux(), "1 kΩ"),
    stock("R3", "Résistance 1/4 W", "v2-t2-088", deux(), "680 Ω"),
    stock("R4", "Résistance 1/4 W", "v2-t2-090", deux(), "1 kΩ"),
    stock("R5", "Résistance 1/4 W", "v2-t2-125", deux(), "1 MΩ"),
    stock("R6", "Résistance 1/4 W", "v2-t2-086", deux(), "470 Ω"),
    stock("RV1", "Potentiomètre rotatif à axe, linéaire", "v2-t2-069", [b("1", "1"), b("2", "curseur"), b("3", "3")], "10 kΩ"),
    lm3914("U1"),
    { ...lm3914("U2"), broches: lm3914("U2").broches!.map((x) => (x.numero === "9" ? { ...x, type: "non_connectee" as const } : x)) },
    { ...web("U3", "Double ampli-op LM358 (DIP-8)", [b("1", "OUTA", "sortie"), b("2", "INA-", "entree"), b("3", "INA+", "entree"), b("4", "GND", "masse"),
      b("5", "INB+", "entree"), b("6", "INB-", "entree"), b("7", "OUTB", "sortie"), b("8", "V+", "alimentation")], "LM358N"), fiche_technique: "https://www.ti.com/lit/ds/symlink/lm358.pdf" },
    { ...stock("XS1", "Support de circuit intégré DIP-18", "v2-t4-206", [], undefined, 2), broches: undefined },
    { ...stock("XS2", "Support de circuit intégré DIP-18", "v2-t4-206", []), broches: undefined },
    { ...stock("XS3", "Support de circuit intégré DIP-8", "v2-t4-206", []), broches: undefined },
    barre("D2", "verte (température)"),
    barre("D3", "jaune (seuil)"),
    stock("Q1", "Transistor BC337 NPN 800 mA (TO-92)", "at-012-transistor-bc337", [b("C", "C"), b("B", "B", "entree"), b("E", "E")], "BC337"),
    stock("D1", "Diode 1N4007 (roue libre du ventilateur)", "at-112-diode-1n4007", [b("A", "A"), b("K", "K")], "1N4007"),
    stock("J2", "Barrette mâle 3 broches 2,54 mm (prise du ventilateur)", "v2-t4-214", [b("1", "GND-"), b("2", "+5V"), b("3", "TACHY", "non_connectee")]),
    { ref: "M1", designation: "Ventilateur de PC 5 V 40 × 40 mm (prise 3 fils)", quantite: 1, source: "web" },
    { ref: "U4", designation: "Boîtier imprimé en 3D", quantite: 1, source: "a_definir" },
  ];
  for (const c of composants) if (c.broches === undefined) delete c.broches;
  const n = (nom: string, classe: Net["classe"], ...x: string[]): Net => ({
    nom, classe, connexions: x.map((s) => { const [ref, broche] = s.split("."); return { ref: ref!, broche: broche! }; }),
  });
  const nets: Net[] = [
    n("VIN", "alimentation", "J1.1", "SW1.1"),
    n("+5V", "alimentation", "SW1.2", "C1.1", "C2.1", "TH1.1", "U1.3", "U1.9", "U2.3", "U3.8", "J2.2", "D1.K",
      ...Array.from({ length: 10 }, (_, i) => `D2.${i + 1}`), ...Array.from({ length: 10 }, (_, i) => `D3.${i + 1}`)),
    n("GND", "masse", "J1.2", "C1.2", "C2.2", "R1.2", "R3.2", "R4.2", "RV1.3", "U1.2", "U1.4", "U2.2", "U2.4", "U3.4", "U3.5", "Q1.E"),
    n("VTEMP", "signal", "TH1.2", "R1.1", "U1.5", "U3.3", "R5.1"),
    n("VREF", "signal", "U1.7", "U1.6", "R2.1", "RV1.1", "U2.6"),
    n("REFADJ1", "signal", "U1.8", "R2.2", "R3.1"),
    n("REFADJ2", "signal", "U2.8", "R4.1", "U2.7"),
    n("VSEUIL", "signal", "RV1.2", "U2.5", "U3.2"),
    n("CMP", "signal", "U3.1", "R5.2", "R6.1"),
    n("BASE", "signal", "R6.2", "Q1.B"),
    n("VENT-", "signal", "Q1.C", "J2.1", "D1.A"),
    n("SUIVEUR", "signal", "U3.6", "U3.7"),
  ];
  // cathodes des barres vers les sorties des LM3914
  const sortie = (seg: number) => (seg === 1 ? "1" : String(20 - seg));
  for (let seg = 1; seg <= 10; seg++) {
    nets.push(n(`T${seg}`, "signal", `U1.${sortie(seg)}`, `D2.${21 - seg}`));
    nets.push(n(`S${seg}`, "signal", `U2.${sortie(seg)}`, `D3.${21 - seg}`));
  }
  const p: Projet = {
    format: "fablab-riviera-eao",
    version: "0.1.0",
    meta: { id: "exemple-thermostat-ventilateur-0002", titre: "Thermostat à ventilateur (exemple intermédiaire)", auteur: "Fablab-Riviera", cree_le: DATE, modifie_le: DATE, mode: "debutant", moteur: "navigateur" },
    besoins: {
      description: "Mesurer la température avec une sonde NTC simple, l'afficher sur une barre de LED, régler un seuil avec un potentiomètre (affiché sur une seconde barre de LED), et enclencher un petit ventilateur de PC 5 V branché sur la carte quand la température dépasse le seuil. Alimentation 5 V 2 A par jack coaxial, avec interrupteur marche/arrêt.",
      fonctions: [
        "Mesurer la température (thermistance NTC 10 kΩ)",
        "Afficher la température sur une barre de 10 LED",
        "Régler le seuil d'enclenchement avec un potentiomètre, affiché sur une seconde barre de 10 LED",
        "Enclencher le ventilateur 5 V par un transistor quand la température dépasse le seuil",
        "Alimenter la carte en 5 V 2 A par un jack coaxial 5,5 × 2,1 mm, avec interrupteur marche/arrêt",
      ],
      contraintes: { alimentation: "Bloc secteur 5 V 2 A, fiche coaxiale 5,5 × 2,1 mm (centre +)", tension_v: 5, largeur_max_mm: 100, hauteur_max_mm: 80, faces: 1 },
      questions_reponses: [
        { question: "Quelle plage de température veux-tu afficher ?", reponse: "De 0 à environ 55 °C, c'est pour un petit boîtier (à confirmer à l'essai)." },
        { question: "Le ventilateur doit-il varier en vitesse ?", reponse: "Non, tout ou rien suffit." },
        { question: "La sonde est-elle sur la carte ?", reponse: "Oui, une thermistance NTC 10 kΩ soudée sur la carte." },
        { question: "Microcontrôleur ?", reponse: "Non : circuit analogique (LM3914 et LM358), sans programmation." },
      ],
    },
    composants,
    netlist: { nets },
    carte: { faces: 1, largeur_mm: 100, hauteur_mm: 80, placements: [], pistes: [] },
    fabrication: { fichiers: [] },
    verifications: [
      { etape: "pieces", statut: "a_verifier", message: "LM3914 et LM358 : pas dans l'inventaire public, à commander (bouton « Pièce commandée »)." },
      { etape: "schema", statut: "a_verifier", message: "Échelle des barres : 0 à 2,1 V (référence du LM3914 réglée par R2 et R3), soit environ 0 à 55 °C avec R1 = 2,2 kΩ. À confirmer à l'essai." },
      { etape: "schema", statut: "a_verifier", message: "Barre du seuil (D3) en mode point : broche MODE du second LM3914 laissée libre." },
      { etape: "schema", statut: "a_verifier", message: "Courant des LED ≈ 12 mA par segment (R2, R4 = 1 kΩ). Vérifier le brochage de la barre de LED avec sa fiche technique." },
      { etape: "schema", statut: "a_verifier", message: "Ventilateur : vérifier qu'il consomme moins de 300 mA (BC337 avec 470 Ω en base) et le sens de la prise 3 fils." },
    ],
    historique: [
      { date: DATE, etape: "pre-etude", action: "Projet d'exemple créé", par: "membre" },
      { date: DATE, etape: "pieces", action: "Liste de pièces de l'exemple", par: "membre" },
      { date: DATE, etape: "schema", action: "Schéma de l'exemple", par: "membre" },
    ],
  };
  return p;
}

function temoin(): Projet {
  const p = JSON.parse(readFileSync(ici("projet-exemple.json"), "utf8")) as Projet;
  p.meta.titre = "Témoin LED sur pile 9 V (exemple simple)";
  return p;
}

let erreurs = 0;
for (const [fichier, p] of [["exemple-1-temoin-led.json", temoin()], ["exemple-2-thermostat-ventilateur.json", thermostat()]] as const) {
  placerEtRouter(p, undefined, new Date(DATE));
  // trop de ponts à souder : la page propose la double face, l'exemple la prend
  if (doubleFaceConseillee(p)) changerFaces(p, 2, new Date(DATE));
  // étapes 4 et 5 faites : carte imprimée à l'échelle 1, fraisage contrôlé ; l'étape 6 reste à faire
  cocher(p, IMPRESSION, true, "carte");
  if (concerneSecteur(p)) cocher(p, ISOLEMENT_SECTEUR, true, "carte");
  for (const [cle, libelle] of Object.entries(CONTROLES_CNC)) if (cle !== "goupilles" || p.carte.faces === 2) cocher(p, libelle, true, "cnc");
  p.historique.push(
    { date: DATE, etape: "carte", action: "Carte imprimée à l'échelle 1 et contrôlée (exemple)", par: "membre" },
    { date: DATE, etape: "cnc", action: "Carte gravée, percée et détourée sur la Wegstr (exemple)", par: "membre" },
  );
  const v = validerProjet(p);
  const erc = controlerERC(p);
  const drc = controlerDRC(p);
  console.log(`${fichier} : ${p.composants.length} composants, ${p.netlist.nets.length} nets, carte ${p.carte.largeur_mm} × ${p.carte.hauteur_mm} mm, ${p.carte.pistes.length} pistes, ${p.carte.ponts?.length ?? 0} ponts, ${p.carte.faces} face(s)`);
  for (const e of v.erreurs) console.log(`  schéma JSON : ${e}`);
  for (const e of erc) console.log(`  ERC ${e.niveau} : ${e.message}`);
  for (const e of drc.filter((x) => x.niveau === "erreur")) console.log(`  DRC : ${e.message}`);
  erreurs += v.erreurs.length;
  writeFileSync(ici(fichier), JSON.stringify(p, null, 2) + "\n");
}
process.exit(erreurs ? 1 : 0);
