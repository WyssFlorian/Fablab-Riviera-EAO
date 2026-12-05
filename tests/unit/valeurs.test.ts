import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Projet } from "../../src/lib/projet.ts";
import type { FicheInventaire } from "../../src/lib/pieces.ts";
import { prochaineReference } from "../../src/lib/pieces.ts";
import { controlerERC } from "../../src/lib/schema.ts";
import { appliquerCombinaison, combinaisons, formaterValeur, genreDe, lireValeur, plusProches, valeursACommander } from "../../src/lib/valeurs.ts";

const inv = JSON.parse(readFileSync(new URL("../../inventaire/inventaire-fablab.json", import.meta.url), "utf8")) as { composants: FicheInventaire[] };
const fiches = inv.composants;

test("lecture et écriture des valeurs", () => {
  assert.equal(lireValeur("2,2 kΩ", "resistance"), 2200);
  assert.equal(lireValeur("4k7", "resistance"), 4700);
  assert.equal(lireValeur("680R", "resistance"), 680);
  assert.ok(Math.abs(lireValeur("104", "condensateur")! - 100e-9) < 1e-15);
  assert.ok(Math.abs(lireValeur("0.1µF", "condensateur")! - 100e-9) < 1e-15);
  assert.ok(Math.abs(lireValeur("10 µH", "inductance")! - 10e-6) < 1e-12);
  assert.equal(lireValeur("30 valeurs", "condensateur"), undefined);
  assert.equal(lireValeur("16 µF / 8 µF 450 V", "condensateur"), undefined);
  assert.equal(formaterValeur(2200, "resistance"), "2,2 kΩ");
  assert.equal(formaterValeur(100e-9, "condensateur"), "100 nF");
  assert.equal(genreDe({ ref: "RV1", designation: "Potentiomètre 10 kΩ" }), null);
  assert.equal(genreDe({ ref: "C1", designation: "Condensateur céramique" }), "condensateur");
});

test("remplacer : valeurs du stock les plus proches, valeurs normalisées à commander", () => {
  const p = plusProches(3600, "resistance", fiches, 2);
  assert.deepEqual(p.map((x) => x.valeur).sort(), [3300, 3900]);
  assert.deepEqual(valeursACommander(3600, "resistance"), [3600]);
  assert.deepEqual(valeursACommander(5000, "resistance"), [5100, 4700]);
  assert.deepEqual(valeursACommander(200e-9, "condensateur").map((v) => formaterValeur(v, "condensateur")), ["220 nF", "180 nF"]);
});

test("mode combiner : 10 kΩ ∥ 10 kΩ pour 5 kΩ, 100 nF ∥ 100 nF pour 200 nF, rien si la pièce seule est exacte", () => {
  const r = combinaisons(5000, "resistance", fiches);
  assert.equal(r[0]!.montage, "parallele");
  assert.deepEqual([r[0]!.va, r[0]!.vb], [10000, 10000]);
  assert.equal(new Set(r.map((k) => `${k.montage}${k.va}${k.vb}`)).size, r.length, "pas de doublon");
  const c = combinaisons(200e-9, "condensateur", fiches);
  assert.equal(c[0]!.montage, "parallele");
  assert.deepEqual(combinaisons(1e6, "resistance", fiches), []);
});

test("appliquer une combinaison met à jour la netlist (série et parallèle) sans alerte de condensateurs combinés", () => {
  const base = JSON.parse(readFileSync(new URL("../../exemples/exemple-2-thermostat-ventilateur.json", import.meta.url), "utf8")) as Projet;
  const p = structuredClone(base);
  const k = combinaisons(5000, "resistance", fiches)[0]!;
  const nouvelle = appliquerCombinaison(p, "R5", k, (x) => prochaineReference(p, x))!;
  assert.equal(nouvelle.ref, "R7");
  const nets = (ref: string) => p.netlist.nets.filter((n) => n.connexions.some((x) => x.ref === ref)).map((n) => n.nom).sort();
  assert.deepEqual(nets("R7"), nets("R5"));
  assert.match(p.composants.find((c) => c.ref === "R5")!.designation, /en parallèle avec R7/);
  // série : un net intermédiaire relie R5.2 et R8.1
  const q = structuredClone(base);
  const s = combinaisons(3600, "resistance", fiches).find((x) => x.montage === "serie")!;
  appliquerCombinaison(q, "R2", s, (x) => prochaineReference(q, x));
  const milieu = q.netlist.nets.find((n) => n.nom === "R2_R7")!;
  assert.deepEqual(milieu.connexions, [{ ref: "R2", broche: "2" }, { ref: "R7", broche: "1" }]);
  assert.ok(q.verifications.some((v) => /refais le placement/.test(v.message)));
  // condensateurs combinés volontairement : pas d'alerte « ne combine pas »
  const c = structuredClone(base);
  appliquerCombinaison(c, "C2", combinaisons(200e-9, "condensateur", fiches)[0]!, (x) => prochaineReference(c, x));
  assert.ok(!controlerERC(c).some((e) => /ne combine pas|un seul suffit/.test(e.message)));
});
