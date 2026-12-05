// Client du relais Cloudflare Worker.
// La clé API Claude reste dans le Worker : la page n'envoie qu'un code membre.

export type EtatRelais =
  | { etat: "non_configure" }
  | { etat: "hors_ligne"; detail: string }
  | { etat: "pret"; iaConfiguree: boolean; version: string };

export type EtatMoteur = { disponible: boolean; detail: string };

export type Tache = "pre-etude" | "pieces" | "schema" | "carte" | "cnc" | "montage" | "programmation" | "boitier" | "test";

export interface MessageIA {
  role: "user" | "assistant";
  content: string;
}

export interface ReponseIA {
  texte: string;
  modele: string;
  arret: string;
}

/** Adresse du relais, fixée à la compilation (variable VITE_RELAIS_URL). Vide = pas de relais. */
export function adresseRelais(): string | null {
  const brute = (import.meta.env?.VITE_RELAIS_URL as string | undefined)?.trim();
  return brute ? brute.replace(/\/+$/, "") : null;
}

async function avecDelai(url: string, init: RequestInit = {}, ms = 5000): Promise<Response> {
  const ctrl = new AbortController();
  const minuterie = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(minuterie);
  }
}

export async function lireEtatRelais(base = adresseRelais()): Promise<EtatRelais> {
  if (!base) return { etat: "non_configure" };
  try {
    const r = await avecDelai(`${base}/sante`);
    if (!r.ok) return { etat: "hors_ligne", detail: `réponse ${r.status}` };
    const j = (await r.json()) as { ia_configuree?: boolean; version?: string };
    return { etat: "pret", iaConfiguree: Boolean(j.ia_configuree), version: String(j.version ?? "?") };
  } catch {
    return { etat: "hors_ligne", detail: "relais injoignable" };
  }
}

/**
 * Le moteur robuste tourne sur un PC connecté (Cloudflare Tunnel).
 * S'il ne répond pas, l'application continue avec le moteur du navigateur : elle ne bloque jamais.
 */
export async function lireEtatMoteur(base = adresseRelais()): Promise<EtatMoteur> {
  if (!base) return { disponible: false, detail: "pas de relais configuré" };
  try {
    const r = await avecDelai(`${base}/moteur/etat`, {}, 6000);
    if (!r.ok) return { disponible: false, detail: `réponse ${r.status}` };
    const j = (await r.json()) as { disponible?: boolean; detail?: string };
    return { disponible: Boolean(j.disponible), detail: String(j.detail ?? "") };
  } catch {
    return { disponible: false, detail: "moteur injoignable" };
  }
}

export class ErreurRelais extends Error {
  readonly statut: number;
  constructor(message: string, statut: number) {
    super(message);
    this.statut = statut;
  }
}

/** Envoie une demande à l'IA par le relais. Le relais choisit le modèle selon la tâche. */
export async function demanderIA(
  tache: Tache,
  messages: MessageIA[],
  codeMembre: string,
  systeme?: string,
  base = adresseRelais(),
): Promise<ReponseIA> {
  if (!base) throw new ErreurRelais("Le relais IA n'est pas encore configuré.", 0);
  const r = await avecDelai(
    `${base}/ia`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-code-membre": codeMembre },
      body: JSON.stringify({ tache, messages, systeme }),
    },
    120_000,
  );
  const j = (await r.json().catch(() => ({}))) as { erreur?: string; texte?: string; modele?: string; arret?: string };
  if (!r.ok) throw new ErreurRelais(j.erreur ?? `Le relais a répondu ${r.status}.`, r.status);
  return { texte: j.texte ?? "", modele: j.modele ?? "", arret: j.arret ?? "" };
}

/**
 * Dépose les compléments de stock dans la file privée du relais (relue par le projet Inventaire).
 * Rend null si c'est enregistré, sinon un message pour la personne.
 */
export async function deposerComplements(complements: unknown[], base = adresseRelais()): Promise<string | null> {
  if (!base) return "Cette version de la page n'a pas de relais : télécharge le fichier des compléments et donne-le à un·e animateur·ice.";
  try {
    const r = await avecDelai(`${base}/complements`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ complements }) }, 10000);
    if (r.ok) return null;
    const j = (await r.json().catch(() => ({}))) as { erreur?: string };
    return j.erreur ?? `Le relais a répondu ${r.status}.`;
  } catch {
    return "Le relais ne répond pas (pas de réseau, ou page ouverte dans claude.ai) : télécharge le fichier des compléments à la place.";
  }
}
