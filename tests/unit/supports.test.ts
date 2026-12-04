import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Composant, Projet } from "../../src/lib/projet.ts";
import { composantsSchema, construireInviteSchema, controlerERC, supportsTenus } from "../../src/lib/schema.ts";
import { dessinerSchema } from "../../src/lib/dessin-schema.ts";
import { composantsCarte } from "../../src/lib/carte.ts";
import { prefixeReference } from "../../src/lib/pieces.ts";

// Extrait du projet de Florian (4.12.2026) : porte-fusibles dessinés comme des fusibles,
// condensateur de découplage dessiné comme un Arduino Nano, quatre 100 nF en parallèle.
const b = (...n: [string, string][]) => n.map(([numero, nom]) => ({ numero, nom, type: "passive" as const }));
const comp = (ref: string, designation: string, broches: ReturnType<typeof b>, valeur?: string): Composant => ({
  ref, designation, valeur, broches, quantite: 1, source: "a_definir",
});

function projetFlorian(): Projet {
  const p = JSON.parse(readFileSync(new URL("../../exemples/projet-exemple.json", import.meta.url), "utf8")) as Projet;
  p.composants = [
    comp("U1", "Arduino Nano", b(["4", "GND"], ["27", "+5V"], ["30", "VIN"])),
    comp("C4", "Condensateur céramique", b(["1", "1"], ["2", "2"]), "100 nF"),
    comp("C5", "Condensateur céramique de découplage (Arduino Nano)", b(["1", "1"], ["2", "2"]), "100 nF"),
    comp("C6", "Condensateur céramique", b(["1", "1"], ["2", "2"]), "100 nF"),
    comp("C7", "Condensateur céramique", b(["1", "1"], ["2", "2"]), "100 nF"),
    comp("F1", "Embase secteur IEC C14 avec porte-fusible", b(["L", "L"], ["N", "N"], ["PE", "PE"])),
    comp("F2", "Porte-fusible de panneau 5×20 mm", b(["1", "1"], ["2", "2"])),
    comp("F3", "Fusible 5×20 mm temporisé", b(["1", "1"], ["2", "2"]), "250 mA"),
    comp("F5", "Porte-fusible pour circuit imprimé 5×20 mm", b(["1", "1"], ["2", "2"])),
    comp("F4", "Fusible 5×20 mm rapide", b(["1", "1"], ["2", "2"]), "500 mA"),
  ];
  const net = (nom: string, classe: "signal" | "alimentation" | "masse", ...c: [string, string][]) =>
    ({ nom, classe, connexions: c.map(([ref, broche]) => ({ ref, broche })) });
  p.netlist = {
    nets: [
      net("L", "alimentation", ["F1", "L"], ["F2", "1"], ["F3", "1"]),
      net("L_F", "alimentation", ["F2", "2"], ["F3", "2"], ["F5", "1"], ["F4", "1"]),
      net("+5V", "alimentation", ["F5", "2"], ["F4", "2"], ["U1", "27"], ["C4", "1"], ["C5", "1"], ["C6", "1"], ["C7", "1"]),
      net("GND", "masse", ["U1", "4"], ["C4", "2"], ["C5", "2"], ["C6", "2"], ["C7", "2"], ["F1", "N"]),
    ],
  };
  return p;
}

test("chaque porte-fusible tient son fusible", () => {
  const t = supportsTenus(projetFlorian());
  assert.equal(t.get("F2")?.ref, "F3");
  assert.equal(t.get("F5")?.ref, "F4");
  assert.equal(t.has("F1"), false, "l'embase n'est pas un support");
});

test("les porte-fusibles ne sont plus des symboles à part : un cadre trait-point autour du fusible", () => {
  const p = projetFlorian();
  const refs = composantsSchema(p).map((c) => c.ref);
  assert.ok(!refs.includes("F2") && !refs.includes("F5"));
  assert.ok(refs.includes("F3") && refs.includes("F4"));
  const svg = dessinerSchema(p);
  assert.match(svg, /stroke-dasharray="8 3 2 3"/);
  assert.match(svg, /F2 · Porte-fusible de panneau.*tient F3/);
  assert.match(svg, /F5 · Porte-fusible pour circuit imprimé.*tient F4/);
  // sur la carte, c'est le porte-fusible qui est soudé, pas le fusible
  const carte = composantsCarte(p).map((c) => c.ref);
  assert.ok(carte.includes("F5") && !carte.includes("F4"));
});

test("un condensateur de découplage « (Arduino Nano) » reste un condensateur", () => {
  const svg = dessinerSchema(projetFlorian());
  const c5 = svg.split("<g").find((g) => /data-ref="C5"|>C5</.test(g)) ?? "";
  assert.doesNotMatch(c5, /D13|A0|VIN/);
});

test("les condensateurs identiques en parallèle sont signalés", () => {
  const msgs = controlerERC(projetFlorian()).map((e) => e.message);
  assert.ok(msgs.some((m) => /en parallèle/.test(m) && /C4/.test(m) && /C7/.test(m)), msgs.join("\n"));
});

test("l'invite demande un seul découplage par circuit et les supports en cadre", () => {
  const inv = construireInviteSchema(projetFlorian());
  assert.match(inv, /porte-fusible/i);
  assert.match(inv, /parallèle/i);
});

test("préfixes : écran, régulateur, transformateur, embase", () => {
  assert.equal(prefixeReference("Écran LCD 16×2 I2C"), "U");
  assert.equal(prefixeReference("Régulateur 7805"), "U");
  assert.equal(prefixeReference("Transformateur 230 V / 9 V"), "T");
  assert.equal(prefixeReference("Embase IEC C14 avec porte-fusible"), "J");
});
