// Relais Cloudflare Worker de l'EAO Fablab-Riviera.
//
// Rôle :
//  - garder la clé API Claude hors de la page (secret ANTHROPIC_API_KEY) ;
//  - n'accepter que les membres (code membre) et l'origine de l'application ;
//  - appliquer un quota par membre et par jour (KV QUOTAS) ;
//  - choisir le modèle selon la tâche, pour que la page ne puisse pas choisir un modèle coûteux ;
//  - dire si le moteur robuste (PC connecté par Cloudflare Tunnel) répond, et lui transmettre les
//    demandes des membres (DRC, fabrication, netlist, routage) avec les en-têtes Cloudflare Access.
import Anthropic from "@anthropic-ai/sdk";

export const VERSION = "0.1.0";

export interface Env {
  ANTHROPIC_API_KEY?: string;
  /** Codes membres acceptés, séparés par des virgules (secret). */
  CODES_MEMBRES?: string;
  /** Origines autorisées, séparées par des virgules, par exemple https://eao.fablab-riviera.ch */
  ORIGINES_AUTORISEES?: string;
  /** Nombre de demandes IA par code membre et par jour (défaut 40). */
  QUOTA_JOUR?: string;
  /** Adresse publique du moteur robuste (tunnel), par exemple https://moteur-eao.example.ch */
  MOTEUR_URL?: string;
  /**
   * Service Workers VPC vers le tunnel privé du PC de l'atelier (choix de Florian, 4.12.2026) :
   * pas d'adresse publique ni de DNS. S'il est présent, il remplace MOTEUR_URL.
   */
  MOTEUR?: { fetch: (requete: Request) => Promise<Response> };
  /** Jeton de service Cloudflare Access du tunnel (facultatif). */
  MOTEUR_ACCESS_ID?: string;
  MOTEUR_ACCESS_SECRET?: string;
  /** Jeton partagé avec le moteur (en-tête x-eao-jeton), en plus de Cloudflare Access (secret, facultatif). */
  MOTEUR_JETON?: string;
  QUOTAS?: KVNamespace;
}

export type Tache = "pre-etude" | "pieces" | "schema" | "carte" | "cnc" | "montage" | "programmation" | "boitier" | "test";

interface ReglageTache {
  modele: "claude-opus-5-5" | "claude-sonnet-5-5" | "claude-haiku-5-5";
  maxTokens: number;
  effort: "low" | "medium" | "high";
}

/** Choix du modèle par tâche : voir le plan de réalisation (coûts d'exploitation). */
export const REGLAGES: Record<Tache, ReglageTache> = {
  "pre-etude": { modele: "claude-sonnet-5-5", maxTokens: 4000, effort: "medium" },
  pieces: { modele: "claude-haiku-5-5", maxTokens: 4000, effort: "low" },
  schema: { modele: "claude-opus-5-5", maxTokens: 16000, effort: "high" },
  carte: { modele: "claude-sonnet-5-5", maxTokens: 4000, effort: "medium" },
  cnc: { modele: "claude-sonnet-5-5", maxTokens: 3000, effort: "low" },
  montage: { modele: "claude-haiku-5-5", maxTokens: 3000, effort: "low" },
  programmation: { modele: "claude-sonnet-5-5", maxTokens: 12000, effort: "medium" },
  boitier: { modele: "claude-sonnet-5-5", maxTokens: 4000, effort: "medium" },
  test: { modele: "claude-haiku-5-5", maxTokens: 200, effort: "low" },
};

export interface DemandeIA {
  tache: Tache;
  systeme?: string;
  messages: { role: "user" | "assistant"; content: string }[];
}

export interface ReponseIA {
  texte: string;
  modele: string;
  arret: string;
  usage: { entree: number; sortie: number; cache_lu: number };
}

/** Appel à Claude, isolé pour pouvoir le remplacer dans les tests. */
export type AppelClaude = (env: Env, demande: DemandeIA, reglage: ReglageTache) => Promise<ReponseIA>;

export const appelClaude: AppelClaude = async (env, demande, reglage) => {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const avecRepli = reglage.modele !== "claude-haiku-5-5";
  const reponse = await client.beta.messages.create({
    model: reglage.modele,
    max_tokens: reglage.maxTokens,
    // Cache automatique : la consigne système et l'historique sont relus à 5 % du prix.
    cache_control: { type: "ephemeral" },
    output_config: { effort: reglage.effort },
    system: demande.systeme,
    messages: demande.messages,
    // Si un filtre de sécurité refuse à tort, l'API relance la demande sur un modèle de repli.
    ...(avecRepli ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
  });
  const texte = reponse.content
    .filter((b): b is Extract<typeof b, { type: "text" }> => b.type === "text")
    .map((b) => b.text)
    .join("");
  return {
    texte,
    modele: reponse.model,
    arret: reponse.stop_reason ?? "",
    usage: {
      entree: reponse.usage.input_tokens,
      sortie: reponse.usage.output_tokens,
      cache_lu: reponse.usage.cache_read_input_tokens ?? 0,
    },
  };
};

function liste(valeur?: string): string[] {
  return (valeur ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function entetesCors(origine: string | null, env: Env): Record<string, string> {
  const autorisees = liste(env.ORIGINES_AUTORISEES);
  const ok = origine && autorisees.includes(origine);
  return {
    ...(ok ? { "access-control-allow-origin": origine } : {}),
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, x-code-membre",
    "access-control-max-age": "86400",
    vary: "Origin",
  };
}

function json(corps: unknown, statut: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(corps), {
    status: statut,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...cors },
  });
}

/** Comparaison en temps constant, pour ne pas révéler les codes par la durée de réponse. */
function egal(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function empreinte(texte: string): Promise<string> {
  const octets = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte));
  return [...new Uint8Array(octets)].slice(0, 8).map((o) => o.toString(16).padStart(2, "0")).join("");
}

const TAILLE_MAX_CORPS = 400_000;
const MESSAGES_MAX = 60;

function lireDemande(brut: unknown): DemandeIA | string {
  if (!brut || typeof brut !== "object") return "Corps de demande invalide.";
  const d = brut as Record<string, unknown>;
  if (typeof d.tache !== "string" || !(d.tache in REGLAGES)) return "Tâche inconnue.";
  if (!Array.isArray(d.messages) || d.messages.length === 0 || d.messages.length > MESSAGES_MAX)
    return "La liste des messages est vide ou trop longue.";
  for (const m of d.messages) {
    if (!m || typeof m !== "object") return "Message invalide.";
    const { role, content } = m as Record<string, unknown>;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string" || !content.trim())
      return "Message invalide.";
  }
  if ((d.messages[0] as { role: string }).role !== "user") return "La conversation doit commencer par un message du membre.";
  if (d.systeme !== undefined && typeof d.systeme !== "string") return "Consigne système invalide.";
  return { tache: d.tache as Tache, systeme: d.systeme as string | undefined, messages: d.messages as DemandeIA["messages"] };
}

async function verifierQuota(env: Env, code: string): Promise<boolean> {
  if (!env.QUOTAS) return true; // pas de KV lié : pas de quota (à éviter en production)
  const max = Number.parseInt(env.QUOTA_JOUR ?? "40", 10) || 40;
  const jour = new Date().toISOString().slice(0, 10);
  const cle = `quota:${await empreinte(code)}:${jour}`;
  const deja = Number.parseInt((await env.QUOTAS.get(cle)) ?? "0", 10) || 0;
  if (deja >= max) return false;
  await env.QUOTAS.put(cle, String(deja + 1), { expirationTtl: 60 * 60 * 48 });
  return true;
}

/** Routes du moteur robuste que la page peut appeler par le relais. */
export const ROUTES_MOTEUR = ["drc", "fabrication", "netlist", "routage", "schema"] as const;
const TAILLE_MAX_MOTEUR = 2_000_000;

function entetesMoteur(env: Env): Record<string, string> {
  const h: Record<string, string> = {};
  if (env.MOTEUR_ACCESS_ID && env.MOTEUR_ACCESS_SECRET) {
    h["CF-Access-Client-Id"] = env.MOTEUR_ACCESS_ID;
    h["CF-Access-Client-Secret"] = env.MOTEUR_ACCESS_SECRET;
  }
  if (env.MOTEUR_JETON) h["x-eao-jeton"] = env.MOTEUR_JETON;
  return h;
}

/** Hôte donné au moteur par le tunnel privé : seul le service Workers VPC décide de la destination. */
const HOTE_PRIVE = "http://moteur.eao";

function moteurConfigure(env: Env): boolean {
  return Boolean(env.MOTEUR || env.MOTEUR_URL);
}

function appelerMoteur(env: Env, chemin: string, init: RequestInit): Promise<Response> {
  if (env.MOTEUR) return env.MOTEUR.fetch(new Request(`${HOTE_PRIVE}${chemin}`, init));
  return fetch(`${env.MOTEUR_URL!.replace(/\/+$/, "")}${chemin}`, init);
}

async function transmettreMoteur(env: Env, route: string, corps: string): Promise<{ statut: number; texte: string }> {
  const ctrl = new AbortController();
  const minuterie = setTimeout(() => ctrl.abort(), 110_000);
  try {
    const r = await appelerMoteur(env, `/${route}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...entetesMoteur(env) },
      body: corps,
      signal: ctrl.signal,
    });
    return { statut: r.status, texte: await r.text() };
  } catch {
    return { statut: 504, texte: JSON.stringify({ erreur: "Le moteur robuste ne répond pas (PC de l'atelier éteint ?)." }) };
  } finally {
    clearTimeout(minuterie);
  }
}

async function etatMoteur(env: Env): Promise<{ disponible: boolean; detail: string }> {
  if (!moteurConfigure(env)) return { disponible: false, detail: "moteur robuste non configuré" };
  const ctrl = new AbortController();
  const minuterie = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await appelerMoteur(env, "/sante", { headers: entetesMoteur(env), signal: ctrl.signal });
    return r.ok ? { disponible: true, detail: "moteur robuste prêt" } : { disponible: false, detail: `réponse ${r.status}` };
  } catch {
    return { disponible: false, detail: "moteur injoignable (PC éteint ?)" };
  } finally {
    clearTimeout(minuterie);
  }
}

export function creerRelais(appel: AppelClaude = appelClaude) {
  return {
    async fetch(requete: Request, env: Env): Promise<Response> {
      const url = new URL(requete.url);
      const origine = requete.headers.get("origin");
      const cors = entetesCors(origine, env);

      if (requete.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

      if (requete.method === "GET" && url.pathname === "/sante") {
        return json({ ok: true, version: VERSION, ia_configuree: Boolean(env.ANTHROPIC_API_KEY) }, 200, cors);
      }

      if (requete.method === "GET" && url.pathname === "/moteur/etat") {
        return json(await etatMoteur(env), 200, cors);
      }

      const routeMoteur = /^\/moteur\/([a-z]+)$/.exec(url.pathname)?.[1];
      if (requete.method === "POST" && routeMoteur && (ROUTES_MOTEUR as readonly string[]).includes(routeMoteur)) {
        if (origine && !liste(env.ORIGINES_AUTORISEES).includes(origine)) return json({ erreur: "Origine non autorisée." }, 403, cors);
        const code = (requete.headers.get("x-code-membre") ?? "").trim();
        if (!code || !liste(env.CODES_MEMBRES).some((c) => egal(c, code))) return json({ erreur: "Code membre inconnu." }, 401, cors);
        if (!moteurConfigure(env)) return json({ erreur: "Le moteur robuste n'est pas encore installé : la page garde son calcul." }, 503, cors);
        const texte = await requete.text();
        if (texte.length > TAILLE_MAX_MOTEUR) return json({ erreur: "Demande trop longue." }, 413, cors);
        const r = await transmettreMoteur(env, routeMoteur, texte);
        return new Response(r.texte, { status: r.statut, headers: { ...cors, "content-type": "application/json; charset=utf-8" } });
      }

      if (requete.method === "POST" && url.pathname === "/ia") {
        // Un navigateur envoie toujours l'origine : on refuse celles qui ne sont pas l'application.
        if (origine && !liste(env.ORIGINES_AUTORISEES).includes(origine)) {
          return json({ erreur: "Origine non autorisée." }, 403, cors);
        }
        if (!env.ANTHROPIC_API_KEY) return json({ erreur: "La clé API n'est pas encore installée sur le relais." }, 503, cors);

        const code = (requete.headers.get("x-code-membre") ?? "").trim();
        const codes = liste(env.CODES_MEMBRES);
        if (!code || !codes.some((c) => egal(c, code))) return json({ erreur: "Code membre inconnu." }, 401, cors);

        const longueur = Number.parseInt(requete.headers.get("content-length") ?? "0", 10);
        if (longueur > TAILLE_MAX_CORPS) return json({ erreur: "Demande trop longue." }, 413, cors);
        const texte = await requete.text();
        if (texte.length > TAILLE_MAX_CORPS) return json({ erreur: "Demande trop longue." }, 413, cors);

        let brut: unknown;
        try {
          brut = JSON.parse(texte);
        } catch {
          return json({ erreur: "Corps de demande invalide." }, 400, cors);
        }
        const demande = lireDemande(brut);
        if (typeof demande === "string") return json({ erreur: demande }, 400, cors);

        if (!(await verifierQuota(env, code))) {
          return json({ erreur: "Quota du jour atteint. Réessaie demain ou demande à un·e animateur·ice." }, 429, cors);
        }

        try {
          const reponse = await appel(env, demande, REGLAGES[demande.tache]);
          if (reponse.arret === "refusal") {
            return json({ erreur: "L'IA a refusé cette demande. Reformule-la ou demande de l'aide.", ...reponse }, 422, cors);
          }
          return json(reponse, 200, cors);
        } catch (e) {
          const statut = e instanceof Anthropic.APIError && typeof e.status === "number" ? e.status : 0;
          if (statut === 429 || statut === 529) {
            return json({ erreur: "L'IA est surchargée. Réessaie dans une minute." }, 503, cors);
          }
          return json({ erreur: "L'IA n'a pas pu répondre." }, 502, cors);
        }
      }

      return json({ erreur: "Adresse inconnue." }, 404, cors);
    },
  };
}

export default creerRelais();
