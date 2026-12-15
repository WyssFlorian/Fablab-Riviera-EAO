import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validerProjet, type Composant, type Projet } from "../../src/lib/projet.ts";
import { cotesFacade, dessinFacade, familleFacade, lireFacade, standardFacade } from "../../src/lib/facade.ts";
import { construireInviteLien, informationsManquantes, lireReponseLien, appliquerLecture, complementsStock, appliquerComplements } from "../../src/lib/complements.ts";
import { fuitesInventaire } from "../../src/lib/inventaire-public.ts";
import { initialiserBoitier, ouverturesAVerifier } from "../../src/lib/boitier.ts";
import type { FicheInventaire } from "../../src/lib/pieces.ts";

const piece = (designation: string, valeur?: string): Composant => ({ ref: "X1", designation, ...(valeur ? { valeur } : {}), quantite: 1, source: "web" });
const thermostat = (): Projet => {
  const p = JSON.parse(readFileSync(new URL("../../exemples/exemple-2-thermostat-ventilateur.json", import.meta.url), "utf8")) as Projet;
  delete p.boitier;
  p.verifications = p.verifications.filter((v) => v.etape !== "boitier");
  return p;
};

test("façade : familles reconnues, pièces qui restent dans le boîtier exclues", () => {
  assert.equal(familleFacade(piece("Potentiomètre rotatif à axe", "10 kΩ")), "potentiometre");
  assert.equal(familleFacade(piece("Potentiomètre ajustable", "10 kΩ")), undefined);
  assert.equal(familleFacade(piece("Écran LCD 2004 I2C")), "ecran");
  assert.equal(familleFacade(piece("Afficheur 4 chiffres TM1637")), "afficheur");
  assert.equal(familleFacade(piece("Interrupteur à bascule KCD1")), "bascule");
  assert.equal(familleFacade(piece("Interrupteur à levier MTS-102")), "interrupteur");
  assert.equal(familleFacade(piece("Embase jack DC 5,5 × 2,1")), "jack");
  assert.equal(familleFacade(piece("LED rouge 5 mm")), "led");
  assert.equal(familleFacade(piece("Ruban LED WS2812B")), undefined);
  assert.equal(familleFacade(piece("LM3914 pilote de barre de LED")), undefined);
  assert.equal(familleFacade(piece("Résistance", "1 kΩ")), undefined);
  // Un mot de façade qui qualifie une autre pièce ne doit pas décider (bug : « Boîtiers 2×18650 avec interrupteur » lu comme interrupteur à levier).
  assert.equal(familleFacade(piece("Boîtiers 2×18650 avec interrupteur")), undefined);
  assert.equal(familleFacade(piece("Boîtiers de piles AA avec câble et interrupteur", "2 à 4 × AA")), undefined);
  assert.equal(familleFacade(piece("Supports de pile bouton CR2032 avec interrupteur")), undefined);
  assert.equal(familleFacade(piece("Piles bouton lithium CR2032", "3 V")), undefined);
  assert.equal(familleFacade(piece("Chargeur USB-C pour piles bouton LIR2032")), undefined);
  assert.equal(familleFacade(piece("Mini interrupteurs PIR DPMF20s")), undefined);
  assert.equal(familleFacade(piece("Blocs secteur 5 V 1 A (jack 5,5×2,5 mm)")), undefined);
  assert.equal(familleFacade(piece("Fiches jack 6,35 mm / XLR")), undefined);
  assert.equal(familleFacade(piece("Mini voltmètres OLED 0,5\"")), undefined);
  assert.equal(familleFacade(piece("Potentiomètres RK097N avec interrupteur")), "potentiometre");
  assert.equal(familleFacade(piece("Mini inverseurs à levier MTS-103")), "interrupteur");
  assert.equal(standardFacade(piece("Écran LCD 2004"))!.cotes.fixation_entraxe_x_mm, 93);
  assert.equal(standardFacade(piece("Potentiomètre 9 mm RV09"))!.cotes.profondeur_mm, 12);
});

test("façade : lecture prudente des cotes (nombres en mm, filetage court)", () => {
  assert.deepEqual(lireFacade({ decoupe_diametre_mm: "7,25", filetage: "m7 x 0.75", profondeur_mm: -3, inconnu: 4, ecrou_mm: 900 }), { decoupe_diametre_mm: 7.25, filetage: "M7 x 0.75" });
  assert.equal(lireFacade({ filetage: "<script>" }), undefined);
  assert.equal(lireFacade([1, 2]), undefined);
});

test("façade : priorité saisie > fiche > valeur courante, cotes essentielles à vérifier", () => {
  const c = piece("Potentiomètre rotatif à axe", "10 kΩ");
  let r = cotesFacade(c)!;
  assert.equal(r.source.decoupe_diametre_mm, "standard");
  assert.deepEqual(r.aVerifier, ["decoupe_diametre_mm", "profondeur_mm"]);
  r = cotesFacade(c, { facade: { decoupe_diametre_mm: 7.5 } })!;
  assert.equal(r.valeurs.decoupe_diametre_mm, 7.5);
  assert.equal(r.source.decoupe_diametre_mm, "fiche");
  r = cotesFacade({ ...c, facade: { decoupe_diametre_mm: 7, profondeur_mm: 20 } }, { facade: { decoupe_diametre_mm: 7.5 } })!;
  assert.equal(r.valeurs.decoupe_diametre_mm, 7);
  assert.deepEqual(r.aVerifier, []);
  // pièce inconnue : cotes manquantes
  const sans = cotesFacade(piece("Bouton-poussoir", "arcade 30 mm"))!;
  assert.ok(sans.valeurs.decoupe_diametre_mm !== undefined);
});

test("façade : dessin technique coté, « ≈ » à confirmer et « ? » à compléter", () => {
  const c = piece("Écran LCD 1602 I2C");
  const svg = dessinFacade(cotesFacade({ ...c, facade: { decoupe_largeur_mm: 71 } })!, "U9");
  assert.match(svg, /^<svg class="dessin-facade"/);
  assert.match(svg, /Vue de face/);
  assert.match(svg, /Vue de côté/);
  assert.match(svg, /class="cote connue"[^>]*data-cote="decoupe_largeur_mm"/);
  assert.match(svg, />71</);
  assert.match(svg, /a-confirmer[^>]*data-cote="profondeur_mm"/);
  assert.match(svg, /≈ 14/);
  const pot = dessinFacade({ ...cotesFacade(piece("Potentiomètre", "10 kΩ"))!, valeurs: {}, source: {} });
  assert.match(pot, /a-completer/);
  assert.match(pot, /Ø \?/);
  assert.doesNotMatch(pot, /undefined|NaN/);
});

test("façade : Claude lit les cotes dans la fiche technique, la file privée les transmet à l'inventaire", () => {
  const p = thermostat();
  const rv = p.composants.find((c) => c.ref === "RV1")!;
  assert.ok(informationsManquantes(rv).includes("facade"));
  const invite = construireInviteLien(rv, "https://exemple.ch/pot");
  assert.match(invite, /"facade"/);
  assert.match(invite, /decoupe_diametre_mm/);
  const rep = lireReponseLien('```json\n{"facade": {"decoupe_diametre_mm": 7.4, "profondeur_mm": 19.5, "filetage": "M7 × 0,75"}}\n```');
  assert.equal(rep.ok, true);
  assert.deepEqual(rep.lecture!.facade, { decoupe_diametre_mm: 7.4, profondeur_mm: 19.5, filetage: "M7 × 0,75" });
  const x = appliquerLecture(p, "RV1", "https://exemple.ch/pot", rep.lecture!, false)!;
  assert.equal(x.facade!.decoupe_diametre_mm, 7.4);
  assert.ok(!informationsManquantes(x).includes("facade"));
  assert.equal(validerProjet(p).valide, true, JSON.stringify(validerProjet(p).erreurs));
  // la cote mesurée sert à la découpe du couvercle et n'est plus « à vérifier »
  const b = initialiserBoitier(p);
  const o = b.ouvertures!.find((o) => o.ref === "RV1")!;
  assert.equal(o.largeur_mm, 7.4);
  assert.ok(!ouverturesAVerifier(p).some((v) => v.ref === "RV1"));
  // vers l'inventaire : seulement par la file privée
  const inv: FicheInventaire[] = [{ id: "rv1", nom: rv.designation, valeur: rv.valeur, famille: "potentiomètre", tiroir: "T3", quantite: "3" }];
  const cs = complementsStock(p, inv).filter((k) => k.facade);
  for (const k of cs) assert.deepEqual(k.facade, x.facade);
});

test("façade : sans cotes mesurées, le potentiomètre du thermostat est marqué à vérifier ; inventaire public accepte les cotes", () => {
  const p = thermostat();
  p.boitier = initialiserBoitier(p);
  assert.ok(ouverturesAVerifier(p).some((v) => v.ref === "RV1" && /cotes de façade à compléter/.test(v.quoi)));
  assert.deepEqual(fuitesInventaire({ composants: [{ id: "a", nom: "Potentiomètre", famille: "potentiomètre", tiroir: "T3", quantite: 2, facade: { decoupe_diametre_mm: 7.2, filetage: "M7 × 0,75" } }] } as never), []);
  assert.ok(fuitesInventaire({ composants: [{ id: "a", nom: "Potentiomètre", tiroir: "T3", quantite: 2, facade: { vendeur: "x" } }] } as never).length > 0);
  const inv: FicheInventaire[] = [{ id: "a", nom: "Potentiomètre", famille: "potentiomètre", tiroir: "T3", quantite: "2" }];
  appliquerComplements(inv, [{ inventaire_id: "a", projet: "t", date: "2026-12-13", facade: { profondeur_mm: 18 } } as never]);
  assert.equal(inv[0]!.facade?.profondeur_mm, 18);
});
