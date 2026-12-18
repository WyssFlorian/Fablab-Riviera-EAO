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
  /** Même rôle que CODES_MEMBRES (nom posé sur le relais le 5.12.2026) : les deux sont lus. */
  CODE_MEMBRES?: string;
  /** Code réservé au projet Inventaire : lit et vide la file des compléments, rien d'autre (secret). */
  CODE_INVENTAIRE?: string;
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

/** Codes membres : secret CODES_MEMBRES et/ou CODE_MEMBRES, séparés par des virgules. */
function codesMembres(env: Env): string[] {
  return [...liste(env.CODES_MEMBRES), ...liste(env.CODE_MEMBRES)];
}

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
    "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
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

/** Code présenté pour relire la file : `x-code-membre`, ou `Authorization: Bearer …` (secret réseau du
 *  projet Inventaire). Un préfixe « Bearer » est retiré ; la valeur reste comparée en entier aux codes. */
export function codePresente(requete: Request): string {
  const sans = (v: string | null) => (v ?? "").trim().replace(/^Bearer\s+/i, "").trim();
  return sans(requete.headers.get("x-code-membre")) || sans(requete.headers.get("authorization"));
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

// File privée des compléments de stock (décision de Florian, 5.12.2026) : la page y dépose les compléments
// d'inventaire et les pièces commandées ; le projet Inventaire les relit avec un code membre, puis les retire.
// Les liens de commande ne quittent jamais cette file pour la copie publique.
const PREFIXE_COMPLEMENT = "complement:";
const COMPLEMENTS_MAX = 50;
const DEPOTS_JOUR = 30;
const CLES_DIM = ["longueur_mm", "largeur_mm", "hauteur_mm", "pas_mm", "entraxe_rangees_mm", "diametre_percage_mm"];
const CLES_FACADE = [
  "decoupe_diametre_mm", "decoupe_largeur_mm", "decoupe_hauteur_mm", "axe_diametre_mm", "axe_longueur_mm", "ecrou_mm", "panneau_max_mm",
  "hauteur_carte_mm", "profondeur_mm", "module_largeur_mm", "module_hauteur_mm", "fixation_entraxe_x_mm", "fixation_entraxe_y_mm", "fixation_trou_mm",
];
const CLES_COTES_KICAD = ["pastilles", "pas_mm", "entraxe_rangees_mm", "percage_mm", "pastille_mm", "longueur_mm", "largeur_mm"];
const CHAMPS_TEXTE: Record<string, number> = {
  inventaire_id: 60, nom: 200, valeur: 60, reference: 80, quantite: 60, emplacement: 60, statut: 80, projet: 120, saisi_le: 10,
  famille: 60, boitier: 40, remarque: 300, tiroir: 20,
};

/** Garde seulement les champs connus d'un complément ; rend un message d'erreur sinon. */
export function lireComplement(brut: unknown): Record<string, unknown> | string {
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) return "Complément invalide.";
  const o = brut as Record<string, unknown>;
  const x: Record<string, unknown> = {};
  for (const [k, max] of Object.entries(CHAMPS_TEXTE)) {
    if (o[k] === undefined) continue;
    if (typeof o[k] !== "string" || (o[k] as string).length > max) return `Champ « ${k} » invalide.`;
    if ((o[k] as string).trim()) x[k] = (o[k] as string).trim();
  }
  if (typeof x.nom !== "string") return "Chaque complément a besoin d'un nom.";
  if ((o.introuvable !== undefined || o.repere !== undefined) && typeof x.inventaire_id !== "string") return "Un signalement vise une fiche de l'inventaire.";
  for (const k of ["fiche_technique", "lien_commande"]) {
    if (o[k] === undefined) continue;
    if (typeof o[k] !== "string" || !/^https?:\/\/\S+$/.test(o[k] as string) || (o[k] as string).length > 500) return `Lien « ${k} » invalide.`;
    x[k] = o[k];
  }
  if (o.sortie !== undefined) {
    if (!Number.isInteger(o.sortie) || (o.sortie as number) < 1 || (o.sortie as number) > 10000) return "Quantité prélevée invalide.";
    if (typeof x.inventaire_id !== "string") return "Une sortie de stock vise une fiche de l'inventaire.";
    x.sortie = o.sortie;
  }
  if (o.reste_en_stock !== undefined) {
    if (!Number.isInteger(o.reste_en_stock) || (o.reste_en_stock as number) < 0 || (o.reste_en_stock as number) > 10000) return "Quantité restante invalide.";
    x.reste_en_stock = o.reste_en_stock;
  }
  for (const k of ["ajout_manuel", "dimensions_standard"]) {
    if (o[k] === undefined) continue;
    if (o[k] !== true) return `Champ « ${k} » invalide.`;
    x[k] = true;
  }
  if (o.introuvable !== undefined) {
    if (o.introuvable !== true) return "Signalement invalide.";
    x.introuvable = true;
  }
  if (o.repere !== undefined) {
    const r = o.repere as Record<string, unknown>;
    const dans = (v: unknown) => typeof v === "number" && v >= 0 && v <= 100;
    if (!r || typeof r !== "object" || !dans(r.x) || !dans(r.y)) return "Repère invalide.";
    x.repere = { x: r.x, y: r.y, precision: "manuel" };
  }
  if (o.dimensions !== undefined) {
    const d = o.dimensions as Record<string, unknown>;
    if (!d || typeof d !== "object" || Array.isArray(d)) return "Dimensions invalides.";
    const propres: Record<string, number> = {};
    for (const [k, v] of Object.entries(d)) {
      if (!CLES_DIM.includes(k) || typeof v !== "number" || !(v > 0 && v < 500)) return "Dimensions invalides.";
      propres[k] = v;
    }
    x.dimensions = propres;
  }
  if (o.facade !== undefined) {
    // cotes de façade (pièce qui sort du boîtier : potentiomètre, écran…), mêmes règles que src/lib/facade.ts
    const d = o.facade as Record<string, unknown>;
    if (!d || typeof d !== "object" || Array.isArray(d)) return "Cotes de façade invalides.";
    const propres: Record<string, number | string> = {};
    for (const [k, v] of Object.entries(d)) {
      if (k === "filetage") {
        if (typeof v !== "string" || v.length > 20 || !/^[MmØ]?\s*\d[\d.,]*\s*([x×]\s*[\d.,]+)?(\s*mm)?$/.test(v.trim())) return "Cotes de façade invalides.";
        propres[k] = v.trim();
      } else if (CLES_FACADE.includes(k) && typeof v === "number" && v > 0 && v <= 500) propres[k] = v;
      else return "Cotes de façade invalides.";
    }
    if (Object.keys(propres).length) x.facade = propres;
  }
  if (o.kicad !== undefined) {
    // empreinte de la bibliothèque officielle KiCad (src/lib/kicad.ts) : nom, confiance, raison, cotes en mm
    const k = o.kicad as Record<string, unknown>;
    if (!k || typeof k !== "object" || Array.isArray(k) || !["sure", "a_verifier", "sans_objet"].includes(k.confiance as string)) return "Empreinte KiCad invalide.";
    const propre: Record<string, unknown> = { confiance: k.confiance };
    if (k.empreinte !== undefined) {
      if (typeof k.empreinte !== "string" || k.empreinte.length > 120 || !/^[\w.,+-]+:[\w.,+{}:-]+$/.test(k.empreinte)) return "Empreinte KiCad invalide.";
      propre.empreinte = k.empreinte;
    }
    if (k.bibliotheque !== undefined) {
      if (typeof k.bibliotheque !== "string" || !/^KiCad \d+(\.\d+){0,2}$/.test(k.bibliotheque)) return "Empreinte KiCad invalide.";
      propre.bibliotheque = k.bibliotheque;
    }
    if (k.raison !== undefined) {
      if (typeof k.raison !== "string" || k.raison.length > 300 || /https?:/.test(k.raison)) return "Empreinte KiCad invalide.";
      propre.raison = k.raison;
    }
    if (k.cotes !== undefined) {
      const c = k.cotes as Record<string, unknown>;
      if (!c || typeof c !== "object" || Array.isArray(c)) return "Empreinte KiCad invalide.";
      const cotes: Record<string, number | boolean> = {};
      for (const [cle, v] of Object.entries(c)) {
        if (cle === "cms" && v === true) cotes.cms = true;
        else if (CLES_COTES_KICAD.includes(cle) && typeof v === "number" && v > 0 && v < 500) cotes[cle] = v;
        else return "Empreinte KiCad invalide.";
      }
      propre.cotes = cotes;
    }
    x.kicad = propre;
  }
  return x;
}

async function deposerComplements(env: Env, requete: Request, cors: Record<string, string>): Promise<Response> {
  if (!env.QUOTAS) return json({ erreur: "La file des compléments n'est pas installée sur le relais." }, 503, cors);
  const texte = await requete.text();
  if (texte.length > 100_000) return json({ erreur: "Demande trop longue." }, 413, cors);
  let brut: unknown;
  try {
    brut = JSON.parse(texte);
  } catch {
    return json({ erreur: "Corps de demande invalide." }, 400, cors);
  }
  const liste = (brut as { complements?: unknown })?.complements;
  if (!Array.isArray(liste) || !liste.length || liste.length > COMPLEMENTS_MAX) return json({ erreur: "Liste de compléments vide ou trop longue." }, 400, cors);
  const propres: Record<string, unknown>[] = [];
  for (const c of liste) {
    const x = lireComplement(c);
    if (typeof x === "string") return json({ erreur: x }, 400, cors);
    propres.push(x);
  }
  // quota par adresse (empreinte, jamais l'adresse elle-même)
  const jour = new Date().toISOString().slice(0, 10);
  const cleQuota = `depot:${await empreinte(requete.headers.get("cf-connecting-ip") ?? "inconnu")}:${jour}`;
  const deja = Number.parseInt((await env.QUOTAS.get(cleQuota)) ?? "0", 10) || 0;
  if (deja >= DEPOTS_JOUR) return json({ erreur: "Trop d'envois aujourd'hui : réessaie demain." }, 429, cors);
  await env.QUOTAS.put(cleQuota, String(deja + 1), { expirationTtl: 60 * 60 * 48 });
  const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${crypto.randomUUID().slice(0, 8)}`;
  const recu_le = new Date().toISOString();
  await env.QUOTAS.put(PREFIXE_COMPLEMENT + id, JSON.stringify({ id, recu_le, complements: propres }), { expirationTtl: 60 * 60 * 24 * 365 });
  return json({ ok: true, id, nombre: propres.length }, 200, cors);
}

async function listerComplements(env: Env, cors: Record<string, string>): Promise<Response> {
  if (!env.QUOTAS) return json({ depots: [] }, 200, cors);
  const depots: unknown[] = [];
  let curseur: string | undefined;
  do {
    const page = await env.QUOTAS.list({ prefix: PREFIXE_COMPLEMENT, cursor: curseur });
    for (const k of page.keys) {
      const v = await env.QUOTAS.get(k.name);
      if (v) depots.push(JSON.parse(v));
    }
    curseur = page.list_complete ? undefined : page.cursor;
  } while (curseur);
  return json({ depots }, 200, cors);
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
        if (!code || !codesMembres(env).some((c) => egal(c, code))) return json({ erreur: "Code membre inconnu." }, 401, cors);
        if (!moteurConfigure(env)) return json({ erreur: "Le moteur robuste n'est pas encore installé : la page garde son calcul." }, 503, cors);
        const texte = await requete.text();
        if (texte.length > TAILLE_MAX_MOTEUR) return json({ erreur: "Demande trop longue." }, 413, cors);
        const r = await transmettreMoteur(env, routeMoteur, texte);
        return new Response(r.texte, { status: r.statut, headers: { ...cors, "content-type": "application/json; charset=utf-8" } });
      }

      if (url.pathname === "/complements" || url.pathname.startsWith("/complements/")) {
        if (origine && !liste(env.ORIGINES_AUTORISEES).includes(origine)) return json({ erreur: "Origine non autorisée." }, 403, cors);
        if (requete.method === "POST" && url.pathname === "/complements") return deposerComplements(env, requete, cors);
        // relire ou retirer : code membre obligatoire (la file contient les liens de commande)
        const code = codePresente(requete);
        const codeInventaire = (env.CODE_INVENTAIRE ?? "").trim();
        const autorise = !!code && (codesMembres(env).some((c) => egal(c, code)) || (!!codeInventaire && egal(codeInventaire, code)));
        if (!autorise) return json({ erreur: "Code membre inconnu." }, 401, cors);
        if (requete.method === "GET" && url.pathname === "/complements") return listerComplements(env, cors);
        const id = /^\/complements\/([\w-]{10,80})$/.exec(url.pathname)?.[1];
        if (requete.method === "DELETE" && id && env.QUOTAS) {
          await env.QUOTAS.delete(PREFIXE_COMPLEMENT + id);
          return json({ ok: true }, 200, cors);
        }
        return json({ erreur: "Adresse inconnue." }, 404, cors);
      }

      if (requete.method === "POST" && url.pathname === "/ia") {
        // Un navigateur envoie toujours l'origine : on refuse celles qui ne sont pas l'application.
        if (origine && !liste(env.ORIGINES_AUTORISEES).includes(origine)) {
          return json({ erreur: "Origine non autorisée." }, 403, cors);
        }
        if (!env.ANTHROPIC_API_KEY) return json({ erreur: "La clé API n'est pas encore installée sur le relais." }, 503, cors);

        const code = (requete.headers.get("x-code-membre") ?? "").trim();
        const codes = codesMembres(env);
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
