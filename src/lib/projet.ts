// Format de projet commun Fablab-Riviera EAO.
// Le même fichier JSON est lu et écrit par le moteur du navigateur et par le moteur robuste (Python).
import Ajv, { type ErrorObject } from "ajv";
import schema from "../../schema/projet-eao.schema.json" with { type: "json" };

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
  /** Pièce commandée : lien de la commande (privé), quantité, statut. */
  commande?: { lien: string; quantite_commandee: number; statut: string };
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
 * Points de montage d'une pièce, en mm, vue de dessus côté composants : origine = pastille 1,
 * x vers la droite, y vers le bas (même repère que les empreintes de la carte).
 */
export interface Montage {
  /** traversant : broches à souder ; cms : pattes en surface ; module : carte à broches ; bornier : bornes à vis ;
   *  fils : sorties par fils (pas de pastilles fixes) ; panneau : pièce de façade raccordée par cosses ou vis. */
  type: (typeof TYPES_MONTAGE)[number];
  pastilles: PastilleMontage[];
  /** Encombrement du corps, relatif à la pastille 1. */
  corps?: { x0: number; y0: number; x1: number; y1: number };
  /** Trous de fixation mécanique (vis), relatifs à la pastille 1. */
  fixations?: { x: number; y: number; diametre: number }[];
  /** fiche : cotes lues sur la fiche technique ; standard : boîtier normalisé (TO-220, DIP…) ; a_verifier : à mesurer sur la pièce. */
  precision: (typeof PRECISIONS_MONTAGE)[number];
}

export interface PastilleMontage {
  /** Numéro de la broche (1 à n). */
  n: number;
  /** Nom de la broche sur la fiche technique (VCC, GND, IN, C, B, E…). */
  nom?: string;
  x?: number;
  y?: number;
  /** Perçage conseillé (mm) ; absent pour une pièce CMS. */
  percage?: number;
}

export const TYPES_MONTAGE = ["traversant", "cms", "module", "bornier", "fils", "panneau"] as const;
export const PRECISIONS_MONTAGE = ["fiche", "standard", "a_verifier"] as const;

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
    placements: { ref: string; x: number; y: number; rotation?: number; face?: "dessus" | "dessous" }[];
    pistes: { net: string; largeur_mm: number; face?: "dessus" | "dessous"; points: [number, number][] }[];
    /** Fils (straps) à souder quand une liaison ne passe pas en simple face. */
    ponts?: { net: string; de: [number, number]; a: [number, number] }[];
    regles?: { piste_mm?: number; piste_alim_mm?: number; ecart_mm?: number; ecart_secteur_mm?: number; marge_bord_mm?: number };
  };
  fabrication: {
    fichiers: { nom: string; type: "gerber" | "excellon" | "gcode" | "3mf" | "pdf" | "autre"; outil?: string; contenu?: string }[];
  };
  /** Boîtier imprimé en 3D (facultatif). */
  boitier?: {
    objet?: "carte" | "appareil";
    interieur?: { largeur_mm?: number; profondeur_mm?: number; hauteur_mm?: number };
    paroi_mm?: number;
    jeu_mm?: number;
    couvercle?: "emboite" | "visse" | "clipse" | "aucun";
    fixation_carte?: "entretoises" | "glissieres" | "colle" | "aucune";
    ouvertures?: {
      nom: string;
      face: "avant" | "arriere" | "gauche" | "droite" | "dessus" | "dessous";
      forme: "rectangle" | "rond";
      largeur_mm: number;
      hauteur_mm: number;
      x_mm: number;
      y_mm: number;
    }[];
    materiau?: string;
    remarques?: string;
  };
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

const ajv = new Ajv({ allErrors: true, strict: true });
const validerSchema = ajv.compile<Projet>(schema);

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
    if (!refs.has(pl.ref)) erreurs.push(`Carte : ${pl.ref} est placé mais absent de la liste des composants.`);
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
