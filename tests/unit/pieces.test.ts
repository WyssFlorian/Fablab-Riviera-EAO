import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { creerProjet, validerProjet } from "../../src/lib/projet.ts";
import { fuitesInventaire } from "../../src/lib/inventaire-public.ts";
import { appliquerReponses } from "../../src/lib/pre-etude.ts";
import {
  ajouterDepuisInventaire,
  chercher,
  compterPar,
  construireInvitePieces,
  filtrerInventaire,
  remplacerParInventaire,
  rappelsTiroirsPrives,
  avertissementTiroir,
  conseilsAtelier,
  reglesAtelier,
  controlerPieces,
  integrerPieces,
  liensRecherche,
  lireReponsePieces,
  normaliser,
  prefixeReference,
  reduireInventaire,
  prixEstimatif,
} from "../../src/lib/pieces.ts";

const brut = JSON.parse(readFileSync(new URL("../donnees/inventaire-test.json", import.meta.url), "utf8"));
const inv = reduireInventaire(brut, "2026-12-03").composants;

test("la copie publique ne garde ni prix exact, ni date, ni lien d'achat, ni mention d'AliExpress", () => {
  assert.equal(inv.length, 6);
  const json = JSON.stringify(inv);
  assert.doesNotMatch(json, /prix_unitaire|date_achat|lien_produit|source|notes|CHF|USD/);
  assert.doesNotMatch(json, /ali\s?express/i);
  const relais = inv.find((f) => f.nom === "Module relais 5 V")!;
  assert.equal(relais.id, "nl-007-relais");
  assert.equal(relais.reference, "SRD-05VDC");
  assert.equal(relais.prix_estimatif_chf, 2.25); // moyenne de 2 et 3 USD × 0,9, arrondie aux 5 centimes
  assert.equal(inv.find((f) => f.id === "t2-res-10k")!.prix_estimatif_chf, 0.1);
  assert.equal(inv.find((f) => f.id === "t3-led-rouge")!.fiche_technique, "https://exemple.invalid/led.pdf");
  assert.equal(inv.find((f) => f.id === "t1-ldr")!.fiche_technique, undefined); // http refusé
});

test("la recherche comprend les notations d'atelier (4k7, accents)", () => {
  assert.equal(normaliser("4k7 Ω"), "4.7k");
  assert.deepEqual(chercher(inv, "4k7").map((f) => f.id), ["t2-res-4k7"]);
  assert.deepEqual(chercher(inv, "resistance 10k").map((f) => f.id), ["t2-res-10k"]);
  assert.deepEqual(chercher(inv, "photoresistance").map((f) => f.id), ["t1-ldr"]);
  assert.deepEqual(chercher(inv, ""), []);
  // Les résistances (mot entier) passent avant la photorésistance (mot partiel).
  assert.deepEqual(chercher(inv, "résistance").map((f) => f.id).slice(0, 2).sort(), ["t2-res-10k", "t2-res-4k7"]);
  assert.equal(chercher(inv, "résistance").at(-1)!.id, "t1-ldr");
});

test("ajouter une pièce de l'inventaire donne une référence libre et un projet valide", () => {
  const p = creerProjet("Veilleuse");
  const a = ajouterDepuisInventaire(p, inv.find((f) => f.id === "t2-res-10k")!);
  const b = ajouterDepuisInventaire(p, inv.find((f) => f.id === "t2-res-4k7")!);
  const c = ajouterDepuisInventaire(p, inv.find((f) => f.id === "t3-led-rouge")!);
  assert.deepEqual([a.ref, b.ref, c.ref], ["R1", "R2", "D1"]);
  assert.equal(a.source, "inventaire");
  assert.equal(validerProjet(p).valide, true);
  assert.equal(prefixeReference("Bornier 2 points"), "J");
  assert.equal(prefixeReference("Porte-fusible 5x20"), "F");
});

test("l'invite contient le cahier des charges et l'inventaire utile, sans les outils", () => {
  const p = creerProjet("Veilleuse");
  p.besoins.description = "Une veilleuse";
  const invite = construireInvitePieces(p, inv);
  assert.match(invite, /Une veilleuse/);
  assert.match(invite, /t2-res-10k \| Résistance 1\/4 W \| 10 kΩ/);
  assert.doesNotMatch(invite, /Pince coupante/);
  assert.doesNotMatch(invite, /nl-007-relais/); // pas encore rangé
  assert.doesNotMatch(invite, /porte-fusible/);
});

test("en 230 V, l'invite et les contrôles exigent fusible et terre", () => {
  const p = creerProjet("Lampe");
  appliquerReponses(p, { description: "Lampe", alimentation: "secteur230" });
  assert.match(construireInvitePieces(p, inv), /porte-fusible et un fusible sur la phase, un bornier de terre/);
  const ctl = controlerPieces(p);
  assert.ok(ctl.some((c) => /fusible/.test(c.libelle) && !c.ok));
  assert.ok(ctl.some((c) => /terre/.test(c.libelle) && !c.ok));
});

const REPONSE = `Voici les pièces.

\`\`\`json
{
  "pieces": [
    { "designation": "Résistance 1/4 W", "valeur": "10 kΩ", "quantite": 1, "role": "Diviseur avec la LDR", "inventaire_id": "t2-res-10k" },
    { "designation": "Photorésistance", "quantite": "1", "role": "Capteur de lumière", "inventaire_id": "t1-ldr" },
    { "designation": "Transistor BC547", "quantite": 1, "role": "Commande la LED", "inventaire_id": "inexistant", "recherche_web": "BC547 TO-92" },
    { "designation": "Bornier 2 points", "quantite": 0, "role": "Alimentation" },
    { "quantite": 3 }
  ],
  "points_a_verifier": ["Seuil de la LDR"]
}
\`\`\``;

test("la liste de Claude est lue, vérifiée contre l'inventaire et intégrée", () => {
  const r = lireReponsePieces(REPONSE, inv);
  assert.equal(r.ok, true);
  assert.equal(r.liste!.pieces.length, 4);
  assert.equal(r.liste!.pieces[2]!.inventaire_id, undefined);
  assert.match(r.liste!.points_a_verifier[0]!, /identifiant d'inventaire inconnu/);
  assert.equal(r.liste!.pieces[3]!.quantite, 1);

  const p = creerProjet("Veilleuse");
  integrerPieces(p, r.liste!, inv, new Date("2026-12-03T12:00:00Z"));
  assert.deepEqual(p.composants.map((c) => `${c.ref}:${c.source}`), ["R1:inventaire", "R2:inventaire", "Q1:web", "J1:a_definir"]);
  assert.match(p.composants[2]!.lien!, /^https:\/\/www\.distrelec\.ch\/search\?q=BC547/);
  assert.equal(p.verifications.filter((v) => v.etape === "pieces").length, 2);
  assert.equal(p.historique.at(-1)!.par, "ia");
  assert.deepEqual(validerProjet(p).erreurs, []);
  const ctl = controlerPieces(p);
  assert.ok(ctl.some((c) => /à définir \(1\)/.test(c.libelle)));
});

test("une réponse sans liste de pièces est refusée avec un message clair", () => {
  assert.equal(lireReponsePieces("rien", inv).ok, false);
  assert.match(lireReponsePieces('```json\n{"pieces": []}\n```', inv).erreurs[0]!, /vide/);
});

test("les liens de recherche web sont encodés", () => {
  const l = liensRecherche("LM7805 TO-220");
  assert.equal(l.length, 4);
  assert.ok(l.every((x) => x.url.startsWith("https://") && x.url.includes("LM7805%20TO-220")));
});

test("prix estimatif lu depuis CHF, USD ou une fourchette", () => {
  assert.equal(prixEstimatif("CHF 9.62"), 9.6);
  assert.equal(prixEstimatif("CHF 1–2"), 1.5);
  assert.equal(prixEstimatif("USD 2 / CHF 1.83"), 1.85);
  assert.equal(prixEstimatif("USD 10"), 9);
  assert.equal(prixEstimatif(""), undefined);
  assert.equal(prixEstimatif(undefined), undefined);
});

test("recherche manuelle : filtres par mot-clé, catégorie et tiroir ; sans mot-clé, tri par tiroir puis case", () => {
  assert.deepEqual(filtrerInventaire(inv, { tiroir: "T2" }).map((f) => f.id), ["t2-res-10k", "t2-res-4k7"]);
  assert.deepEqual(filtrerInventaire(inv, { famille: "Résistances", texte: "4k7" }).map((f) => f.id), ["t2-res-4k7"]);
  assert.deepEqual(filtrerInventaire(inv, { famille: "Relais", tiroir: "T2" }), []);
  const tout = filtrerInventaire(inv, {});
  assert.equal(tout.length, inv.length);
  assert.equal(tout.at(-1)!.tiroir, "NL"); // les pièces commandées pas encore rangées en dernier
  assert.deepEqual(compterPar(inv, "tiroir").map((x) => x.valeur), ["T1", "T2", "T3", "T9", "NL"]);
  assert.equal(compterPar(inv, "famille").find((x) => x.valeur === "Résistances")!.n, 2);
});

test("remplacer une pièce garde sa référence et ses liaisons, et demande de vérifier les broches", () => {
  const p = creerProjet("Remplacement");
  const r = ajouterDepuisInventaire(p, inv.find((f) => f.id === "t2-res-10k")!);
  p.netlist.nets.push({ nom: "N1", connexions: [{ ref: r.ref, broche: "1" }] });
  const c = remplacerParInventaire(p, r.ref, inv.find((f) => f.id === "t2-res-4k7")!, new Date("2026-12-03T12:00:00Z"))!;
  assert.equal(c.ref, "R1");
  assert.equal(c.valeur, "4,7 kΩ");
  assert.equal(c.inventaire_id, "t2-res-4k7");
  assert.equal(p.composants.length, 1);
  assert.equal(p.netlist.nets[0]!.connexions[0]!.ref, "R1");
  assert.ok(p.verifications.some((v) => v.etape === "schema" && v.message.startsWith("R1 remplacé")));
  assert.match(p.historique.at(-1)!.action, /R1 remplacé par Résistance/);
  assert.equal(remplacerParInventaire(p, "X9", inv[0]!), undefined);
  // une pièce sans valeur efface l'ancienne valeur
  remplacerParInventaire(p, "R1", inv.find((f) => f.id === "t3-led-rouge")!);
  assert.equal(p.composants[0]!.valeur, undefined);
  assert.deepEqual(validerProjet(p).erreurs, []);
});

test("tiroirs privés : un rappel « demander avant de prendre » par pièce, recalculé à chaque changement", () => {
  const copie = structuredClone(brut);
  copie.composants.find((x: { id?: string }) => x.id === "t1-ldr").tiroir = "P1";
  const complet = reduireInventaire(copie, "2026-12-04", "test", { tiroirsGardes: new Set(["P1", "T1", "T2"]), avertissementPrive: "Tiroir privé : demander à Florian avant de prendre un article." });
  const prive = complet.composants.find((f) => f.tiroir === "P1");
  assert.ok(prive, "la fixture doit avoir une fiche dans P1");
  const p = creerProjet("Privé");
  const c = ajouterDepuisInventaire(p, prive!);
  ajouterDepuisInventaire(p, complet.composants.find((f) => f.tiroir === "T2")!);
  assert.equal(rappelsTiroirsPrives(p, complet), 1);
  assert.equal(rappelsTiroirsPrives(p, complet), 1); // pas de doublon
  assert.deepEqual(p.verifications.filter((v) => v.message.includes("demander à Florian")).map((v) => v.message), [`${c.ref} (tiroir P1) : Tiroir privé : demander à Florian avant de prendre un article.`]);
  p.composants = p.composants.filter((x) => x.ref !== c.ref);
  assert.equal(rappelsTiroirsPrives(p, complet), 0);
  assert.equal(p.verifications.filter((v) => v.message.includes("demander à Florian")).length, 0);
});

test("tiroir privé : une fiche en libre-service n'a ni avertissement ni rappel, et reste publique sans fuite", () => {
  const copie = structuredClone(brut);
  const fiche = copie.composants.find((x: { id?: string }) => x.id === "t1-ldr");
  fiche.tiroir = "P1";
  fiche.libre_service = true;
  fiche.notes = "se servir sans demander";
  const complet = reduireInventaire(copie, "2026-12-06", "test", { tiroirsGardes: new Set(["P1", "T1", "T2"]), avertissementPrive: "Tiroir privé : demander à Florian avant de prendre un article." });
  const f = complet.composants.find((x) => x.id === "t1-ldr")!;
  assert.equal(f.libre_service, true);
  assert.equal(avertissementTiroir(complet, f), undefined);
  const p = creerProjet("Libre");
  ajouterDepuisInventaire(p, f);
  assert.equal(rappelsTiroirsPrives(p, complet), 0);
  assert.deepEqual(fuitesInventaire(complet), []);
  fiche.libre_service = "oui";
  assert.equal(reduireInventaire(copie, "2026-12-06", "test", { tiroirsGardes: new Set(["P1", "T1", "T2"]) }).composants.find((x) => x.id === "t1-ldr")!.libre_service, undefined);
});

test("tiroirs dans l'ordre du meuble (liste « tiroirs » de l'inventaire), NL en dernier", () => {
  assert.deepEqual(compterPar(inv, "tiroir", ["T9", "T3", "T1", "T2"]).map((x) => x.valeur), ["T9", "T3", "T1", "T2", "NL"]);
  assert.deepEqual(filtrerInventaire(inv, {}, ["T3", "T2"]).map((f) => f.tiroir).slice(0, 3), ["T3", "T2", "T2"]);
  // sans ordre connu : P avant T, T2 avant T11
  assert.deepEqual(compterPar([{ id: "a", nom: "a", famille: "x", tiroir: "T11" }, { id: "b", nom: "b", famille: "x", tiroir: "P1" }, { id: "c", nom: "c", famille: "x", tiroir: "T2" }], "tiroir").map((x) => x.valeur), ["P1", "T2", "T11"]);
});

test("règles d'atelier : boîtier, fil T12 en 230 V, barrettes T4 pour les modules, gaine T4", () => {
  const p = creerProjet("Atelier");
  const vide: typeof inv = [];
  assert.equal(conseilsAtelier(p, vide), 0); // pas de pièce : pas de conseil
  p.composants.push({ ref: "R1", designation: "Résistance", valeur: "1 kΩ", quantite: 1, source: "web" });
  assert.deepEqual(reglesAtelier(p, vide).map((m) => m.split(" :")[0]), ["Boîtier"]);
  p.composants.push({ ref: "U1", designation: "Arduino Nano", quantite: 1, source: "web" }, { ref: "J1", designation: "Bornier 2 points", quantite: 1, source: "web" });
  const t4 = [{ id: "t4-b", nom: "Barrettes femelles pour CI, 20 contacts", famille: "Prototypage", tiroir: "T4", emplacement: "R5-C3" }];
  const r = reglesAtelier(p, t4);
  assert.ok(r.some((m) => m.startsWith("Barrettes pour enficher U1") && m.includes("R5-C3")));
  assert.ok(r.some((m) => m.startsWith("Gaine thermorétractable") && m.includes("Entre 4 et 6 mm")));
  assert.ok(!r.some((m) => m.includes("T12")));
  p.besoins.contraintes.tension_v = 230;
  assert.ok(reglesAtelier(p, t4).some((m) => m.startsWith("Câblage 230 V") && m.includes("T12")));
  // idempotent
  const n = conseilsAtelier(p, t4);
  assert.equal(conseilsAtelier(p, t4), n);
  assert.equal(p.verifications.filter((v) => v.message.startsWith("Atelier : ")).length, n);
});

test("l'invite de Claude contient les règles d'atelier", () => {
  const p = creerProjet("Invite");
  p.besoins.description = "Une carte";
  const t = construireInvitePieces(p, [{ id: "t4-b", nom: "Barrettes femelles pour CI, 20 contacts", famille: "Prototypage", tiroir: "T4" }, { id: "t4-g", nom: "Gaine thermorétractable noire", famille: "Fixation", tiroir: "T4" }]);
  assert.match(t, /boîtier du commerce/);
  assert.match(t, /tiroir T12/);
  assert.match(t, /inventaire_id t4-b/);
  assert.match(t, /inventaire_id t4-g/);
});

test("règle d'atelier : pâte thermique rangée avec les modules Peltier (tiroir privé)", () => {
  const p = creerProjet("Dissipateur");
  p.composants.push({ ref: "U1", designation: "Régulateur LM7805", quantite: 1, source: "web" });
  const stock = [{ id: "p2-pate", nom: "Pâte thermique HY510", famille: "Fixation & isolation", tiroir: "P2", emplacement: "R4-C4" }];
  const m = reglesAtelier(p, stock).find((x) => x.startsWith("Pâte thermique"))!;
  assert.match(m, /U1/);
  assert.match(m, /tiroir P2 \(R4-C4\)/);
  assert.match(m, /demande à Florian/);
  p.composants = [{ ref: "R1", designation: "Résistance", quantite: 1, source: "web" }];
  assert.ok(!reglesAtelier(p, stock).some((x) => x.startsWith("Pâte thermique")));
});
