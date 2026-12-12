import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reinitialiserDepuis, validerProjet, type Projet } from "../../src/lib/projet.ts";
import { alertesBoitier, cotes, fichierBoitier, geometrie, hauteurPiece, initialiserBoitier, materielBoitier, ouverturesDecoupees, pilesALoger } from "../../src/lib/boitier.ts";
import { estFerme, volume } from "../../src/lib/maillage.ts";

const lire = (n: string): Projet => JSON.parse(readFileSync(new URL(`../../exemples/${n}`, import.meta.url), "utf8"));
const REVEIL = "exemple-3-reveil-lever-de-soleil.json";

test("boîtier du réveil : ouvertures proposées sans chevauchement, cotes, alerte USB", () => {
  const p = lire(REVEIL);
  const b = initialiserBoitier(p);
  assert.equal(b.mesures!.confirme, false);
  assert.equal(b.mesures!.longueur_mm, p.carte.largeur_mm);
  const refs = b.ouvertures!.map((o) => `${o.ref}:${o.face}`);
  assert.deepEqual(refs.sort(), ["BZ1:dessus", "D1:arriere", "J1:gauche", "SW1:dessus", "SW2:dessus", "SW3:dessus", "U3:dessus"]);
  for (const f of ["dessus", "arriere", "gauche"] as const) assert.equal(ouverturesDecoupees(p, f).length, b.ouvertures!.filter((o) => o.face === f).length);
  const k = cotes(p);
  assert.equal(k.axe, "y", "la prise J1 est sur un côté x : les colonnes prennent la place devant et derrière");
  assert.ok(k.Hi >= 3.5 + 1.6 + 17 + 3);
  assert.match(k.hauteurPar, /SW\d|U3/);
  assert.ok(alertesBoitier(p).some((a) => /prise USB de U1/.test(a)));
  assert.equal(validerProjet(p).valide, true);
});

test("géométrie : chaque volume est fermé, le 3MF contient fond et couvercle", () => {
  const p = lire(REVEIL);
  initialiserBoitier(p);
  const g = geometrie(p);
  for (const m of [...g.fond, ...g.couvercle]) assert.ok(estFerme(m) && volume(m) > 0, m.nom);
  assert.equal(g.fond.filter((m) => /insert/.test(m.nom)).length, 4);
  assert.ok(g.couvercle.some((m) => /Presseur/.test(m.nom)));
  const f = new TextDecoder().decode(fichierBoitier(p));
  assert.match(f, /Fond du boîtier/);
  assert.match(f, /Couvercle du boîtier/);
  assert.ok(materielBoitier(p).some((x) => /inserts laiton/.test(x)));
});

test("ouverture qui chevauche : signalée et non découpée ; piles par fils logées ; réinitialisation", () => {
  const p = lire(REVEIL);
  const b = initialiserBoitier(p);
  const sw = b.ouvertures!.filter((o) => o.ref?.startsWith("SW"));
  sw[1]!.x_mm = sw[0]!.x_mm;
  sw[1]!.y_mm = sw[0]!.y_mm;
  assert.ok(alertesBoitier(p).some((a) => /se chevauchent/.test(a)));
  assert.equal(ouverturesDecoupees(p, "dessus").filter((o) => o.ref?.startsWith("SW")).length, 2);
  for (const m of geometrie(p).couvercle) assert.ok(estFerme(m), m.nom);
  p.composants.push({ ref: "BT1", designation: "Pile 9 V avec clip", quantite: 1, source: "inventaire", pose: "fils" } as Projet["composants"][number]);
  assert.equal(pilesALoger(p)[0]?.nom, "pile 9 V");
  assert.ok(cotes(p).piles.length === 1);
  assert.equal(hauteurPiece({ ref: "C1", designation: "Condensateur électrolytique", valeur: "470 µF", quantite: 1, source: "inventaire" }), 17);
  reinitialiserDepuis(p, "boitier");
  assert.equal(p.boitier, undefined);
});

test("thermostat : barres de LED, potentiomètre, interrupteur et sonde soudés sur la carte, ventilateur sur le couvercle", () => {
  const p = lire("exemple-2-thermostat-ventilateur.json");
  const b = initialiserBoitier(p);
  const parRef = new Map(b.ouvertures!.map((o) => [o.ref, o]));
  for (const r of ["D2", "D3", "RV1", "SW1", "TH1", "M1"]) assert.equal(parRef.get(r)?.face, "dessus", r);
  assert.equal(parRef.get("J1")?.face, "arriere");
  for (const r of ["U1", "U2", "U3"]) assert.equal(parRef.has(r), false, `${r} pilote l'affichage, pas d'ouverture`);
  assert.equal(parRef.get("M1")?.fixations?.traversantes, true);
  assert.ok(alertesBoitier(p).some((a) => /RV1 est soudé sur la carte : son axe/.test(a)));
  for (const f of ["dessus", "arriere"] as const) assert.equal(ouverturesDecoupees(p, f).length, b.ouvertures!.filter((o) => o.face === f).length, f);
  for (const m of geometrie(p).couvercle) assert.ok(estFerme(m), m.nom);
  assert.equal(validerProjet(p).valide, true);
});
