import { test } from "node:test";
import assert from "node:assert/strict";
import { creerRelais, REGLAGES, type AppelClaude, type Env } from "../src/index.ts";

class FauxKV {
  donnees = new Map<string, string>();
  async get(cle: string) { return this.donnees.get(cle) ?? null; }
  async put(cle: string, valeur: string) { this.donnees.set(cle, valeur); }
}

const ORIGINE = "https://eao.fablab-riviera.ch";

function env(sup: Partial<Env> = {}): Env {
  return {
    ANTHROPIC_API_KEY: "cle-de-test",
    CODES_MEMBRES: "abc123, xyz789",
    ORIGINES_AUTORISEES: `${ORIGINE},https://wyssflorian.github.io`,
    QUOTA_JOUR: "2",
    QUOTAS: new FauxKV() as unknown as KVNamespace,
    ...sup,
  };
}

let dernierAppel: { modele: string; maxTokens: number } | null = null;
const fauxAppel: AppelClaude = async (_env, demande, reglage) => {
  dernierAppel = { modele: reglage.modele, maxTokens: reglage.maxTokens };
  return { texte: `écho : ${demande.messages.at(-1)!.content}`, modele: reglage.modele, arret: "end_turn", usage: { entree: 10, sortie: 5, cache_lu: 0 } };
};
const relais = creerRelais(fauxAppel);

function demande(corps: unknown, entetes: Record<string, string> = {}) {
  return new Request("https://relais.test/ia", {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGINE, "x-code-membre": "abc123", ...entetes },
    body: JSON.stringify(corps),
  });
}

const simple = { tache: "pre-etude", messages: [{ role: "user", content: "Je veux une veilleuse." }] };

test("/sante répond sans révéler la clé", async () => {
  const r = await relais.fetch(new Request("https://relais.test/sante", { headers: { origin: ORIGINE } }), env());
  assert.equal(r.status, 200);
  const j = await r.json() as Record<string, unknown>;
  assert.equal(j.ia_configuree, true);
  assert.ok(!JSON.stringify(j).includes("cle-de-test"));
  assert.equal(r.headers.get("access-control-allow-origin"), ORIGINE);
});

test("une origine inconnue n'obtient pas d'en-tête CORS", async () => {
  const r = await relais.fetch(new Request("https://relais.test/sante", { headers: { origin: "https://pirate.example" } }), env());
  assert.equal(r.headers.get("access-control-allow-origin"), null);
});

test("/ia répond pour un membre, avec le modèle choisi par le relais", async () => {
  const r = await relais.fetch(demande(simple), env());
  assert.equal(r.status, 200);
  const j = await r.json() as { texte: string; modele: string };
  assert.equal(j.texte, "écho : Je veux une veilleuse.");
  assert.equal(dernierAppel?.modele, "claude-sonnet-5-5");
});

test("le schéma passe par Opus, le tri des pièces par Haiku", () => {
  assert.equal(REGLAGES.schema.modele, "claude-opus-5-5");
  assert.equal(REGLAGES.pieces.modele, "claude-haiku-5-5");
});

test("la page ne peut pas imposer un modèle", async () => {
  const r = await relais.fetch(demande({ ...simple, model: "claude-fable-5-2" }), env());
  assert.equal(r.status, 200);
  assert.equal(dernierAppel?.modele, "claude-sonnet-5-5");
});

test("sans code membre valide : 401", async () => {
  const r1 = await relais.fetch(demande(simple, { "x-code-membre": "" }), env());
  assert.equal(r1.status, 401);
  const r2 = await relais.fetch(demande(simple, { "x-code-membre": "faux" }), env());
  assert.equal(r2.status, 401);
});

test("une origine étrangère est refusée sur /ia", async () => {
  const r = await relais.fetch(demande(simple, { origin: "https://pirate.example" }), env());
  assert.equal(r.status, 403);
});

test("sans clé API : 503 explicite", async () => {
  const r = await relais.fetch(demande(simple), env({ ANTHROPIC_API_KEY: undefined }));
  assert.equal(r.status, 503);
});

test("une tâche inconnue ou une conversation mal formée est refusée", async () => {
  assert.equal((await relais.fetch(demande({ ...simple, tache: "tout" }), env())).status, 400);
  assert.equal((await relais.fetch(demande({ tache: "schema", messages: [] }), env())).status, 400);
  assert.equal((await relais.fetch(demande({ tache: "schema", messages: [{ role: "assistant", content: "x" }] }), env())).status, 400);
  const r = await relais.fetch(new Request("https://relais.test/ia", { method: "POST", headers: { origin: ORIGINE, "x-code-membre": "abc123" }, body: "{" }), env());
  assert.equal(r.status, 400);
});

test("le quota du jour est appliqué par membre", async () => {
  const e = env();
  assert.equal((await relais.fetch(demande(simple), e)).status, 200);
  assert.equal((await relais.fetch(demande(simple), e)).status, 200);
  const r = await relais.fetch(demande(simple), e);
  assert.equal(r.status, 429);
  assert.match(((await r.json()) as { erreur: string }).erreur, /Quota du jour/);
  // un autre membre garde son quota
  assert.equal((await relais.fetch(demande(simple, { "x-code-membre": "xyz789" }), e)).status, 200);
});

test("un refus de l'IA est signalé proprement", async () => {
  const refus = creerRelais(async () => ({ texte: "", modele: "claude-sonnet-5-5", arret: "refusal", usage: { entree: 1, sortie: 0, cache_lu: 0 } }));
  const r = await refus.fetch(demande(simple), env());
  assert.equal(r.status, 422);
});

test("une panne de l'IA donne un message en français", async () => {
  const panne = creerRelais(async () => { throw new Error("réseau"); });
  const r = await panne.fetch(demande(simple), env());
  assert.equal(r.status, 502);
  assert.match(((await r.json()) as { erreur: string }).erreur, /n'a pas pu répondre/);
});

test("moteur non configuré : la page reste en mode navigateur", async () => {
  const r = await relais.fetch(new Request("https://relais.test/moteur/etat"), env());
  const j = await r.json() as { disponible: boolean };
  assert.equal(j.disponible, false);
});

test("moteur éteint : indisponible, sans erreur", async () => {
  const r = await relais.fetch(new Request("https://relais.test/moteur/etat"), env({ MOTEUR_URL: "http://127.0.0.1:9" }));
  const j = await r.json() as { disponible: boolean; detail: string };
  assert.equal(j.disponible, false);
});

test("préflight CORS", async () => {
  const r = await relais.fetch(new Request("https://relais.test/ia", { method: "OPTIONS", headers: { origin: ORIGINE } }), env());
  assert.equal(r.status, 204);
  assert.match(r.headers.get("access-control-allow-headers") ?? "", /x-code-membre/);
});

test("moteur : transmis avec code membre, en-têtes Access et jeton ; refusé sinon", async () => {
  const vraiFetch = globalThis.fetch;
  let vu: { url: string; entetes: Headers; corps: string } | null = null;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    vu = { url, entetes: new Headers(init.headers), corps: String(init.body) };
    return new Response(JSON.stringify({ moteur: "robuste", points: [] }), { status: 200 });
  }) as typeof fetch;
  try {
    const e = env({ MOTEUR_URL: "https://moteur.test/", MOTEUR_ACCESS_ID: "id", MOTEUR_ACCESS_SECRET: "sec", MOTEUR_JETON: "jeton" });
    const req = (code: string, chemin = "/moteur/drc") =>
      new Request(`https://relais.test${chemin}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGINE, "x-code-membre": code }, body: '{"projet":{}}' });
    assert.equal((await relais.fetch(req("faux"), e)).status, 401);
    assert.equal((await relais.fetch(req("abc123", "/moteur/inconnu"), e)).status, 404);
    const r = await relais.fetch(req("abc123"), e);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { moteur: "robuste", points: [] });
    assert.equal(vu!.url, "https://moteur.test/drc");
    assert.equal(vu!.entetes.get("CF-Access-Client-Id"), "id");
    assert.equal(vu!.entetes.get("x-eao-jeton"), "jeton");
    assert.equal(vu!.corps, '{"projet":{}}');
    // moteur pas installé : réponse claire, la page garde son calcul
    assert.equal((await relais.fetch(req("abc123"), env())).status, 503);
  } finally {
    globalThis.fetch = vraiFetch;
  }
});

test("moteur par le tunnel privé Workers VPC : la liaison remplace l'adresse publique", async () => {
  let vu: Request | null = null;
  const MOTEUR = { fetch: async (r: Request) => ((vu = r), new Response('{"moteur":"eao"}', { status: 200 })) };
  const e = env({ MOTEUR, MOTEUR_JETON: "j" } as Partial<Env>);
  const etat = await relais.fetch(new Request("https://relais.test/moteur/etat"), e);
  assert.deepEqual(await etat.json(), { disponible: true, detail: "moteur robuste prêt" });
  const r = await relais.fetch(new Request("https://relais.test/moteur/fabrication", { method: "POST", headers: { origin: ORIGINE, "x-code-membre": "abc123" }, body: "{}" }), e);
  assert.equal(r.status, 200);
  assert.equal(new URL(vu!.url).pathname, "/fabrication");
  assert.equal(vu!.headers.get("x-eao-jeton"), "j");
});
