// Couche IA commune : trois voies, une seule invite, aucune clé API dans la page.
// 1. artefact : la page tourne comme artefact claude.ai, Claude répond sur le compte de la personne qui l'ouvre ;
// 2. copier-coller : la personne colle l'invite dans claude.ai et recolle la réponse (toujours possible) ;
// 3. relais : option, seulement si le relais a une clé et que la personne a un code membre.
import { demanderIA, lireEtatRelais, type Tache } from "./relais.ts";

export type VoieIA = "artefact" | "copier-coller" | "relais";

interface ErreurSample {
  code?: string;
  message?: string;
  text?: string;
}

type FonctionSample = ((
  entree: string,
  options?: { onText?: (u: { text: string; delta: string }) => void; signal?: AbortSignal; modelTier?: string; cache?: boolean; images?: Blob[] },
) => Promise<{ text: string; truncated: boolean }>) & { limits?: () => Promise<unknown> };

interface ClaudeArtefact {
  use(nom: string): Promise<unknown>;
}

function claudeArtefact(): ClaudeArtefact | undefined {
  const c = (globalThis as { claude?: ClaudeArtefact }).claude;
  return c && typeof c.use === "function" ? c : undefined;
}

let sample: Promise<FonctionSample | null> | undefined;

/** La fonction « demander à Claude » de l'artefact, ou null hors de claude.ai. */
export function lireSample(): Promise<FonctionSample | null> {
  if (!sample) {
    const c = claudeArtefact();
    sample = c ? c.use("sample").then((s) => (typeof s === "function" ? (s as FonctionSample) : null), () => null) : Promise.resolve(null);
  }
  return sample;
}

/** Vrai quand la page tourne dans un artefact claude.ai (même si la personne refuse ensuite l'accès à Claude). */
export function dansArtefact(): boolean {
  return claudeArtefact() !== undefined;
}

export interface EtatIA {
  voie: VoieIA;
  libelle: string;
}

/** Choisit la meilleure voie disponible. Ne bloque jamais : le copier-coller marche partout. */
export async function detecterVoie(): Promise<EtatIA> {
  if (await lireSample()) return { voie: "artefact", libelle: "IA : Claude (ton compte)" };
  if (!dansArtefact()) {
    const relais = await lireEtatRelais();
    if (relais.etat === "pret" && relais.iaConfiguree) return { voie: "relais", libelle: "IA : relais du Fablab" };
  }
  return { voie: "copier-coller", libelle: "IA : copier-coller vers claude.ai" };
}

export class ErreurIA extends Error {
  constructor(
    message: string,
    /** La voie ne marchera pas pour cette page : basculer en copier-coller. */
    readonly basculer: boolean,
    readonly partiel?: string,
  ) {
    super(message);
  }
}

function messageSample(e: ErreurSample): ErreurIA {
  switch (e.code) {
    case "cancelled":
      return new ErreurIA("Demande arrêtée.", false, e.text);
    case "not_granted":
    case "sampling_disabled":
    case "not_declared":
    case "capability_disabled":
    case "capability_removed":
      return new ErreurIA("Claude n'est pas autorisé dans cette page. Tu peux passer par le copier-coller vers claude.ai.", true);
    case "rate_limited":
      return new ErreurIA("Limite d'utilisation de ton compte Claude atteinte pour l'instant. Réessaie plus tard ou passe par le copier-coller.", false, e.text);
    case "session_expired":
      return new ErreurIA("Ta session claude.ai a expiré : reconnecte-toi, puis réessaie.", false);
    case "refused":
      return new ErreurIA("Claude n'a pas voulu répondre à cette demande. Reformule ta description.", false);
    case "prompt_too_large":
      return new ErreurIA("La description est trop longue. Raccourcis-la.", false);
    default:
      return new ErreurIA("Claude n'a pas pu répondre (problème passager). Réessaie dans un moment.", false, e.text);
  }
}

export interface OptionsDemande {
  onTexte?: (texteComplet: string) => void;
  signal?: AbortSignal;
  codeMembre?: string;
  /** Tâche annoncée au relais (choix du modèle). */
  tache?: Tache;
  /** Photos ou captures d'écran jointes (voie artefact seulement). */
  images?: Blob[];
}

/** Vrai si Claude peut recevoir des images dans cette page (artefact déclaré avec images). */
export async function imagesPossibles(): Promise<boolean> {
  const s = await lireSample();
  if (!s?.limits) return false;
  try {
    const l = (await s.limits()) as { images?: unknown } | null;
    return !!l?.images;
  } catch {
    return false;
  }
}

export const MESSAGE_IMAGES_COPIER =
  "Ici, Claude ne peut pas recevoir la photo directement : copie l'invite, ouvre claude.ai, joins la photo ou la capture à ton message (trombone), puis recolle la réponse.";

/** Envoie l'invite par la voie choisie et rend le texte complet de la réponse. */
export async function demander(voie: VoieIA, invite: string, o: OptionsDemande = {}): Promise<string> {
  if (voie === "artefact") {
    const s = await lireSample();
    if (!s) throw new ErreurIA("Claude n'est pas disponible ici.", true);
    const images = o.images?.length ? o.images : undefined;
    if (images && !(await imagesPossibles())) throw new ErreurIA(MESSAGE_IMAGES_COPIER, true);
    try {
      const r = await s(invite, {
        // Le schéma demande le plus de raisonnement (Opus côté relais).
        modelTier: o.tache === "schema" ? "complex" : "default",
        cache: false,
        signal: o.signal,
        onText: o.onTexte ? ({ text }) => o.onTexte!(text) : undefined,
        ...(images ? { images } : {}),
      });
      return r.text;
    } catch (e) {
      throw messageSample((e ?? {}) as ErreurSample);
    }
  }
  if (voie === "relais") {
    if (o.images?.length) throw new ErreurIA(MESSAGE_IMAGES_COPIER, true);
    if (!o.codeMembre) throw new ErreurIA("Saisis ton code membre.", false);
    try {
      const r = await demanderIA(o.tache ?? "pre-etude", [{ role: "user", content: invite }], o.codeMembre);
      o.onTexte?.(r.texte);
      return r.texte;
    } catch (e) {
      throw new ErreurIA(e instanceof Error ? e.message : "Le relais n'a pas répondu.", false);
    }
  }
  throw new ErreurIA("En copier-coller, c'est toi qui colles la réponse de Claude.", false);
}

/** Adresse de claude.ai pour une nouvelle conversation. */
export const ADRESSE_CLAUDE = "https://claude.ai/new";
