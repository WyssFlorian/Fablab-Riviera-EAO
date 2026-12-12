// Les sept étapes du logiciel, dans l'ordre où un·e membre les parcourt.
import type { Etape } from "./lib/projet.ts";

export interface ModuleEAO {
  id: Etape;
  numero: number;
  titre: string;
  resume: string;
  /** Mode débutant : un conseil concret, au tutoiement. */
  astuce: string;
  /** Mode confirmé : ce qu'on contrôle avant de passer à la suite. */
  controles: string[];
  /** « Comment ça marche ? » : trois ou quatre phrases courtes, dans l'ordre où l'on fait les choses. */
  aide: string[];
  /** Phase du plan de réalisation qui livre ce module. */
  phase: string;
}

export const MODULES: ModuleEAO[] = [
  {
    id: "pre-etude",
    numero: 1,
    titre: "Pré-étude",
    resume: "Tu décris ton besoin avec tes mots ; l'IA te pose les questions utiles et en tire un cahier des charges.",
    astuce: "Commence par ce que la carte doit faire (« allumer une LED quand il fait nuit »), pas par les composants.",
    controles: ["Alimentation et tension connues", "Dimensions maximales fixées", "Fonctions listées et validées"],
    aide: [
      "Réponds aux questions une par une avec tes mots ; « Précédent » et « Suivant » te permettent de revenir en arrière.",
      "Tes réponses remplissent le cahier des charges au fur et à mesure.",
      "Fais relire le tout par Claude : il te pose les questions qui manquent (copier-coller vers claude.ai si l'IA n'est pas branchée).",
      "Passe aux pièces quand l'alimentation, la taille et les fonctions sont claires.",
    ],
    phase: "Phase 1",
  },
  {
    id: "pieces",
    numero: 2,
    titre: "Recherche de pièces",
    resume: "Le logiciel cherche d'abord dans le stock du Fablab, puis sur internet pour ce qui manque.",
    astuce: "Une pièce du stock est disponible tout de suite et ne coûte rien : accepte-la si elle convient.",
    controles: ["Chaque composant a une source", "Fiches techniques liées", "Pièces à commander listées"],
    aide: [
      "Lance la recherche : les pièces du stock du Fablab sortent en premier, avec leur tiroir et leur photo.",
      "« Remplacer » propose une autre pièce du stock ; « Compléter » ajoute une info manquante (dimensions, référence, photo).",
      "Ce qui n'est pas dans le stock passe en « à commander », avec un lien si tu en as un.",
      "Les tiroirs privés (P1, P2) ne sont proposés qu'avec l'accord de leur propriétaire.",
    ],
    phase: "Phase 2",
  },
  {
    id: "schema",
    numero: 3,
    titre: "Schéma électronique",
    resume: "L'IA propose le schéma à partir des besoins et des fiches techniques ; des contrôles automatiques le vérifient.",
    astuce: "Vérifie que chaque masse (GND) est bien reliée : c'est l'oubli le plus fréquent.",
    controles: ["Toutes les broches déclarées, GND compris", "Aucun avertissement du contrôle", "Valeurs des résistances relues"],
    aide: [
      "Claude propose les liaisons entre les pièces à partir du cahier des charges et des fiches techniques.",
      "La page contrôle chaque liaison (broches oubliées, masse, alimentation) et dessine le schéma.",
      "Corrige les avertissements, puis relis les valeurs (résistances, condensateurs) avant de passer à la carte.",
      "En 230 V, fusible, terre et contrôle par un membre expérimenté sont ajoutés d'office.",
    ],
    phase: "Phase 3a",
  },
  {
    id: "carte",
    numero: 4,
    titre: "Carte et Gerber",
    resume: "Placement des composants, routage simple face (double face si trop de ponts) et fichiers Gerber.",
    astuce: "Imprime la carte à l'échelle 1 et pose tes composants dessus avant de graver.",
    controles: ["Écart entre pistes ≥ 0,4 mm", "Pistes de puissance ≥ 0,9 mm", "Contrôle DRC sans erreur"],
    aide: [
      "La page place les composants puis trace les pistes côté cuivre ; un croisement impossible devient un pont (fil à souder).",
      "Au-delà de 3 ponts, elle propose la double face, avec deux trous de repère pour retourner la plaque.",
      "Le contrôle DRC vérifie largeurs et écarts ; corrige jusqu'à zéro erreur.",
      "Imprime la carte à l'échelle 1, pose tes composants dessus, puis télécharge les fichiers Gerber.",
    ],
    phase: "Phase 3b",
  },
  {
    id: "cnc",
    numero: 5,
    titre: "Fraisage CNC",
    resume: "Le G-code est calculé par la page avec les réglages éprouvés de la Wegstr, puis tu es guidé·e fichier par fichier (double face : trous de repère et retournement).",
    astuce: "Refais le zéro Z au palpeur après chaque changement d'outil, sans toucher à X0 Y0.",
    controles: ["Plaque collée à plat, cuivre en haut", "Relevé de surface avant l'isolation", "Avance jamais au-delà de 170 mm/min"],
    aide: [
      "La page calcule un fichier de G-code par outil : isolation, perçage (un fichier par foret), détourage.",
      "Fixe la plaque bien à plat, cuivre en haut, et fais le zéro X Y puis Z au palpeur.",
      "Lance les fichiers dans l'ordre indiqué ; refais seulement le zéro Z après chaque changement d'outil.",
      "En double face : perce les trous de repère, retourne la plaque sur les goupilles, puis grave l'autre côté (méthode à confirmer par essai).",
    ],
    phase: "Phase 3c",
  },
  {
    id: "montage",
    numero: 6,
    titre: "Montage et tests",
    resume: "Ordre de soudure, puis contrôles au multimètre des points critiques avant la première mise sous tension.",
    astuce: "Avant de brancher, mesure la résistance entre l'alimentation et la masse : elle ne doit pas être nulle.",
    controles: ["Pas de court-circuit alimentation-masse", "Sens des composants polarisés", "Continuité des masses"],
    aide: [
      "Tu soudes dans l'ordre indiqué : des pièces les plus basses aux plus hautes.",
      "Avant de brancher, tu mesures au multimètre : pas de court-circuit entre alimentation et masse, sens des pièces polarisées.",
      "Première mise sous tension avec une alimentation limitée en courant si possible (à confirmer selon le matériel de l'atelier).",
      "Sur le 230 V, un membre expérimenté refait les contrôles avec toi et inscrit son nom avant la première mise sous tension.",
      "À la fin, tu confirmes les pièces prises dans les tiroirs : le Fablab sait quoi racheter.",
    ],
    phase: "Phase 3d",
  },
  {
    id: "programmation",
    numero: 7,
    titre: "Programmation",
    resume: "Le code de départ pour l'Arduino, l'ESP ou le PIC, adapté aux broches de ta carte.",
    astuce: "Téléverse d'abord un programme qui fait clignoter une LED : tu sais alors que la carte est vivante.",
    controles: ["Broches du code = broches du schéma", "Carte et port choisis dans l'IDE", "Premier test réussi"],
    aide: [
      "La page te donne un programme de départ dont les broches sont celles de ton schéma.",
      "Choisis la carte et le port dans l'IDE, puis téléverse un premier test (LED qui clignote).",
      "Ajoute ensuite les fonctions une par une, en testant à chaque fois.",
    ],
    phase: "Phase 3e",
  },
  {
    id: "boitier",
    numero: 8,
    titre: "Boîtier imprimé ou du commerce",
    resume: "Tu choisis : un boîtier imprimé en 3D, dessiné d'après ta carte montée (ouvertures pour l'écran, les boutons et les prises, couvercle vissé sur inserts laiton), dont la page calcule le fichier 3MF, ou un boîtier du commerce à commander.",
    astuce: "Mesure ta carte montée et tes prises au pied à coulisse : une ouverture trop juste ne laisse pas passer la fiche.",
    controles: [
      "Carte montée mesurée au pied à coulisse",
      "Ouvertures alignées sur les connecteurs et boutons",
      "Secteur 230 V : boîtier fermé, aucune partie sous tension accessible",
      "Aperçu 3D vérifié avant l'impression",
    ],
    aide: [
      "Tu choisis entre un boîtier imprimé en 3D et un boîtier du commerce.",
      "Tu mesures ta carte montée : longueur, largeur, pièce la plus haute, ce qui dépasse dessous.",
      "Tu choisis la forme : boîte simple aux angles arrondis, ou une forme particulière à décrire.",
      "Sur l'esquisse, tu fais glisser l'écran, les boutons et les prises là où tu les veux.",
      "Tu vérifies l'aperçu 3D, puis tu télécharges le fichier 3MF : fond et couvercle, à ouvrir dans le logiciel de tranchage.",
    ],
    phase: "Phase 3f",
  },
];
