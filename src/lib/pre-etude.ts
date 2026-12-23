// Pré-étude : questionnaire guidé, invite pour Claude et lecture du cahier des charges rendu par l'IA.
// Tout fonctionne sans IA : les réponses remplissent directement `projet.besoins`.
import type { Projet } from "./projet.ts";

type Contraintes = Projet["besoins"]["contraintes"];

export type TypeQuestion = "texte" | "lignes" | "choix" | "dimensions" | "nombre";

export interface OptionChoix {
  valeur: string;
  libelle: string;
  /** Tension déduite du choix d'alimentation, en volts. */
  tension_v?: number;
  faces?: 1 | 2;
}

export interface QuestionPreEtude {
  id: string;
  titre: string;
  question: string;
  /** Mode débutant : explication au tutoiement. */
  aide: string;
  type: TypeQuestion;
  options?: OptionChoix[];
  exemple?: string;
}

/** Les questions de la pré-étude, dans l'ordre du pas à pas. */
export const QUESTIONS: QuestionPreEtude[] = [
  {
    id: "description",
    titre: "Ton idée",
    question: "Que doit faire ta carte ?",
    aide: "Raconte-le comme à un·e ami·e, sans parler de composants. Par exemple : « une veilleuse qui s'allume toute seule quand il fait nuit dans la chambre ».",
    type: "texte",
    exemple: "Une veilleuse qui s'allume quand il fait nuit",
  },
  {
    id: "fonctions",
    titre: "Les fonctions",
    question: "Quelles actions la carte doit-elle faire ? Une action par ligne.",
    aide: "Découpe ton idée en petites actions simples : « mesurer la lumière », « allumer la LED », « s'éteindre après 10 minutes ». Chaque ligne deviendra un bloc du schéma.",
    type: "lignes",
    exemple: "Mesurer la lumière\nAllumer la LED quand il fait sombre",
  },
  {
    id: "entrees",
    titre: "Ce que la carte reçoit",
    question: "Qu'est-ce que la carte doit sentir ou recevoir ?",
    aide: "Ce sont les entrées : un bouton, un capteur (lumière, température, mouvement), un signal d'un autre appareil… Écris « rien » s'il n'y en a pas.",
    type: "texte",
    exemple: "Un capteur de lumière",
  },
  {
    id: "sorties",
    titre: "Ce que la carte produit",
    question: "Qu'est-ce que la carte doit produire ou commander ?",
    aide: "Ce sont les sorties : une LED, un buzzer, un moteur, un écran, un relais, un envoi Wi-Fi… Note aussi combien (par exemple « 3 LED »).",
    type: "texte",
    exemple: "Une LED blanche",
  },
  {
    id: "alimentation",
    titre: "L'alimentation",
    question: "Comment la carte sera-t-elle alimentée ?",
    aide: "La tension décide de presque tous les composants. Si tu hésites, l'USB 5 V est le plus simple. Une carte branchée sur le secteur 230 V est possible, mais dangereuse : fusible, mise à la terre et contrôle par un·e membre expérimenté·e avant la première mise sous tension sont alors obligatoires.",
    type: "choix",
    options: [
      { valeur: "usb", libelle: "USB 5 V", tension_v: 5 },
      { valeur: "pile9", libelle: "Pile 9 V", tension_v: 9 },
      { valeur: "aa2", libelle: "2 piles AA (3 V)", tension_v: 3 },
      { valeur: "aa3", libelle: "3 piles AA (4,5 V)", tension_v: 4.5 },
      { valeur: "lipo", libelle: "Batterie LiPo 3,7 V", tension_v: 3.7 },
      { valeur: "bloc12", libelle: "Bloc secteur 12 V", tension_v: 12 },
      { valeur: "secteur230", libelle: "Secteur 230 V (directement)", tension_v: 230 },
      { valeur: "inconnu", libelle: "Je ne sais pas encore" },
    ],
  },
  {
    id: "secteur",
    titre: "Le secteur 230 V",
    question: "Une partie de l'appareil est-elle branchée directement sur le secteur 230 V ?",
    aide: "Réponds oui si la carte est alimentée par le 230 V, ou si elle allume un appareil branché à une prise (lampe, chauffage, pompe…), même à travers un relais. Un chargeur USB ou un bloc 12 V qui reste dans la prise ne compte pas. Le 230 V est permis, avec des règles de sécurité en plus.",
    type: "choix",
    options: [
      { valeur: "non", libelle: "Non, tout est en basse tension" },
      { valeur: "oui", libelle: "Oui, une partie est sur le secteur 230 V" },
      { valeur: "inconnu", libelle: "Je ne sais pas" },
    ],
  },
  {
    id: "microcontroleur",
    titre: "Le programme",
    question: "La carte a-t-elle besoin d'un microcontrôleur (Arduino, ESP32…) ?",
    aide: "Il en faut un dès que la carte doit compter, attendre, décider selon plusieurs conditions ou communiquer. Une simple LED qui s'allume avec un capteur peut s'en passer.",
    type: "choix",
    options: [
      { valeur: "oui", libelle: "Oui" },
      { valeur: "non", libelle: "Non" },
      { valeur: "inconnu", libelle: "Je ne sais pas" },
    ],
  },
  {
    id: "dimensions",
    titre: "La taille",
    question: "Quelle taille maximale pour la carte (en millimètres) ?",
    aide: "Mesure la place disponible dans ton boîtier. Plus la carte est petite, plus le routage est difficile : laisse de la marge si tu peux.",
    type: "dimensions",
  },
  {
    id: "faces",
    titre: "Simple ou double face",
    question: "Carte simple face ou double face ?",
    aide: "Sur la CNC du Fablab, la simple face est bien plus facile : une seule gravure, pas d'alignement. Choisis-la sauf si tu as déjà de l'expérience.",
    type: "choix",
    options: [
      { valeur: "1", libelle: "Simple face (conseillé)", faces: 1 },
      { valeur: "2", libelle: "Double face", faces: 2 },
    ],
  },
  {
    id: "budget",
    titre: "Le budget",
    question: "Quel budget maximum pour les composants (en CHF) ?",
    aide: "Beaucoup de pièces courantes sont dans l'inventaire du Fablab. Le budget sert surtout pour les pièces à commander.",
    type: "nombre",
  },
  {
    id: "remarques",
    titre: "Autre chose ?",
    question: "Y a-t-il d'autres contraintes ou envies ?",
    aide: "Par exemple : boîtier imprimé en 3D, utilisation dehors, réglage avec un potentiomètre, pièces que tu as déjà…",
    type: "texte",
  },
];

/** Questions dont la réponse est rangée dans `questions_reponses` (et pas dans un champ dédié). */
const QUESTIONS_LIBRES = ["entrees", "sorties", "secteur", "microcontroleur"] as const;

export type ReponsesPreEtude = Record<string, string>;

function question(id: string): QuestionPreEtude {
  const q = QUESTIONS.find((x) => x.id === id);
  if (!q) throw new Error(`Question inconnue : ${id}`);
  return q;
}

function nombre(texte: string | undefined): number | undefined {
  if (!texte) return undefined;
  const n = Number(texte.replace(",", ".").trim());
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Relit les réponses déjà présentes dans le projet, pour pré-remplir le questionnaire. */
export function reponsesDepuisProjet(p: Projet): ReponsesPreEtude {
  const b = p.besoins;
  const c = b.contraintes;
  const r: ReponsesPreEtude = {
    description: b.description,
    fonctions: b.fonctions.join("\n"),
    remarques: c.remarques ?? "",
    largeur: c.largeur_max_mm !== undefined ? String(c.largeur_max_mm) : "",
    hauteur: c.hauteur_max_mm !== undefined ? String(c.hauteur_max_mm) : "",
    budget: c.budget_chf !== undefined ? String(c.budget_chf) : "",
    faces: c.faces !== undefined ? String(c.faces) : "",
  };
  const alim = question("alimentation").options!.find((o) => o.libelle === c.alimentation);
  r.alimentation = alim ? alim.valeur : c.alimentation ? "autre:" + c.alimentation : "";
  for (const id of QUESTIONS_LIBRES) {
    const q = question(id);
    const qr = b.questions_reponses.find((x) => x.question === q.question);
    if (!qr) continue;
    r[id] = q.options ? (q.options.find((o) => o.libelle === qr.reponse)?.valeur ?? "") : qr.reponse;
  }
  return r;
}

/** Écrit les réponses du questionnaire dans `projet.besoins`. Les réponses vides n'effacent rien d'autre que leur champ. */
export function appliquerReponses(p: Projet, r: ReponsesPreEtude): void {
  const b = p.besoins;
  b.description = (r.description ?? "").trim().slice(0, 4000);
  b.fonctions = (r.fonctions ?? "")
    .split("\n")
    .map((l) => l.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter(Boolean)
    .map((l) => l.slice(0, 300));

  const c: Contraintes = { ...b.contraintes };
  const alim = question("alimentation").options!.find((o) => o.valeur === r.alimentation);
  if (alim && alim.valeur !== "inconnu") {
    c.alimentation = alim.libelle;
    if (alim.tension_v !== undefined) c.tension_v = alim.tension_v;
  } else if (r.alimentation?.startsWith("autre:")) {
    c.alimentation = r.alimentation.slice(6).slice(0, 200);
  } else {
    delete c.alimentation;
    delete c.tension_v;
  }
  const largeur = nombre(r.largeur);
  const hauteur = nombre(r.hauteur);
  const budget = r.budget?.trim() === "0" ? 0 : nombre(r.budget);
  if (largeur !== undefined) c.largeur_max_mm = largeur;
  else delete c.largeur_max_mm;
  if (hauteur !== undefined) c.hauteur_max_mm = hauteur;
  else delete c.hauteur_max_mm;
  if (budget !== undefined) c.budget_chf = budget;
  else delete c.budget_chf;
  const faces = r.faces === "2" ? 2 : r.faces === "1" ? 1 : undefined;
  if (faces) {
    c.faces = faces;
    p.carte.faces = faces;
  } else delete c.faces;
  const remarques = (r.remarques ?? "").trim();
  if (remarques) c.remarques = remarques.slice(0, 2000);
  else delete c.remarques;
  b.contraintes = c;

  for (const id of QUESTIONS_LIBRES) {
    const q = question(id);
    const brut = (r[id] ?? "").trim();
    const reponse = q.options ? (q.options.find((o) => o.valeur === brut)?.libelle ?? "") : brut;
    const i = b.questions_reponses.findIndex((x) => x.question === q.question);
    if (!reponse) {
      if (i >= 0) b.questions_reponses.splice(i, 1);
    } else if (i >= 0) b.questions_reponses[i]!.reponse = reponse.slice(0, 2000);
    else b.questions_reponses.push({ question: q.question, reponse: reponse.slice(0, 2000) });
  }
  appliquerSecuriteSecteur(p);
}

export interface ControlePreEtude {
  libelle: string;
  ok: boolean;
}

/** Check-list du mode confirmé (et résumé du mode débutant). */
export function controlerPreEtude(p: Projet): ControlePreEtude[] {
  const b = p.besoins;
  const c = b.contraintes;
  const ouvertes = b.questions_reponses.filter((q) => !q.reponse.trim()).length;
  return [
    { libelle: "Besoin décrit", ok: b.description.trim().length >= 10 },
    { libelle: "Fonctions listées", ok: b.fonctions.length > 0 },
    { libelle: "Alimentation et tension connues", ok: Boolean(c.alimentation) && c.tension_v !== undefined },
    { libelle: "Question du secteur 230 V répondue (oui ou non)", ok: ["oui", "non"].includes(reponseSecteur(p) ?? "") || (c.tension_v ?? 0) > 50 },
    { libelle: "Dimensions maximales fixées", ok: c.largeur_max_mm !== undefined && c.hauteur_max_mm !== undefined },
    { libelle: "Simple ou double face choisi", ok: c.faces !== undefined },
    ...(concerneSecteur(p)
      ? [{ libelle: "Secteur 230 V : contrôle par un·e membre expérimenté·e prévu avant la première mise sous tension", ok: false }]
      : []),
    { libelle: ouvertes ? `Questions de l'IA à répondre (${ouvertes})` : "Pas de question ouverte", ok: ouvertes === 0 },
  ];
}

// ---------------------------------------------------------------------------
// Dialogue avec Claude : une seule invite, utilisée telle quelle par les trois voies
// (artefact Claude, copier-coller vers claude.ai, relais).

export const DEBUT_JSON = "```json";

/** Construit l'invite complète : consignes, règles du Fablab, besoin du membre et format de réponse attendu. */
export function construireInvite(p: Projet): string {
  const b = p.besoins;
  const donnees = {
    titre: p.meta.titre,
    description: b.description,
    fonctions: b.fonctions,
    contraintes: b.contraintes,
    questions_reponses: b.questions_reponses,
  };
  const niveau =
    p.meta.mode === "debutant"
      ? "La personne débute en électronique : explique simplement, sans jargon, et donne un exemple quand c'est utile."
      : "La personne est à l'aise en électronique : sois bref·ve et précis·e.";
  return [
    "Tu accompagnes un·e membre du Fablab-Riviera (Suisse romande) dans la pré-étude d'une carte électronique qu'il ou elle va fabriquer au Fablab.",
    "Réponds en français de Suisse romande, au tutoiement, en écriture inclusive avec le point médian.",
    niveau,
    "",
    "Règles du Fablab à respecter :",
    "- La carte est gravée sur la fraiseuse CNC du Fablab : la simple face est fortement conseillée ; pistes larges et composants traversants (faciles à souder) de préférence.",
    "- Une carte branchée sur le secteur 230 V est autorisée, mais si le projet touche au secteur (ou à plus de 50 V), tu dois : le signaler clairement comme dangereux ; prévoir un fusible sur la phase et la mise à la terre des parties métalliques accessibles ; séparer nettement la partie secteur de la basse tension (distances d'isolement, valeurs à confirmer avec un·e animateur·ice) ; rappeler que le circuit doit être contrôlé par un·e membre expérimenté·e avant la première mise sous tension. Mets ces points dans « points_a_verifier ».",
    "- À cette étape, on ne choisit pas encore les composants précis et on ne dessine pas de schéma : on clarifie le besoin.",
    "- Si une information manque, ne l'invente pas : pose la question.",
    "",
    "Voici ce que la personne a déjà décrit (JSON) :",
    JSON.stringify(donnees, null, 2),
    "",
    "Ta réponse a deux parties :",
    "1. Quelques phrases pour la personne : ce que tu as compris, et ce qui mérite attention.",
    `2. Un seul bloc de code ${DEBUT_JSON} contenant le cahier des charges, exactement dans cette forme :`,
    DEBUT_JSON,
    JSON.stringify(
      {
        resume: "Le besoin reformulé en 1 à 3 phrases.",
        fonctions: ["Une action simple par élément"],
        contraintes: {
          alimentation: "texte, par exemple « USB 5 V »",
          tension_v: 5,
          largeur_max_mm: 50,
          hauteur_max_mm: 40,
          faces: 1,
          budget_chf: 20,
          remarques: "texte",
        },
        questions_ouvertes: ["Question encore nécessaire, à poser à la personne (5 au plus)"],
        points_a_verifier: ["Point technique à vérifier avec un·e animateur·ice"],
      },
      null,
      2,
    ),
    "```",
    "Dans les contraintes, n'écris que les champs que tu connais avec certitude (omets les autres). Laisse « questions_ouvertes » vide quand le besoin est assez clair pour passer au choix des pièces.",
  ].join("\n");
}

export interface CahierIA {
  resume: string;
  fonctions: string[];
  contraintes: Contraintes;
  questions_ouvertes: string[];
  points_a_verifier: string[];
}

export interface LectureCahier {
  ok: boolean;
  cahier?: CahierIA;
  /** Le texte pour la personne, hors bloc JSON. */
  explication: string;
  erreurs: string[];
}

function textes(v: unknown, max: number, nb: number): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, nb)
    .map((x) => x.slice(0, max));
}

function positif(v: unknown, max = Infinity): number | undefined {
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : v;
  return typeof n === "number" && Number.isFinite(n) && n > 0 && n <= max ? n : undefined;
}

/** Lit la réponse de Claude (collée par la personne ou reçue directement) et en extrait le cahier des charges. */
export function lireReponseIA(texte: string): LectureCahier {
  const brut = texte.trim();
  if (!brut) return { ok: false, explication: "", erreurs: ["La réponse est vide : colle toute la réponse de Claude."] };

  const blocs = [...brut.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/gi)];
  let source: string | undefined;
  let explication = brut;
  if (blocs.length) {
    const dernier = blocs[blocs.length - 1]!;
    source = dernier[1];
    explication = (brut.slice(0, dernier.index) + brut.slice(dernier.index! + dernier[0].length)).trim();
  } else {
    const debut = brut.indexOf("{");
    const fin = brut.lastIndexOf("}");
    if (debut >= 0 && fin > debut) {
      source = brut.slice(debut, fin + 1);
      explication = (brut.slice(0, debut) + brut.slice(fin + 1)).trim();
    }
  }
  if (!source)
    return {
      ok: false,
      explication: brut,
      erreurs: ["Aucun cahier des charges trouvé : la réponse doit contenir un bloc ```json. Vérifie que tu as tout copié."],
    };

  let d: unknown;
  try {
    d = JSON.parse(source);
  } catch {
    return {
      ok: false,
      explication,
      erreurs: ["Le bloc JSON est incomplet ou abîmé. Copie à nouveau toute la réponse, avec le bouton « Copier » de claude.ai."],
    };
  }
  if (!d || typeof d !== "object" || Array.isArray(d))
    return { ok: false, explication, erreurs: ["Le bloc JSON n'a pas la forme d'un cahier des charges."] };

  const o = d as Record<string, unknown>;
  const ci = (o.contraintes && typeof o.contraintes === "object" ? o.contraintes : {}) as Record<string, unknown>;
  const contraintes: Contraintes = {};
  if (typeof ci.alimentation === "string" && ci.alimentation.trim()) contraintes.alimentation = ci.alimentation.trim().slice(0, 200);
  const tension = positif(ci.tension_v, 400);
  if (tension !== undefined) contraintes.tension_v = tension;
  const largeur = positif(ci.largeur_max_mm);
  if (largeur !== undefined) contraintes.largeur_max_mm = largeur;
  const hauteur = positif(ci.hauteur_max_mm);
  if (hauteur !== undefined) contraintes.hauteur_max_mm = hauteur;
  if (ci.faces === 1 || ci.faces === 2) contraintes.faces = ci.faces;
  const budget = positif(ci.budget_chf);
  if (budget !== undefined) contraintes.budget_chf = budget;
  if (typeof ci.remarques === "string" && ci.remarques.trim()) contraintes.remarques = ci.remarques.trim().slice(0, 2000);

  const cahier: CahierIA = {
    resume: typeof o.resume === "string" ? o.resume.trim().slice(0, 2000) : "",
    fonctions: textes(o.fonctions, 300, 30),
    contraintes,
    questions_ouvertes: textes(o.questions_ouvertes, 1000, 5),
    points_a_verifier: textes(o.points_a_verifier, 1000, 10),
  };
  const erreurs: string[] = [];
  if (!cahier.resume && !cahier.fonctions.length) erreurs.push("Le cahier des charges ne contient ni résumé ni fonctions.");
  return { ok: erreurs.length === 0, cahier, explication, erreurs };
}

// ---------------------------------------------------------------------------
// Sécurité secteur : on ne bloque pas les projets en 230 V, mais on avertit et on impose des exigences.

export const PREFIXE_SECTEUR = "Sécurité secteur : ";
export const EXIGENCES_SECTEUR = [
  "Danger : tension secteur mortelle. Ne touche jamais la carte quand elle est branchée.",
  "Fusible obligatoire sur la phase, à l'entrée de l'alimentation (calibre à confirmer avec un·e animateur·ice).",
  "Mise à la terre obligatoire des parties métalliques accessibles et du boîtier s'il est conducteur.",
  "Partie secteur nettement séparée de la basse tension (distances d'isolement à confirmer avec un·e animateur·ice).",
  "Contrôle obligatoire du circuit par un·e membre expérimenté·e avant la première mise sous tension.",
];

const FIN = "(?![\\p{L}\\p{N}])";
const DEBUT = "(?<![\\p{L}\\p{N}])";
const mots = (...m: string[]) => new RegExp(`${DEBUT}(?:${m.join("|")})${FIN}`, "giu");

/** Le texte parle sans ambiguïté du secteur. */
const MOTS_SECTEUR = mots(
  "(?:110|115|120|127|220|230|240|380|400|415)\\s?v(?:ac|ca|olts?)?",
  "secteur",
  "(?:tri|mono)phasée?s?",
  "prises? (?:électriques?|murales?|de courant|du mur)",
  "branch\\p{L}*[^.;:!?\\n]{0,30} (?:au|dans le|sur le) mur",
  "(?:réseau|courant) électrique (?:de la maison|domestique|public)",
  "phase et (?:le )?neutre",
);
/**
 * Appareils presque toujours branchés sur le secteur, ou charge commandée par un relais ou un triac.
 * Ce n'est qu'un indice : la réponse « Non » à la question du secteur l'écarte.
 */
const INDICES_SECTEUR = mots(
  "chauffages?(?: d'appoint)?",
  "radiateurs? électriques?",
  "convecteurs?",
  "chauffe-eau",
  "bouilloires?",
  "cafetières?",
  "congélateurs?",
  "réfrigérateurs?",
  "frigos?",
  "lave-linge",
  "plafonniers?",
  "(?:ampoules?|lampes?|douilles?) (?:e14|e27|b22|gu10)",
  "(?:relais|triacs?|optotriacs?|variateurs?)[^.;:!?\\n]{0,60}(?:lampes?|ampoules?|luminaires?|lustres?|multiprises?|prises?)",
  "(?:lampes?|ampoules?|luminaires?|lustres?|multiprises?|prises?)[^.;:!?\\n]{0,60}(?:relais|triacs?|optotriacs?)",
);
// Une mention niée (« pas de secteur », « sans 230 V », « aucune partie sur le secteur ») ne compte pas.
const NEGATION = /(?<![\p{L}\p{N}])(pas|sans|aucun|aucune|ni|jamais|non|nul|nulle|exclu|exclue|hors|évite[rz]?|plutôt que)(?![\p{L}\p{N}])[^.;:!?\n]*$/iu;
// Un adaptateur qui sort une basse tension (bloc secteur 12 V, chargeur USB) ne met pas le 230 V sur la carte.
const ADAPTATEUR = /\b(bloc|adaptateur|chargeur|transformateur|alimentation)( externe)? (secteur|2[23]0\s?v)\b[^.;:!?\n]{0,40}?\b\d{1,2}([.,]\d+)?\s?v\b|\b(bloc|adaptateur|chargeur) (secteur|usb)\b/gi;
// Tenue en tension d'une pièce (« condensateur 400 V », « diode 1000 V ») : une valeur, pas un branchement.
const TENUE = /\b(condensateurs?|diodes?|transistors?|mosfets?|varistances?|fils?|isol\w*|1n400\d)\b[^.;:!?\n]{0,30}?\b\d{3,4}\s?v\b/gi;

function mentionne(texte: string, motif: RegExp): boolean {
  const effacer = (m: string) => " ".repeat(m.length);
  const t = texte.normalize("NFC").replace(/’/g, "'").replace(ADAPTATEUR, effacer).replace(TENUE, effacer);
  for (const m of t.matchAll(motif)) {
    const avant = t.slice(Math.max(0, m.index! - 60), m.index);
    if (!NEGATION.test(avant)) return true;
  }
  return false;
}

/** Vrai si le texte parle du secteur (hors mentions niées et adaptateurs basse tension). */
export const texteSecteur = (texte: string): boolean => mentionne(texte, MOTS_SECTEUR);

/** Vrai si le texte laisse penser au secteur, sans le dire (« un relais qui allume une lampe »). */
export const indiceSecteur = (texte: string): boolean => mentionne(texte, INDICES_SECTEUR);

/** Réponse à la question « branché sur le secteur ? » : « oui », « non », « inconnu », ou rien. */
export function reponseSecteur(p: Projet): string | undefined {
  const q = question("secteur");
  const r = p.besoins.questions_reponses.find((x) => x.question === q.question)?.reponse;
  return q.options!.find((o) => o.libelle === r)?.valeur;
}

/**
 * Vrai si le projet touche au secteur 230 V (ou à plus de 50 V). Détection large, mais une mention niée ne compte pas.
 * La réponse « Non » écarte les simples indices, jamais un texte qui parle clairement du secteur.
 */
export function concerneSecteur(p: Projet): boolean {
  const b = p.besoins;
  const c = b.contraintes;
  if ((c.tension_v ?? 0) > 50) return true;
  const reponse = reponseSecteur(p);
  if (reponse === "oui") return true;
  const sauf = question("secteur").question;
  const textes = [c.alimentation ?? "", b.description, c.remarques ?? "", ...b.fonctions, ...b.questions_reponses.filter((q) => q.question !== sauf).map((q) => q.reponse)];
  return textes.some(texteSecteur) || (reponse !== "non" && textes.some(indiceSecteur));
}

/** Ajoute ou retire les exigences de sécurité secteur dans les vérifications du projet. */
export function appliquerSecuriteSecteur(p: Projet): boolean {
  const secteur = concerneSecteur(p);
  p.verifications = p.verifications.filter((v) => !v.message.startsWith(PREFIXE_SECTEUR));
  if (secteur)
    for (const m of EXIGENCES_SECTEUR) p.verifications.push({ etape: "pre-etude", statut: "a_verifier", message: PREFIXE_SECTEUR + m });
  return secteur;
}

export const QUESTION_REFORMULATION = "Reformulation du besoin (IA)";

/** Intègre le cahier des charges de l'IA dans le projet. Les réponses déjà données ne sont jamais effacées. */
export function integrerCahier(p: Projet, c: CahierIA, maintenant = new Date()): void {
  const b = p.besoins;
  if (!b.description.trim() && c.resume) b.description = c.resume.slice(0, 4000);
  if (c.fonctions.length) b.fonctions = c.fonctions;
  b.contraintes = { ...b.contraintes, ...c.contraintes };
  if (c.contraintes.faces) p.carte.faces = c.contraintes.faces;

  const qr = b.questions_reponses;
  const poser = (question: string, reponse: string) => {
    const i = qr.findIndex((x) => x.question === question);
    if (i >= 0) {
      if (question === QUESTION_REFORMULATION) qr[i]!.reponse = reponse;
    } else qr.push({ question, reponse });
  };
  if (c.resume) poser(QUESTION_REFORMULATION, c.resume.slice(0, 2000));
  // Une question restée sans réponse et que l'IA ne pose plus est retirée.
  for (let i = qr.length - 1; i >= 0; i--) {
    const x = qr[i]!;
    if (!x.reponse.trim() && !c.questions_ouvertes.includes(x.question)) qr.splice(i, 1);
  }
  for (const q of c.questions_ouvertes) poser(q, "");

  p.verifications = p.verifications.filter((v) => !(v.etape === "pre-etude" && v.statut === "a_verifier"));
  for (const m of c.points_a_verifier) p.verifications.push({ etape: "pre-etude", statut: "a_verifier", message: m });
  appliquerSecuriteSecteur(p);

  p.historique.push({
    date: maintenant.toISOString(),
    etape: "pre-etude",
    action: `Cahier des charges proposé par l'IA (${c.fonctions.length} fonctions, ${c.questions_ouvertes.length} questions ouvertes)`,
    par: "ia",
  });
}

/** Questions de l'IA encore sans réponse. */
export function questionsOuvertes(p: Projet): string[] {
  return p.besoins.questions_reponses.filter((q) => !q.reponse.trim()).map((q) => q.question);
}

export function repondreQuestion(p: Projet, question: string, reponse: string): void {
  const x = p.besoins.questions_reponses.find((q) => q.question === question);
  if (x) x.reponse = reponse.trim().slice(0, 2000);
}
