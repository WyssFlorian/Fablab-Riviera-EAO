// Recherche de pièces : inventaire du Fablab d'abord, puis recherche web.
// Tout fonctionne sans IA : la recherche dans l'inventaire est locale.
import { type Composant, type Dimensions, type Montage, type Projet } from "./projet.ts";
import { concerneSecteur } from "./pre-etude.ts";
import { lireFacade, type CotesFacade } from "./facade.ts";
import { lireKicad, type EmpreinteKicad } from "./kicad.ts";

/** Une fiche de l'inventaire, réduite aux champs utiles (pas de prix ni de lien d'achat). */
export interface FicheInventaire {
  id: string;
  nom: string;
  valeur?: string;
  famille: string;
  tiroir: string;
  emplacement?: string;
  quantite?: string;
  statut?: string;
  reference?: string;
  fiche_technique?: string;
  /** Prix indicatif en CHF pour l'article tel que listé (lot éventuel), arrondi aux 5 centimes. */
  prix_estimatif_chf?: number;
  /** Position de la pièce sur la photo de son tiroir. */
  repere?: Repere;
  /** Dimensions en mm (complétées depuis l'EAO, reprises par le projet Inventaire). */
  dimensions?: Dimensions;
  /** Points de montage électriques (broches, connecteurs) et trous de fixation, en mm (repris par le projet Inventaire). */
  montage?: Montage;
  /** Cotes de façade (pièce qui sort du boîtier : découpe, axe, profondeur…), en mm (format convenu avec le projet Inventaire). */
  facade?: CotesFacade;
  /** Pièce que chacun peut prendre sans demander, même dans un tiroir privé (Florian l'a autorisé pour cette fiche). */
  libre_service?: true;
  /** Petite image de repère (bagues, code, boîtier), dessinée par `npm run vignettes` : la fiche technique fait foi. */
  vignette?: VignettePublique;
  /** Empreinte de la bibliothèque officielle KiCad (nom, confiance, cotes), ajoutée par `npm run empreintes-kicad`. */
  kicad?: EmpreinteKicad;
}

export interface VignettePublique {
  svg: string;
  texte: string;
  code?: string;
}

const BALISES_VIGNETTE = new Set(["svg", "rect", "circle", "ellipse", "line", "path", "text"]);

/**
 * Vignette d'une fiche : image SVG de 72 × 32 sans script ni lien, avec sa description. Rend undefined si la forme
 * n'est pas reconnue (rien d'autre n'est recopié).
 */
export function lireVignette(brut: unknown): VignettePublique | undefined {
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) return undefined;
  const o = brut as Record<string, unknown>;
  const { svg, texte, code } = o;
  if (typeof svg !== "string" || typeof texte !== "string" || !texte.trim() || texte.length > 300) return undefined;
  if (code !== undefined && (typeof code !== "string" || !code.trim() || code.length > 60)) return undefined;
  if (svg.length > 4000 || !/^<svg viewBox="0 0 72 32"[^<>]*>/.test(svg) || !svg.endsWith("</svg>")) return undefined;
  if (/https?:|javascript:|data:|\bon\w+\s*=|href|style|<!|<\?|&(?!(amp|lt|gt|quot);)/i.test(svg)) return undefined;
  for (const m of svg.matchAll(/<\/?([a-zA-Z][\w-]*)/g)) if (!BALISES_VIGNETTE.has(m[1]!)) return undefined;
  const v: VignettePublique = { svg, texte: texte.trim() };
  if (code !== undefined) v.code = code.trim();
  return v;
}

/** Repère sur la photo du tiroir : x et y en % de la largeur et de la hauteur (0 = coin haut gauche). */
export interface Repere {
  x: number;
  y: number;
  /** « case » : centre de la case (rangée-case), « zone » : approximatif, « manuel » : placé à la main. */
  precision?: "case" | "zone" | "manuel";
}

export const PRECISIONS_REPERE = ["case", "zone", "manuel"] as const;

/** Un tiroir de l'inventaire, avec sa photo si la copie publique en a une. */
export interface TiroirInventaire {
  id: string;
  nom?: string;
  /** Photo du tiroir : chemin relatif (photos/T1.jpg), adresse https ou image intégrée (data:image/…). */
  photo?: string;
  /** Message à montrer avant de prendre une pièce (tiroir privé). */
  avertissement?: string;
}

export interface Inventaire {
  date: string;
  source: string;
  composants: FicheInventaire[];
  tiroirs?: TiroirInventaire[];
}

const CHAMPS: (keyof FicheInventaire)[] = ["id", "nom", "valeur", "famille", "tiroir", "emplacement", "quantite", "statut", "reference", "fiche_technique"];

/** Taux de conversion indicatif pour les prix en USD (à confirmer). */
export const TAUX_USD_CHF = 0.9;

/** Prix indicatif en CHF à partir d'un texte comme « CHF 1.20 », « USD 3–4 » ou « USD 2 / CHF 1.80 ». */
export function prixEstimatif(texte: unknown): number | undefined {
  if (typeof texte !== "string") return undefined;
  const lire = (devise: string) => {
    const m = texte.match(new RegExp(`${devise}\\s*([0-9]+(?:[.,][0-9]+)?)(?:\\s*[–-]\\s*([0-9]+(?:[.,][0-9]+)?))?`, "i"));
    if (!m) return undefined;
    const a = Number(m[1]!.replace(",", "."));
    const b = m[2] ? Number(m[2].replace(",", ".")) : a;
    return (a + b) / 2;
  };
  const chf = lire("CHF");
  const usd = lire("USD");
  const v = chf ?? (usd !== undefined ? usd * TAUX_USD_CHF : undefined);
  return v !== undefined && Number.isFinite(v) && v > 0 ? Math.round(v * 20) / 20 : undefined;
}

const MENTION_ACHAT = /ali\s?express|ali-express/i;

/**
 * « valeur » qui est en fait un prix exact (la base y met parfois le prix unitaire : « 0,72 », « 5.94 », « 10 »).
 * Un nombre nu avec décimales est un prix ; un entier nu l'est aussi pour une pièce commandée (NL, ae-, cmd-).
 * Ces valeurs ne sont jamais publiées : seul le prix estimatif en CHF l'est.
 */
export function valeurEstUnPrix(valeur: string, achat: boolean): boolean {
  const v = valeur.trim();
  return /^\d+[.,]\d+$/.test(v) || (achat && /^\d+$/.test(v));
}

const estAchat = (id: string, tiroir?: string) => tiroir === "NL" || /^(ae|nl|cmd)-/.test(id);

/** Nom de fichier accepté pour une photo de tiroir publiée avec le site (dossier public/photos). */
export const FICHIER_PHOTO_TIROIR = /^tiroir-[a-z0-9-]+\.(jpe?g|png|webp)$/;

export interface OptionsReduction {
  /** Fichiers photo réellement publiés (public/photos). Sans cette liste, toute photo au bon format est gardée. */
  photosDisponibles?: Set<string>;
  /** Tiroirs gardés dans la copie publique (tiroirs utilisés en électronique). Les fiches « NL » (commandées) restent. */
  tiroirsGardes?: Set<string>;
  /** Avertissement affiché pour un tiroir privé gardé dans la copie publique. */
  avertissementPrive?: string;
}

function lireListe(x: unknown): Record<string, unknown>[] {
  if (Array.isArray(x)) return x.filter((o) => o && typeof o === "object");
  if (x && typeof x === "object") return Object.entries(x).map(([id, o]) => ({ id, ...(o as object) }));
  return [];
}

/** Repère public : x et y entre 0 et 100, arrondis au dixième, précision connue. */
function lireRepere(r: unknown): Repere | undefined {
  if (!r || typeof r !== "object") return undefined;
  const o = r as Record<string, unknown>;
  const x = Number(o.x);
  const y = Number(o.y);
  if (typeof o.x !== "number" || typeof o.y !== "number" || !(x >= 0 && x <= 100 && y >= 0 && y <= 100)) return undefined;
  const rep: Repere = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  if (PRECISIONS_REPERE.includes(o.precision as Repere["precision"] & string)) rep.precision = o.precision as Repere["precision"];
  return rep;
}

/** Dimensions d'une fiche : seulement des nombres en mm, clés connues. */
function lireDimensionsFiche(brut: unknown): Dimensions | undefined {
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) return undefined;
  const d: Record<string, number> = {};
  for (const k of ["longueur_mm", "largeur_mm", "hauteur_mm", "pas_mm", "entraxe_rangees_mm", "diametre_percage_mm"]) {
    const v = (brut as Record<string, unknown>)[k];
    if (typeof v === "number" && v > 0 && v < 500) d[k] = v;
  }
  return Object.keys(d).length ? (d as Dimensions) : undefined;
}

const nombre = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? Math.round(v * 1000) / 1000 : undefined;

/**
 * Points de montage d'une fiche (format convenu avec l'EAO) : seulement des nombres en mm, des noms de broches
 * courts et les clés connues. Rend undefined si la forme n'est pas reconnue (rien d'autre n'est recopié).
 */
export function lireMontage(brut: unknown): Montage | undefined {
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) return undefined;
  const o = brut as Record<string, unknown>;
  if (!Array.isArray(o.broches) || !o.broches.length || o.broches.length > 200) return undefined;
  const texte = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.trim().length <= max && !/https?:|\//.test(v) ? v.trim() : undefined);
  const broches: Montage["broches"] = [];
  const vus = new Set<string>();
  for (const b of o.broches) {
    if (!b || typeof b !== "object") return undefined;
    const q = b as Record<string, unknown>;
    const nom = texte(q.nom, 10);
    const x = nombre(q.x, -300, 300);
    const y = nombre(q.y, -300, 300);
    if (!nom || vus.has(nom) || x === undefined || y === undefined) return undefined;
    vus.add(nom);
    const p: Montage["broches"][number] = { nom, x, y };
    const fonction = texte(q.fonction, 24);
    if (fonction) p.fonction = fonction;
    const percage = nombre(q.percage, 0.01, 10);
    if (percage !== undefined) p.percage = percage;
    broches.push(p);
  }
  const m: Montage = { broches };
  const pas = nombre(o.pas_mm, 0.01, 50);
  if (pas !== undefined) m.pas_mm = pas;
  if (Array.isArray(o.fixations)) {
    const f = o.fixations
      .map((t) => (t && typeof t === "object" ? (t as Record<string, unknown>) : {}))
      .map((t) => ({ x: nombre(t.x, -300, 300), y: nombre(t.y, -300, 300), diametre: nombre(t.diametre, 0.01, 20) }))
      .filter((t): t is { x: number; y: number; diametre: number } => t.x !== undefined && t.y !== undefined && t.diametre !== undefined)
      .slice(0, 8);
    if (f.length) m.fixations = f;
  }
  return m;
}

/** Reprend sur le composant les points de montage et les dimensions de la fiche (pour l'empreinte de la carte). */
function reprendreMontage(c: Composant, f: FicheInventaire): void {
  if (f.montage) c.montage = structuredClone(f.montage);
  else delete c.montage;
  if (f.dimensions && !c.dimensions) c.dimensions = { ...f.dimensions };
  if (f.kicad) c.kicad = structuredClone(f.kicad);
  else delete c.kicad;
}

/**
 * Tiroirs publics : identifiant, libellé et photo. Un tiroir privé (« prive: true ») n'a sa photo que s'il est
 * nommément dans la liste des tiroirs gardés ; il porte alors l'avertissement des tiroirs privés.
 * Les tiroirs sans fiche et sans photo sont omis.
 */
function reduireTiroirs(brut: unknown, utilises: Set<string>, options: OptionsReduction): TiroirInventaire[] {
  const sources = lireListe(brut)
    .filter((t) => typeof t.id === "string" && t.id.trim())
    .sort((a, b) => (Number(a.ordre) || 999) - (Number(b.ordre) || 999) || String(a.id).localeCompare(String(b.id), "fr", { numeric: true }));
  const tiroirs: TiroirInventaire[] = [];
  for (const t of sources) {
    const id = String(t.id).trim();
    const nom = typeof t.libelle === "string" ? t.libelle : typeof t.nom === "string" ? t.nom : "";
    const tiroir: TiroirInventaire = { id };
    if (nom.trim() && !MENTION_ACHAT.test(nom) && !/https?:\/\//.test(nom)) tiroir.nom = nom.trim().slice(0, 200);
    const fichier = typeof t.photo === "string" ? t.photo.trim().replace(/^photos\//, "") : "";
    const prive = t.prive === true;
    const montrePrive = prive && !!options.tiroirsGardes?.has(id);
    if (montrePrive && options.avertissementPrive?.trim()) tiroir.avertissement = options.avertissementPrive.trim().slice(0, 200);
    if ((!prive || montrePrive) && FICHIER_PHOTO_TIROIR.test(fichier) && (!options.photosDisponibles || options.photosDisponibles.has(fichier))) {
      tiroir.photo = `photos/${fichier}`;
    }
    if (options.tiroirsGardes && id !== "NL" && !options.tiroirsGardes.has(id)) continue;
    if (tiroir.photo || utilises.has(id)) tiroirs.push(tiroir);
  }
  return tiroirs;
}

/**
 * Garde seulement les champs publics d'un inventaire (export de la page « Composants Fablab-Riviera »).
 * Aucun prix d'achat exact, date, lien d'achat ni mention du fournisseur des achats : seulement un prix estimatif.
 */
export function reduireInventaire(
  brut: unknown,
  date = new Date().toISOString().slice(0, 10),
  source = "Composants Fablab-Riviera",
  options: OptionsReduction = {},
): Inventaire {
  const liste = Array.isArray(brut) ? brut : lireListe((brut as { composants?: unknown })?.composants);
  const composants: FicheInventaire[] = [];
  const reperes = new Map<FicheInventaire, Repere>();
  for (const x of liste) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    if (typeof o.id !== "string" || typeof o.nom !== "string") continue;
    const f: Record<string, string> = {};
    for (const c of CHAMPS) {
      const v = o[c];
      if (typeof v === "string" && v.trim()) f[c] = v.trim().slice(0, 300);
    }
    if (f.fiche_technique && !/^https:\/\//.test(f.fiche_technique)) delete f.fiche_technique;
    for (const c of CHAMPS) if (f[c] && MENTION_ACHAT.test(f[c]!)) delete f[c];
    if (!f.id || !f.nom) continue;
    if (f.valeur && valeurEstUnPrix(f.valeur, estAchat(o.id as string, f.tiroir))) delete f.valeur;
    f.id = f.id.replace(/^ae-/, "nl-");
    f.famille ??= "Divers";
    f.tiroir ??= "?";
    if (options.tiroirsGardes && f.tiroir !== "NL" && !options.tiroirsGardes.has(f.tiroir)) continue;
    const fiche = f as unknown as FicheInventaire;
    const prix = prixEstimatif(o.prix_unitaire);
    if (prix !== undefined) fiche.prix_estimatif_chf = prix;
    const rep = lireRepere(o.repere);
    if (rep) reperes.set(fiche, rep);
    const dims = lireDimensionsFiche(o.dimensions);
    if (dims) fiche.dimensions = dims;
    // Points de montage encore incertains (montage_a_verifier dans la source) : pas publiés.
    const montage = o.montage_a_verifier === true ? undefined : lireMontage(o.montage);
    if (montage) fiche.montage = montage;
    const facade = lireFacade(o.facade);
    if (facade) fiche.facade = facade;
    const vignette = lireVignette(o.vignette);
    if (vignette) fiche.vignette = vignette;
    const kicad = lireKicad(o.kicad);
    if (kicad) fiche.kicad = kicad;
    if (o.libre_service === true) fiche.libre_service = true;
    composants.push(fiche);
  }
  const inv: Inventaire = { date, source, composants };
  const brutTiroirs = brut && !Array.isArray(brut) ? (brut as { tiroirs?: unknown }).tiroirs : undefined;
  if (brutTiroirs !== undefined) {
    const tiroirs = reduireTiroirs(brutTiroirs, new Set(composants.map((f) => f.tiroir)), options);
    if (tiroirs.length) inv.tiroirs = tiroirs;
    // Un repère n'a de sens que sur une photo publiée : pas de repère pour un tiroir privé ou sans photo.
    const avecPhoto = new Set(tiroirs.filter((t) => t.photo).map((t) => t.id));
    for (const [fiche, rep] of reperes) if (avecPhoto.has(fiche.tiroir)) fiche.repere = rep;
  }
  return inv;
}

/** Avertissement du tiroir de la fiche (tiroir privé), s'il y en a un. Aucun pour une fiche en libre-service. */
export function avertissementTiroir(inv: Inventaire, f: FicheInventaire): string | undefined {
  if (f.libre_service) return undefined;
  return inv.tiroirs?.find((t) => t.id === f.tiroir)?.avertissement;
}

/**
 * Rappels des tiroirs privés (P1, P2…) : chaque pièce de la liste qui vient d'un tiroir avec avertissement
 * reçoit un point « à vérifier » (demander avant de prendre l'article). Recalculé à chaque changement de liste.
 */
export function rappelsTiroirsPrives(p: Projet, inv: Inventaire): number {
  const avertissements = new Set((inv.tiroirs ?? []).map((t) => t.avertissement).filter((a): a is string => !!a));
  if (!avertissements.size) return 0;
  const estRappel = (m: string) => [...avertissements].some((a) => m.endsWith(`: ${a}`));
  p.verifications = p.verifications.filter((v) => !(v.etape === "pieces" && v.statut === "a_verifier" && estRappel(v.message)));
  const parId = new Map(inv.composants.map((f) => [f.id, f]));
  let n = 0;
  for (const c of p.composants) {
    const f = c.source === "inventaire" && c.inventaire_id ? parId.get(c.inventaire_id) : undefined;
    const a = f && avertissementTiroir(inv, f);
    if (!a) continue;
    p.verifications.push({ etape: "pieces", statut: "a_verifier", message: `${c.ref} (tiroir ${f.tiroir}) : ${a}` });
    n++;
  }
  return n;
}

// ---------------------------------------------------------------------------
// Règles d'atelier du Fablab (Florian, 4.12.2026) : fournitures à prendre dans les tiroirs.

export const PREFIXE_ATELIER = "Atelier : ";
/** Modules qu'on enfiche plutôt que de les souder. */
const MODULE_ENFICHABLE = /arduino|\bnano\b|esp-?32|esp-?01|esp8266|wemos|d1 mini|raspberry pi pico|\bpico\b|attiny.*digispark|\bmodule\b/i;
const FILS_EXTERIEURS = /bornier|connecteur|câble|cable|fil\b|moteur|haut-parleur|capteur|interrupteur|bouton|led\b/i;

function ficheT4(inv: FicheInventaire[], motif: RegExp): FicheInventaire | undefined {
  return inv.find((f) => f.tiroir === "T4" && motif.test(`${f.nom} ${f.valeur ?? ""}`));
}

/** Barrettes femelles 2,54 mm de 20 contacts (tiroir T4), à couper à la pince. */
export const barrettesT4 = (inv: FicheInventaire[]) => ficheT4(inv, /barrettes? femelles?.*20 contacts/i) ?? ficheT4(inv, /barrettes? de broches femelles/i);
/** Gaines thermorétractables du tiroir T4. */
export const gainesT4 = (inv: FicheInventaire[]) => inv.filter((f) => f.tiroir === "T4" && /gaine thermo/i.test(f.nom));

/** Pâte thermique : rangée avec les modules Peltier (lu dans l'inventaire, hors commandes NL). */
export const pateThermique = (inv: FicheInventaire[]) => inv.find((f) => f.tiroir !== "NL" && /p[âa]te thermique|graisse thermique/i.test(f.nom));
/** Pièces qui chauffent et se montent sur un dissipateur. */
const DISSIPATION = /dissipateur|radiateur|peltier|TO-?220|TO-?3\b|\b78\d\d|LM3[13]7|LM350|IRF\w*|TIP\d+|mosfet|triac|BT13\d|r[ée]gulateur/i;

/** Textes des règles d'atelier qui s'appliquent au projet (boîtier, 230 V, barrettes, gaine, pâte thermique). */
export function reglesAtelier(p: Projet, inv: FicheInventaire[]): string[] {
  const res: string[] = [];
  const texte = (c: Projet["composants"][number]) => `${c.designation} ${c.valeur ?? ""}`;
  res.push("Boîtier : choisis entre un boîtier imprimé en 3D (étape 8) et un boîtier du commerce à commander ; compare la taille, le prix et le délai.");
  if (concerneSecteur(p))
    res.push("Câblage 230 V : prends du fil de récupération dans le tiroir T11 (hors inventaire de l'EAO). Vérifie avec un·e animateur·ice que la section et l'isolation conviennent au courant.");
  const modules = p.composants.filter((c) => MODULE_ENFICHABLE.test(texte(c))).map((c) => c.ref);
  if (modules.length) {
    const b = barrettesT4(inv);
    res.push(
      `Barrettes pour enficher ${modules.join(", ")} : barrettes femelles 2,54 mm de 20 contacts du tiroir T4${b?.emplacement ? ` (${b.emplacement})` : ""}, à couper à la pince à la bonne longueur ; compte une barrette par rangée de broches.`,
    );
  }
  const chauds = p.composants.filter((c) => DISSIPATION.test(texte(c))).map((c) => c.ref);
  if (chauds.length) {
    const g = pateThermique(inv);
    res.push(
      `Pâte thermique pour ${chauds.join(", ")} s'il y a un dissipateur : elle est rangée avec les modules Peltier${g ? `, tiroir ${g.tiroir}${g.emplacement ? ` (${g.emplacement})` : ""}` : ""}.${g && g.tiroir.startsWith("P") ? " Tiroir privé : demande à Florian avant de te servir." : ""}`,
    );
  }
  if (concerneSecteur(p) || p.composants.some((c) => FILS_EXTERIEURS.test(texte(c))))
    res.push("Gaine thermorétractable du tiroir T4 : un rouleau pour les petits fils (moins de 4 mm), un pour les câbles de 6 à 13 mm. Entre 4 et 6 mm, il n'y en a pas : à commander si besoin.");
  return res;
}

/** Recalcule les points « Atelier : … » de l'étape des pièces (sans doublon). */
export function conseilsAtelier(p: Projet, inv: FicheInventaire[]): number {
  p.verifications = p.verifications.filter((v) => !(v.etape === "pieces" && v.statut === "a_verifier" && v.message.startsWith(PREFIXE_ATELIER)));
  if (!p.composants.length) return 0;
  const regles = reglesAtelier(p, inv);
  for (const m of regles) p.verifications.push({ etape: "pieces", statut: "a_verifier", message: PREFIXE_ATELIER + m });
  return regles.length;
}

/** Photo du tiroir de la fiche et repère, si la copie publique a les deux. */
export function photoRepere(inv: Inventaire, f: FicheInventaire): { photo: string; repere: Repere } | undefined {
  const photo = f.repere && inv.tiroirs?.find((t) => t.id === f.tiroir)?.photo;
  return photo && f.repere ? { photo, repere: f.repere } : undefined;
}

/** Normalise un texte pour la recherche : accents, « 4k7 » → « 4.7k », µ → u, Ω supprimé. */
export function normaliser(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/ω|ohms?\b/g, "")
    .replace(/µ/g, "u")
    .replace(/,/g, ".")
    .replace(/(\d)\s+([a-z])/g, "$1$2")
    .replace(/(\d)([kmnpu])(\d)/g, "$1.$3$2")
    .replace(/\s+/g, " ")
    .trim();
}

const indexes = new WeakMap<FicheInventaire, string>();
function botte(f: FicheInventaire): string {
  let h = indexes.get(f);
  if (h === undefined) {
    h = normaliser([f.nom, f.valeur, f.famille, f.reference, f.tiroir].filter(Boolean).join(" "));
    indexes.set(f, h);
  }
  return h;
}

/** Les fiches qui contiennent tous les mots de la requête, les plus pertinentes d'abord. */
export function chercher(inv: FicheInventaire[], requete: string, max = 30): FicheInventaire[] {
  const mots = normaliser(requete).split(" ").filter((m) => m.length > 0);
  if (!mots.length) return [];
  const res: { f: FicheInventaire; score: number }[] = [];
  for (const f of inv) {
    const h = botte(f);
    if (!mots.every((m) => h.includes(m))) continue;
    const nom = normaliser(f.nom);
    let score = 0;
    for (const m of mots) {
      if (new RegExp(`(^|[^a-z0-9.])${m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(h)) score += 2;
      if (nom.startsWith(m)) score += 1;
    }
    if (f.tiroir === "NL") score -= 1; // commandé, pas encore rangé
    if (f.statut === "à vérifier") score -= 0.5;
    res.push({ f, score });
  }
  return res
    .sort((a, b) => b.score - a.score || a.f.nom.localeCompare(b.f.nom, "fr", { numeric: true }))
    .slice(0, max)
    .map((x) => x.f);
}

/**
 * Pièces prises dans l'inventaire dont la fiche n'existe plus (retirée ou fusionnée par le projet Inventaire,
 * 15.12.2026) : à signaler et à remplacer, jamais à recréer. Rien tant que l'inventaire n'est pas chargé.
 */
export function fichesIntrouvables(composants: Composant[], inv: FicheInventaire[]): Composant[] {
  if (!inv.length) return [];
  const ids = new Set(inv.map((f) => f.id));
  return composants.filter((c) => c.source === "inventaire" && !!c.inventaire_id && !ids.has(c.inventaire_id));
}
/** Statut envoyé à l'inventaire pour une fiche introuvable (≤ 80 caractères, champ du relais). */
export const STATUT_FICHE_INTROUVABLE = "fiche introuvable (retirée ou fusionnée) : à signaler, ne pas recréer";

/** Quantité « inconnue » dans l'inventaire : la pièce est présente, mais personne ne l'a comptée. */
export const quantiteNonGarantie = (f: FicheInventaire) => /inconnu/i.test(f.quantite ?? "");
/** Pièce récupérée qui n'a pas encore de case dans son tiroir. */
export const aRanger = (f: FicheInventaire) => /^\s*[àa] ranger\b|\(\s*[àa] ranger\s*\)\s*$/i.test(f.emplacement ?? "");

/** Quantité à afficher (« ~20 », « quantité non garantie »). */
export function quantiteAffichee(f: FicheInventaire): string | undefined {
  if (!f.quantite) return undefined;
  return quantiteNonGarantie(f) ? "présente, quantité non garantie" : f.quantite;
}

/** Note pour la liste de pièces : compter sur place, chercher une pièce pas encore rangée. */
export function noteStock(f: FicheInventaire): string | undefined {
  const n: string[] = [];
  if (quantiteNonGarantie(f)) n.push("quantité non garantie : compte les pièces sur place avant de compter dessus");
  if (aRanger(f) && f.tiroir !== "NL") n.push(`pas encore de case dans le tiroir ${f.tiroir} : demande à un·e animateur·ice où elle se trouve`);
  return n.length ? `${n.join(" ; ")}.` : undefined;
}

export function emplacement(f: FicheInventaire): string {
  if (f.tiroir === "NL") return "Commandé, pas encore rangé";
  return [`Tiroir ${f.tiroir}`, f.emplacement].filter(Boolean).join(" · ");
}

// ---------------------------------------------------------------------------
// Références (R1, C1…) et ajout au projet

const PREFIXES: [RegExp, string][] = [
  [/r[ée]gulateur|\b(LM|L|MC|UA)?78(0[5-9]|1[25])\b|\bLM317\b|\bAMS1117\b/i, "U"],
  [/[ée]cran|afficheur|\boled\b|\blcd\b|display/i, "U"],
  [/transfo/i, "T"],
  [/r[ée]sistance|r[ée]sistor|^r\b/i, "R"],
  [/potentiom|trimmer/i, "RV"],
  [/condensateur|capacit/i, "C"],
  [/\bled\b|diode|zener|schottky/i, "D"],
  [/transistor|mosfet|bc5|2n2|irf/i, "Q"],
  [/\bembase\b/i, "J"], // embase secteur avec porte-fusible : un connecteur
  [/fusible|polyfuse/i, "F"],
  [/relais/i, "K"],
  [/inductance|bobine|self/i, "L"],
  [/interrupteur|bouton|switch|poussoir/i, "SW"],
  [/connecteur|bornier|jack|usb|header|prise|wago|barrettes?\b|fiche (secteur|m[âa]le|femelle)/i, "J"],
  [/buzzer|haut-parleur|avertisseur/i, "BZ"],
  [/quartz|cristal|oscillateur/i, "Y"],
  [/pile|batterie|accu/i, "BT"],
  [/moteur/i, "M"],
];

/**
 * Préfixe de référence d'après le nom de la pièce : le mot cherché le plus tôt dans la désignation gagne
 * (« Fusible …, phase du transformateur » est un fusible, pas un transformateur), puis la famille d'inventaire.
 */
export function prefixeReference(designation: string, famille = ""): string {
  let meilleur: { i: number; p: string } | undefined;
  for (const [re, p] of PREFIXES) {
    const m = re.exec(designation);
    if (m && (!meilleur || m.index < meilleur.i)) meilleur = { i: m.index, p };
  }
  if (meilleur) return meilleur.p;
  for (const [re, p] of PREFIXES) if (re.test(famille)) return p;
  return "U";
}

export function prochaineReference(p: Projet, prefixe: string): string {
  let n = 1;
  const pris = new Set(p.composants.map((c) => c.ref));
  while (pris.has(`${prefixe}${n}`)) n++;
  return `${prefixe}${n}`;
}

/** Ajoute une fiche de l'inventaire au projet comme composant. */
export function ajouterDepuisInventaire(p: Projet, f: FicheInventaire, quantite = 1): Composant {
  const c: Composant = {
    ref: prochaineReference(p, prefixeReference(f.nom, f.famille)),
    designation: f.nom.slice(0, 200),
    quantite,
    source: "inventaire",
    inventaire_id: f.id,
  };
  if (f.valeur) c.valeur = f.valeur.slice(0, 60);
  if (f.fiche_technique) c.fiche_technique = f.fiche_technique;
  reprendreMontage(c, f);
  p.composants.push(c);
  return c;
}

// ---------------------------------------------------------------------------
// Recherche manuelle et remplacement d'une pièce

export interface FiltreInventaire {
  texte?: string;
  famille?: string;
  tiroir?: string;
}

/** Ordre des meubles : tiroirs connus par nom (T2 avant T10), puis tiroir inconnu, puis commandé pas rangé. */
const rangTiroir = (t: string) => (t === "NL" ? 2 : t === "?" ? 1 : 0);
/**
 * Ordre des tiroirs : celui du meuble (liste « tiroirs » de l'inventaire, du haut vers le bas) quand on l'a,
 * sinon par nom (P avant T, T2 avant T10), puis tiroir inconnu, puis commandé pas rangé.
 */
function comparateurTiroirs(ordre: string[] = []): (a: string, b: string) => number {
  const pos = new Map(ordre.filter((t) => t !== "NL").map((t, i) => [t, i]));
  const rang = (t: string) => pos.get(t) ?? (rangTiroir(t) ? 1e6 + rangTiroir(t) : 1e5);
  return (a, b) => rang(a) - rang(b) || a.localeCompare(b, "fr", { numeric: true });
}

/** Toutes les fiches qui passent les filtres. Sans texte : triées par tiroir, case puis nom (pour faire défiler). */
export function filtrerInventaire(inv: FicheInventaire[], filtre: FiltreInventaire, ordreTiroirs: string[] = []): FicheInventaire[] {
  const comparerTiroirs = comparateurTiroirs(ordreTiroirs);
  const garde = (f: FicheInventaire) => (!filtre.famille || f.famille === filtre.famille) && (!filtre.tiroir || f.tiroir === filtre.tiroir);
  if (filtre.texte?.trim()) return chercher(inv, filtre.texte, inv.length).filter(garde);
  return inv
    .filter(garde)
    .sort(
      (a, b) =>
        comparerTiroirs(a.tiroir, b.tiroir) ||
        (a.emplacement ?? "").localeCompare(b.emplacement ?? "", "fr", { numeric: true }) ||
        a.nom.localeCompare(b.nom, "fr", { numeric: true }),
    );
}

/** Valeurs distinctes d'un champ avec leur nombre de fiches (familles par nom, tiroirs dans l'ordre des meubles). */
export function compterPar(inv: FicheInventaire[], champ: "famille" | "tiroir", ordreTiroirs: string[] = []): { valeur: string; n: number }[] {
  const comparerTiroirs = comparateurTiroirs(ordreTiroirs);
  const m = new Map<string, number>();
  for (const f of inv) m.set(f[champ], (m.get(f[champ]) ?? 0) + 1);
  const comparer = champ === "tiroir" ? comparerTiroirs : (a: string, b: string) => a.localeCompare(b, "fr", { numeric: true });
  return [...m].map(([valeur, n]) => ({ valeur, n })).sort((a, b) => comparer(a.valeur, b.valeur));
}

export function nomTiroir(t: string): string {
  return t === "NL" ? "Commandé, pas encore rangé" : t === "?" ? "Tiroir inconnu" : `Tiroir ${t}`;
}

/**
 * Remplace une pièce de la liste par une fiche de l'inventaire. La référence (R1, U2…) et les liaisons
 * du schéma restent : si la pièce était déjà reliée, on demande de vérifier les broches.
 */
export function remplacerParInventaire(p: Projet, ref: string, f: FicheInventaire, maintenant = new Date()): Composant | undefined {
  const c = p.composants.find((x) => x.ref === ref);
  if (!c) return undefined;
  const avant = [c.designation, c.valeur].filter(Boolean).join(" ");
  c.designation = f.nom.slice(0, 200);
  c.source = "inventaire";
  c.inventaire_id = f.id;
  if (f.valeur) c.valeur = f.valeur.slice(0, 60);
  else delete c.valeur;
  if (f.fiche_technique) c.fiche_technique = f.fiche_technique;
  else delete c.fiche_technique;
  reprendreMontage(c, f);
  if (p.netlist.nets.some((n) => n.connexions.some((x) => x.ref === ref)))
    p.verifications.push({ etape: "schema", statut: "a_verifier", message: `${ref} remplacé (${avant} → ${c.designation}) : vérifie que ses broches dans le schéma correspondent à la nouvelle pièce.` });
  p.historique.push({ date: maintenant.toISOString(), etape: "pieces", action: `${ref} remplacé par ${c.designation} (inventaire)`, par: "membre" });
  return c;
}

// ---------------------------------------------------------------------------
// Recherche web (pièces absentes de l'inventaire)

export interface LienWeb {
  nom: string;
  url: string;
}

/** Liens de recherche chez des fournisseurs (liste à confirmer par le Fablab). */
export function liensRecherche(texte: string): LienWeb[] {
  const q = encodeURIComponent(texte.trim());
  return [
    { nom: "Distrelec (Suisse)", url: `https://www.distrelec.ch/search?q=${q}` },
    { nom: "DigiKey", url: `https://www.digikey.ch/fr/products/result?keywords=${q}` },
    { nom: "Mouser", url: `https://www.mouser.ch/c/?q=${q}` },
    { nom: "AliExpress", url: `https://www.aliexpress.com/w/wholesale-${q}.html` },
  ];
}

// ---------------------------------------------------------------------------
// Dialogue avec Claude : liste de pièces

export interface PieceProposee {
  designation: string;
  valeur?: string;
  quantite: number;
  role: string;
  inventaire_id?: string;
  recherche_web?: string;
  /** « fils » : pièce hors de la carte, reliée par des fils (piles, LED déportée, bouton en façade…). */
  pose?: "carte" | "fils";
}

export interface ListePieces {
  pieces: PieceProposee[];
  points_a_verifier: string[];
}

function ligneInventaire(f: FicheInventaire): string {
  return [f.id, f.nom, f.valeur, f.quantite, f.tiroir].filter(Boolean).join(" | ");
}

/** Familles utiles pour une carte électronique (on n'envoie pas les outils ni la mécanique). */
const FAMILLES_UTILES = /Microcontr|Modules|Relais|Alimentation|Affichage|R[ée]sistance|Condensateur|Potentiom|Inductance|Semi-conducteur|Protection|Interrupteur|Connecteur|R[ée]gulateur|Circuits int|Moteur|Domotique/i;

export function construireInvitePieces(p: Projet, inv: FicheInventaire[], tiroirs: TiroirInventaire[] = []): string {
  const b = p.besoins;
  const avertis = tiroirs.filter((t) => t.avertissement);
  const utiles = inv.filter((f) => FAMILLES_UTILES.test(f.famille) && f.tiroir !== "NL");
  const secteur = concerneSecteur(p);
  return [
    "Tu aides un·e membre du Fablab-Riviera (Suisse romande) à choisir les pièces d'une carte électronique gravée sur la fraiseuse CNC du Fablab.",
    "Réponds en français de Suisse romande, au tutoiement, en écriture inclusive avec le point médian.",
    "",
    "Règles :",
    "- Utilise en priorité les pièces de l'inventaire du Fablab (liste ci-dessous) : indique alors leur identifiant exact dans « inventaire_id ».",
    "- Pour une pièce absente de l'inventaire, laisse « inventaire_id » vide et donne dans « recherche_web » les mots à chercher chez un fournisseur (référence précise si possible).",
    "- Préfère les composants traversants, faciles à souder. N'oublie pas les pièces discrètes (résistances, condensateurs de découplage, connecteurs d'alimentation).",
    "- Ne combine jamais plusieurs condensateurs (en parallèle ou en série) pour obtenir une valeur : choisis une seule pièce de la bonne valeur. Si l'inventaire ne l'a pas, propose l'achat (« recherche_web ») ou une recherche manuelle dans les tiroirs (« points_a_verifier »).",
    secteur
      ? "- Ce projet touche au secteur 230 V : inclus obligatoirement un porte-fusible et un fusible sur la phase, un bornier de terre (mise à la terre), des borniers à vis au pas de 5 mm pour la partie 230 V (écris « pas 5 mm » dans la désignation), et signale le danger dans « points_a_verifier », avec le contrôle obligatoire par un·e membre expérimenté·e avant la première mise sous tension."
      : "",
    "- « pose » : « fils » pour une pièce hors de la carte, reliée par des fils (piles, ruban ou LED déportée, moteur, haut-parleur, bouton ou potentiomètre en façade du boîtier), surtout si le cahier des charges le demande ; « carte » pour une pièce soudée sur la carte. La page met un bornier sur la carte pour ses fils. Jamais « fils » pour une résistance de moins de 1 W, une diode ou un composant à plus de 4 pattes (circuit intégré…).",
    "- Si une information manque pour choisir, ne l'invente pas : mets la question dans « points_a_verifier ».",
    ...avertis.map((t) => `- Tiroir ${t.id} : ${t.avertissement} Si tu proposes une pièce de ce tiroir, ajoute ce rappel dans « points_a_verifier ».`),
    "- Règles d'atelier du Fablab :",
    "  · Boîtier : propose les deux options, imprimer un boîtier en 3D (étape 8 du logiciel) ou acheter un boîtier du commerce (donne alors « recherche_web »).",
    "  · Câblage 230 V : du fil de récupération est disponible dans le tiroir T11 (pas dans la liste ci-dessous) ; propose-le plutôt que d'acheter du fil.",
    `  · Dès qu'un module s'enfiche (Arduino Nano, ESP32, module…) : barrettes femelles 2,54 mm de 20 contacts du tiroir T4, à couper à la pince${barrettesT4(inv) ? ` (inventaire_id ${barrettesT4(inv)!.id})` : ""}.`,
    `  · Pâte thermique (montage sur dissipateur) : rangée avec les modules Peltier${pateThermique(inv) ? `, tiroir ${pateThermique(inv)!.tiroir} (inventaire_id ${pateThermique(inv)!.id})` : ""}.`,
    `  · Gaine thermorétractable du tiroir T4${gainesT4(inv).length ? ` (inventaire_id ${gainesT4(inv).map((f) => f.id).join(", ")})` : ""} : un rouleau pour les petits fils de moins de 4 mm et un pour les câbles de 6 à 13 mm. Entre 4 et 6 mm, il n'y en a pas : à commander.`,
    "",
    "Cahier des charges (JSON) :",
    JSON.stringify({ titre: p.meta.titre, description: b.description, fonctions: b.fonctions, contraintes: b.contraintes, questions_reponses: b.questions_reponses }, null, 2),
    "",
    `Inventaire du Fablab (${utiles.length} fiches, format « identifiant | nom | valeur | quantité | tiroir ») :`,
    utiles.map(ligneInventaire).join("\n"),
    "",
    "Ta réponse : quelques phrases pour la personne, puis un seul bloc ```json exactement dans cette forme :",
    "```json",
    JSON.stringify(
      {
        pieces: [{ designation: "Résistance", valeur: "680 Ω", quantite: 1, role: "Limite le courant de la LED", inventaire_id: "identifiant ou vide", recherche_web: "mots à chercher si absente", pose: "carte" }],
        points_a_verifier: ["Point à vérifier avec un·e animateur·ice"],
      },
      null,
      2,
    ),
    "```",
  ]
    .filter((l) => l !== "")
    .join("\n");
}

export function extraireJSON(texte: string): { valeur?: unknown; explication: string; erreur?: string } {
  const brut = texte.trim();
  if (!brut) return { explication: "", erreur: "La réponse est vide : colle toute la réponse de Claude." };
  const blocs = [...brut.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/gi)];
  let source: string | undefined;
  let explication = brut;
  if (blocs.length) {
    const d = blocs[blocs.length - 1]!;
    source = d[1];
    explication = (brut.slice(0, d.index) + brut.slice(d.index! + d[0].length)).trim();
  } else {
    const a = brut.indexOf("{");
    const z = brut.lastIndexOf("}");
    if (a >= 0 && z > a) {
      source = brut.slice(a, z + 1);
      explication = (brut.slice(0, a) + brut.slice(z + 1)).trim();
    }
  }
  if (!source) return { explication: brut, erreur: "Aucune liste de pièces trouvée : la réponse doit contenir un bloc ```json. Vérifie que tu as tout copié." };
  try {
    return { valeur: JSON.parse(source), explication };
  } catch {
    return { explication, erreur: "Le bloc JSON est incomplet ou abîmé. Copie à nouveau toute la réponse." };
  }
}

export interface LecturePieces {
  ok: boolean;
  liste?: ListePieces;
  explication: string;
  erreurs: string[];
}

export function lireReponsePieces(texte: string, inv: FicheInventaire[]): LecturePieces {
  const r = extraireJSON(texte);
  if (r.erreur) return { ok: false, explication: r.explication, erreurs: [r.erreur] };
  const o = (r.valeur ?? {}) as Record<string, unknown>;
  const ids = new Set(inv.map((f) => f.id));
  const pieces: PieceProposee[] = [];
  const avertissements: string[] = [];
  for (const x of Array.isArray(o.pieces) ? o.pieces.slice(0, 80) : []) {
    if (!x || typeof x !== "object") continue;
    const q = x as Record<string, unknown>;
    if (typeof q.designation !== "string" || !q.designation.trim()) continue;
    const piece: PieceProposee = {
      designation: q.designation.trim().slice(0, 200),
      quantite: Math.max(1, Math.min(999, Math.round(Number(q.quantite) || 1))),
      role: typeof q.role === "string" ? q.role.trim().slice(0, 300) : "",
    };
    if (typeof q.valeur === "string" && q.valeur.trim()) piece.valeur = q.valeur.trim().slice(0, 60);
    if (typeof q.inventaire_id === "string" && q.inventaire_id.trim()) {
      if (ids.has(q.inventaire_id.trim())) piece.inventaire_id = q.inventaire_id.trim();
      else avertissements.push(`« ${piece.designation} » : identifiant d'inventaire inconnu, à chercher à la main.`);
    }
    if (typeof q.recherche_web === "string" && q.recherche_web.trim()) piece.recherche_web = q.recherche_web.trim().slice(0, 200);
    if (q.pose === "fils" || q.pose === "carte") piece.pose = q.pose;
    pieces.push(piece);
  }
  if (!pieces.length) return { ok: false, explication: r.explication, erreurs: ["La liste de pièces est vide."] };
  const points = (Array.isArray(o.points_a_verifier) ? o.points_a_verifier : [])
    .filter((x): x is string => typeof x === "string" && x.trim() !== "")
    .slice(0, 10)
    .map((x) => x.trim().slice(0, 1000));
  return { ok: true, liste: { pieces, points_a_verifier: [...avertissements, ...points] }, explication: r.explication, erreurs: [] };
}

/** Valeur comparable : « 680 Ω », « 680R » et « 680 ohms » donnent « 680 ». */
export function valeurComparable(v?: string): string {
  return (v ?? "")
    .toLowerCase()
    .replace(/,/g, ".")
    .replace(/\s+|ω|Ω|ohms?|\b(?=\d)|(?<=\d)r\b/gi, "")
    .trim();
}

/**
 * Remplace la liste de composants par celle proposée. Les composants déjà reliés au schéma (netlist) sont
 * gardés et la pièce proposée qui leur correspond (même lettre de référence, même valeur) les met à jour
 * au lieu d'être ajoutée une seconde fois.
 */
const CHIFFRE = /^\s*\d/;
const premierMot = (s: string) => normaliser(s).split(/[^a-z0-9]+/).find((m) => m.length >= 3) ?? "";

/**
 * Une pièce de la nouvelle liste reprend-elle un composant déjà relié au schéma ? Même fiche d'inventaire,
 * ou même valeur, ou même nom quand aucune valeur ne les distingue. Jamais une pièce sans rapport
 * (la pâte thermique ne prend pas la place d'une sonde DS18B20 sous prétexte qu'elles n'ont pas de valeur).
 */
function memePiece(x: ListePieces["pieces"][number], f: FicheInventaire | undefined, k: Composant): boolean {
  const valeurs = x.valeur && k.valeur ? valeurComparable(x.valeur) === valeurComparable(k.valeur) : undefined;
  if (valeurs) return true;
  // un coffret de l'inventaire couvre plusieurs valeurs : deux valeurs différentes restent deux pièces
  if (f && k.inventaire_id === f.id) return valeurs === undefined || !CHIFFRE.test(x.valeur!) || !CHIFFRE.test(k.valeur!);
  if (valeurs === false) return false;
  return premierMot(x.designation) === premierMot(k.designation);
}

export function integrerPieces(p: Projet, l: ListePieces, inv: FicheInventaire[], maintenant = new Date()): void {
  const relies = new Set(p.netlist.nets.flatMap((n) => n.connexions.map((c) => c.ref)));
  p.composants = p.composants.filter((c) => relies.has(c.ref));
  const gardes = [...p.composants];
  const parId = new Map(inv.map((f) => [f.id, f]));
  for (const x of l.pieces) {
    const f = x.inventaire_id ? parId.get(x.inventaire_id) : undefined;
    const prefixe = prefixeReference(x.designation, f?.famille);
    // quantité 2 ou plus : la pièce couvre autant de composants déjà reliés (R1 et R2 en 680 Ω, par exemple)
    // Les composants déjà reliés qui correspondent reprennent la pièce : un par composant, et le dernier garde
    // le reste de la quantité (une pièce en quantité 2 restée un seul composant ne revient pas en double).
    const reprises = gardes.filter((k) => k.ref.replace(/\d+$/, "") === prefixe && memePiece(x, f, k)).slice(0, x.quantite);
    let reste = x.quantite;
    reprises.forEach((k, i) => {
      k.designation = x.designation;
      if (x.valeur) k.valeur = x.valeur;
      k.quantite = i === reprises.length - 1 ? reste : 1;
      reste -= k.quantite;
      k.source = f ? "inventaire" : x.recherche_web ? "web" : "a_definir";
      if (x.pose) k.pose = x.pose;
      if (f) {
        k.inventaire_id = f.id;
        if (f.fiche_technique) k.fiche_technique = f.fiche_technique;
        reprendreMontage(k, f);
      }
      gardes.splice(gardes.indexOf(k), 1);
    });
    if (reste <= 0) continue;
    const c: Composant = {
      ref: prochaineReference(p, prefixe),
      designation: x.designation,
      quantite: reste,
      source: f ? "inventaire" : x.recherche_web ? "web" : "a_definir",
    };
    if (x.valeur) c.valeur = x.valeur;
    if (x.pose) c.pose = x.pose;
    if (f) {
      c.inventaire_id = f.id;
      if (f.fiche_technique) c.fiche_technique = f.fiche_technique;
      reprendreMontage(c, f);
    } else if (x.recherche_web) c.lien = liensRecherche(x.recherche_web)[0]!.url;
    p.composants.push(c);
  }
  p.verifications = p.verifications.filter((v) => !(v.etape === "pieces" && v.statut === "a_verifier"));
  // Pièces reliées dans l'ancien schéma qu'aucune pièce de la nouvelle liste ne reprend : la nouvelle liste fait foi
  // (projet du feu, 17.12.2026 : les LED 10 mm remplacées par des 5 mm restaient dans la liste à côté des nouvelles,
  // et le schéma suivant devait se débrouiller avec les deux). Elles sortent de la liste et du schéma, et on le dit.
  if (gardes.length) {
    const retirees = new Set(gardes.map((k) => k.ref));
    p.composants = p.composants.filter((c) => !retirees.has(c.ref));
    for (const n of p.netlist.nets) n.connexions = n.connexions.filter((x) => !retirees.has(x.ref));
    p.netlist.nets = p.netlist.nets.filter((n) => n.connexions.length > 0);
    p.carte.placements = p.carte.placements.filter((x) => !retirees.has(x.ref));
    for (const k of gardes)
      p.verifications.push({
        etape: "pieces",
        statut: "a_verifier",
        message: `${k.ref} (${k.designation}) n'est plus dans la liste de pièces : retiré de la liste et du schéma. Redemande le schéma à l'étape 3, ou rajoute la pièce si Claude l'a oubliée.`,
      });
  }
  for (const m of l.points_a_verifier) p.verifications.push({ etape: "pieces", statut: "a_verifier", message: m });
  p.historique.push({
    date: maintenant.toISOString(),
    etape: "pieces",
    action: `Liste de pièces proposée par l'IA (${l.pieces.length} pièces, ${l.pieces.filter((x) => x.inventaire_id).length} dans l'inventaire)`,
    par: "ia",
  });
}

export interface ControlePieces {
  libelle: string;
  ok: boolean;
}

export function controlerPieces(p: Projet): ControlePieces[] {
  const c = p.composants;
  const aDefinir = c.filter((x) => x.source === "a_definir").length;
  const web = c.filter((x) => x.source === "web").length;
  const res: ControlePieces[] = [
    { libelle: "Au moins une pièce choisie", ok: c.length > 0 },
    { libelle: aDefinir ? `Pièces encore à définir (${aDefinir})` : "Toutes les pièces sont définies", ok: c.length > 0 && aDefinir === 0 },
    { libelle: web ? `Pièces à commander (${web}) : délai et prix vérifiés` : "Rien à commander", ok: web === 0 },
  ];
  if (concerneSecteur(p)) {
    const t = c.map((x) => `${x.designation} ${x.valeur ?? ""}`).join(" ");
    res.push({ libelle: "Secteur 230 V : fusible et porte-fusible prévus", ok: /fusible/i.test(t) });
    res.push({ libelle: "Secteur 230 V : bornier de terre prévu", ok: /terre|PE\b/i.test(t) });
  }
  return res;
}
