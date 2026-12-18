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

// File privée des compléments de stock (5.12.2026)
class FauxKVListe extends FauxKV {
  async delete(cle: string) { this.donnees.delete(cle); }
  async list({ prefix }: { prefix: string }) {
    return { keys: [...this.donnees.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true, cursor: "" };
  }
}

function compl(methode: string, chemin: string, corps?: unknown, entetes: Record<string, string> = {}) {
  return new Request(`https://relais.test${chemin}`, {
    method: methode,
    headers: { "content-type": "application/json", origin: ORIGINE, ...entetes },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
}

test("compléments : dépôt sans code, relecture et retrait avec code seulement", async () => {
  const e = env({ QUOTAS: new FauxKVListe() as unknown as KVNamespace });
  const c = { nom: "Écran LCD 16×2 I2C", reference: "1602A", dimensions: { longueur_mm: 80, largeur_mm: 36 }, lien_commande: "https://exemple.org/p/1", statut: "commande en cours, emplacement à confirmer", reste_en_stock: 1 };
  const r = await relais.fetch(compl("POST", "/complements", { complements: [c] }), e);
  assert.equal(r.status, 200);
  const { id } = (await r.json()) as { id: string };
  assert.equal((await relais.fetch(compl("GET", "/complements"), e)).status, 401);
  const l = await relais.fetch(compl("GET", "/complements", undefined, { "x-code-membre": "abc123" }), e);
  const j = (await l.json()) as { depots: { complements: Record<string, unknown>[] }[] };
  assert.equal(j.depots.length, 1);
  assert.equal(j.depots[0]!.complements[0]!.lien_commande, "https://exemple.org/p/1");
  assert.equal((await relais.fetch(compl("DELETE", `/complements/${id}`), e)).status, 401);
  assert.equal((await relais.fetch(compl("DELETE", `/complements/${id}`, undefined, { "x-code-membre": "abc123" }), e)).status, 200);
  const vide = (await (await relais.fetch(compl("GET", "/complements", undefined, { "x-code-membre": "abc123" }), e)).json()) as { depots: unknown[] };
  assert.equal(vide.depots.length, 0);
});

test("compléments : champs inconnus ignorés, dimensions et liens contrôlés, origine vérifiée", async () => {
  const e = env({ QUOTAS: new FauxKVListe() as unknown as KVNamespace });
  assert.equal((await relais.fetch(compl("POST", "/complements", { complements: [{ nom: "X", dimensions: { longueur_mm: -1 } }] }), e)).status, 400);
  assert.equal((await relais.fetch(compl("POST", "/complements", { complements: [{ nom: "X", lien_commande: "javascript:alert(1)" }] }), e)).status, 400);
  assert.equal((await relais.fetch(compl("POST", "/complements", { complements: [] }), e)).status, 400);
  const autre = new Request("https://relais.test/complements", { method: "POST", headers: { origin: "https://exemple.org" }, body: "{}" });
  assert.equal((await relais.fetch(autre, e)).status, 403);
  const ok = await relais.fetch(compl("POST", "/complements", { complements: [{ nom: "X", prix: 3, vendeur: "y" }] }), e);
  assert.equal(ok.status, 200);
  const j = (await (await relais.fetch(compl("GET", "/complements", undefined, { "x-code-membre": "abc123" }), e)).json()) as { depots: { complements: Record<string, unknown>[] }[] };
  assert.deepEqual(Object.keys(j.depots[0]!.complements[0]!), ["nom"]);
});

test("code Inventaire : lit et vide la file, mais n'ouvre ni l'IA ni le moteur", async () => {
  const e = env({ QUOTAS: new FauxKVListe() as unknown as KVNamespace, CODE_INVENTAIRE: "inv-secret" });
  const ok = await relais.fetch(compl("GET", "/complements", undefined, { "x-code-membre": "inv-secret" }), e);
  assert.equal(ok.status, 200);
  assert.equal((await relais.fetch(demande(simple, { "x-code-membre": "inv-secret" }), e)).status, 401);
  const moteur = new Request("https://relais.test/moteur/drc", { method: "POST", headers: { origin: ORIGINE, "x-code-membre": "inv-secret" }, body: "{}" });
  assert.equal((await relais.fetch(moteur, e)).status, 401);
});

test("compléments : signalements « introuvable » et repère corrigé", async () => {
  const e = env({ QUOTAS: new FauxKVListe() as unknown as KVNamespace });
  const ok = await relais.fetch(compl("POST", "/complements", { complements: [
    { inventaire_id: "t1-a", nom: "LED", introuvable: true },
    { inventaire_id: "t1-a", nom: "LED", repere: { x: 40, y: 60, precision: "zone" } },
  ] }), e);
  assert.equal(ok.status, 200);
  const j = (await (await relais.fetch(compl("GET", "/complements", undefined, { "x-code-membre": "abc123" }), e)).json()) as { depots: { complements: Record<string, unknown>[] }[] };
  assert.deepEqual(j.depots[0]!.complements[1]!.repere, { x: 40, y: 60, precision: "manuel" });
  assert.equal((await relais.fetch(compl("POST", "/complements", { complements: [{ nom: "X", introuvable: true }] }), e)).status, 400, "sans fiche visée");
  assert.equal((await relais.fetch(compl("POST", "/complements", { complements: [{ inventaire_id: "a", nom: "X", repere: { x: 140, y: 2 } }] }), e)).status, 400);
});

test("le secret peut aussi s'appeler CODE_MEMBRES (sans S)", async () => {
  const e = env({ CODES_MEMBRES: undefined, CODE_MEMBRES: "abc123" });
  assert.equal((await relais.fetch(demande(simple), e)).status, 200);
  assert.equal((await relais.fetch(demande(simple, { "x-code-membre": "xyz789" }), e)).status, 401);
});

test("ajout manuel au stock : champs famille, boîtier, remarque et drapeaux acceptés", async () => {
  const e = env({ QUOTAS: new FauxKVListe() as unknown as KVNamespace });
  const c = {
    nom: "Moteur pas à pas NEMA 17", famille: "Moteurs", boitier: "NEMA 17", quantite: "3", emplacement: "Armoire A2",
    statut: "ajout manuel, à valider", ajout_manuel: true, dimensions_standard: true, remarque: "Câble 4 fils", projet: "Ajout manuel", saisi_le: "2026-12-05",
  };
  const r = await relais.fetch(compl("POST", "/complements", { complements: [c] }), e);
  assert.equal(r.status, 200);
  const l = await relais.fetch(compl("GET", "/complements", undefined, { "x-code-membre": "abc123" }), e);
  const j = (await l.json()) as { depots: { complements: Record<string, unknown>[] }[] };
  const x = j.depots[0]!.complements[0]!;
  assert.equal(x.famille, "Moteurs");
  assert.equal(x.ajout_manuel, true);
  assert.equal(x.remarque, "Câble 4 fils");
  const sig = await relais.fetch(compl("POST", "/complements", { complements: [{ inventaire_id: "t3-a", nom: "LED", introuvable: true, tiroir: "T3", emplacement: "T3 R2-C4", saisi_le: "2026-12-05" }] }), e);
  assert.equal(sig.status, 200);
  const tout = (await (await relais.fetch(compl("GET", "/complements", undefined, { "x-code-membre": "abc123" }), e)).json()) as { depots: { complements: Record<string, unknown>[] }[] };
  const s = tout.depots.flatMap((d) => d.complements).find((y) => y.inventaire_id === "t3-a")!;
  assert.equal(s.tiroir, "T3");
  assert.equal(s.emplacement, "T3 R2-C4");
  const faux = await relais.fetch(compl("POST", "/complements", { complements: [{ ...c, ajout_manuel: "oui" }] }), e);
  assert.equal(faux.status, 400);
});

test("code Inventaire : accepté aussi en Authorization Bearer ou x-code-membre préfixé, jamais un mauvais code", async () => {
  const e = env({ QUOTAS: new FauxKVListe() as unknown as KVNamespace, CODE_INVENTAIRE: "inv-secret" });
  const bons: Record<string, string>[] = [{ authorization: "Bearer inv-secret" }, { "x-code-membre": "Bearer inv-secret" }, { "x-code-membre": "inv-secret" }];
  for (const h of bons) {
    assert.equal((await relais.fetch(compl("GET", "/complements", undefined, h), e)).status, 200);
  }
  const mauvais: Record<string, string>[] = [{ authorization: "Bearer autre" }, { "x-code-membre": "Bearer " }, { authorization: "inv-secret-x" }, {}];
  for (const h of mauvais) {
    assert.equal((await relais.fetch(compl("GET", "/complements", undefined, h), e)).status, 401);
  }
});

test("compléments : sortie de stock (étape 6) seulement sur une fiche existante", async () => {
  const { lireComplement } = await import("../src/index.ts");
  const ok = lireComplement({ inventaire_id: "v2-t4-205", nom: "Borniers à vis", sortie: 2, remarque: "Prélevé pour X1, J2", projet: "Veilleuse", saisi_le: "2026-12-11" });
  assert.equal(typeof ok, "object");
  assert.equal((ok as Record<string, unknown>).sortie, 2);
  assert.equal(typeof lireComplement({ nom: "Pièce", sortie: 1 }), "string");
  assert.equal(typeof lireComplement({ inventaire_id: "x", nom: "Pièce", sortie: 0 }), "string");
  assert.equal(typeof lireComplement({ inventaire_id: "x", nom: "Pièce", sortie: 1.5 }), "string");
});

test("compléments : cotes de façade contrôlées (nombres en mm, filetage court)", async () => {
  const e = env({ QUOTAS: new FauxKVListe() as unknown as KVNamespace });
  assert.equal((await relais.fetch(compl("POST", "/complements", { complements: [{ nom: "X", facade: { decoupe_diametre_mm: -1 } }] }), e)).status, 400);
  assert.equal((await relais.fetch(compl("POST", "/complements", { complements: [{ nom: "X", facade: { vendeur: 3 } }] }), e)).status, 400);
  assert.equal((await relais.fetch(compl("POST", "/complements", { complements: [{ nom: "X", facade: { filetage: "<b>" } }] }), e)).status, 400);
  const ok = await relais.fetch(compl("POST", "/complements", { complements: [{ nom: "Potentiomètre", inventaire_id: "t3-1", facade: { decoupe_diametre_mm: 7.4, profondeur_mm: 19, filetage: "M7 × 0,75" } }] }), e);
  assert.equal(ok.status, 200);
  const j = (await (await relais.fetch(compl("GET", "/complements", undefined, { "x-code-membre": "abc123" }), e)).json()) as { depots: { complements: Record<string, unknown>[] }[] };
  assert.deepEqual(j.depots[0]!.complements[0]!.facade, { decoupe_diametre_mm: 7.4, profondeur_mm: 19, filetage: "M7 × 0,75" });
});

test("compléments : empreinte KiCad gardée seulement dans sa forme connue", async () => {
  const { lireComplement } = await import("../src/index.ts");
  const kicad = { empreinte: "Package_TO_SOT_THT:TO-92_Inline_Wide", bibliotheque: "KiCad 10.0.8", confiance: "sure", cotes: { pastilles: 3, pas_mm: 2.54, percage_mm: 0.8 } };
  const ok = lireComplement({ nom: "Transistor BC547", kicad, projet: "Veilleuse", saisi_le: "2026-12-18" });
  assert.deepEqual((ok as Record<string, unknown>).kicad, kicad);
  const gabarit = lireComplement({ nom: "Barrette", kicad: { empreinte: "Connector_PinHeader_2.54mm:PinHeader_1x{n:02}_P2.54mm_Vertical", confiance: "sure" } });
  assert.equal(typeof gabarit, "object");
  assert.equal(typeof lireComplement({ nom: "X", kicad: { confiance: "peut-être" } }), "string");
  assert.equal(typeof lireComplement({ nom: "X", kicad: { confiance: "sure", empreinte: "https://exemple.ch/x" } }), "string");
  assert.equal(typeof lireComplement({ nom: "X", kicad: { confiance: "sure", cotes: { prix: 3 } } }), "string");
});
