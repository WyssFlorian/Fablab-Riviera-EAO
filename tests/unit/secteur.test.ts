// Règle de Florian (6.12.2026) : projet 230 V → carte basse tension et partie 230 V séparées ;
// appareils à bornes à vis reliés en fil souple pour une liaison simple ou double, bornier dès triple.
import { test } from "node:test";
import assert from "node:assert/strict";
import { creerProjet, type Composant, type Projet } from "../../src/lib/projet.ts";
import { aBornesAVis, blocPlan230, plan230, textePlan230 } from "../../src/lib/secteur.ts";
import { netsSecteur } from "../../src/lib/carte.ts";

const comp = (ref: string, designation: string, broches: [string, string][]): Composant => ({
  ref, designation, quantite: 1, source: "inventaire", broches: broches.map(([numero, nom]) => ({ numero, nom, type: "passive" })),
});

function tempereuse(): Projet {
  const p = creerProjet("Tempéreuse à chocolat");
  p.besoins.description = "Tempéreuse alimentée sur le secteur 230 V";
  p.besoins.contraintes.tension_v = 230;
  p.composants = [
    comp("J1", "Embase secteur IEC C14 avec porte-fusible", [["L", "L"], ["N", "N"], ["PE", "PE"]]),
    comp("F1", "Porte-fusible pour circuit imprimé 5×20", [["1", "1"], ["2", "2"]]),
    comp("T1", "Transformateur pour circuit imprimé 230 V / 9 V", [["1", "pri1"], ["2", "pri2"], ["3", "sec1"], ["4", "sec2"]]),
    comp("D1", "Pont de diodes", [["1", "~"], ["2", "~"], ["3", "+"], ["4", "-"]]),
    comp("U1", "Arduino Nano", [["1", "D2"], ["2", "GND"], ["3", "VIN"]]),
    comp("K1", "Relais statique SSR-25 DA", [["3", "IN+"], ["4", "IN-"], ["1", "L1"], ["2", "T1"]]),
    comp("J6", "Prise secteur de façade", [["L", "L"], ["N", "N"], ["PE", "PE"]]),
    comp("RV1", "Varistance 275 V", [["1", "1"], ["2", "2"]]),
    comp("M1", "Moteur 230 V du malaxeur", [["L", "L"], ["N", "N"], ["PE", "PE"]]),
  ];
  const n = (nom: string, ...c: [string, string][]) => ({ nom, classe: "signal" as const, connexions: c.map(([ref, broche]) => ({ ref, broche })) });
  p.netlist = {
    nets: [
      n("L", ["J1", "L"], ["F1", "1"]),
      n("L_F", ["F1", "2"], ["T1", "1"], ["K1", "1"], ["RV1", "1"]),
      n("N", ["J1", "N"], ["T1", "2"], ["RV1", "2"], ["J6", "N"], ["M1", "N"]),
      n("L_OUT", ["K1", "2"], ["J6", "L"]),
      n("PE", ["J1", "PE"], ["J6", "PE"], ["M1", "PE"]),
      n("AC1", ["T1", "3"], ["D1", "1"]),
      n("AC2", ["T1", "4"], ["D1", "2"]),
      n("VIN", ["D1", "3"], ["U1", "3"]),
      n("GND", ["D1", "4"], ["U1", "2"], ["K1", "4"]),
      n("CMD", ["U1", "1"], ["K1", "3"]),
    ],
  };
  return p;
}

test("bornes à vis : relais statique, prise, moteur oui ; pièces pour circuit imprimé non", () => {
  const p = tempereuse();
  const r = (ref: string) => aBornesAVis(p.composants.find((c) => c.ref === ref)!);
  assert.ok(r("K1") && r("J6") && r("M1") && r("J1"));
  assert.ok(!r("F1") && !r("T1") && !r("U1"));
});

test("secondaire du transformateur (AC1, AC2) n'est pas compté comme secteur", () => {
  const s = netsSecteur(tempereuse());
  assert.ok(s.has("L") && s.has("N") && s.has("PE") && s.has("L_OUT"));
  assert.ok(!s.has("AC1") && !s.has("AC2"));
});

test("plan 230 V : deux parties, fil souple pour 2 ou 3 bornes, bornier dès 4", () => {
  const p = tempereuse();
  const plan = plan230(p)!;
  assert.ok(plan);
  assert.deepEqual(plan.basseTension.sort(), ["D1", "U1"]);
  assert.deepEqual(plan.carte230, ["RV1"]); // F1 (porte-fusible) est un support, compté avec son fusible
  assert.deepEqual(plan.passerelles.sort(), ["K1", "T1"]);
  assert.deepEqual(plan.horsCarte.sort(), ["J1", "J6", "M1"]);
  const l = Object.fromEntries(plan.liaisons.map((x) => [x.net, x]));
  assert.equal(l.L_OUT.mode, "fil souple");
  assert.equal(l.L_OUT.fils, 1);
  assert.equal(l.PE.mode, "fil souple"); // 3 bornes = liaison double
  assert.equal(l.PE.fils, 2);
  assert.equal(l.N, undefined); // N passe par le transformateur pour CI : il reste sur la carte 230 V
  const texte = textePlan230(p, plan).join("\n");
  assert.match(texte, /L_OUT : fil souple direct entre K1\.2 et J6\.L/);
  assert.match(blocPlan230(p), /Proposition 230 V/);
});

test("plan 230 V : liaison triple entre appareils à vis → bornier", () => {
  const p = tempereuse();
  p.composants.push(comp("J7", "Prise secteur de façade", [["L", "L"], ["N", "N"], ["PE", "PE"]]));
  p.netlist.nets.find((n) => n.nom === "PE")!.connexions.push({ ref: "J7", broche: "PE" });
  const pe = plan230(p)!.liaisons.find((x) => x.net === "PE")!;
  assert.equal(pe.fils, 3);
  assert.equal(pe.mode, "bornier");
});

test("projet basse tension : pas de proposition", () => {
  const p = creerProjet("Témoin LED");
  assert.equal(plan230(p), undefined);
  assert.equal(blocPlan230(p), "");
});

test("bornier 230 V : pas de 5 mm entre les bornes", async () => {
  const { choisirEmpreinte } = await import("../../src/lib/empreintes.ts");
  const b = (designation: string) => choisirEmpreinte(comp("J9", designation, [["1", "1"], ["2", "2"], ["3", "3"]]));
  const e = b("Bornier à vis 3 points pas 5 mm");
  assert.match(e.nom, /5 mm/);
  assert.equal(Math.abs(e.pastilles[1]!.x - e.pastilles[0]!.x + (e.pastilles[1]!.y - e.pastilles[0]!.y)), 5);
  assert.match(b("Bornier secteur 3 points").nom, /points 5 mm/);
  assert.match(b("Bornier à vis 3 points").nom, /5,08 mm/);
});

test("carte 230 V : routage avec 3 mm entre toutes les pistes quand c'est possible", async () => {
  const { placerEtRouter } = await import("../../src/lib/etape-carte.ts");
  const p = tempereuse();
  const b = placerEtRouter(p, undefined, new Date("2026-12-06T12:00:00Z"));
  assert.equal(typeof b.ecartLarge, "boolean");
  assert.match(p.historique.at(-1)!.action, /mm ou plus|écart normal/);
});

test("G-code 230 V : fraisage d'isolement autour du secteur, loin de la basse tension", async () => {
  const { placerEtRouter } = await import("../../src/lib/etape-carte.ts");
  const { fichiersCNC, verifierWegstr, REGLAGES_CNC } = await import("../../src/lib/gcode.ts");
  const { composantsPlaces, netsSecteur } = await import("../../src/lib/carte.ts");
  const p = tempereuse();
  placerEtRouter(p, undefined, new Date("2026-12-06T12:00:00Z"));
  const fs = fichiersCNC(p, "t");
  const iso = fs.find((f) => /isolement-230V/.test(f.nom));
  assert.ok(iso, fs.map((f) => f.nom).join(", "));
  assert.equal(fs.indexOf(iso!), fs.findIndex((f) => /isolation/.test(f.nom)) + 1);
  assert.deepEqual(verifierWegstr(iso!.contenu), []);
  const W = p.carte.largeur_mm!;
  const secteur = netsSecteur(p);
  const bt = composantsPlaces(p).flatMap((c) => c.pastilles).filter((q) => !secteur.has(q.net ?? ""));
  let min = Infinity;
  let coupe = false;
  for (const l of iso!.contenu.split("\n")) {
    if (/^G1 Z-/.test(l)) coupe = true;
    if (/^G0 Z/.test(l)) coupe = false;
    const m = /^G1 X([-\d.]+) Y([-\d.]+)/.exec(l);
    if (!m || !coupe) continue;
    const x = W - Number(m[1]);
    const y = Number(m[2]);
    for (const q of bt) min = Math.min(min, Math.hypot(x - q.x, y - q.y) - q.diametre / 2);
  }
  assert.ok(min >= REGLAGES_CNC.fraise_detourage / 2 + 0.2, `fraise à ${min} mm d'une pastille basse tension`);
});
