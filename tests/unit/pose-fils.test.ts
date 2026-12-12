// Retour d'un testeur (11.12.2026) : piles, LED WS2812, potentiomètre et boutons voulaient tous aller sur la carte.
import { test } from "node:test";
import assert from "node:assert/strict";
import { creerProjet, type Composant, type Projet } from "../../src/lib/projet.ts";
import { changerPose, composantsCarte, deporteParDefaut, estDeporte, indexNets, netsCarte, piecesAPoser, poseFilsPossible, raccordsFils } from "../../src/lib/carte.ts";
import { placerEtRouter } from "../../src/lib/etape-carte.ts";
import { controlerDRC } from "../../src/lib/drc.ts";
import { construireInviteCarte, lireReponseCarte } from "../../src/lib/conseil-carte.ts";
import { lireReponsePieces } from "../../src/lib/pieces.ts";

const comp = (ref: string, designation: string, n: number): Composant => ({
  ref, designation, quantite: 1, source: "inventaire", broches: Array.from({ length: n }, (_, i) => ({ numero: String(i + 1), nom: String(i + 1), type: "passive" as const })),
});

function veilleuse(avecJ5 = true): Projet {
  const p = creerProjet("Veilleuse");
  p.composants = [
    comp("U1", "Microcontrôleur ATtiny85 (DIP-8)", 8),
    comp("C1", "Condensateur céramique 100 nF", 2),
    comp("R1", "Résistance 330 Ω", 2),
    comp("D1", "LED RGB adressable WS2812 (reliée par fils)", 4),
    comp("BT1", "Pile AA 1,5 V", 2),
    comp("BT2", "Pile AA 1,5 V", 2),
    comp("RV1", "Potentiomètre 10 kΩ", 3),
    comp("SW1", "Bouton poussoir 6 mm", 2),
  ];
  if (avecJ5) p.composants.push(comp("J5", "Bornier à vis 2 points (piles)", 2));
  // piles : pas cochées d'office (Florian, 11.12.2026), ici la personne les a mises « par fils »
  for (const c of p.composants) if (/^BT/.test(c.ref)) c.pose = "fils";
  const n = (nom: string, ...c: string[]) => ({ nom, classe: "signal" as const, connexions: c.map((x) => ({ ref: x.split(".")[0]!, broche: x.split(".")[1]! })) });
  p.netlist = {
    nets: [
      n("VBAT", ...(avecJ5 ? ["J5.1", "BT1.1"] : ["BT1.1"]), "U1.8", "C1.1", "D1.1", "RV1.1"),
      n("MILIEU", "BT1.2", "BT2.1"),
      n("GND", ...(avecJ5 ? ["J5.2", "BT2.2"] : ["BT2.2"]), "U1.4", "C1.2", "D1.3", "RV1.3", "SW1.2"),
      n("DIN", "U1.5", "R1.1"),
      n("DIN_LED", "R1.2", "D1.2"),
      n("POT", "U1.3", "RV1.2"),
      n("BTN", "U1.2", "SW1.1"),
    ],
  };
  return p;
}

test("par défaut : WS2812, potentiomètre et interrupteur par fils ; piles, bouton et diode de roue libre sur la carte", () => {
  const p = veilleuse();
  const d = (ref: string) => deporteParDefaut(p.composants.find((c) => c.ref === ref)!);
  assert.ok(d("D1") && d("RV1"));
  assert.ok(!d("BT1") && !d("BT2") && !d("U1") && !d("J5"));
  assert.ok(!deporteParDefaut(comp("RV9", "Potentiomètre ajustable 10 kΩ", 3)));
  assert.ok(deporteParDefaut(comp("SW9", "Interrupteur à levier ON-OFF", 2)));
  assert.ok(!deporteParDefaut(comp("D9", "Diode 1N4007 (roue libre du ventilateur)", 2)));
  assert.ok(!deporteParDefaut(comp("J9", "Barrette mâle 3 broches (prise du ventilateur)", 3)));
  assert.ok(deporteParDefaut(comp("M1", "Ventilateur de PC 5 V", 2)));
});

test("piles déjà sur un bornier du schéma : pas de bornier en plus ; WS2812 : bornier X1 de 3 points", () => {
  const p = veilleuse();
  const r = raccordsFils(p);
  const piles = r.groupes.find((g) => g.refs.includes("BT1"))!;
  assert.deepEqual(piles.refs, ["BT1", "BT2"]);
  assert.deepEqual(piles.connecteurs, ["J5"]);
  assert.equal(piles.bornier, undefined);
  const led = r.groupes.find((g) => g.refs.includes("D1"))!;
  assert.equal(led.bornier, "X1");
  assert.match(r.borniers[0]!.designation, /Bornier à vis 3 points \(fils vers D1\)/);
  const refs = composantsCarte(p).map((c) => c.ref);
  assert.ok(!refs.includes("BT1") && !refs.includes("D1") && refs.includes("X1") && !refs.includes("RV1"));
  assert.equal(indexNets(p).get("X1:3")?.nom, "DIN_LED");
  assert.ok(!netsCarte(p).some((n) => n.connexions.some((x) => x.ref === "BT1")));
});

test("piles sans bornier au schéma : la page en ajoute un", () => {
  const r = raccordsFils(veilleuse(false));
  const piles = r.groupes.find((g) => g.refs.includes("BT1"))!;
  assert.ok(piles.bornier);
  assert.equal(r.borniers.find((b) => b.ref === piles.bornier)!.broches!.length, 2);
});

test("choix de la personne : potentiomètre par fils, placement routé sans erreur, Claude ne doit pas placer les pièces déportées", () => {
  const p = veilleuse();
  placerEtRouter(p, undefined, new Date("2026-12-11T12:00:00Z"));
  assert.ok(p.carte.placements.length);
  assert.equal(changerPose(p, "RV1", true), true);
  assert.equal(p.carte.placements.length, 0);
  assert.ok(raccordsFils(p).groupes.some((g) => g.refs.includes("RV1") && g.bornier));
  const b = placerEtRouter(p, undefined, new Date("2026-12-11T12:00:00Z"));
  assert.equal(b.horsCarte.length, 0);
  assert.ok(!p.carte.placements.some((x) => ["BT1", "BT2", "D1", "RV1"].includes(x.ref)));
  assert.deepEqual(controlerDRC(p).filter((x) => /pas encore placés|pastille/.test(x.message)), []);
  const invite = construireInviteCarte(p);
  assert.match(invite, /HORS de la carte/);
  // réponse de Claude sans les pièces déportées : acceptée
  const pl = composantsCarte(p).map((c, i) => ({ ref: c.ref, x: 5 + 8 * i, y: 10, rotation: 0 }));
  const lu = lireReponseCarte("```json\n" + JSON.stringify({ placements: pl }) + "\n```", p);
  assert.ok(lu.ok, lu.erreurs.join(" "));
});

test("liste de pièces : Claude peut dire « pose : fils »", () => {
  const l = lireReponsePieces('```json\n{"pieces":[{"designation":"Pile AA","quantite":2,"role":"alim","pose":"fils"},{"designation":"Potentiomètre","quantite":1,"role":"réglage","pose":"bof"}],"points_a_verifier":[]}\n```', []);
  assert.equal(l.liste!.pieces[0]!.pose, "fils");
  assert.equal(l.liste!.pieces[1]!.pose, undefined);
});

test("jamais par fils : résistance < 1 W, diode, circuit à plus de 4 pattes (Florian, 11.12.2026)", () => {
  const ok = (d: string, n = 2) => poseFilsPossible(comp("Z1", d, n));
  assert.ok(!ok("Résistance 330 Ω 1/4 W"));
  assert.ok(!ok("Résistance 1 kΩ"));
  assert.ok(!ok("Résistance 0,5 W"));
  assert.ok(ok("Résistance de puissance 5 W"));
  assert.ok(ok("Résistance chauffante 230 V"));
  assert.ok(!ok("Diode 1N4007"));
  assert.ok(!ok("1N4148"));
  assert.ok(!ok("Pont de diodes 2 A", 4));
  assert.ok(ok("LED rouge 5 mm"));
  assert.ok(!ok("Microcontrôleur ATtiny85 (DIP-8)", 8));
  assert.ok(ok("LED RGB adressable WS2812", 4));
  const p = veilleuse();
  const r1 = p.composants.find((c) => c.ref === "R1")!;
  r1.pose = "fils";
  assert.equal(estDeporte(r1), false);
  const refs = piecesAPoser(p).map((c) => c.ref);
  assert.ok(!refs.includes("R1") && !refs.includes("U1") && refs.includes("RV1") && refs.includes("D1"));
});
