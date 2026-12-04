// Client du moteur robuste (Python sur le PC de l'atelier, joint par le relais puis Cloudflare Tunnel).
// La page ne dépend jamais de lui : si le moteur ne répond pas, on garde le calcul du navigateur.
import type { Projet } from "./projet.ts";
import { composantsPlaces, netsSecteur } from "./carte.ts";
import { adresseRelais, ErreurRelais } from "./relais.ts";
import type { PointDRC } from "./drc.ts";

/** Géométrie envoyée au moteur : les pastilles placées par la page (le moteur ne refait pas les empreintes). */
export interface GeometrieCarte {
  pastilles: { ref: string; n: number; broche?: string; net?: string; x: number; y: number; diametre: number; percage: number }[];
  nets_secteur: string[];
}

export function geometrieCarte(p: Projet): GeometrieCarte {
  return {
    pastilles: composantsPlaces(p).flatMap((q) => q.pastilles.map((x) => ({ ...x }))),
    nets_secteur: [...netsSecteur(p)],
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
}

async function appeler<T>(route: string, corps: unknown, codeMembre: string, base = adresseRelais(), delaiMs = 120_000): Promise<T> {
  if (!base) throw new ErreurRelais("Le relais n'est pas configuré : le moteur robuste est inaccessible.", 0);
  const ctrl = new AbortController();
  const minuterie = setTimeout(() => ctrl.abort(), delaiMs);
  try {
    const r = await fetch(`${base}/moteur/${route}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-code-membre": codeMembre },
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

/** Contrôle exact (Shapely) avec la netlist attendue du schéma. */
export function drcRobuste(p: Projet, codeMembre: string, base?: string): Promise<{ moteur: "robuste"; points: PointDRC[] }> {
  return appeler("drc", { projet: p, geometrie: geometrieCarte(p) }, codeMembre, base);
}

/** Gerber, Excellon et G-code Wegstr (isolation, un fichier par foret, détourage avec attaches). */
export function fabricationRobuste(p: Projet, codeMembre: string, reglages?: Record<string, number>, base?: string): Promise<ReponseFabrication> {
  return appeler("fabrication", { projet: p, geometrie: geometrieCarte(p), reglages }, codeMembre, base);
}

/** Netlist KiCad (SKiDL) et script SKiDL du projet. */
export function netlistRobuste(p: Projet, codeMembre: string, base?: string): Promise<{ moteur: "robuste"; fichiers: FichierMoteur[] }> {
  return appeler("netlist", { projet: p }, codeMembre, base);
}
