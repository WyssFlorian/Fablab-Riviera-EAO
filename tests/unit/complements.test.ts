import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validerProjet, type Composant, type Projet } from "../../src/lib/projet.ts";
import type { FicheInventaire } from "../../src/lib/pieces.ts";
import { reduireInventaire } from "../../src/lib/pieces.ts";
import { fuitesInventaire } from "../../src/lib/inventaire-public.ts";
import { choisirEmpreinte } from "../../src/lib/empreintes.ts";
import {
  STATUT_COMMANDE,
  appliquerComplements,
  appliquerLecture,
  complementsStock,
  STATUT_AJOUT_MANUEL,
  ajoutManuel,
  boitierStandard,
  dimensionsAuto,
  construireInviteLien,
  extraireLien,
  informationsManquantes,
  lireReponseLien,
} from "../../src/lib/complements.ts";

const exemple = (): Projet => JSON.parse(readFileSync(new URL("../../exemples/projet-exemple.json", import.meta.url), "utf8")) as Projet;
const broches = (n: number) => Array.from({ length: n }, (_, i) => ({ numero: String(i + 1), nom: `P${i + 1}` }));

function avecEcran(): Projet {
  const p = exemple();
  const ecran: Composant = { ref: "U9", designation: "Écran LCD 16×2 I2C", quantite: 1, source: "web", broches: broches(4) };
  p.composants.push(ecran);
  return p;
}

const REPONSE = `L'article est un lot de 2 écrans.
\`\`\`json
{"designation": "Écran LCD 1602 avec module I2C", "reference": "LCD1602-I2C", "quantite_lot": 2,
 "dimensions": {"longueur_mm": 80, "largeur_mm": 36, "hauteur_mm": 20, "pas_mm": 2.54, "diametre_percage_mm": 1},
 "points_a_verifier": ["adresse I2C 0x27 ou 0x3F"]}
\`\`\``;

test("lien de commande lu : dimensions, référence, statut « commande en cours », reste en stock", () => {
  const p = avecEcran();
  const r = lireReponseLien(REPONSE);
  assert.ok(r.ok, r.erreurs.join());
  appliquerLecture(p, "U9", "https://exemple.org/article/1", r.lecture!, true);
  const c = p.composants.find((x) => x.ref === "U9")!;
  assert.equal(c.reference, "LCD1602-I2C");
  assert.deepEqual(c.commande, { lien: "https://exemple.org/article/1", quantite_commandee: 2, statut: STATUT_COMMANDE });
  assert.equal(c.dimensions?.longueur_mm, 80);
  assert.deepEqual(validerProjet(p).erreurs, []);
  assert.ok(p.verifications.some((v) => /0x27/.test(v.message)));
  const cs = complementsStock(p, []);
  const x = cs.find((y) => y.nom === "Écran LCD 16×2 I2C")!;
  assert.equal(x.statut, STATUT_COMMANDE);
  assert.equal(x.reste_en_stock, 1, "lot de 2, une seule utilisée");
  assert.equal(x.lien_commande, "https://exemple.org/article/1");
});

test("les dimensions lues règlent l'empreinte (pas, perçage, corps)", () => {
  const p = avecEcran();
  appliquerLecture(p, "U9", "https://exemple.org/a", lireReponseLien(REPONSE).lecture!, true);
  const e = choisirEmpreinte(p.composants.find((x) => x.ref === "U9")!);
  assert.equal(e.approx, false);
  assert.equal(e.pastilles[1]!.x - e.pastilles[0]!.x, 2.54);
  assert.equal(e.pastilles[0]!.percage, 1);
  assert.equal(Math.round(e.corps.x1 - e.corps.x0), 80);
  assert.equal(Math.round(e.corps.y1 - e.corps.y0), 36);
});

test("pièce du stock : liste des informations à compléter, puis plus rien une fois saisies", () => {
  const f: FicheInventaire = { id: "t3-encodeur", nom: "Encodeur rotatif KY-040", famille: "Capteurs", tiroir: "NL", emplacement: "à localiser", quantite: "?", statut: "à vérifier" };
  const c: Composant = { ref: "SW1", designation: "Encodeur rotatif KY-040", quantite: 1, source: "inventaire", inventaire_id: f.id, broches: broches(5) };
  assert.deepEqual(informationsManquantes(c, f), ["fiche_technique", "dimensions", "reference", "quantite", "emplacement"]);
  c.fiche_technique = "https://exemple.org/ky040.pdf";
  c.reference = "KY-040";
  c.dimensions = { longueur_mm: 32, largeur_mm: 19, hauteur_mm: 30, pas_mm: 2.54 };
  c.stock = { quantite: "3", emplacement: "T4-2" };
  assert.deepEqual(informationsManquantes(c, f), []);
  // envoyé au stock : la fiche de cette page est complétée, la prochaine personne n'a rien à saisir
  const p = exemple();
  p.composants.push(c);
  const inv = [f];
  appliquerComplements(inv, complementsStock(p, inv));
  const c2: Composant = { ref: "SW2", designation: f.nom, quantite: 1, source: "inventaire", inventaire_id: f.id, broches: broches(5) };
  assert.deepEqual(informationsManquantes(c2, inv[0]), []);
});

test("une résistance du stock n'a besoin ni de numéro d'article ni de fiche technique", () => {
  const f: FicheInventaire = { id: "r", nom: "Résistance 1/4 W", valeur: "1k", famille: "Résistances", tiroir: "T1", emplacement: "T1-3", quantite: "50", statut: "vérifié sur place" };
  const c: Composant = { ref: "R1", designation: "Résistance 1/4 W", valeur: "1k", quantite: 1, source: "inventaire", inventaire_id: "r", broches: broches(2) };
  assert.deepEqual(informationsManquantes(c, f), []);
});

test("réponse sans rien d'utile refusée ; l'invite interdit prix et vendeur", () => {
  assert.equal(lireReponseLien('```json\n{"points_a_verifier": []}\n```').ok, false);
  const inv = construireInviteLien(avecEcran().composants.at(-1)!, "https://exemple.org/a");
  assert.match(inv, /N'invente rien/);
  assert.match(inv, /jamais le prix/);
});

test("copie publique : les dimensions passent, les liens de commande jamais", () => {
  const inv = reduireInventaire({ composants: [{ id: "a", nom: "Écran", famille: "Affichage", tiroir: "T4", dimensions: { longueur_mm: 80, largeur_mm: 36 }, lien_commande: "https://aliexpress.com/x" }] });
  assert.deepEqual(inv.composants[0]!.dimensions, { longueur_mm: 80, largeur_mm: 36 });
  assert.ok(!JSON.stringify(inv).includes("lien_commande"));
  assert.deepEqual(fuitesInventaire(inv), []);
  assert.ok(fuitesInventaire({ ...inv, composants: [{ ...inv.composants[0]!, dimensions: { longueur_mm: "80" } }] } as never).length > 0);
});

test("signalements depuis la photo : pièce introuvable, repère corrigé", async () => {
  const { signalement } = await import("../../src/lib/complements.ts");
  const f: FicheInventaire = { id: "t1-a", nom: "LED rouge", famille: "LED", tiroir: "T1", emplacement: "T1-2", quantite: "20", statut: "vérifié sur place", repere: { x: 10, y: 10, precision: "case" } };
  const a = signalement(f, "Test", { introuvable: true });
  const b = signalement(f, "Test", { repere: { x: 42.345, y: 120 } });
  assert.equal(a.introuvable, true);
  assert.equal(a.tiroir, "T1");
  assert.equal(a.emplacement, "T1 T1-2");
  assert.deepEqual(b.repere, { x: 42.3, y: 100, precision: "manuel" });
  const inv = [f];
  appliquerComplements(inv, [a, b]);
  assert.deepEqual(inv[0]!.repere, { x: 42.3, y: 100, precision: "manuel" });
  assert.match(inv[0]!.statut!, /introuvable/);
  assert.equal(inv[0]!.emplacement, "T1-2"); // un signalement ne réécrit pas l'emplacement
});

test("lien extrait d'un texte de partage de boutique", () => {
  assert.equal(extraireLien("https://exemple.ch/article/123"), "https://exemple.ch/article/123");
  assert.equal(extraireLien("Regarde cet article ! 12,50 CHF https://a.exemple.com/_mK2x9Q, à bientôt."), "https://a.exemple.com/_mK2x9Q");
  assert.equal(extraireLien("  pas de lien  "), "pas de lien");
  assert.equal(extraireLien(""), "");
});

test("cotes standard des boîtiers connus", () => {
  assert.deepEqual(boitierStandard("Double ampli-op LM358 (DIP-8)")?.dimensions, { longueur_mm: 9.3, largeur_mm: 6.4, hauteur_mm: 3.3, pas_mm: 2.54, entraxe_rangees_mm: 7.62, diametre_percage_mm: 0.8 });
  assert.equal(boitierStandard("LM3914 DIP18")?.nom, "DIP-18");
  assert.equal(boitierStandard("ATmega 40 broches PDIP-40")?.dimensions.entraxe_rangees_mm, 15.24);
  assert.equal(boitierStandard("Transistor BC337 (TO-92)")?.nom, "TO-92");
  assert.equal(boitierStandard("Régulateur LM7805 TO220")?.nom, "TO-220");
  assert.equal(boitierStandard("Diode 1N4007")?.nom, "DO-41");
  assert.equal(boitierStandard("LED rouge 5 mm")?.dimensions.longueur_mm, 5);
  assert.equal(boitierStandard("Résistance 1/4 W 10 kΩ")?.dimensions.pas_mm, 10.16);
  assert.equal(boitierStandard("Barre de 10 LED 5 mm"), undefined);
  assert.equal(boitierStandard("Écran LCD 16×2"), undefined);
  assert.equal(boitierStandard("DIP-7"), undefined);
});

test("dimensions automatiques d'une pièce du projet, sans écraser les cotes connues", () => {
  const c: Composant = { ref: "U3", designation: "Double ampli-op LM358 (DIP-8)", quantite: 1, source: "inventaire", inventaire_id: "x1", broches: broches(8) };
  const a = dimensionsAuto(c);
  assert.equal(a?.standard, true);
  assert.equal(a?.boitier, "DIP-8");
  assert.ok(!informationsManquantes(c).includes("dimensions"));
  c.dimensions = { longueur_mm: 9.5 };
  assert.deepEqual(dimensionsAuto(c), { dimensions: { longueur_mm: 9.5 }, standard: false });
});

test("ajout manuel au stock : champs obligatoires, cotes standard, lien extrait", () => {
  const vide = ajoutManuel({ nom: " ", quantite: "", emplacement: "" }, "Ajout manuel");
  assert.equal(vide.complement, undefined);
  assert.equal(vide.erreurs.length, 3);
  const r = ajoutManuel(
    { nom: "Minuterie NE555", boitier: "DIP-8", quantite: "12", emplacement: "Armoire A2, bac 3", lien_commande: "Voici : https://exemple.org/ne555 merci" },
    "Ajout manuel",
    new Date("2026-12-05T10:00:00Z"),
  );
  assert.deepEqual(r.erreurs, []);
  const x = r.complement!;
  assert.equal(x.ajout_manuel, true);
  assert.equal(x.statut, STATUT_AJOUT_MANUEL);
  assert.equal(x.boitier, "DIP-8");
  assert.equal(x.dimensions_standard, true);
  assert.equal(x.dimensions?.entraxe_rangees_mm, 7.62);
  assert.equal(x.lien_commande, "https://exemple.org/ne555");
  assert.equal(x.saisi_le, "2026-12-05");
  const mesure = ajoutManuel({ nom: "NE555", boitier: "DIP-8", quantite: "1", emplacement: "A2", dimensions: { longueur_mm: 9.6 } }, "Ajout manuel");
  assert.equal(mesure.complement?.dimensions_standard, undefined);
  assert.deepEqual(ajoutManuel({ nom: "X", quantite: "1", emplacement: "A2", fiche_technique: "pas un lien" }, "p").erreurs, ["Un lien doit commencer par https://"]);
});

test("lecture d'une photo ou d'une capture d'écran, sans lien", () => {
  const p = avecEcran();
  const c = p.composants.find((x) => x.ref === "U9")!;
  const invite = construireInviteLien(c, "(pas de lien)", "", 2);
  assert.match(invite, /2 images jointes/);
  assert.match(invite, /n'estime pas une dimension à l'œil/);
  assert.doesNotMatch(construireInviteLien(c, "https://exemple.org/x"), /jointe/);
  const lu = appliquerLecture(p, "U9", "", { reference: "1602A", dimensions: { longueur_mm: 80, largeur_mm: 36 }, points_a_verifier: [] }, true);
  assert.equal(lu?.reference, "1602A");
  assert.equal(lu?.dimensions?.longueur_mm, 80);
  // commande déclarée même sans lien (le lien est facultatif)
  assert.deepEqual(lu?.commande, { quantite_commandee: 1, statut: STATUT_COMMANDE });
  const cs = complementsStock(p, []);
  assert.equal(cs.find((x) => x.nom.includes("LCD"))?.lien_commande, undefined);
  assert.equal(lu?.fiche_technique, undefined);
});

test("pièces identiques regroupées, complément recopié au groupe", async () => {
  const { grouperPieces, harmoniserIdentiques, representant } = await import("../../src/lib/complements.ts");
  const p = exemple();
  const lm = (ref: string): Composant => ({ ref, designation: "Pilote de barre de LED LM3914 (DIP-18)", valeur: "LM3914N", quantite: 1, source: "web", broches: broches(18) });
  p.composants.push(lm("U7"), lm("U8"));
  const g = grouperPieces(p.composants).find((x) => x[0]!.ref === "U7")!;
  assert.deepEqual(g.map((x) => x.ref), ["U7", "U8"]);
  const u8 = p.composants.find((x) => x.ref === "U8")!;
  u8.dimensions = { longueur_mm: 22.86, largeur_mm: 6.35 };
  u8.commande = { quantite_commandee: 2, statut: STATUT_COMMANDE };
  assert.equal(representant(g).ref, "U8");
  assert.deepEqual(harmoniserIdentiques(p, "U8"), ["U7"]);
  const u7 = p.composants.find((x) => x.ref === "U7")!;
  assert.deepEqual(u7.dimensions, { longueur_mm: 22.86, largeur_mm: 6.35 });
  assert.equal(u7.commande?.statut, STATUT_COMMANDE);
  u7.dimensions!.longueur_mm = 1; // copie, pas une référence partagée
  assert.equal(u8.dimensions.longueur_mm, 22.86);
  delete u8.commande;
  harmoniserIdentiques(p, "U8");
  assert.equal(u7.commande, undefined);
});

test("fiche générique : le boîtier de la pièce l'emporte sur les cotes de la fiche", () => {
  const f: FicheInventaire = { id: "t4-sup", nom: "Support de circuit intégré", famille: "Supports", tiroir: "T4", dimensions: { longueur_mm: 22.9, largeur_mm: 6.4, hauteur_mm: 3.3 } };
  const dip8: Composant = { ref: "XS3", designation: "Support de circuit intégré DIP-8", quantite: 1, source: "inventaire", inventaire_id: "t4-sup" };
  const a = dimensionsAuto(dip8, f);
  assert.equal(a?.standard, true);
  assert.equal(a?.dimensions.longueur_mm, 9.3);
  const sansBoitier: Composant = { ...dip8, designation: "Support de circuit intégré" };
  assert.deepEqual(dimensionsAuto(sansBoitier, f), { dimensions: f.dimensions, standard: false });
});

test("fiche retirée ou fusionnée par l'inventaire (15.12.2026) : signalée, jamais recréée", async () => {
  const { fichesIntrouvables, STATUT_FICHE_INTROUVABLE } = await import("../../src/lib/pieces.ts");
  const p = exemple();
  const c = p.composants.find((x) => x.source === "inventaire")!;
  c.inventaire_id = "fiche-retiree-pr97";
  const inv: FicheInventaire[] = [{ id: "autre-fiche", nom: "Autre", famille: "divers", tiroir: "T1" }];
  assert.deepEqual(fichesIntrouvables(p.composants, []), [], "rien tant que l'inventaire n'est pas chargé");
  assert.ok(fichesIntrouvables(p.composants, inv).some((x) => x.ref === c.ref));
  const cs = complementsStock(p, inv);
  const x = cs.find((k) => k.inventaire_id === c.inventaire_id)!;
  assert.equal(x.statut, STATUT_FICHE_INTROUVABLE);
  assert.ok(STATUT_FICHE_INTROUVABLE.length <= 80);
  assert.equal(x.ajout_manuel, undefined);
});
