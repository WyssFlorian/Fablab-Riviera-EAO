import { test } from "node:test";
import assert from "node:assert/strict";
import { creerProjet } from "../../src/lib/projet.ts";
import { ADRESSE_LOCALE, fabricationRobuste, moteurLocalDisponible } from "../../src/lib/moteur.ts";

function simulerFetch(reponse: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const appels: { url: string; init?: RequestInit }[] = [];
  const avant = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    appels.push({ url: String(url), init });
    return reponse(String(url), init);
  }) as typeof fetch;
  return { appels, retablir: () => (globalThis.fetch = avant) };
}

test("moteur local : détecté par /sante sur 127.0.0.1", async () => {
  const f = simulerFetch(() => new Response(JSON.stringify({ moteur: "eao", version: "0.1.0" })));
  try {
    assert.equal(await moteurLocalDisponible(), true);
    assert.equal(f.appels[0]!.url, `${ADRESSE_LOCALE}/sante`);
  } finally {
    f.retablir();
  }
});

test("moteur local : absent si rien ne répond", async () => {
  const f = simulerFetch(() => Promise.reject(new TypeError("Failed to fetch")));
  try {
    assert.equal(await moteurLocalDisponible(), false);
  } finally {
    f.retablir();
  }
});

test("moteur local : appel direct sans relais ni code membre", async () => {
  const f = simulerFetch(() => new Response(JSON.stringify({ moteur: "robuste", erreurs_drc: [], fichiers: [], controle_wegstr: {}, reglages: {} })));
  try {
    await fabricationRobuste(creerProjet("Test"), null);
    assert.equal(f.appels[0]!.url, `${ADRESSE_LOCALE}/fabrication`);
    assert.equal((f.appels[0]!.init!.headers as Record<string, string>)["x-code-membre"], undefined);
  } finally {
    f.retablir();
  }
});

test("relais : route /moteur/ et code membre", async () => {
  const f = simulerFetch(() => new Response(JSON.stringify({ moteur: "robuste", erreurs_drc: [], fichiers: [], controle_wegstr: {}, reglages: {} })));
  try {
    await fabricationRobuste(creerProjet("Test"), "abc", undefined, "https://relais.exemple");
    assert.equal(f.appels[0]!.url, "https://relais.exemple/moteur/fabrication");
    assert.equal((f.appels[0]!.init!.headers as Record<string, string>)["x-code-membre"], "abc");
  } finally {
    f.retablir();
  }
});

test("schéma KiCad : appel direct du moteur local sur /schema", async () => {
  const { schemaRobuste } = await import("../../src/lib/moteur.ts");
  const f = simulerFetch(() => new Response(JSON.stringify({ moteur: "robuste", fichiers: [], erc: [], avertissements: [] })));
  try {
    const r = await schemaRobuste(creerProjet("Test"), null);
    assert.equal(f.appels[0]!.url, `${ADRESSE_LOCALE}/schema`);
    assert.deepEqual(r.erc, []);
  } finally {
    f.retablir();
  }
});
