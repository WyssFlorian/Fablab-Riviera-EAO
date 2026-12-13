import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prochaineAction } from "../../src/lib/accompagnement.ts";
import { creerProjet, lireProjet, reinitialiserDepuis, ORDRE_ETAPES } from "../../src/lib/projet.ts";

const exemple = (nom: string) => lireProjet(readFileSync(new URL(`../../exemples/${nom}.json`, import.meta.url), "utf8")).projet!;

test("accompagnement : sans projet, la page dit par où commencer", () => {
  assert.match(prochaineAction(null, "pre-etude")!.texte, /Nouveau projet/);
  assert.equal(prochaineAction(null, "schema"), undefined);
});

test("accompagnement : projet neuf, une seule action avec une cible", () => {
  const p = creerProjet("Essai");
  const a = prochaineAction(p, "pre-etude")!;
  assert.equal(a.cible, "#questionnaire");
  assert.equal(prochaineAction(p, "pieces")!.cible, "#dialogue-pieces");
  assert.equal(prochaineAction(p, "schema")!.cible, "#dialogue-schema");
  assert.equal(prochaineAction(p, "carte")!.cible, '[data-r="placer"]');
});

test("accompagnement : chaque étape d'un exemple a une action courte, au tutoiement", () => {
  const p = exemple("exemple-3-reveil-lever-de-soleil");
  for (const e of ORDRE_ETAPES) {
    const a = prochaineAction(p, e);
    if (!a) continue;
    assert.ok(a.texte.length < 200, e);
    assert.doesNotMatch(a.texte, /\bvous\b/i, e);
    if (a.cible) assert.ok(a.libelle, e);
  }
  assert.equal(prochaineAction(p, "boitier")!.cible, "#boitier-apercu");
});

test("accompagnement : boîtier réinitialisé, on commence par choisir", () => {
  const p = exemple("exemple-1-temoin-led");
  reinitialiserDepuis(p, "boitier");
  assert.equal(prochaineAction(p, "boitier")!.cible, "#boitier-choix");
});
