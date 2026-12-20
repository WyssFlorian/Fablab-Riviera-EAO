import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Composant, Net, Projet } from "../../src/lib/projet.ts";
import { placerEtRouter } from "../../src/lib/etape-carte.ts";
import { controlerDRC, horsPastilles } from "../../src/lib/drc.ts";

const broches = (...n: string[]) => n.map((x, i) => ({ numero: String(i + 1), nom: x }));
const net = (nom: string, classe: Net["classe"], ...c: [string, string][]): Net => ({ nom, classe, connexions: c.map(([ref, broche]) => ({ ref, broche })) });
const piece = (ref: string, designation: string, b: Composant["broches"]): Composant => ({ ref, designation, quantite: 1, source: "inventaire", broches: b });

/** Petite carte 230 V : bornier secteur au pas de 5 mm, porte-fusible, relais, bornier de commande. */
function carte230(): Projet {
  const p: Projet = JSON.parse(readFileSync(new URL("../../exemples/exemple-1-temoin-led.json", import.meta.url), "utf8"));
  p.besoins.contraintes = { ...p.besoins.contraintes, tension_v: 230, alimentation: "Secteur 230 V", largeur_max_mm: 80, hauteur_max_mm: 60 };
  p.carte = { faces: 1, largeur_mm: 70, hauteur_mm: 50, placements: [], pistes: [], ponts: [] };
  p.composants = [
    piece("X1", "Bornier 3 points secteur 230 V", broches("L", "N", "PE")),
    piece("F1", "Porte-fusible 5 x 20 mm", broches("1", "2")),
    piece("K1", "Relais 5 V SRD-05VDC", broches("A1", "A2", "COM", "NO", "NC")),
    piece("X2", "Bornier 2 points secteur 230 V", broches("L", "N")),
    piece("X3", "Bornier 2 points pas 5,08 mm", broches("+5V", "CMD")),
    piece("D1", "Diode 1N4007", [{ numero: "A", nom: "A" }, { numero: "K", nom: "K" }]),
  ];
  p.netlist = {
    nets: [
      net("L", "alimentation", ["X1", "1"], ["F1", "1"]),
      net("L_F", "alimentation", ["F1", "2"], ["K1", "3"]),
      net("L_CH", "alimentation", ["K1", "4"], ["X2", "1"]),
      net("N", "alimentation", ["X1", "2"], ["X2", "2"]),
      net("+5V", "alimentation", ["X3", "1"], ["K1", "1"], ["D1", "K"]),
      net("CMD", "signal", ["X3", "2"], ["K1", "2"], ["D1", "A"]),
    ],
  };
  return p;
}

const erreurs = (p: Projet) => controlerDRC(p).filter((d) => d.niveau === "erreur").map((d) => d.message);

test("DRC : pas de fausse erreur entre les pattes d'une pièce standard (bornier 5 mm, relais) au secteur", () => {
  const p = carte230();
  placerEtRouter(p);
  assert.deepEqual(erreurs(p), []);
});

test("DRC : une piste d'un autre net qui passe entre deux pattes reste une erreur", () => {
  const p = carte230();
  placerEtRouter(p);
  const x1 = p.carte.placements.find((c) => c.ref === "X1")!;
  // piste CMD (basse tension) tirée en travers du bornier secteur
  p.carte.pistes.push({ net: "CMD", largeur_mm: 0.8, face: "dessous", points: [[x1.x - 5, x1.y], [x1.x + 15, x1.y]] });
  assert.ok(erreurs(p).some((m) => m.startsWith("Piste CMD trop près de la pastille X1")), erreurs(p).join("\n"));
});

test("DRC : deux pièces différentes trop proches restent une erreur", () => {
  const p = carte230();
  placerEtRouter(p);
  const x1 = p.carte.placements.find((c) => c.ref === "X1")!;
  const x3 = p.carte.placements.find((c) => c.ref === "X3")!;
  x3.x = x1.x;
  x3.y = x1.y + 3;
  x3.rotation = x1.rotation;
  assert.ok(erreurs(p).some((m) => /^Pastilles X[13]\.\d et X[13]\.\d trop proches/.test(m)), erreurs(p).join("\n"));
});

test("DRC : la partie d'une piste sous sa propre pastille n'est pas mesurée", () => {
  const pads = [{ net: "A", x: 0, y: 0, diametre: 2 }];
  // piste de 0,8 mm de (0,0) à (5,0) : couverte jusqu'à x = 1 − 0,4 = 0,6
  const m = horsPastilles({ net: "A", w: 0.8, a: [0, 0], b: [5, 0] }, pads);
  assert.equal(m.length, 1);
  assert.ok(Math.abs(m[0]![0][0] - 0.6) < 1e-9);
  assert.deepEqual(horsPastilles({ net: "A", w: 0.8, a: [0, 0], b: [0.3, 0] }, pads), []);
  assert.equal(horsPastilles({ net: "B", w: 0.8, a: [0, 0], b: [5, 0] }, pads).length, 1);
});
