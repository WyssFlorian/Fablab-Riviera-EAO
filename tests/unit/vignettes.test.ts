import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bagues, codeCondensateur, marquage, vignette, vignetteFiche } from "../../src/lib/vignettes.ts";
import type { Composant } from "../../src/lib/projet.ts";

const piece = (ref: string, designation: string, valeur?: string, broches = 0): Composant => ({
  ref, designation, valeur, quantite: 1, source: "inventaire",
  broches: Array.from({ length: broches }, (_, i) => ({ numero: String(i + 1), nom: `P${i + 1}` })),
});

test("bagues de couleur des résistances (4 et 5 bagues)", () => {
  assert.deepEqual(bagues(2200, "or"), ["rouge", "rouge", "rouge", "or"]);
  assert.deepEqual(bagues(10, "or"), ["marron", "noir", "noir", "or"]);
  assert.deepEqual(bagues(4.7, "or"), ["jaune", "violet", "or", "or"]);
  assert.deepEqual(bagues(1e6, "or"), ["marron", "noir", "vert", "or"]);
  assert.deepEqual(bagues(10000, "marron", true), ["marron", "noir", "noir", "rouge", "marron"]);
  assert.deepEqual(bagues(2490, "marron"), ["rouge", "jaune", "blanc", "marron", "marron"]);
});

test("code à trois chiffres des condensateurs céramiques", () => {
  assert.equal(codeCondensateur(100e-9), "104");
  assert.equal(codeCondensateur(4.7e-9), "472");
  assert.equal(codeCondensateur(330e-12), "331");
  assert.equal(codeCondensateur(22e-12), "22");
});

test("vignettes des pièces de l'exemple thermostat", () => {
  const p = JSON.parse(readFileSync("exemples/exemple-2-thermostat-ventilateur.json", "utf8"));
  const par = (ref: string) => vignette(p.composants.find((c: Composant) => c.ref === ref));
  assert.match(par("R1")!.texte, /rouge, rouge, rouge, or/);
  assert.equal(par("C2")!.code, "104");
  assert.match(par("C1")!.texte, /470 µF/);
  assert.match(par("U1")!.texte, /DIP-18, marquage LM3914N/);
  assert.match(par("U3")!.texte, /DIP-8, marquage LM358N/);
  assert.match(par("Q1")!.texte, /TO-92, marquage BC337/);
  assert.match(par("D1")!.texte, /DO-41, marquage 1N4007/);
  assert.equal(par("XS1"), undefined, "pas de dessin pour un support");
  assert.equal(par("D2"), undefined, "pas de LED 5 mm pour une barre de LED");
  assert.equal(par("RV1"), undefined);
  for (const c of p.composants) {
    const v = vignette(c);
    if (v) assert.match(v.svg, /^<svg viewBox="0 0 72 32"[^>]*>.*<\/svg>$/s);
  }
});

test("boîtiers devinés et marquages", () => {
  assert.match(vignette(piece("U1", "Régulateur 5 V", "LM7805"))!.texte, /TO-220/);
  assert.match(vignette(piece("U2", "Minuterie NE555", "NE555P"))!.texte, /DIP-8/);
  assert.match(vignette(piece("D5", "LED rouge 5 mm"))!.texte, /LED 5 mm/);
  assert.equal(vignette(piece("R9", "Résistance CMS 0805", "1 kΩ")), undefined);
  assert.equal(marquage(piece("U1", "Double ampli-op LM358 (DIP-8)", "LM358N")), "LM358N");
  assert.equal(marquage(piece("U1", "Régulateur", "78L05")), "78L05");
  // texte malveillant : échappé dans le SVG
  assert.doesNotMatch(vignette(piece("U1", "Circuit <script>", "LM358N<b>", 8))!.svg, /<script>|<b>/);
});

test("vignettes des fiches d'inventaire (base partagée)", () => {
  const inv = JSON.parse(readFileSync("inventaire/inventaire-fablab.json", "utf8")).composants;
  const r = inv.find((f: { nom: string }) => f.nom === "Résistance 2,2 kΩ");
  if (r) assert.match(vignetteFiche(r)!.texte, /rouge, rouge, rouge/);
  const bandes = inv.filter((f: { nom: string }) => /bande|ruban|filament/i.test(f.nom));
  for (const f of bandes) assert.equal(vignetteFiche(f), undefined, f.nom);
});

test("stock : quantité non garantie et pièce pas encore rangée", async () => {
  const { noteStock, quantiteAffichee } = await import("../../src/lib/pieces.ts");
  const f = { id: "x", nom: "Diode 1N4007", famille: "Semi-conducteurs", tiroir: "T2", emplacement: "à ranger", quantite: "inconnue" };
  assert.equal(quantiteAffichee(f), "présente, quantité non garantie");
  assert.match(noteStock(f)!, /quantité non garantie.*pas encore de case dans le tiroir T2/);
  assert.equal(noteStock({ ...f, emplacement: "R2-C4", quantite: "~20" }), undefined);
  assert.equal(quantiteAffichee({ ...f, quantite: "~20" }), "~20");
});
