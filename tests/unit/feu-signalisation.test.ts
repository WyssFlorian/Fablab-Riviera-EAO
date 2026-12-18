// Projet « feu de signalisation » (17.12.2026) : convertisseur en DIP-4, second accu du boîtier avec son bornier,
// LED 10 mm remplacées par des 5 mm gardées dans la liste à côté des nouvelles.
import { test } from "node:test";
import assert from "node:assert/strict";
import { creerProjet, type Composant, type Projet } from "../../src/lib/projet.ts";
import { estDeporte, raccordsFils } from "../../src/lib/carte.ts";
import { choisirEmpreinte } from "../../src/lib/empreintes.ts";
import { integrerPieces } from "../../src/lib/pieces.ts";

const comp = (ref: string, designation: string, n: number, extra: Partial<Composant> = {}): Composant => ({
  ref, designation, quantite: 1, source: "inventaire", ...extra, broches: Array.from({ length: n }, (_, i) => ({ numero: String(i + 1), nom: String(i + 1), type: "passive" as const })),
});
const net = (nom: string, ...c: string[]) => ({ nom, classe: "signal" as const, connexions: c.map((x) => ({ ref: x.split(".")[0]!, broche: x.split(".")[1]! })) });

test("mini convertisseur abaisseur : empreinte de module à 4 pastilles, pas un DIP-4", () => {
  const e = choisirEmpreinte(comp("U3", "Mini convertisseur abaisseur → 5 V", 4, { valeur: "4,5-24 V → 5 V 3 A" }));
  assert.match(e.nom, /convertisseur/i);
  assert.ok(e.approx, "cotes supposées : à vérifier");
  assert.ok(e.corps.x1 - e.corps.x0 > 15 && e.corps.y1 - e.corps.y0 > 10);
  // un vrai circuit intégré à 4 broches paires reste un DIP
  assert.match(choisirEmpreinte(comp("U4", "Optocoupleur PC817", 4)).nom, /DIP-4/);
});

function feu(): Projet {
  const p = creerProjet("Feu");
  p.composants = [
    comp("U1", "Carte Wemos D1 mini (ESP8266)", 16),
    comp("BT1", "Accu Li-ion 18650", 2, { pose: "fils" }),
    comp("SW3", "Boîtier 2×18650 avec interrupteur", 2, { pose: "fils" }),
    comp("BT2", "Accu Li-ion 18650", 2),
    comp("U3", "Mini convertisseur abaisseur → 5 V", 4),
    comp("F1", "Fusible réarmable PTC", 2),
  ];
  p.netlist = {
    nets: [
      net("GND", "BT2.2", "U3.2", "U3.4", "U1.15"),
      net("VBAT_MID", "BT1.2", "BT2.1"),
      net("VBAT", "BT1.1", "SW3.1"),
      net("VBAT_SW", "SW3.2", "F1.1"),
      net("VIN", "F1.2", "U3.1"),
      net("+5V", "U3.3", "U1.16"),
    ],
  };
  return p;
}

test("le second accu d'un boîtier de piles relié par fils suit le boîtier : un seul bornier, pas de bornier pour BT2", () => {
  const p = feu();
  assert.ok(estDeporte(p.composants.find((c) => c.ref === "BT2")!, p.composants));
  const r = raccordsFils(p);
  assert.ok(r.deportes.has("BT2"));
  assert.equal(r.borniers.length, 1);
  assert.deepEqual(r.borniers[0]!.broches!.map((b) => b.nom).sort(), ["GND", "VBAT_SW"]);
  // choix explicite de la personne : respecté
  p.composants.find((c) => c.ref === "BT2")!.pose = "carte";
  assert.ok(!raccordsFils(p).deportes.has("BT2"));
  // piles seules, sans rien de relié par fils : toujours sur la carte (support de pile soudé possible)
  const q = feu();
  for (const c of q.composants) delete c.pose;
  assert.ok(!raccordsFils(q).deportes.has("BT2"));
});

test("nouvelle liste de pièces : les pièces de l'ancien schéma qu'elle ne reprend pas sortent de la liste et du schéma", () => {
  const p = creerProjet("Feu");
  p.composants = [
    comp("U1", "Carte Wemos D1 mini (ESP8266)", 16, { valeur: "D1 mini" }),
    comp("D1", "LED verte 10 mm haute luminosité, diffusante", 2, { valeur: "10 mm, vert" }),
    comp("SW2", "Mini interrupteur à levier", 2, { valeur: "1 circuit" }),
    comp("R1", "Résistance", 2, { valeur: "270 Ω" }),
  ];
  p.netlist = { nets: [net("VERT_CMD", "U1.4", "R1.1"), net("VERT_A", "R1.2", "D1.1"), net("GND", "D1.2", "U1.15", "SW2.2"), net("ON", "SW2.1")] };
  integrerPieces(p, {
    pieces: [
      { designation: "Carte Wemos D1 mini (ESP8266)", valeur: "D1 mini", quantite: 1, role: "cerveau" },
      { designation: "LED verte 5 mm", valeur: "vert", quantite: 1, role: "feu vert" },
      { designation: "Résistance", valeur: "270 Ω", quantite: 3, role: "LED" },
    ],
    points_a_verifier: [],
  }, []);
  const refs = p.composants.map((c) => c.ref).sort();
  assert.ok(!refs.includes("SW2"), "SW2 n'est plus dans la liste");
  assert.equal(p.composants.filter((c) => /^D\d/.test(c.ref)).length, 1, "une seule LED : la 5 mm");
  assert.match(p.composants.find((c) => /^D\d/.test(c.ref))!.designation, /5 mm/);
  assert.equal(p.composants.find((c) => c.ref === "R1")!.quantite, 3);
  const relies = new Set(p.netlist.nets.flatMap((n) => n.connexions.map((x) => x.ref)));
  assert.ok(!relies.has("SW2") && !relies.has("D1"));
  assert.ok(!p.netlist.nets.some((n) => n.nom === "ON"), "liaison vide retirée");
  assert.ok(p.verifications.some((v) => v.message.startsWith("SW2 (") && /Redemande le schéma/.test(v.message)));
});
