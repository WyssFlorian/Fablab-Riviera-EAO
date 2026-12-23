// Brouillon et projets récents : un stockage plein ne perd jamais le travail en silence.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ecrireBrouillon, garderRecent, lireBrouillon, lireRecents, MAX_RECENTS, retirerRecent } from "../../src/lib/preferences.ts";

/** Petit localStorage avec une place limitée (en caractères). */
function stockage(place: number): void {
  const m = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null,
    removeItem: (k: string) => void m.delete(k),
    setItem: (k: string, v: string) => {
      let total = v.length;
      for (const [c, x] of m) if (c !== k) total += x.length;
      if (total > place) throw new Error("QuotaExceededError");
      m.set(k, v);
    },
  };
}
const recent = (id: string, taille = 10) => ({ id, titre: id, date: "2026-12-23T10:00:00.000Z", json: "x".repeat(taille) });

test("projets récents : cinq au plus, le dernier d'abord, une fois chacun", () => {
  stockage(1e6);
  for (const id of ["a", "b", "c", "d", "e", "f", "c"]) assert.ok(garderRecent(recent(id)));
  assert.deepEqual(lireRecents().map((x) => x.id), ["c", "f", "e", "d", "b"]);
  assert.equal(lireRecents().length, MAX_RECENTS);
  retirerRecent("e");
  assert.ok(!lireRecents().some((x) => x.id === "e"));
});

test("stockage plein : les récents laissent leur place au projet en cours, sinon l'échec est rendu", () => {
  stockage(1000);
  garderRecent(recent("vieux", 300));
  garderRecent(recent("neuf", 300));
  assert.equal(ecrireBrouillon("y".repeat(500)), true);
  assert.deepEqual(lireRecents().map((x) => x.id), ["neuf"]);
  assert.equal(ecrireBrouillon("y".repeat(5000)), false);
  assert.equal(lireBrouillon()?.length, 500); // l'ancienne version reste
});

test("stockage absent ou abîmé : aucune erreur", () => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
  assert.equal(ecrireBrouillon("x"), false);
  assert.deepEqual(lireRecents(), []);
  stockage(1e6);
  (globalThis as unknown as { localStorage: { setItem(k: string, v: string): void } }).localStorage.setItem("eao.projets-recents", '{"pas":"une liste"}');
  assert.deepEqual(lireRecents(), []);
});
