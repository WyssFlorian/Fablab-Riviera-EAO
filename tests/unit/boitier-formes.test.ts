// Formes particulières du boîtier et instructions supplémentaires par étape (Florian, 13.12.2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validerProjet, type Projet } from "../../src/lib/projet.ts";
import { alertesBoitier, contourPlan, cotes, fichierBoitier, geometrie, initialiserBoitier, modeleDemande, reproposerOuvertures } from "../../src/lib/boitier.ts";
import { estFerme, volume } from "../../src/lib/maillage.ts";
import { avecInstructions, noterInstructions } from "../../src/lib/instructions.ts";
import { construireInviteBoitier, lireReponseBoitier, appliquerReponseBoitier } from "../../src/lib/boitier-ia.ts";
import { construireInviteSchema } from "../../src/lib/schema.ts";

// les exemples ont leur boîtier (étape 8) : ces tests repartent sans boîtier
const lire = (n: string): Projet => {
  const p = JSON.parse(readFileSync(new URL(`../../exemples/${n}`, import.meta.url), "utf8")) as Projet;
  delete p.boitier;
  p.verifications = p.verifications.filter((v) => v.etape !== "boitier");
  return p;
};

function enForme(p: Projet, m: "galet" | "pupitre" | "pans"): void {
  const b = initialiserBoitier(p);
  b.forme = "particuliere";
  b.modele_forme = m;
  reproposerOuvertures(p);
}

test("forme reconnue dans la description du membre", () => {
  assert.equal(modeleDemande("Galet"), "galet");
  assert.equal(modeleDemande("un pupitre incliné vers moi"), "pupitre");
  assert.equal(modeleDemande("octogonal, angles en biseau"), "pans");
  assert.equal(modeleDemande("en forme de champignon"), "libre");
});

test("galet : contour très arrondi, dessus bombé, carte et colonnes dans le contour, volumes fermés", () => {
  for (const ex of ["exemple-1-temoin-led.json", "exemple-2-thermostat-ventilateur.json"]) {
    const p = lire(ex);
    const simple = cotes(p);
    initialiserBoitier(p).forme = "particuliere";
    p.boitier!.forme_demandee = "Galet";
    reproposerOuvertures(p);
    const k = cotes(p);
    assert.ok(k.dome && k.zHaut > k.Hfond + k.tc, "dessus bombé");
    assert.ok(k.R > simple.R * 1.5, "angles plus arrondis");
    const g = geometrie(p);
    for (const m of [...g.fond, ...g.couvercle]) assert.ok(estFerme(m) && volume(m) > 0, `${ex} ${m.nom}`);
    assert.ok(g.couvercle.some((m) => m.nom === "Dessus bombé"));
    // colonnes à l'intérieur du contour rentré de l'épaisseur des parois
    const int = contourPlan(k, k.t);
    const dedans = ([x, y]: [number, number]) => int.reduce((c, a, i) => { const b = int[(i + 1) % int.length]!; return (a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0] ? !c : c; }, false);
    for (const q of k.postes) assert.ok(dedans(q), `${ex} colonne ${q}`);
    assert.ok(dedans([k.bx0, k.by0]) && dedans([k.bx0 + k.L, k.by0 + k.W]), `${ex} carte dans le contour`);
    assert.ok(!alertesBoitier(p).some((a) => /dépasse/.test(a)), ex);
    assert.equal(validerProjet(p).valide, true);
    assert.ok(fichierBoitier(p).length > 1000);
  }
});

test("pupitre : socle incliné imprimé à part ; pans coupés : 4 pans", () => {
  const p = lire("exemple-2-thermostat-ventilateur.json");
  enForme(p, "pupitre");
  p.boitier!.pupitre_angle_deg = 20;
  const g = geometrie(p);
  assert.equal(g.cotes.socle?.angle, 20);
  assert.ok(g.socle.length >= 2 && g.socle.every((m) => estFerme(m) && volume(m) > 0));
  const zmin = Math.min(...g.socle.flatMap((m) => m.sommets.map((s) => s[2])));
  assert.ok(Math.abs(zmin + (4 + g.cotes.Wo * Math.tan((20 * Math.PI) / 180))) < 0.01, "arrière plus haut que l'avant");
  const q = lire("exemple-2-thermostat-ventilateur.json");
  enForme(q, "pans");
  const h = geometrie(q);
  assert.equal(h.fond.filter((m) => m.nom === "Pan coupé").length, 4);
  assert.equal(contourPlan(h.cotes).length, 8);
  assert.ok(h.fond.every((m) => estFerme(m) && volume(m) > 0));
});

test("instructions supplémentaires : ajoutées à l'invite de l'étape, effacées si vides", () => {
  const p = lire("exemple-1-temoin-led.json");
  const base = construireInviteSchema(p);
  assert.equal(avecInstructions(base, p, "schema"), base);
  noterInstructions(p, "schema", "  mets la LED sur D3  ");
  const inv = avecInstructions(base, p, "schema");
  assert.match(inv, /Instructions supplémentaires du membre/);
  assert.match(inv, /mets la LED sur D3/);
  assert.match(inv, /Résultat actuel/);
  assert.equal(validerProjet(p).valide, true);
  noterInstructions(p, "schema", "");
  assert.equal(p.instructions, undefined);
});

test("boîtier régénéré par Claude : champs permis appliqués, réponse invalide refusée", () => {
  const p = lire("exemple-1-temoin-led.json");
  initialiserBoitier(p);
  noterInstructions(p, "boitier", "forme galet et LED au centre");
  const inv = construireInviteBoitier(p);
  assert.match(inv, /forme galet et LED au centre/);
  assert.match(inv, /galet \(Galet/);
  const o = structuredClone(p.boitier!.ouvertures!);
  const reponse = `Voilà un galet.\n\`\`\`json\n${JSON.stringify({ boitier: { forme: "particuliere", modele_forme: "galet", ouvertures: o, choix: "commerce" } })}\n\`\`\``;
  const r = lireReponseBoitier(reponse, p);
  assert.equal(r.ok, true, r.erreurs.join());
  assert.equal(r.boitier!.choix, p.boitier!.choix, "champ non permis ignoré");
  appliquerReponseBoitier(p, r.boitier!);
  assert.equal(cotes(p).dome !== undefined, true);
  assert.equal(r.explication, "Voilà un galet.");
  const mauvais = lireReponseBoitier('```json\n{"boitier":{"modele_forme":"cube"}}\n```', p);
  assert.equal(mauvais.ok, false);
});
