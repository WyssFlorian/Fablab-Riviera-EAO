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
    phase: "Phase 1",
  },
  {
    id: "pieces",
    numero: 2,
    titre: "Recherche de pièces",
    resume: "Le logiciel cherche d'abord dans le stock du Fablab, puis sur internet pour ce qui manque.",
    astuce: "Une pièce du stock est disponible tout de suite et ne coûte rien : accepte-la si elle convient.",
    controles: ["Chaque composant a une source", "Fiches techniques liées", "Pièces à commander listées"],
    phase: "Phase 2",
  },
  {
    id: "schema",
    numero: 3,
    titre: "Schéma électronique",
    resume: "L'IA propose le schéma à partir des besoins et des fiches techniques ; des contrôles automatiques le vérifient.",
    astuce: "Vérifie que chaque masse (GND) est bien reliée : c'est l'oubli le plus fréquent.",
    controles: ["Toutes les broches déclarées, GND compris", "Aucun avertissement du contrôle", "Valeurs des résistances relues"],
    phase: "Phase 3a",
  },
  {
    id: "carte",
    numero: 4,
    titre: "Carte et Gerber",
    resume: "Placement des composants, routage simple face (double face si trop de ponts) et fichiers Gerber.",
    astuce: "Imprime la carte à l'échelle 1 et pose tes composants dessus avant de graver.",
    controles: ["Écart entre pistes ≥ 0,4 mm", "Pistes de puissance ≥ 0,9 mm", "Contrôle DRC sans erreur"],
    phase: "Phase 3b",
  },
  {
    id: "cnc",
    numero: 5,
    titre: "Fraisage CNC",
    resume: "Le G-code est calculé par la page avec les réglages éprouvés de la Wegstr, puis tu es guidé·e fichier par fichier (double face : trous de repère et retournement).",
    astuce: "Refais le zéro Z au palpeur après chaque changement d'outil, sans toucher à X0 Y0.",
    controles: ["Plaque collée à plat, cuivre en haut", "Relevé de surface avant l'isolation", "Avance jamais au-delà de 170 mm/min"],
    phase: "Phase 3c",
  },
  {
    id: "montage",
    numero: 6,
    titre: "Montage et tests",
    resume: "Ordre de soudure, puis contrôles au multimètre des points critiques avant la première mise sous tension.",
    astuce: "Avant de brancher, mesure la résistance entre l'alimentation et la masse : elle ne doit pas être nulle.",
    controles: ["Pas de court-circuit alimentation-masse", "Sens des composants polarisés", "Continuité des masses"],
    phase: "Phase 3d",
  },
  {
    id: "programmation",
    numero: 7,
    titre: "Programmation",
    resume: "Le code de départ pour l'Arduino, l'ESP ou le PIC, adapté aux broches de ta carte.",
    astuce: "Téléverse d'abord un programme qui fait clignoter une LED : tu sais alors que la carte est vivante.",
    controles: ["Broches du code = broches du schéma", "Carte et port choisis dans l'IDE", "Premier test réussi"],
    phase: "Phase 3e",
  },
  {
    id: "boitier",
    numero: 8,
    titre: "Boîtier imprimé ou du commerce",
    resume: "Tu choisis : un boîtier imprimé en 3D, que Claude adapte à ta carte (taille, ouvertures pour les prises et boutons, fixation) et dont la page calcule le fichier 3MF, ou un boîtier du commerce à commander.",
    astuce: "Mesure tes prises et boutons au pied à coulisse et ajoute un peu de jeu : une ouverture trop juste ne laisse pas passer le câble.",
    controles: [
      "Dimensions intérieures = carte + composants les plus hauts + jeu",
      "Ouvertures alignées sur les connecteurs et boutons",
      "Secteur 230 V : boîtier fermé, aucune partie sous tension accessible",
      "Aperçu 3D vérifié avant l'impression",
    ],
    phase: "Phase 3f",
  },
];
