// Cas signalé le 6.12.2026 (tempéreuse à chocolat, 230 V) : après une seconde liste de pièces, des pièces
// reliées changeaient de nom, d'autres arrivaient en double sans broches, et un fusible portait la référence T2.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { creerProjet, type Projet } from "../../src/lib/projet.ts";
import { integrerPieces, lireReponsePieces, prefixeReference } from "../../src/lib/pieces.ts";
import { composantsSchema, controlerERC, estMecanique } from "../../src/lib/schema.ts";
import { bornesCompletes } from "../../src/lib/bornes.ts";

const inv = JSON.parse(readFileSync("inventaire/inventaire-fablab.json", "utf8")).composants;
const liste = () => lireReponsePieces(readFileSync("tests/donnees/pieces-temperouse-chocolat.json", "utf8"), inv).liste!;

/** Schéma minimal : chaque pièce électrique reçoit ses broches (par défaut 1 et 2) et toutes sont reliées. */
function relierTout(p: Projet): void {
  const nets = new Map<string, { ref: string; broche: string }[]>();
  for (const c of composantsSchema(p, true)) {
    const bs = bornesCompletes(c, p);
    c.broches = bs.length ? bs.map(({ numero, nom, type }) => ({ numero, nom, type: type ?? "passive" })) : [{ numero: "1", nom: "1", type: "passive" }, { numero: "2", nom: "2", type: "passive" }];
    c.broches.forEach((b, i) => {
      const nom = i % 2 ? "GND" : `N_${c.ref}`;
      nets.set(nom, [...(nets.get(nom) ?? []), { ref: c.ref, broche: b.numero }]);
    });
  }
  p.netlist = { nets: [...nets].map(([nom, connexions]) => ({ nom, classe: nom === "GND" ? "masse" : "signal", connexions })) };
}

test("préfixe : le mot le plus tôt dans le nom l'emporte (fusible du transformateur = F)", () => {
  assert.equal(prefixeReference("Fusible verre 5×20 mm, phase du transformateur"), "F");
  assert.equal(prefixeReference("Transformateur pour circuit imprimé, encapsulé"), "T");
  assert.equal(prefixeReference("Avertisseur sonore (buzzer actif 5 V)"), "BZ");
  assert.equal(prefixeReference("Fiche secteur mâle"), "J");
  assert.equal(prefixeReference("Embase secteur avec porte-fusible"), "J");
});

test("une seconde liste de pièces ne renomme ni ne double les pièces reliées", () => {
  const p = creerProjet("Tempéreuse");
  integrerPieces(p, liste(), inv);
  relierTout(p);
  const avant = new Map(p.composants.map((c) => [c.ref, c.designation]));
  integrerPieces(p, liste(), inv);
  const apres = new Map(p.composants.map((c) => [c.ref, c.designation]));
  for (const [ref, d] of avant) if (apres.has(ref)) assert.equal(apres.get(ref), d, `${ref} a changé de pièce`);
  assert.equal(p.composants.length, avant.size, "pas de doublon");
  assert.ok(!p.composants.some((c) => /^T\d/.test(c.ref) && /fusible/i.test(c.designation)));
  assert.ok(!p.verifications.some((v) => /n'est plus dans la liste/.test(v.message)));
});

// 17.12.2026 (projet du feu) : la nouvelle liste fait foi ; la pièce disparue sort de la liste et du schéma, nommée.
test("une pièce reliée qui disparaît de la liste est signalée et retirée, pas remplacée par une autre", () => {
  const p = creerProjet("Tempéreuse");
  integrerPieces(p, liste(), inv);
  relierTout(p);
  const sonde = p.composants.find((c) => /DS18B20/.test(c.designation))!;
  const l = liste();
  l.pieces = l.pieces.filter((x) => !/DS18B20/.test(x.designation));
  integrerPieces(p, l, inv);
  assert.equal(p.composants.find((c) => c.ref === sonde.ref), undefined, "aucune autre pièce ne prend la place de la sonde");
  assert.ok(!p.netlist.nets.some((n) => n.connexions.some((x) => x.ref === sonde.ref)), "la sonde sort aussi du schéma");
  assert.ok(p.verifications.some((v) => v.message.startsWith(`${sonde.ref} (${sonde.designation})`) && /n'est plus dans la liste/.test(v.message)));
});

test("aucune pièce électrique ne disparaît du schéma sans être nommée", () => {
  const p = creerProjet("Tempéreuse");
  integrerPieces(p, liste(), inv);
  // Claude ne relie que l'Arduino et une résistance
  const u1 = p.composants.find((c) => /Arduino/.test(c.designation))!;
  const r = p.composants.find((c) => c.ref.startsWith("R"))!;
  u1.broches = [{ numero: "4", nom: "GND", type: "masse" }];
  r.broches = [{ numero: "1", nom: "1", type: "passive" }, { numero: "2", nom: "2", type: "passive" }];
  p.netlist = { nets: [{ nom: "GND", classe: "masse", connexions: [{ ref: u1.ref, broche: "4" }, { ref: r.ref, broche: "1" }] }] };
  const messages = controlerERC(p).map((e) => e.message).join("\n");
  for (const c of p.composants) {
    if (estMecanique(c) || c === u1 || c === r || /porte-fusible/i.test(c.designation)) continue;
    assert.ok(messages.includes(`${c.ref} (`), `${c.ref} ${c.designation} n'est nommé nulle part`);
  }
  // les modules courants ont des bornes par défaut, plus de « bornes ? »
  for (const nom of [/DS18B20/, /LCD/, /KY-040/, /LM2596/, /Relais statique/, /Pont de diodes/, /Transformateur/]) {
    const c = p.composants.find((x) => nom.test(x.designation))!;
    assert.ok(bornesCompletes(c, p).length >= 3, `${c.ref} ${c.designation} sans bornes`);
  }
  assert.match(messages, /Bornes par défaut/);
});

test("pièces mécaniques de la liste hors schéma (dissipateur, pâte, presse-étoupe, cosses)", () => {
  const p = creerProjet("Tempéreuse");
  integrerPieces(p, liste(), inv);
  const meca = p.composants.filter(estMecanique).map((c) => c.designation);
  for (const m of [/Dissipateur/, /Pâte thermique/, /Presse-étoupe/, /Cosses/, /Bouton de potentiomètre/, /Câbles Dupont/, /Gaine/, /Boîtier/, /Fil de câblage/])
    assert.ok(meca.some((d) => m.test(d)), `${m} devrait être mécanique`);
  assert.ok(!meca.some((d) => /Connecteurs circulaires/.test(d)));
});

test("une ancienne réponse de Claude, faite pour une autre liste, est refusée", async () => {
  const { lireReponseSchema, effacerSchema } = await import("../../src/lib/schema.ts");
  const p = creerProjet("Tempéreuse");
  integrerPieces(p, liste(), inv);
  const ref = (re: RegExp) => p.composants.find((c) => re.test(c.designation))!.ref;
  const nano = ref(/Arduino/);
  const reponse = (desA: string, desB: string) =>
    "```json\n" +
    JSON.stringify({
      composants: [
        { ref: nano, designation: desA, broches: [{ numero: "4", nom: "GND", type: "masse" }] },
        { ref: ref(/LCD/), designation: desB, broches: [{ numero: "1", nom: "GND", type: "masse" }] },
      ],
      nets: [{ nom: "GND", classe: "masse", connexions: [{ ref: nano, broche: "4" }, { ref: ref(/LCD/), broche: "1" }] }],
    }) +
    "\n```";
  const bonne = lireReponseSchema(reponse("Arduino Nano (clone)", "Écran LCD 20×4 I2C"), p);
  assert.ok(bonne.ok, bonne.erreurs.join(" "));
  const vieille = lireReponseSchema(reponse("Pâte thermique", "Sonde DS18B20"), p);
  assert.equal(vieille.ok, false);
  assert.match(vieille.erreurs.join(" "), /ne correspond pas à ta liste de pièces actuelle/);
  const une = lireReponseSchema(reponse("Microcontrôleur", "Écran LCD"), p);
  assert.ok(une.ok, "une seule reformulation ne bloque pas");
  assert.ok(une.schema!.points_a_verifier.some((m) => /À vérifier/.test(m)));
  // effacer le schéma garde les pièces et enlève liaisons et broches
  p.composants[0]!.broches = [{ numero: "1", nom: "1" }];
  p.netlist = { nets: [{ nom: "GND", classe: "masse", connexions: [{ ref: nano, broche: "4" }] }] };
  const n = p.composants.length;
  p.composants.push({ ref: "C99", designation: "Condensateur ajouté", quantite: 1, source: "a_definir", origine: "schema" });
  effacerSchema(p);
  assert.equal(p.netlist.nets.length, 0);
  assert.equal(p.composants.length, n);
  assert.ok(p.composants.every((c) => !c.broches));
});

test("un porte-fusible n'est pas compté comme fusible non branché", async () => {
  const { controlerERC } = await import("../../src/lib/schema.ts");
  const p = creerProjet("Tempéreuse");
  integrerPieces(p, liste(), inv);
  const porte = p.composants.find((c) => /Porte-fusible/.test(c.designation))!;
  p.netlist = { nets: [{ nom: "PE", classe: "masse", connexions: [] }] };
  assert.ok(!controlerERC(p).some((e) => e.message.includes(`fusible ${porte.ref} `)));
});

test("composant ajouté avec une référence déjà prise : renuméroté, liaisons suivies", async () => {
  const { lireReponseSchema } = await import("../../src/lib/schema.ts");
  const p = creerProjet("Tempéreuse");
  integrerPieces(p, liste(), inv);
  const nano = p.composants.find((c) => /Arduino/.test(c.designation))!.ref;
  const pate = p.composants.find((c) => /Pâte/.test(c.designation))!.ref; // pièce de la liste, pas reliée par Claude
  const sonde = p.composants.find((c) => /DS18B20/.test(c.designation))!.ref;
  const r = lireReponseSchema(
    "```json\n" +
      JSON.stringify({
        composants: [{ ref: nano, designation: "Arduino Nano", broches: [{ numero: "4", nom: "GND", type: "masse" }, { numero: "8", nom: "D5", type: "bidirectionnelle" }] }],
        composants_ajoutes: [
          { ref: pate, designation: "Sonde de température étanche DS18B20", broches: [{ numero: "1", nom: "GND", type: "masse" }, { numero: "2", nom: "DQ", type: "bidirectionnelle" }] },
          { ref: sonde, designation: "Sonde de température étanche DS18B20", broches: [{ numero: "1", nom: "GND", type: "masse" }] },
        ],
        nets: [
          { nom: "GND", classe: "masse", connexions: [{ ref: nano, broche: "4" }, { ref: pate, broche: "1" }, { ref: sonde, broche: "1" }] },
          { nom: "DQ", classe: "signal", connexions: [{ ref: nano, broche: "8" }, { ref: pate, broche: "2" }] },
        ],
      }) +
      "\n```",
    p,
  );
  assert.ok(r.ok, r.erreurs.join(" "));
  const ajoute = r.schema!.ajoutes;
  assert.equal(ajoute.length, 1, "la sonde déjà dans la liste est réutilisée, l'autre est ajoutée");
  assert.notEqual(ajoute[0]!.ref, pate);
  assert.equal(ajoute[0]!.origine, "schema");
  const dq = r.schema!.nets.find((n) => n.nom === "DQ")!;
  assert.ok(dq.connexions.some((x) => x.ref === ajoute[0]!.ref), "la liaison suit la nouvelle référence");
  assert.ok(r.schema!.broches.has(sonde));
  assert.ok(r.schema!.points_a_verifier.some((m) => m.includes(`devient ${ajoute[0]!.ref}`)));
});

test("réinitialiser une étape efface elle et les suivantes, pas les précédentes", async () => {
  const { reinitialiserDepuis } = await import("../../src/lib/projet.ts");
  const ex = JSON.parse(readFileSync("exemples/exemple-2-thermostat-ventilateur.json", "utf8"));
  const p = structuredClone(ex);
  p.fabrication.reglages_cnc = { iso_z: -0.1 };
  p.verifications.push({ etape: "cnc", statut: "ok", message: "x" });
  reinitialiserDepuis(p, "carte");
  assert.equal(p.carte.placements.length, 0);
  assert.equal(p.carte.pistes.length, 0);
  assert.equal(p.fabrication.reglages_cnc, undefined);
  assert.ok(p.netlist.nets.length > 0, "le schéma reste");
  assert.ok(!p.verifications.some((v: { etape: string }) => v.etape === "carte" || v.etape === "cnc"));
  assert.ok(p.verifications.some((v: { etape: string }) => v.etape === "schema"));
  reinitialiserDepuis(p, "schema");
  assert.equal(p.netlist.nets.length, 0);
  assert.ok(p.composants.length > 0 && p.composants.every((c: { broches?: unknown }) => !c.broches));
  assert.ok(p.besoins.description, "la pré-étude reste");
  reinitialiserDepuis(p, "pieces");
  assert.equal(p.composants.length, 0);
  reinitialiserDepuis(p, "pre-etude");
  assert.equal(p.besoins.description, "");
  assert.equal(p.verifications.length, 0);
  const { validerProjet } = await import("../../src/lib/projet.ts");
  assert.ok(validerProjet(p).valide);
});
