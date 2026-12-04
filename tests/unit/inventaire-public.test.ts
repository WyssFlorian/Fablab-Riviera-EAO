import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fuitesInventaire } from "../../src/lib/inventaire-public.ts";
import { reduireInventaire } from "../../src/lib/pieces.ts";

test("la copie publique de l'inventaire ne contient rien sur les achats", () => {
  const inv = JSON.parse(readFileSync(new URL("../../inventaire/inventaire-fablab.json", import.meta.url), "utf8"));
  assert.ok(inv.composants.length > 0);
  assert.deepEqual(fuitesInventaire(inv), []);
});

test("le garde-fou repère une fuite", () => {
  const inv = {
    date: "2026-12-03",
    source: "test",
    composants: [
      { id: "ae-1", nom: "Relais", tiroir: "NL", prix_unitaire: "USD 2" },
      { id: "r-1", nom: "Résistance", tiroir: "A1", reference: "vu sur AliExpress" },
      { id: "r-2", nom: "LED", tiroir: "A2", quantite: "https://exemple.ch/achat" },
    ],
  };
  const f = fuitesInventaire(inv);
  assert.ok(f.some((x) => x.includes("ae-1 : identifiant")));
  assert.ok(f.some((x) => x.includes("prix_unitaire")));
  assert.ok(f.some((x) => /aliexpress/i.test(x)));
  assert.ok(f.some((x) => x.includes("lien dans « quantite »")));
});

test("une source complète réduite ne fuit pas", () => {
  const source = JSON.parse(readFileSync(new URL("../donnees/inventaire-test.json", import.meta.url), "utf8"));
  assert.deepEqual(fuitesInventaire(reduireInventaire(source, "2026-12-03")), []);
});

test("photos de tiroirs : seulement des images publiées, https ou intégrées", () => {
  const base = { date: "2026-12-03", source: "test", composants: [] };
  assert.deepEqual(fuitesInventaire({ ...base, tiroirs: [{ id: "T1", photo: "photos/T1.jpg" }, { id: "T2", nom: "Résistances", photo: "https://exemple.ch/t2.webp" }] }), []);
  const f = fuitesInventaire({ ...base, tiroirs: [{ id: "T3", photo: "javascript:alert(1)" }, { id: "T4", note: "x" }] });
  assert.ok(f.some((x) => x.includes("tiroir T3 : photo non autorisée")));
  assert.ok(f.some((x) => x.includes("tiroir T4 : champ non autorisé « note »")));
});
