import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validerProjet, type Projet } from "../../src/lib/projet.ts";
import { integrerPieces, valeurComparable } from "../../src/lib/pieces.ts";
import { composantsSchema, construireInviteSchema, controlerSchema, estMecanique } from "../../src/lib/schema.ts";
import { dessinerSchema } from "../../src/lib/dessin-schema.ts";

const exemple = (): Projet => JSON.parse(readFileSync(new URL("../../exemples/projet-exemple.json", import.meta.url), "utf8")) as Projet;

// Liste proposée par Claude pour l'exemple déjà relié (J1, R1, D1) : cas signalé par Florian le 4.12.2026.
const LISTE = {
  pieces: [
    { designation: "Bornier 2 points pas 5,08 mm", quantite: 1, role: "arrivée de la pile" },
    { designation: "Connecteur de pile 9 V à souder", quantite: 1, role: "clip de la pile" },
    { designation: "Pile 9 V (6LR61)", valeur: "9 V", quantite: 1, role: "alimentation" },
    { designation: "Résistance 1/4 W", valeur: "680R", quantite: 1, role: "limite le courant" },
    { designation: "LED rouge 5 mm", quantite: 1, role: "témoin" },
    { designation: "Boîtier imprimé en 3D", quantite: 1, role: "protection" },
    { designation: "Vis M3, longueur selon boîtier", quantite: 4, role: "fixation" },
  ],
  points_a_verifier: [],
};

test("valeurs comparables", () => {
  assert.equal(valeurComparable("680 Ω"), valeurComparable("680R"));
  assert.equal(valeurComparable("4,7 kΩ"), valeurComparable("4.7k"));
  assert.notEqual(valeurComparable("680 Ω"), valeurComparable("1 kΩ"));
});

test("la liste de pièces met à jour les composants déjà reliés au lieu de les dupliquer", () => {
  const p = exemple();
  integrerPieces(p, LISTE, []);
  const refs = p.composants.map((c) => c.ref).sort();
  assert.deepEqual(refs, ["BT1", "D1", "J1", "J2", "R1", "U1", "U2"]);
  assert.equal(p.composants.filter((c) => /^R/.test(c.ref)).length, 1);
  assert.equal(p.composants.filter((c) => /^D/.test(c.ref)).length, 1);
  assert.equal(p.composants.find((c) => c.ref === "R1")!.valeur, "680R");
  assert.ok(p.composants.find((c) => c.ref === "R1")!.broches?.length, "les broches du schéma sont gardées");
  assert.deepEqual(validerProjet(p).erreurs, []);
});

test("les pièces mécaniques ne vont ni dans le schéma ni dans l'invite", () => {
  const p = exemple();
  integrerPieces(p, LISTE, []);
  const meca = p.composants.filter(estMecanique).map((c) => c.designation);
  assert.deepEqual(meca, ["Boîtier imprimé en 3D", "Vis M3, longueur selon boîtier"]);
  assert.ok(!composantsSchema(p).some((c) => /Boîtier|Vis/.test(c.designation)));
  assert.ok(composantsSchema(p).some((c) => c.ref === "BT1"), "la pile reste électrique");
  const svg = dessinerSchema(p);
  assert.doesNotMatch(svg, /Boîtier imprimé|Vis M3/);
  const invite = construireInviteSchema(p);
  assert.doesNotMatch(invite, /Boîtier imprimé|Vis M3/);
  assert.match(invite, /Un raccord est UN seul connecteur/);
  // le contrôle « toutes les broches déclarées » ne bloque pas à cause d'une vis
  const controle = controlerSchema(p).find((c) => /broches déclarées/.test(c.libelle))!;
  assert.equal(controle.ok, false, "BT1 n'a pas encore de broches");
  assert.ok(!composantsSchema(p).some((c) => c.ref === "J2"), "clip de pile hors des nets : une seule fois le raccord");
  assert.match(invite, /"J2"/, "Claude voit quand même les deux moitiés du raccord");
  p.composants = p.composants.filter((c) => c.ref !== "BT1");
  assert.equal(controlerSchema(p).find((c) => /broches déclarées/.test(c.libelle))!.ok, true);
});
