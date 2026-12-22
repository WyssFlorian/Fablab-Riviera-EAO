// Client du moteur robuste (Python sur le PC de l'atelier, joint par le relais puis Cloudflare Tunnel).
// La page ne dépend jamais de lui : si le moteur ne répond pas, on garde le calcul du navigateur.
import type { Composant, Projet } from "./projet.ts";
import { empreinteKicadComposant } from "./empreintes.ts";
import { VERSION_BIBLIOTHEQUE } from "./kicad-bibliotheque.ts";
import { toutesPastilles, netsSecteur, trousFixation, type TrouFixation } from "./carte.ts";
import { adresseRelais, ErreurRelais } from "./relais.ts";
import type { PointDRC } from "./drc.ts";

/** Géométrie envoyée au moteur : les pastilles placées par la page (le moteur ne refait pas les empreintes). */
export interface GeometrieCarte {
  pastilles: { ref: string; n: number; broche?: string; net?: string; x: number; y: number; diametre: number; percage: number }[];
  nets_secteur: string[];
  /** Trous de fixation aux 4 coins, fraisés avec le détourage. */
  trous_fixation?: TrouFixation[];
}

export function geometrieCarte(p: Projet): GeometrieCarte {
  const trous = trousFixation(p);
  return {
    pastilles: toutesPastilles(p).map((x) => ({ ...x })),
    nets_secteur: [...netsSecteur(p)],
    ...(trous.length ? { trous_fixation: trous } : {}),
  };
}

export interface FichierMoteur {
  nom: string;
  type: "gerber" | "excellon" | "gcode" | "autre";
  outil?: string;
  contenu: string;
}

export interface ReponseFabrication {
  moteur: "robuste";
  erreurs_drc: PointDRC[];
  fichiers: FichierMoteur[];
  /** Problèmes qui feraient échouer le chargement dans le logiciel Wegstr (vide = tout va bien). */
  controle_wegstr: Record<string, string[]>;
  reglages: Record<string, number>;
  /** Nombre de trous de fixation fraisés ; absent si le moteur installé ne les connaît pas encore. */
  trous_fixation?: number;
}

/** Adresse du moteur quand la page est ouverte sur le PC de l'atelier lui-même : pas de relais, pas de code. */
export const ADRESSE_LOCALE = "http://127.0.0.1:8765";

/**
 * Le moteur tourne-t-il sur ce PC ? Appelé seulement après un clic (le navigateur peut demander
 * l'autorisation d'accéder aux applications de l'appareil) ; réponse en 1,5 s au plus.
 */
export async function moteurLocalDisponible(adresse = ADRESSE_LOCALE, delaiMs = 1500): Promise<boolean> {
  const ctrl = new AbortController();
  const minuterie = setTimeout(() => ctrl.abort(), delaiMs);
  try {
    const r = await fetch(`${adresse}/sante`, { signal: ctrl.signal });
    const j = (await r.json().catch(() => ({}))) as { moteur?: string };
    return r.ok && j.moteur === "eao";
  } catch {
    return false;
  } finally {
    clearTimeout(minuterie);
  }
}

/** codeMembre null : appel direct du moteur local (route sans /moteur, sans code membre). */
async function appeler<T>(route: string, corps: unknown, codeMembre: string | null, base = codeMembre === null ? ADRESSE_LOCALE : adresseRelais(), delaiMs = 120_000): Promise<T> {
  if (!base) throw new ErreurRelais("Le relais n'est pas configuré : le moteur robuste est inaccessible.", 0);
  const ctrl = new AbortController();
  const minuterie = setTimeout(() => ctrl.abort(), delaiMs);
  try {
    const r = await fetch(codeMembre === null ? `${base}/${route}` : `${base}/moteur/${route}`, {
      method: "POST",
      headers: codeMembre === null ? { "content-type": "application/json" } : { "content-type": "application/json", "x-code-membre": codeMembre },
      body: JSON.stringify(corps),
      signal: ctrl.signal,
    });
    const j = (await r.json().catch(() => ({}))) as T & { erreur?: string; detail?: string };
    if (!r.ok) throw new ErreurRelais(j.erreur ?? j.detail ?? `Le moteur a répondu ${r.status}.`, r.status);
    return j;
  } catch (e) {
    if (e instanceof ErreurRelais) throw e;
    throw new ErreurRelais("Le moteur robuste ne répond pas (PC de l'atelier éteint ?).", 0);
  } finally {
    clearTimeout(minuterie);
  }
}

/** Contrôle exact (codeMembre null = moteur local du PC de l'atelier) (Shapely) avec la netlist attendue du schéma. */
export function drcRobuste(p: Projet, codeMembre: string | null, base?: string): Promise<{ moteur: "robuste"; points: PointDRC[] }> {
  return appeler("drc", { projet: p, geometrie: geometrieCarte(p) }, codeMembre, base);
}

/** Gerber, Excellon et G-code Wegstr (isolation, un fichier par foret, détourage avec attaches). */
export function fabricationRobuste(p: Projet, codeMembre: string | null, reglages?: Record<string, number>, base?: string): Promise<ReponseFabrication> {
  return appeler("fabrication", { projet: p, geometrie: geometrieCarte(p), reglages }, codeMembre, base);
}

/** Netlist KiCad (SKiDL) et script SKiDL du projet. */
export function netlistRobuste(p: Projet, codeMembre: string | null, base?: string): Promise<{ moteur: "robuste"; fichiers: FichierMoteur[] }> {
  return appeler("netlist", { projet: p }, codeMembre, base);
}

/**
 * Quel chemin vers le moteur : le moteur local (page ouverte sur le PC de l'atelier, sans code),
 * sinon le relais avec le code membre. null : ni l'un ni l'autre (code manquant).
 */
export async function accesMoteur(code: string): Promise<{ local: boolean; code: string | null } | null> {
  if (await moteurLocalDisponible()) return { local: true, code: null };
  return code ? { local: false, code } : null;
}

export interface PointKiCad {
  niveau: "erreur" | "avertissement";
  message: string;
}

export interface ReponseSchemaKiCad {
  moteur: "robuste";
  fichiers: FichierMoteur[];
  /** Contrôle électrique de KiCad ; null si kicad-cli manque sur le PC. */
  erc: PointKiCad[] | null;
  avertissements: string[];
}

/** Schéma KiCad (.kicad_sch, symboles officiels) et contrôle électrique de KiCad. */
export function schemaRobuste(p: Projet, codeMembre: string | null, base?: string): Promise<ReponseSchemaKiCad> {
  return appeler("schema", { projet: avecEmpreintesKicad(p) }, codeMembre, base);
}

/**
 * Projet envoyé au PC de l'atelier : chaque pièce dont l'empreinte KiCad est sûre et présente dans la version de
 * KiCad installée porte « empreinte_kicad » (lu par moteur/eao_moteur/kicad.py pour le fichier KiCad).
 */
export function avecEmpreintesKicad(p: Projet): Projet {
  const copie = structuredClone(p);
  for (const c of copie.composants as (Composant & { empreinte_kicad?: string })[]) {
    const k = empreinteKicadComposant(c);
    if (k.confiance === "sure" && k.empreinte && !k.empreinte.includes("{n") && k.bibliotheque === `KiCad ${VERSION_BIBLIOTHEQUE}`) c.empreinte_kicad = k.empreinte;
  }
  return copie;
}
