import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { correspondanceKicad, empreinteBrute, lireKicad, montageDepuisKicad, texteFiche } from "../../src/lib/kicad.ts";
import { GABARITS_N, REGLES_KICAD, nomPourN } from "../../src/lib/kicad-regles.ts";
import { choisirEmpreinte, empreinteKicadComposant } from "../../src/lib/empreintes.ts";
import { ajoutManuel, complementsStock } from "../../src/lib/complements.ts";
import { reduireInventaire, type FicheInventaire } from "../../src/lib/pieces.ts";
import { fuitesInventaire } from "../../src/lib/inventaire-public.ts";
import { creerProjet, validerProjet, type Composant } from "../../src/lib/projet.ts";

const broches = (n: number) => Array.from({ length: n }, (_, i) => ({ numero: String(i + 1), nom: String(i + 1) }));
const comp = (ref: string, designation: string, n: number, extra: Partial<Composant> = {}): Composant => ({ ref, designation, quantite: 1, source: "web", broches: broches(n), ...extra });

test("chaque empreinte nommée par une règle a été extraite de la bibliothèque KiCad", () => {
  for (const r of REGLES_KICAD) {
    if (!r.empreinte) continue;
    if (r.empreinte.includes("$1")) continue;
    if (r.empreinte.includes("{n")) {
      for (const n of GABARITS_N[r.empreinte] ?? []) assert.ok(empreinteBrute(nomPourN(r.empreinte, n)!), `${r.empreinte} (${n})`);
    } else assert.ok(empreinteBrute(r.empreinte), r.empreinte);
  }
  for (const n of [4, 6, 8, 14, 16, 18, 20, 24, 28]) assert.ok(empreinteBrute(`Package_DIP:DIP-${n}_W7.62mm`));
});

test("référence connue = empreinte sûre avec ses cotes ; supposition = à vérifier ; pile = hors carte ; inconnu = à vérifier sans nom", () => {
  const bc = correspondanceKicad("Transistor BC547");
  assert.equal(bc.empreinte, "Package_TO_SOT_THT:TO-92_Inline_Wide");
  assert.equal(bc.confiance, "sure");
  assert.equal(bc.bibliotheque, "KiCad 10.0.8");
  assert.equal(bc.cotes?.pas_mm, 2.54);
  assert.equal(bc.cotes?.pastilles, 3);
  assert.equal(correspondanceKicad("Diode 1N4007").empreinte, "Diode_THT:D_DO-41_SOD81_P10.16mm_Horizontal");
  const dip = correspondanceKicad("Double ampli-op LM358 (DIP-8) LM358N");
  assert.equal(dip.empreinte, "Package_DIP:DIP-8_W7.62mm");
  assert.equal(dip.cotes?.entraxe_rangees_mm, 7.62);
  const r = correspondanceKicad("Résistance 10 kΩ");
  assert.equal(r.confiance, "a_verifier");
  assert.match(r.empreinte ?? "", /R_Axial_DIN0207/);
  assert.equal(correspondanceKicad("Piles bouton lithium CR2032").confiance, "sans_objet");
  assert.equal(correspondanceKicad("Pince coupante", "Outils").confiance, "sans_objet");
  const inconnu = correspondanceKicad("Truc mystérieux XZ-99");
  assert.equal(inconnu.confiance, "a_verifier");
  assert.equal(inconnu.empreinte, undefined);
  // un module qui cite un moteur n'est pas « hors carte »
  assert.equal(correspondanceKicad("Shield moteur L293D pour Arduino").confiance, "a_verifier");
  // un lot de transistors différents n'a pas une seule empreinte
  assert.equal(correspondanceKicad("Transistors TO-3 divers (MJ2955, 2N3771…)").empreinte, undefined);
});

test("Wemos D1 mini : empreinte de KiCad 8 (retirée depuis), deux rangées à 22,86 mm, à vérifier", () => {
  const k = correspondanceKicad("Cartes Wemos D1 mini (ESP8266)");
  assert.equal(k.empreinte, "Module:WEMOS_D1_mini_light");
  assert.equal(k.bibliotheque, "KiCad 8.0.0");
  assert.equal(k.confiance, "a_verifier");
  assert.equal(k.cotes?.entraxe_rangees_mm, 22.86);
  const e = choisirEmpreinte(comp("U1", "Wemos D1 mini", 16));
  assert.match(e.nom, /KiCad WEMOS_D1_mini_light/);
  assert.ok(e.approx);
  assert.deepEqual([...new Set(e.pastilles.map((p) => p.x))].sort((a, b) => a - b), [0, 22.86]);
});

test("barrette sécable : nom à gabarit sur la fiche, concret dans le projet selon le nombre de broches", () => {
  const fiche = correspondanceKicad("Barrettes sécables 2,54 mm mâles");
  assert.equal(fiche.empreinte, "Connector_PinHeader_2.54mm:PinHeader_1x{n:02}_P2.54mm_Vertical");
  assert.equal(fiche.cotes?.pas_mm, 2.54);
  assert.equal(fiche.cotes?.pastilles, undefined);
  const c = comp("J2", "Barrette mâle 3 broches 2,54 mm", 3, { kicad: fiche });
  const k = empreinteKicadComposant(c);
  assert.equal(k.empreinte, "Connector_PinHeader_2.54mm:PinHeader_1x03_P2.54mm_Vertical");
  assert.match(choisirEmpreinte(c).nom, /PinHeader_1x03/);
});

test("points de montage tirés de KiCad : origine broche 1, première rangée sur x, seconde rangée en y négatif", () => {
  const m = montageDepuisKicad("Package_DIP:DIP-8_W7.62mm")!;
  assert.equal(m.broches.length, 8);
  assert.deepEqual(m.broches.find((b) => b.nom === "4"), { nom: "4", x: 7.62, y: 0, percage: 0.8 });
  assert.deepEqual(m.broches.find((b) => b.nom === "5"), { nom: "5", x: 7.62, y: -7.62, percage: 0.8 });
  assert.equal(m.pas_mm, 2.54);
  assert.equal(montageDepuisKicad("Package_TO_SOT_SMD:SOT-223-3_TabPin2"), undefined, "pas de montage pour un CMS");
});

test("champ kicad lu strictement (fiche, copie publique, projet)", () => {
  const k = correspondanceKicad("Transistor BC337");
  assert.deepEqual(lireKicad(JSON.parse(JSON.stringify(k))), k);
  assert.equal(lireKicad({ confiance: "peut-être" }), undefined);
  assert.equal(lireKicad({ confiance: "sure", empreinte: "https://x.ch" })?.empreinte, undefined);
  const source = { composants: [{ id: "cmd-bc337", nom: "Transistor BC337", famille: "Semi-conducteurs", tiroir: "T3", kicad: { ...k, lien: "https://x" } }] };
  const inv = reduireInventaire(source, "2026-12-18");
  assert.deepEqual(inv.composants[0]!.kicad, k);
  assert.deepEqual(fuitesInventaire(inv), []);
  const mauvais = JSON.parse(JSON.stringify(inv));
  mauvais.composants[0].kicad.note = "x";
  assert.equal(fuitesInventaire(mauvais).length, 1);
  const p = creerProjet("KiCad");
  p.composants.push(comp("Q1", "Transistor BC337", 3, { kicad: k }));
  assert.equal(validerProjet(p).valide, true);
});

test("ajout d'une pièce : l'empreinte KiCad part avec le complément (commande, ajout manuel)", () => {
  const p = creerProjet("Veilleuse");
  p.composants.push(comp("U1", "Double ampli-op LM358 (DIP-8)", 8, { valeur: "LM358N", commande: { quantite_commandee: 5, statut: "commande en cours, emplacement à confirmer" } }));
  const [x] = complementsStock(p, []);
  assert.equal(x!.kicad?.empreinte, "Package_DIP:DIP-8_W7.62mm");
  assert.equal(x!.kicad?.confiance, "sure");
  const m = ajoutManuel({ nom: "Transistor BC547", quantite: "10", emplacement: "T3 R1-C2" }, "Ajout manuel");
  assert.equal(m.complement?.kicad?.empreinte, "Package_TO_SOT_THT:TO-92_Inline_Wide");
  const inconnu = ajoutManuel({ nom: "Truc mystérieux", quantite: "1", emplacement: "A1" }, "Ajout manuel");
  assert.equal(inconnu.complement?.kicad?.confiance, "a_verifier");
});

test("pièce du stock : la fiche qui a déjà son empreinte KiCad ne la renvoie pas", () => {
  const f: FicheInventaire = { id: "cmd-bc337", nom: "Transistor BC337", famille: "Semi-conducteurs", tiroir: "T3", quantite: "?", kicad: correspondanceKicad("Transistor BC337") };
  const p = creerProjet("Veilleuse");
  p.composants.push(comp("Q1", "Transistor BC337", 3, { source: "inventaire", inventaire_id: f.id, stock: { quantite: "12" } }));
  assert.equal(complementsStock(p, [f])[0]!.kicad, undefined);
  delete f.kicad;
  assert.equal(complementsStock(p, [f])[0]!.kicad?.confiance, "sure");
});

test("inventaire publié : toutes les fiches reçoivent une empreinte ou un statut", () => {
  const inv = JSON.parse(readFileSync(new URL("../../inventaire/inventaire-fablab.json", import.meta.url), "utf8")) as { composants: FicheInventaire[] };
  for (const f of inv.composants) {
    const k = correspondanceKicad(texteFiche(f), f.famille);
    assert.ok(["sure", "a_verifier", "sans_objet"].includes(k.confiance), f.id);
    if (k.confiance === "sure") assert.ok(k.empreinte, `${f.id} : sûre sans nom`);
  }
});

test("PC de l'atelier : seules les empreintes sûres de la version installée partent avec le projet", async () => {
  const { avecEmpreintesKicad } = await import("../../src/lib/moteur.ts");
  const p = creerProjet("Atelier");
  p.composants.push(comp("Q1", "Transistor BC337", 3), comp("U1", "Wemos D1 mini", 16), comp("R1", "Résistance 10 kΩ", 2));
  const envoye = avecEmpreintesKicad(p).composants as (Composant & { empreinte_kicad?: string })[];
  assert.equal(envoye[0]!.empreinte_kicad, "Package_TO_SOT_THT:TO-92_Inline_Wide");
  assert.equal(envoye[1]!.empreinte_kicad, undefined, "Wemos : absente de KiCad 10");
  assert.equal(envoye[2]!.empreinte_kicad, undefined, "résistance : à vérifier");
  assert.equal((p.composants[0] as Composant & { empreinte_kicad?: string }).empreinte_kicad, undefined, "le projet n'est pas modifié");
});
