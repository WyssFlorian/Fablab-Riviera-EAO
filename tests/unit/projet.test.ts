import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { creerProjet, ecrireProjet, lireProjet, nomFichier, validerProjet } from "../../src/lib/projet.ts";

const exemple = readFileSync(new URL("../../exemples/projet-exemple.json", import.meta.url), "utf8");

test("un projet neuf respecte le format", () => {
  const p = creerProjet("Ma première carte");
  const r = validerProjet(p);
  assert.deepEqual(r.erreurs, []);
  assert.equal(r.valide, true);
  assert.equal(p.meta.mode, "debutant");
  assert.equal(p.carte.faces, 1);
});

test("le projet d'exemple se relit sans erreur ni avertissement", () => {
  const r = lireProjet(exemple);
  assert.equal(r.valide, true, r.erreurs.join("\n"));
  assert.deepEqual(r.avertissements, []);
  assert.equal(r.projet?.composants.length, 3);
});

test("écrire puis relire donne le même contenu", () => {
  const p = creerProjet("Aller-retour");
  const r = lireProjet(ecrireProjet(p));
  assert.equal(r.valide, true);
  assert.equal(r.projet?.meta.id, p.meta.id);
});

test("un fichier qui n'est pas du JSON est refusé en français", () => {
  const r = lireProjet("pas du json");
  assert.equal(r.valide, false);
  assert.match(r.erreurs[0], /JSON lisible/);
});

test("un champ manquant est signalé", () => {
  const p = JSON.parse(exemple);
  delete p.meta.titre;
  const r = validerProjet(p);
  assert.equal(r.valide, false);
  assert.ok(r.erreurs.some((e) => e.includes("« titre » manque")), r.erreurs.join("\n"));
});

test("un autre type de fichier est reconnu", () => {
  const p = JSON.parse(exemple);
  p.format = "kicad";
  const r = validerProjet(p);
  assert.equal(r.valide, false);
  assert.ok(r.erreurs.some((e) => e.includes("pas un projet Fablab-Riviera EAO")));
});

test("une masse oubliée est signalée (leçon de la carte du canon)", () => {
  const p = JSON.parse(exemple);
  p.netlist.nets = p.netlist.nets.filter((n: { nom: string }) => n.nom !== "GND");
  const r = validerProjet(p);
  assert.equal(r.valide, true);
  assert.ok(r.avertissements.some((a) => a.includes("J1") && a.includes("GND")), r.avertissements.join("\n"));
});

test("une broche dans deux nets est un court-circuit", () => {
  const p = JSON.parse(exemple);
  p.netlist.nets[2].connexions.push({ ref: "R1", broche: "1" });
  const r = validerProjet(p);
  assert.equal(r.valide, false);
  assert.ok(r.erreurs.some((e) => e.includes("court-circuit")));
});

test("une référence inconnue dans la netlist est refusée", () => {
  const p = JSON.parse(exemple);
  p.netlist.nets[0].connexions.push({ ref: "U9", broche: "1" });
  const r = validerProjet(p);
  assert.equal(r.valide, false);
  assert.ok(r.erreurs.some((e) => e.includes("U9")));
});

test("une piste côté dessus est refusée sur une carte simple face", () => {
  const p = JSON.parse(exemple);
  p.carte.pistes.push({ net: "GND", largeur_mm: 0.9, face: "dessus", points: [[0, 0], [5, 0]] });
  const r = validerProjet(p);
  assert.equal(r.valide, false);
});

test("le nom de fichier est propre et porte Fablab-Riviera", () => {
  const p = creerProjet("Thermomètre à écran, version 2 !");
  assert.equal(nomFichier(p), "Fablab-Riviera-EAO-thermometre-a-ecran-version-2.json");
});

test("le boîtier imprimé en 3D est facultatif et validé quand il est présent", () => {
  const p = creerProjet("Veilleuse");
  assert.equal(validerProjet(p).valide, true);
  p.boitier = {
    objet: "carte",
    interieur: { largeur_mm: 54, profondeur_mm: 34, hauteur_mm: 22 },
    paroi_mm: 2,
    jeu_mm: 0.4,
    couvercle: "emboite",
    fixation_carte: "entretoises",
    ouvertures: [{ nom: "USB", face: "avant", forme: "rectangle", largeur_mm: 9, hauteur_mm: 4, x_mm: 20, y_mm: 3 }],
  };
  p.fabrication.fichiers.push({ nom: "Fablab-Riviera-EAO-veilleuse-boitier.3mf", type: "3mf" });
  assert.deepEqual(validerProjet(p).erreurs, []);
  (p.boitier as { paroi_mm: number }).paroi_mm = 0.2;
  assert.equal(validerProjet(p).valide, false);
});
