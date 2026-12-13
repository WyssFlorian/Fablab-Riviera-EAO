// Étape 6 « Montage et tests » (phase 3d, « go » de Florian le 11.12.2026).
import { empreintesAVerifier } from "../../src/lib/a-verifier.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lireProjet, creerProjet, validerProjet, reinitialiserDepuis, type Projet } from "../../src/lib/projet.ts";
import { placerEtRouter } from "../../src/lib/etape-carte.ts";
import { cocher } from "../../src/lib/schema.ts";
import { dessinerImplantation } from "../../src/lib/dessin-carte.ts";
import {
  cablageFils,
  complementsSortie,
  construireInviteDepannage,
  controlesAvantTension,
  enregistrerSortie,
  enregistrerValidation230,
  etapesMiseSousTension,
  mesuresAlimentation,
  ordreSoudure,
  piecesAEnficher,
  pretPourTension,
  sortieDeStock,
  numerosMontage,
  etiquettesMontage,
  tensionAttendue,
  validation230,
} from "../../src/lib/assemblage.ts";

const inv = JSON.parse(readFileSync("inventaire/inventaire-fablab.json", "utf8")).composants;
const exemple = (n: string): Projet => avantMontage(lireProjet(readFileSync(`exemples/${n}`, "utf8")).projet!);
/** Les exemples sont remplis jusqu'à l'étape 8 : on repart d'avant le montage pour ces tests. */
function avantMontage(p: Projet): Projet {
  p.verifications = p.verifications.filter((v) => !["montage", "programmation", "boitier"].includes(v.etape));
  delete p.retraits_stock;
  delete p.programme;
  delete p.boitier;
  return p;
}


test("ordre de soudure : des plus basses aux plus hautes, support soudé et circuit enfiché à la fin", () => {
  const p = exemple("exemple-2-thermostat-ventilateur.json");
  const ordre = ordreSoudure(p);
  const ou = (ref: string) => ordre.findIndex((e) => e.pieces.some((x) => x.ref === ref));
  assert.ok(ou("R1") < ou("XS1"), "résistances avant les supports");
  assert.ok(ou("XS1") < ou("Q1"), "supports avant les transistors");
  assert.ok(ou("Q1") < ou("C1"), "transistor avant le chimique");
  assert.ok(ou("C1") <= ou("J1"), "connecteurs en dernier");
  assert.equal(ou("U1"), -1, "U1 est sur son support : pas soudé");
  assert.ok(ou("TH1") < ou("J1"), "thermistance avec les petites pièces");
  assert.deepEqual(piecesAEnficher(p).map((x) => x.ref).sort(), ["U1", "U2", "U3"]);
  const d1 = ordre.flatMap((e) => e.pieces).find((x) => x.ref === "D1")!;
  assert.match(d1.sens!, /cathode/);
  // toutes les pièces de la carte sont listées une fois
  const refs = ordre.flatMap((e) => e.pieces.map((x) => x.ref));
  assert.equal(new Set(refs).size, refs.length);
});

test("tensions attendues lues dans le nom des nets", () => {
  const p = creerProjet("t");
  assert.equal(tensionAttendue(p, "+5V"), 5);
  assert.equal(tensionAttendue(p, "3V3"), 3.3);
  assert.equal(tensionAttendue(p, "+12V"), 12);
  assert.equal(tensionAttendue(p, "VBAT"), undefined);
  p.besoins.contraintes.tension_v = 9;
  assert.equal(tensionAttendue(p, "VBAT"), 9);
});

test("contrôles avant tension, puis mise sous tension seulement quand tout est coché", () => {
  const p = exemple("exemple-2-thermostat-ventilateur.json");
  const ms = mesuresAlimentation(p).map((m) => m.net);
  assert.ok(ms.includes("+5V") && !ms.includes("GND"));
  const ctl = controlesAvantTension(p);
  assert.ok(ctl.some((c) => c.libelle === "Pas de court-circuit entre +5V et GND"));
  assert.equal(pretPourTension(p).pret, false);
  for (const c of ctl) cocher(p, c.libelle, true, "montage");
  assert.deepEqual(pretPourTension(p), { pret: true, manque: [] });
  const etapes = etapesMiseSousTension(p).map((c) => c.libelle);
  assert.match(etapes[0]!, /SANS les circuits sur support/);
  assert.ok(etapes.includes("Tension entre +5V et GND mesurée : environ 5 V"));
  assert.ok(etapes.some((e) => /^Fonction testée/.test(e)));
});

test("230 V : contrôles en plus et validation obligatoire d'un·e membre expérimenté·e", () => {
  const p = exemple("exemple-1-temoin-led.json");
  p.besoins.contraintes.tension_v = 230;
  const ctl = controlesAvantTension(p);
  assert.ok(ctl.some((c) => /230 V : fusible/.test(c.libelle)));
  for (const c of ctl) cocher(p, c.libelle, true, "montage");
  assert.deepEqual(pretPourTension(p).manque, ["Contrôle du 230 V par un·e membre expérimenté·e"]);
  enregistrerValidation230(p, "  Florian ", new Date("2026-12-11T18:00:00Z"));
  assert.match(validation230(p)!, /^Florian, le 11/);
  assert.equal(pretPourTension(p).pret, true);
  assert.equal(validerProjet(p).valide, true);
  enregistrerValidation230(p, "");
  assert.equal(validation230(p), undefined);
});

test("pièces par fils : fils entre le bornier de la carte et la pièce", () => {
  const p = exemple("exemple-1-temoin-led.json");
  const d = p.composants.find((c) => c.ref === "D1")!;
  d.pose = "fils";
  placerEtRouter(p, undefined, new Date("2026-12-11T12:00:00Z"));
  const fils = cablageFils(p);
  assert.ok(fils.length >= 2);
  // la cathode rejoint la masse sur le connecteur J1 déjà au schéma, l'anode arrive sur le bornier X1
  assert.deepEqual(fils.map((f) => [f.de, f.a]), [["X1 borne 1", "D1 broche A (Anode)"], ["J1 borne 2 (GND)", "D1 broche K (Cathode)"]]);
  assert.ok(ordreSoudure(p).flatMap((e) => e.pieces).some((x) => x.ref === "X1"));
  assert.ok(controlesAvantTension(p).some((c) => /pièces déportées/.test(c.libelle)));
});

test("sortie de stock : regroupée par fiche, jamais de tiroir privé ni de lien, envoyée en compléments", () => {
  const p = exemple("exemple-2-thermostat-ventilateur.json");
  const lignes = sortieDeStock(p, inv);
  assert.ok(lignes.length > 0);
  assert.ok(lignes.every((l) => l.quantite >= 1 && l.refs.length >= 1));
  const ids = lignes.map((l) => l.inventaire_id);
  assert.equal(new Set(ids).size, ids.length);
  const c = complementsSortie(p, lignes, new Date("2026-12-11T12:00:00Z"));
  assert.ok(c.every((x) => x.inventaire_id && Number.isInteger(x.sortie) && x.sortie! >= 1 && !x.lien_commande));
  assert.equal(c[0]!.saisi_le, "2026-12-11");
  enregistrerSortie(p, lignes);
  assert.ok(p.verifications.some((v) => v.etape === "montage" && v.message === "Retrait des pièces du stock confirmé"));
  assert.equal(validerProjet(p).valide, true);
});

test("retrait du stock confirmé à l'étape 2 puis 6 : rien n'est compté deux fois", () => {
  const p = exemple("exemple-2-thermostat-ventilateur.json");
  const avant = sortieDeStock(p, inv);
  // étape 2 : on confirme tout sauf une pièce de la première fiche
  const premiere = avant[0]!;
  enregistrerSortie(p, avant.map((l, i) => (i === 0 ? { ...l, quantite: l.quantite - 1 } : l)), "pieces", new Date("2026-12-12T10:00:00Z"));
  assert.ok(p.verifications.some((v) => v.etape === "pieces" && v.message === "Retrait des pièces du stock confirmé"));
  assert.equal(p.retraits_stock?.length, 1);
  assert.equal(validerProjet(p).valide, true);
  // étape 6 : il ne reste que la pièce oubliée
  const apres = sortieDeStock(p, inv);
  assert.deepEqual(apres.filter((l) => l.quantite > 0).map((l) => [l.inventaire_id, l.quantite]), [[premiere.inventaire_id, 1]]);
  assert.equal(apres[0]!.deja, premiere.quantite - 1);
  assert.equal(complementsSortie(p, apres).length, 1);
  enregistrerSortie(p, apres, "montage");
  assert.ok(sortieDeStock(p, inv).every((l) => l.quantite === 0 && l.deja === l.besoin));
  // une réinitialisation d'étape ne fait pas oublier ce qui est sorti des tiroirs
  reinitialiserDepuis(p, "carte");
  assert.equal(p.retraits_stock?.length, 2);
  assert.equal(validerProjet(p).valide, true);
});

test("dépannage : l'invite contient le symptôme, les contrôles et la règle du 230 V", () => {
  const p = exemple("exemple-2-thermostat-ventilateur.json");
  const t = construireInviteDepannage(p, "Le ventilateur ne tourne jamais, +5V mesuré à 4,9 V");
  assert.match(t, /Le ventilateur ne tourne jamais/);
  assert.match(t, /\[ \] Pas de court-circuit entre \+5V et GND/);
  assert.match(t, /230 V/);
  assert.match(t, /Q1 : Transistor BC337/);
});

test("schéma d'implantation : chaque pièce de la carte numérotée une fois dans l'ordre de montage", () => {
  const p = exemple("exemple-2-thermostat-ventilateur.json");
  const nums = numerosMontage(p);
  assert.deepEqual(nums.map((x) => x.n), nums.map((_, i) => i + 1));
  // les ponts d'abord, puis les pièces ; les circuits tenus par un support à la fin
  const premierePiece = nums.findIndex((x) => x.pont === undefined);
  assert.ok(nums.slice(0, premierePiece).every((x) => x.pont !== undefined));
  assert.equal(premierePiece, (p.carte.ponts ?? []).length);
  const { numeros, numerosPonts } = etiquettesMontage(p);
  assert.equal(numerosPonts.length, (p.carte.ponts ?? []).length);
  for (const pl of p.carte.placements) assert.ok(numeros.has(pl.ref), `${pl.ref} sans numéro`);
  const svg = dessinerImplantation(p, { numeros, numerosPonts });
  assert.match(svg, /^<svg[^>]*aria-label="Schéma d'implantation/);
  assert.equal((svg.match(/class="piece-impl[ "]/g) ?? []).length, p.carte.placements.length);
  const approx = empreintesAVerifier(p);
  assert.equal((svg.match(/href="#completer-/g) ?? []).length, approx.length, "chaque empreinte supposée en orange avec son lien");
  assert.match(svg, /numéros = ordre de montage/);
  // sans numéros (étape 5) : mêmes pièces, aucune pastille numérotée
  const brut = dessinerImplantation(p);
  assert.equal((brut.match(/class="piece-impl[ "]/g) ?? []).length, p.carte.placements.length);
  assert.doesNotMatch(brut, /fill="#1f4e8c"/);
});

test("ponts : chaque bout décrit par le composant et sa broche, jamais par des coordonnées", () => {
  const p = exemple("exemple-2-thermostat-ventilateur.json");
  const ponts = ordreSoudure(p)[0]!;
  assert.match(ponts.titre, /Ponts/);
  for (const x of ponts.pieces) {
    assert.match(x.designation, /^liaison \S+ : (de|du trou à côté de) [A-Z]+\d+ broche \S+.* (à|au trou à côté de) [A-Z]+\d+ broche /, x.designation);
    assert.doesNotMatch(x.designation, /\(\d+(\.\d+)? ; \d/);
  }
});
