// Esquisse du boîtier : grille, magnétisme, alignements, vue des composants, réagencement (Florian, 13.12.2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validerProjet, type Projet } from "../../src/lib/projet.ts";
import { aligner, ciblesCarte, cotes, fichiersModifiables, geometrie, initialiserBoitier, magnetiser, matiereConseillee, zonePermise } from "../../src/lib/boitier.ts";
import { fichierStep, fichierStl } from "../../src/lib/step.ts";
import { pave } from "../../src/lib/maillage.ts";
import { sceneBoitier, vueComposants } from "../../src/lib/vue-composants.ts";
import { reagencerSelonBoitier } from "../../src/lib/etape-carte.ts";
import { composantsPlaces } from "../../src/lib/carte.ts";

// les exemples ont leur boîtier (étape 8) : ces tests repartent sans boîtier
const lire = (n: string): Projet => {
  const p = JSON.parse(readFileSync(new URL(`../../exemples/${n}`, import.meta.url), "utf8")) as Projet;
  delete p.boitier;
  p.verifications = p.verifications.filter((v) => v.etape !== "boitier");
  return p;
};

test("esquisse : grille, magnétisme sur une autre ouverture, alignements", () => {
  const p = lire("exemple-3-reveil-lever-de-soleil.json");
  const b = initialiserBoitier(p);
  const k = cotes(p);
  const i1 = b.ouvertures!.findIndex((o) => o.ref === "SW1");
  const i2 = b.ouvertures!.findIndex((o) => o.ref === "SW2");
  const sw2 = b.ouvertures![i2]!;
  // grille de 5 mm sans aimant
  const g = magnetiser(p, k, i1, 23.3, 31.2, 5, false);
  assert.deepEqual([g.u % 5, g.v % 5], [0, 0]);
  // aimant : à 1 mm de la ligne de SW2, l'ouverture s'y accroche et un guide s'affiche
  const m = magnetiser(p, k, i1, 30, sw2.y_mm + 1, 5, true);
  assert.equal(m.v, sw2.y_mm);
  assert.ok(m.guides.some((x) => x.v === sw2.y_mm));
  // seule : à gauche de la zone ; plusieurs : sur le bord de la première
  aligner(p, [i1], "gauche", k);
  assert.equal(b.ouvertures![i1]!.x_mm, Math.round(zonePermise(k, b.ouvertures![i1]!).u0 * 100) / 100);
  b.ouvertures![i2]!.y_mm += 7;
  aligner(p, [i1, i2], "centre", k);
  assert.equal(b.ouvertures![i2]!.y_mm, b.ouvertures![i1]!.y_mm);
});

test("vue des composants : boîtes, fils vers les pièces posées par fils, collision signalée", () => {
  const p = lire("exemple-2-thermostat-ventilateur.json");
  const b = initialiserBoitier(p);
  const v = vueComposants(p);
  assert.equal(v.carte.length, p.carte.placements.length);
  assert.ok(v.facade.some((x) => x.ref === "M1") && v.facade.some((x) => x.ref === "RV1"));
  assert.deepEqual(v.fils.map((f) => `${f.de}>${f.a}`).sort(), ["J2>M1", "X1>SW1", "X2>RV1"]);
  assert.ok(v.fils.every((f) => f.longueur_cm >= 5));
  assert.equal(v.collisions.length, 0);
  // une embase secteur (22 mm de profondeur) au bas de la paroi avant, en face des pièces de la carte : collision
  const k = cotes(p);
  b.ouvertures!.push({ nom: "Entrée 230 V", face: "avant", forme: "rectangle", largeur_mm: 27.5, hauteur_mm: 20, x_mm: k.Lo / 2, y_mm: k.bz + 12, sortie: "prise_male" });
  const v2 = vueComposants(p);
  assert.ok(v2.collisions.some((t) => /^Entrée 230 V .*touche/.test(t)), v2.collisions.join(" | "));
  assert.ok(sceneBoitier(p, "interieur").groupes.some((g) => g.couleur[0] === 222 && g.couleur[1] === 44 && g.volumes.length > 0), "en rouge");
});

test("réagencement : la prise suit son ouverture sur le côté gauche, étapes 5 et 6 à refaire", () => {
  const p = lire("exemple-1-temoin-led.json");
  const b = initialiserBoitier(p);
  const k = cotes(p);
  const j1 = b.ouvertures!.find((o) => o.ref === "J1")!;
  j1.face = "droite";
  j1.x_mm = k.Wo / 2;
  p.verifications.push({ etape: "montage", statut: "ok", message: "test" });
  const c = ciblesCarte(p).find((x) => x.ref === "J1")!;
  assert.equal(c.bord, "droite");
  const r = reagencerSelonBoitier(p);
  assert.ok(r.deplaces.includes("J1"));
  const q = composantsPlaces(p).find((x) => x.c.ref === "J1")!;
  assert.ok(p.carte.largeur_mm! - q.boite.x1 < 4, "J1 au bord droit de la carte");
  assert.ok(!p.verifications.some((v) => v.etape === "montage"));
  assert.equal(b.ouvertures!.find((o) => o.ref === "J1")!.face, "droite");
  assert.equal(validerProjet(p).valide, true);
});

test("matière : PLA par défaut, ASA en extérieur, PETG pour la chaleur ou la résistance", () => {
  const p = lire("exemple-2-thermostat-ventilateur.json");
  assert.equal(matiereConseillee(p).matiere, "PLA");
  assert.equal(initialiserBoitier(p).materiau, "PLA");
  p.besoins.contraintes.remarques = "Boîtier posé sur le balcon, au soleil";
  assert.equal(matiereConseillee(p).matiere, "ASA");
  p.besoins.contraintes.remarques = "Doit résister aux chocs";
  assert.equal(matiereConseillee(p).matiere, "PETG");
  p.boitier!.materiau = "PETG (ou PLA pour un premier essai)";
  p.besoins.contraintes.remarques = "";
  assert.equal(initialiserBoitier(p).materiau, "PLA", "l'ancien conseil par défaut est remplacé");
});

test("format modifiable : STEP à faces planes (arêtes partagées), STL binaire, archive de 5 fichiers", () => {
  const cube = pave("Cube", 0, 0, 0, 10, 10, 10);
  const step = fichierStep([cube], "Cube");
  assert.match(step, /^ISO-10303-21;/);
  assert.equal((step.match(/ADVANCED_FACE/g) ?? []).length, 6);
  assert.equal((step.match(/EDGE_CURVE/g) ?? []).length, 12, "chaque arête partagée par deux faces");
  assert.equal((step.match(/VERTEX_POINT/g) ?? []).length, 8);
  assert.match(step, /SI_UNIT\(\.MILLI\.,\.METRE\.\)/);
  const stl = fichierStl([cube], "Cube");
  assert.equal(new DataView(stl.buffer).getUint32(80, true), 12);
  assert.equal(stl.length, 84 + 12 * 50);
  const p = lire("exemple-3-reveil-lever-de-soleil.json");
  initialiserBoitier(p);
  const z = fichiersModifiables(p);
  const texte = new TextDecoder("latin1").decode(z);
  for (const f of ["-fond.step", "-couvercle.step", "-fond.stl", "-couvercle.stl", "LISEZMOI.txt"]) assert.ok(texte.includes(f), f);
  // un solide STEP par volume du fond
  const g = geometrie(p);
  assert.equal((fichierStep(g.fond, "fond").match(/MANIFOLD_SOLID_BREP/g) ?? []).length, g.fond.length);
});
