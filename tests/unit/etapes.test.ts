import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { etatsEtapes, etapeCourante } from "../../src/lib/etapes.ts";
import { creerProjet, lireProjet } from "../../src/lib/projet.ts";
import { libelleFichierCnc } from "../../src/lib/gcode.ts";

const exemple = (nom: string) => lireProjet(readFileSync(new URL(`../../exemples/${nom}.json`, import.meta.url), "utf8")).projet!;

test("étapes : un projet neuf commence à la pré-étude", () => {
  const e = etatsEtapes(creerProjet("Essai"));
  assert.equal(e["pre-etude"], "a_faire");
  assert.equal(etapeCourante(e), "pre-etude");
});

test("étapes : les exemples sont faits jusqu'à l'étape 8 (boîtier dessiné), l'étape en cours est le boîtier", () => {
  for (const nom of ["exemple-1-temoin-led", "exemple-2-thermostat-ventilateur", "exemple-3-reveil-lever-de-soleil"]) {
    const e = etatsEtapes(exemple(nom));
    for (const id of ["pre-etude", "pieces", "schema", "carte", "cnc", "montage", "boitier"] as const) assert.equal(e[id], "faite", `${nom} ${id}`);
    assert.equal(etapeCourante(e), "boitier", nom);
  }
});

test("étapes : montage fini quand le retrait du stock est confirmé, même sans pièce du stock", () => {
  const p = exemple("exemple-1-temoin-led");
  delete p.retraits_stock;
  assert.equal(etatsEtapes(p).montage, "faite");
  p.verifications = p.verifications.filter((v) => v.etape !== "montage");
  assert.equal(etatsEtapes(p).montage, "a_faire");
});

test("étapes : pas d'Arduino, rien à programmer", () => {
  assert.equal(etatsEtapes(exemple("exemple-1-temoin-led")).programmation, "sans_objet");
  const reveil = exemple("exemple-3-reveil-lever-de-soleil");
  assert.equal(etatsEtapes(reveil).programmation, "faite");
  delete reveil.programme;
  assert.equal(etatsEtapes(reveil).programmation, "a_faire");
});

test("G-code : libellé court du fichier", () => {
  assert.equal(libelleFichierCnc("Fablab-Riviera-EAO-x-2-percage-0.8mm.nc"), "2 · Perçage 0.8 mm");
  assert.equal(libelleFichierCnc("Fablab-Riviera-EAO-x-1-isolation-dessous.nc"), "1 · Isolation dessous");
  assert.equal(libelleFichierCnc("Fablab-Riviera-EAO-x-0-reperes.nc"), "0 · Trous de repère");
  assert.equal(libelleFichierCnc("Fablab-Riviera-EAO-pile-9-v-1-isolement-230V-dessous.nc"), "1 · Isolement 230V dessous");
});

test("étapes : un exemple est monté sans aucun retrait du stock (Florian, 13.12.2026)", async () => {
  const { estExemple } = await import("../../src/lib/assemblage.ts");
  for (const nom of ["exemple-1-temoin-led", "exemple-2-thermostat-ventilateur", "exemple-3-reveil-lever-de-soleil"]) {
    const p = exemple(nom);
    assert.ok(estExemple(p), nom);
    assert.equal(p.retraits_stock, undefined, nom);
    assert.equal(etatsEtapes(p).montage, "faite", nom);
  }
});
