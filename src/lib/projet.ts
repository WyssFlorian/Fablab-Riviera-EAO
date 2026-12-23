// Format de projet commun Fablab-Riviera EAO.
// Le même fichier JSON est lu et écrit par le moteur du navigateur et par le moteur robuste (Python).
import Ajv, { type ErrorObject } from "ajv";
import schema from "../../schema/projet-eao.schema.json" with { type: "json" };
import type { CotesFacade } from "./facade.ts";
import type { EmpreinteKicad } from "./kicad.ts";

export const FORMAT = "fablab-riviera-eao";
export const VERSION_FORMAT = "0.1.0";

export type Mode = "debutant" | "confirme";
export type Moteur = "navigateur" | "robuste";
export type Etape = "pre-etude" | "pieces" | "schema" | "carte" | "cnc" | "montage" | "programmation" | "boitier";

export interface Broche {
  numero: string;
  nom: string;
  type?: "entree" | "sortie" | "bidirectionnelle" | "alimentation" | "masse" | "passive" | "non_connectee";
}

export interface Composant {
  ref: string;
  designation: string;
  /** « schema » : ajoutée par l'étape schéma (retirée quand on réinitialise le schéma). */
  origine?: "schema";
  /** Étape 4 : « fils » = pièce déportée, reliée à la carte par des fils (via un bornier) ; absent = choix par défaut de la page. */
  pose?: "carte" | "fils";
  valeur?: string;
  empreinte?: string;
  broches?: Broche[];
  quantite: number;
  source: "inventaire" | "web" | "a_definir";
  inventaire_id?: string;
  lien?: string;
  fiche_technique?: string;
  /** Numéro exact de l'article (fabricant). */
  reference?: string;
  /** Dimensions lues sur la fiche technique ou la page de commande (carte et boîtier). */
  dimensions?: Dimensions;
  /** Points de montage électriques (broches, connecteurs) et trous de fixation, repris de l'inventaire. */
  montage?: Montage;
  /** Cotes de façade (pièce qui sort du boîtier) : saisies par le membre ou lues par Claude dans la fiche technique. */
  facade?: CotesFacade;
  /** Empreinte de la bibliothèque officielle KiCad (reprise de la fiche, ou trouvée à l'ajout de la pièce). */
  kicad?: EmpreinteKicad;
  /** Pièce commandée : lien de la commande (privé), quantité, statut. */
  commande?: { lien?: string; quantite_commandee: number; statut: string };
  /** Compléments saisis pour une pièce du stock. */
  stock?: { quantite?: string; emplacement?: string };
}

export interface Dimensions {
  longueur_mm?: number;
  largeur_mm?: number;
  hauteur_mm?: number;
  pas_mm?: number;
  entraxe_rangees_mm?: number;
  diametre_percage_mm?: number;
}

/**
 * Points de montage d'une pièce (format convenu entre l'EAO et le projet Inventaire), en mm, vue de dessus
 * côté composants : origine = centre de la broche 1, axe x le long de la première rangée, y vers le bas
 * (repère des empreintes de la carte). Le corps de la pièce reste dans « dimensions ».
 */
export interface Montage {
  broches: BrocheMontage[];
  /** Pas des broches (mm). */
  pas_mm?: number;
  /** Trous de fixation mécanique (vis). */
  fixations?: { x: number; y: number; diametre: number }[];
}

export interface BrocheMontage {
  /** Numéro de la broche sur la fiche technique (« 1 », « 2 »…). */
  nom: string;
  /** Rôle de la broche sur la fiche technique (IN, GND, C, B, E…), si connu. */
  fonction?: string;
  x: number;
  y: number;
  /** Perçage conseillé (mm). */
  percage?: number;
}

export interface Net {
  nom: string;
  classe?: "signal" | "alimentation" | "masse";
  connexions: { ref: string; broche: string }[];
}

export interface Verification {
  etape: Etape;
  statut: "a_verifier" | "ok" | "probleme";
  message: string;
}

export interface Projet {
  format: typeof FORMAT;
  version: string;
  meta: {
    id: string;
    titre: string;
    auteur?: string;
    cree_le: string;
    modifie_le: string;
    mode: Mode;
    moteur: Moteur;
    /** Choisi au début du projet : calculer sur le PC de l'atelier (mode robuste) dès qu'il répond. */
    pc_atelier?: boolean;
  };
  besoins: {
    description: string;
    fonctions: string[];
    contraintes: {
      alimentation?: string;
      tension_v?: number;
      largeur_max_mm?: number;
      hauteur_max_mm?: number;
      faces?: 1 | 2;
      budget_chf?: number;
      remarques?: string;
    };
    questions_reponses: { question: string; reponse: string }[];
  };
  composants: Composant[];
  netlist: { nets: Net[] };
  carte: {
    faces: 1 | 2;
    largeur_mm?: number;
    hauteur_mm?: number;
    /** Format de la carte : auto (par défaut) = au plus juste autour des composants, à `marge_mm` du bord ; sinon taille fixe. */
    format?: { auto: boolean; marge_mm?: number };
    /** Trous de fixation Ø 3,1 mm aux 4 coins (vis M3) ; positions : trousFixation() de carte.ts. */
    trous_fixation?: boolean;
    placements: { ref: string; x: number; y: number; rotation?: number; face?: "dessus" | "dessous" }[];
    pistes: { net: string; largeur_mm: number; face?: "dessus" | "dessous"; points: [number, number][] }[];
    /** Fils (straps) à souder quand une liaison ne passe pas en simple face. */
    ponts?: { net: string; de: [number, number]; a: [number, number]; trou_de?: boolean; trou_a?: boolean }[];
    regles?: { piste_mm?: number; piste_alim_mm?: number; ecart_mm?: number; ecart_secteur_mm?: number; marge_bord_mm?: number };
  };
  fabrication: {
    fichiers: { nom: string; type: "gerber" | "excellon" | "gcode" | "3mf" | "pdf" | "autre"; outil?: string; contenu?: string }[];
    /** Réglages d'usinage Wegstr modifiés par le membre ; les absents reprennent les valeurs éprouvées. */
    reglages_cnc?: Partial<Record<"v_largeur" | "iso_z" | "iso_passes" | "avance_xy" | "avance_z" | "z_securite" | "percage_z" | "fraise_detourage" | "detourage_z" | "detourage_passe" | "attache_largeur" | "attache_z" | "repere_marge" | "repere_diametre" | "repere_z", number>>;
  };
  /** Boîtier (étape 8) : imprimé en 3D d'après la carte montée, ou du commerce. */
  boitier?: {
    choix?: "imprime" | "commerce";
    /** Carte montée, mesurée par le membre (mm) ; confirme = mesures prises au pied à coulisse. */
    mesures?: { longueur_mm: number; largeur_mm: number; epaisseur_mm: number; dessus_mm: number; dessous_mm: number; confirme: boolean };
    forme?: "simple" | "particuliere";
    forme_demandee?: string;
    /** Forme particulière générée par la page (Florian, 13.12.2026) ; « libre » = boîte simple à reprendre en CAO. */
    modele_forme?: "galet" | "pupitre" | "pans" | "libre";
    /** Galet : rayon de l'arrondi du dessus (mm). */
    arrondi_dessus_mm?: number;
    /** Pupitre : angle du socle incliné (degrés). */
    pupitre_angle_deg?: number;
    rayon_mm?: number;
    objet?: "carte" | "appareil";
    interieur?: { largeur_mm?: number; profondeur_mm?: number; hauteur_mm?: number };
    hauteur_interieure_mm?: number;
    paroi_mm?: number;
    jeu_mm?: number;
    couvercle?: "emboite" | "visse" | "clipse" | "aucun";
    /** Fermeture du couvercle (Florian, 13.12.2026) : automatique (clips si le boîtier est trop petit pour les vis), vis ou clips. */
    fermeture?: "auto" | "vis" | "clips";
    fixation_carte?: "appuis" | "entretoises" | "glissieres" | "colle" | "aucune";
    insert?: { vis: "M2" | "M2.5" | "M3"; trou_mm?: number; profondeur_mm?: number };
    pieds?: "patins" | "aucun";
    commerce?: { reference?: string; lien?: string };
    /** Où va une pièce reliée par fils (Florian, 22.12.2026) : dans le boîtier, collée sous le couvercle, ou dehors par un câble. */
    lieux?: Record<string, "dedans" | "sous_couvercle" | "dehors">;
    /** Dimensions d'un module à loger dans le boîtier (ref = pièce de la liste), ou autre objet à loger. */
    a_loger?: { nom: string; ref?: string; longueur_mm: number; largeur_mm: number; hauteur_mm: number }[];
    /** Ouvertures, centre (x, y) en mm sur la face vue de l'extérieur, depuis son coin bas gauche. */
    ouvertures?: {
      nom: string;
      ref?: string;
      face: "avant" | "arriere" | "gauche" | "droite" | "dessus" | "dessous";
      /** « tactile » : pas de découpe, un cercle gravé au-dessus d'un capteur tactile collé dessous. */
      forme: "rectangle" | "rond" | "grille" | "tactile";
      largeur_mm: number;
      hauteur_mm: number;
      x_mm: number;
      y_mm: number;
      /** Encombrement de la pièce sous la face (mm). */
      profondeur_mm?: number;
      /** Fixation d'un module : 4 colonnes sous le couvercle (écran, vis autotaraudeuses) ou 4 trous traversants (ventilateur). */
      fixations?: { entraxe_x_mm: number; entraxe_y_mm: number; trou_mm: number; traversantes?: boolean };
      /** Câble qui sort du boîtier (sonde, moteur, ruban, alimentation) : presse-étoupe, connecteur à visser, encoche serrée par le couvercle, ou prise 230 V (mâle en entrée, avec ou sans porte-fusible ; femelle en sortie). */
      sortie?: "presse_etoupe" | "connecteur" | "encoche" | "prise_male" | "prise_male_fusible" | "prise_femelle";
      /** Diamètre du câble (mm), pour choisir le presse-étoupe ou l'encoche. */
      cable_mm?: number;
    }[];
    /**
     * Forme générée par Claude (Florian, 19.12.2026) : boîtier posé à plat (couvercle en haut, défaut) ou debout sur sa
     * face avant (le couvercle devient la façade tournée vers toi, la face arrière devient le haut).
     */
    orientation?: "a_plat" | "debout";
    /**
     * Volumes ajoutés à l'extérieur d'une face (visière, anneau, cylindre, pavé), imprimés à part et collés.
     * Centre (x_mm, y_mm) comme une ouverture ; saillie_mm = ce qui dépasse de la face.
     */
    ajouts?: {
      nom: string;
      type: "visiere" | "cylindre" | "pave" | "profil";
      face: "avant" | "arriere" | "gauche" | "droite" | "dessus" | "dessous";
      x_mm: number;
      y_mm: number;
      /** Diamètre intérieur (visière), diamètre (cylindre) ou largeur (pavé). */
      largeur_mm: number;
      /** Pavé : hauteur sur la face. */
      hauteur_mm?: number;
      saillie_mm: number;
      /** Visière : part du tour couverte, centrée vers le haut de la face (180 = demi-tube, 360 = anneau). */
      tour_deg?: number;
      /** Pièce dont l'ouverture est entourée (visière d'une LED). */
      ref?: string;
      /**
       * Profil (Florian, 22.12.2026) : contour libre [x, y] en mm autour de (x_mm, y_mm), avec trous ronds. À plat sur
       * la face, ou dressé sur elle : x le long de la face (x ou y), y = distance à la face, largeur_mm = épaisseur.
       */
      contour?: [number, number][];
      trous?: { x_mm: number; y_mm: number; diametre_mm: number }[];
      pose?: "a_plat" | "debout_x" | "debout_y";
      /** Distance entre la face et le volume (pièce réglable tenue par un bras), mm. */
      ecart_mm?: number;
      /** Assemblage sur le boîtier : collé (défaut), vissé, ou coulissant/amovible. */
      montage?: "colle" | "visse" | "libre";
    }[];
    materiau?: string;
    remarques?: string;
  };
  /** Programme de la carte (étape 7) : écrit par Claude ou par le membre, broches reprises du schéma. */
  programme?: { carte: string; code: string; bibliotheques: string[]; par: "ia" | "membre"; date: string };
  /** Instructions supplémentaires du membre pour régénérer une étape avec Claude (Florian, 13.12.2026). */
  instructions?: Partial<Record<"pieces" | "schema" | "carte" | "programmation" | "boitier", string>>;
  /** Pièces retirées du stock du Fablab (confirmées à l'étape 2 ou 6), pour ne pas les compter deux fois. */
  retraits_stock?: { date: string; etape: "pieces" | "montage"; lignes: { inventaire_id: string; quantite: number }[] }[];
  verifications: Verification[];
  historique: {
    date: string;
    etape: Etape;
    action: string;
    par: "membre" | "ia" | "moteur-navigateur" | "moteur-robuste";
  }[];
}

export interface ResultatValidation {
  valide: boolean;
  /** Erreurs bloquantes : le fichier ne respecte pas le format. */
  erreurs: string[];
  /** Points à vérifier : le fichier est lisible, mais la carte risque d'être fausse. */
  avertissements: string[];
}

const compiler = () => new Ajv({ allErrors: true, strict: true }).compile<Projet>(schema);
let compile: ReturnType<typeof compiler> | undefined;
/** Validateur du format, préparé à la première lecture d'un projet (le fil de calcul n'en a pas besoin). */
const validateur = () => (compile ??= compiler());

function maintenant(): string {
  return new Date().toISOString();
}

function nouvelId(): string {
  const c = globalThis.crypto;
  if (c && "randomUUID" in c) return c.randomUUID();
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Crée un projet vide, valide, prêt pour la pré-étude. */
export function creerProjet(titre: string, mode: Mode = "debutant"): Projet {
  const date = maintenant();
  const propre = titre.trim().slice(0, 120) || "Nouvelle carte";
  return {
    format: FORMAT,
    version: VERSION_FORMAT,
    meta: { id: nouvelId(), titre: propre, cree_le: date, modifie_le: date, mode, moteur: "navigateur" },
    besoins: { description: "", fonctions: [], contraintes: {}, questions_reponses: [] },
    composants: [],
    netlist: { nets: [] },
    carte: { faces: 1, placements: [], pistes: [] },
    fabrication: { fichiers: [] },
    verifications: [],
    historique: [{ date, etape: "pre-etude", action: "Projet créé", par: "membre" }],
  };
}

function chemin(e: ErrorObject): string {
  return e.instancePath ? e.instancePath.slice(1).replaceAll("/", " › ") : "racine du fichier";
}

/** Traduit une erreur du validateur en phrase française courte. */
export function traduireErreur(e: ErrorObject): string {
  const ou = chemin(e);
  const p = e.params as Record<string, unknown>;
  switch (e.keyword) {
    case "required":
      return `${ou} : le champ « ${String(p.missingProperty)} » manque.`;
    case "additionalProperties":
      return `${ou} : le champ « ${String(p.additionalProperty)} » n'est pas prévu par le format.`;
    case "type":
      return `${ou} : type attendu ${String(p.type)}.`;
    case "enum":
      return `${ou} : valeur non autorisée (attendu : ${(p.allowedValues as unknown[]).join(", ")}).`;
    case "const":
      return `${ou} : ce n'est pas un projet Fablab-Riviera EAO.`;
    case "pattern":
      return `${ou} : format de texte incorrect.`;
    case "minLength":
      return `${ou} : texte trop court.`;
    case "maxLength":
      return `${ou} : texte trop long.`;
    case "minItems":
      return `${ou} : liste trop courte.`;
    case "maxItems":
      return `${ou} : liste trop longue.`;
    case "minimum":
    case "exclusiveMinimum":
      return `${ou} : valeur trop petite.`;
    case "maximum":
    case "exclusiveMaximum":
      return `${ou} : valeur trop grande.`;
    default:
      return `${ou} : ${e.message ?? "valeur incorrecte"}.`;
  }
}

/** Contrôles de cohérence que le schéma ne peut pas exprimer. */
function controlerCoherence(p: Projet): { erreurs: string[]; avertissements: string[] } {
  const erreurs: string[] = [];
  const avertissements: string[] = [];

  const refs = new Map<string, Composant>();
  for (const c of p.composants) {
    if (refs.has(c.ref)) erreurs.push(`Composants : la référence ${c.ref} est utilisée deux fois.`);
    refs.set(c.ref, c);
  }

  const nomsNets = new Set<string>();
  const brochesReliees = new Map<string, string>(); // "R1:2" -> net
  for (const n of p.netlist.nets) {
    if (nomsNets.has(n.nom)) erreurs.push(`Netlist : le net ${n.nom} est déclaré deux fois.`);
    nomsNets.add(n.nom);
    for (const { ref, broche } of n.connexions) {
      const composant = refs.get(ref);
      if (!composant) {
        erreurs.push(`Netlist : le net ${n.nom} relie ${ref}, absent de la liste des composants.`);
        continue;
      }
      if (composant.broches && !composant.broches.some((b) => b.numero === broche)) {
        erreurs.push(`Netlist : ${ref} n'a pas de broche ${broche} (net ${n.nom}).`);
      }
      const cle = `${ref}:${broche}`;
      const deja = brochesReliees.get(cle);
      if (deja && deja !== n.nom) {
        erreurs.push(`Netlist : la broche ${broche} de ${ref} est dans deux nets (${deja} et ${n.nom}), donc en court-circuit.`);
      }
      brochesReliees.set(cle, n.nom);
    }
    if (n.connexions.length === 1) {
      avertissements.push(`Netlist : le net ${n.nom} ne relie qu'une seule broche.`);
    }
  }

  // Leçon de la carte du canon à flammes : une masse oubliée ne se voit pas si la broche n'est dans aucun net.
  for (const c of p.composants) {
    for (const b of c.broches ?? []) {
      if ((b.type === "masse" || b.type === "alimentation") && !brochesReliees.has(`${c.ref}:${b.numero}`)) {
        avertissements.push(`${c.ref} : la broche ${b.numero} (${b.nom}) n'est reliée à rien. À vérifier avant de graver.`);
      }
    }
  }

  for (const pl of p.carte.placements) {
    // X1, X2… : borniers ajoutés par la page pour les pièces reliées par des fils (étape 4), pas dans la liste
    if (!refs.has(pl.ref) && !/^X\d+$/.test(pl.ref)) erreurs.push(`Carte : ${pl.ref} est placé mais absent de la liste des composants.`);
  }
  for (const piste of p.carte.pistes) {
    if (!nomsNets.has(piste.net)) erreurs.push(`Carte : une piste appartient au net ${piste.net}, absent de la netlist.`);
  }
  if (p.carte.faces === 1 && p.carte.pistes.some((t) => t.face === "dessus")) {
    erreurs.push("Carte : simple face, mais une piste est placée côté dessus.");
  }

  return { erreurs, avertissements };
}

/** Valide un objet déjà décodé. */
export function validerProjet(donnees: unknown): ResultatValidation {
  const validerSchema = validateur();
  if (!validerSchema(donnees)) {
    const erreurs = (validerSchema.errors ?? []).map(traduireErreur);
    return { valide: false, erreurs: [...new Set(erreurs)].slice(0, 20), avertissements: [] };
  }
  const { erreurs, avertissements } = controlerCoherence(donnees);
  return { valide: erreurs.length === 0, erreurs, avertissements };
}

/** Lit le texte d'un fichier .json et le valide. */
export function lireProjet(texte: string): ResultatValidation & { projet?: Projet } {
  let donnees: unknown;
  try {
    donnees = JSON.parse(texte);
  } catch {
    return { valide: false, erreurs: ["Ce fichier n'est pas un JSON lisible."], avertissements: [] };
  }
  const resultat = validerProjet(donnees);
  return resultat.valide ? { ...resultat, projet: donnees as Projet } : resultat;
}

/** Sérialise le projet pour l'enregistrer, en mettant à jour la date de modification. */
export function ecrireProjet(p: Projet): string {
  const copie: Projet = { ...p, meta: { ...p.meta, modifie_le: maintenant() } };
  return JSON.stringify(copie, null, 2) + "\n";
}

/** Nom de fichier lisible pour l'enregistrement. */
export function nomFichier(p: Projet): string {
  const base = p.meta.titre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50);
  return `Fablab-Riviera-EAO-${base || "carte"}.json`;
}

// ---------------------------------------------------------------------------
// Réinitialisation d'une étape et des suivantes

/** Étapes dans l'ordre du parcours (celles qui ont des données dans le projet). */
export const ORDRE_ETAPES = ["pre-etude", "pieces", "schema", "carte", "cnc", "montage", "programmation", "boitier"] as const;
export type EtapeReinitialisable = (typeof ORDRE_ETAPES)[number];

/**
 * Remet à zéro l'étape donnée et toutes les suivantes, comme si on n'y était jamais passé : rien de ce
 * qu'elles ont produit ne reste dans le projet (pièces ajoutées par le schéma, broches, liaisons, placement,
 * pistes, fichiers, réglages, points à vérifier et cases cochées). Les étapes précédentes ne bougent pas.
 */
export function reinitialiserDepuis(p: Projet, etape: EtapeReinitialisable, date = new Date()): void {
  const depuis = ORDRE_ETAPES.indexOf(etape);
  const touchees = new Set<Etape>(ORDRE_ETAPES.slice(depuis));
  if (touchees.has("cnc")) {
    delete p.fabrication.reglages_cnc;
    p.fabrication.fichiers = p.fabrication.fichiers.filter((f) => f.type !== "gcode");
  }
  if (touchees.has("carte")) {
    p.carte = { faces: 1, placements: [], pistes: [] };
    p.fabrication = { fichiers: [] };
  }
  if (touchees.has("schema")) {
    p.netlist = { nets: [] };
    p.composants = p.composants.filter((c) => c.origine !== "schema");
    for (const c of p.composants) delete c.broches;
  }
  if (touchees.has("pieces")) p.composants = [];
  if (touchees.has("pre-etude")) p.besoins = { description: "", fonctions: [], contraintes: {}, questions_reponses: [] };
  delete p.boitier; // le boîtier (étape 8) se calcule d'après la carte
  delete p.programme; // le programme (étape 7) suit les broches du schéma
  // les étapes à venir (montage, programmation, boîtier) dépendent de tout ce qui précède
  for (const e of ["montage", "programmation", "boitier"] as Etape[]) touchees.add(e);
  p.verifications = p.verifications.filter((v) => !touchees.has(v.etape));
  p.historique.push({ date: date.toISOString(), etape, action: `Étape réinitialisée, ainsi que les suivantes`, par: "membre" });
}
