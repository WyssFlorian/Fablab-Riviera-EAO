import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reinitialiserDepuis, validerProjet, type Projet } from "../../src/lib/projet.ts";
import { alertesBoitier, appliquerSortie, chicane, cotes, ouverturesAVerifier, reperesAVerifier, gabaritSortie, surelevations, fichierBoitier, geometrie, hauteurPiece, initialiserBoitier, materielBoitier, ouverturesDecoupees, pilesALoger } from "../../src/lib/boitier.ts";
import { estFerme, volume } from "../../src/lib/maillage.ts";

// les exemples ont leur boîtier (étape 8) : ces tests repartent sans boîtier
const lire = (n: string): Projet => {
  const p = JSON.parse(readFileSync(new URL(`../../exemples/${n}`, import.meta.url), "utf8")) as Projet;
  delete p.boitier;
  p.verifications = p.verifications.filter((v) => v.etape !== "boitier");
  return p;
};
const REVEIL = "exemple-3-reveil-lever-de-soleil.json";

test("boîtier du réveil : ouvertures proposées sans chevauchement, cotes, alerte USB", () => {
  const p = lire(REVEIL);
  const b = initialiserBoitier(p);
  assert.equal(b.mesures!.confirme, false);
  assert.equal(b.mesures!.longueur_mm, p.carte.largeur_mm);
  const refs = b.ouvertures!.map((o) => `${o.ref}:${o.face}`);
  assert.deepEqual(refs.sort(), ["BZ1:dessus", "D1:arriere", "J1:avant", "SW1:dessus", "SW2:dessus", "SW3:dessus", "U3:dessus"]);
  for (const f of ["dessus", "arriere", "avant"] as const) assert.equal(ouverturesDecoupees(p, f).length, b.ouvertures!.filter((o) => o.face === f).length);
  const k = cotes(p);
  assert.equal(k.axe, "x", "la prise J1 est sur la face avant : les colonnes prennent la place à gauche et à droite");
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

test("thermostat : barres de LED et sonde soudées sur la carte ; potentiomètre et interrupteur par fils sur le couvercle ; ventilateur dehors", () => {
  const p = lire("exemple-2-thermostat-ventilateur.json");
  const b = initialiserBoitier(p);
  const parRef = new Map(b.ouvertures!.map((o) => [o.ref, o]));
  for (const r of ["D2", "D3", "RV1", "SW1", "TH1"]) assert.equal(parRef.get(r)?.face, "dessus", r);
  assert.notEqual(parRef.get("J1")?.face, "dessus");
  for (const r of ["U1", "U2", "U3"]) assert.equal(parRef.has(r), false, `${r} pilote l'affichage, pas d'ouverture`);
  // Florian (13.12.2026) : le ventilateur aère la pièce, il est hors du boîtier : seulement la sortie de son câble
  assert.equal(parRef.get("M1")?.sortie, "presse_etoupe");
  assert.notEqual(parRef.get("M1")?.forme, "grille");
  // Florian (13.12.2026) : la sonde sort à la surface du boîtier, par un trou, pas derrière une grille
  assert.equal(parRef.get("TH1")?.forme, "rond");
  assert.ok(surelevations(p).some((x) => x.ref === "TH1" && /sort alors de 2 mm au-dessus du couvercle/.test(x.texte)));
  assert.ok(!alertesBoitier(p).some((a) => /RV1 est soudé/.test(a)));
  for (const f of ["dessus", "arriere"] as const) assert.equal(ouverturesDecoupees(p, f).length, b.ouvertures!.filter((o) => o.face === f).length, f);
  for (const m of geometrie(p).couvercle) assert.ok(estFerme(m), m.nom);
  assert.equal(validerProjet(p).valide, true);
});

test("ventilateur qui refroidit le boîtier : grille et vis traversantes sur la paroi ou le couvercle", () => {
  const p = lire("exemple-2-thermostat-ventilateur.json");
  p.besoins.description += " Le ventilateur doit refroidir le boîtier.";
  const b = initialiserBoitier(p);
  const m1 = b.ouvertures!.find((o) => o.ref === "M1")!;
  assert.equal(m1.forme, "grille");
  assert.equal(m1.fixations?.traversantes, true);
});

test("sorties de câble : presse-étoupe par défaut, encoche serrée par une languette du couvercle et passage en S", () => {
  const p = lire(REVEIL);
  const b = initialiserBoitier(p);
  const ruban = b.ouvertures!.find((o) => o.ref === "D1")!;
  assert.equal(ruban.sortie, "presse_etoupe");
  assert.equal(ruban.largeur_mm, 12.5);
  assert.deepEqual([gabaritSortie("presse_etoupe", 7.5).l, gabaritSortie("connecteur", 4).l], [15.2, 12.2]);
  ruban.sortie = "encoche";
  ruban.cable_mm = 4;
  const k = cotes(p);
  appliquerSortie(ruban, k);
  assert.equal(ruban.y_mm, k.Hfond - ruban.hauteur_mm / 2, "l'encoche reste en haut de la paroi");
  assert.equal(ouverturesDecoupees(p, "arriere").length, 1);
  const g = geometrie(p);
  for (const m of [...g.fond, ...g.couvercle]) assert.ok(estFerme(m), m.nom);
  assert.ok(g.couvercle.some((m) => /Languette serre-câble/.test(m.nom)));
  assert.equal(g.couvercle.filter((m) => /Passage en S/.test(m.nom)).length, chicane(p, k, ruban).length);
  assert.ok(materielBoitier(p).some((x) => /encoche de 4,6 mm/.test(x)));
  ruban.face = "dessus";
  assert.ok(alertesBoitier(p).some((a) => /encoche se fait en haut d'une paroi/.test(a)));
  assert.equal(validerProjet(p).valide, true);
});

test("LED de la carte : trou du support de LED (tiroir T1), hauteur pour ressortir du couvercle, bornier = sortie de câble", () => {
  const p = lire("exemple-1-temoin-led.json");
  const b = initialiserBoitier(p);
  const led = b.ouvertures!.find((o) => o.ref === "D1")!;
  assert.equal(led.largeur_mm, 6.2);
  const s = surelevations(p);
  assert.equal(s.length, 1);
  assert.ok(s[0]!.mm > 3 && s[0]!.mm < 20);
  assert.ok(alertesBoitier(p).some((a) => /D1 \(LED\) : pour qu'elle ressorte du couvercle/.test(a)));
  assert.ok(materielBoitier(p).some((x) => /support de LED 5 mm.*tiroir T1, à droite des LED en vrac/.test(x)));
  assert.equal(b.ouvertures!.find((o) => o.ref === "J1")?.sortie, "presse_etoupe");
  assert.equal(b.mesures!.dessus_mm, 10, "le bornier fixe la hauteur, pas la LED");
});

test("cotes à vérifier : ouvertures de pièces pas mesurées signalées, cadres orange dans l'aperçu seulement", () => {
  const p = lire("exemple-2-thermostat-ventilateur.json");
  initialiserBoitier(p);
  const v = ouverturesAVerifier(p);
  assert.ok(v.some((x) => x.ref === "M1") && v.some((x) => x.ref === "D2"));
  const r = reperesAVerifier(p);
  assert.equal(r.fond.length + r.couvercle.length, v.length);
  assert.ok(!geometrie(p).couvercle.some((m) => m.nom === "À vérifier"), "pas dans le fichier à imprimer");
  p.composants.find((c) => c.ref === "M1")!.dimensions = { longueur_mm: 40, largeur_mm: 40, hauteur_mm: 10 };
  assert.ok(!ouverturesAVerifier(p).some((x) => x.ref === "M1"));
});

test("230 V : prise mâle avec porte-fusible en entrée, prise femelle en sortie, paroi rehaussée", () => {
  const p = lire("exemple-2-thermostat-ventilateur.json");
  p.composants.push({ ref: "J9", designation: "Embase secteur IEC C14 avec porte-fusible", quantite: 1, source: "web", pose: "fils" } as Projet["composants"][number]);
  const b = initialiserBoitier(p);
  const e = b.ouvertures!.find((o) => o.ref === "J9")!;
  assert.equal(e.sortie, "prise_male_fusible");
  assert.deepEqual([e.largeur_mm, e.hauteur_mm, e.face], [27.5, 31, "arriere"]);
  const k = cotes(p);
  assert.ok(k.Hi >= e.hauteur_mm + 4, "paroi assez haute pour l'embase et le rebord du couvercle");
  assert.ok(ouverturesDecoupees(p, "arriere").includes(e), "l'embase est découpée");
  assert.ok(materielBoitier(p).some((x) => /IEC C14 avec porte-fusible/.test(x)));
  assert.ok(alertesBoitier(p).some((a) => /terre de l'embase reliée au PE/.test(a)));
  e.sortie = "prise_femelle";
  appliquerSortie(e, k);
  assert.equal(e.hauteur_mm, 20);
  assert.ok(materielBoitier(p).some((x) => /femelle IEC C13/.test(x)));
  for (const m of geometrie(p).fond) assert.ok(estFerme(m), m.nom);
  assert.equal(validerProjet(p).valide, true);
});
