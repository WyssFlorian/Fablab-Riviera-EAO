// Formes particulières du boîtier et instructions supplémentaires par étape (Florian, 13.12.2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validerProjet, type Projet } from "../../src/lib/projet.ts";
import { alertesBoitier, contourPlan, cotes, fichierBoitier, geometrie, initialiserBoitier, materielBoitier, silhouetteFace, tailleFace, modeleDemande, reproposerOuvertures } from "../../src/lib/boitier.ts";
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

test("clips (Florian, 13.12.2026) : le galet du témoin LED, trop petit pour des vis, se ferme par clips", () => {
  const p = lire("exemple-1-temoin-led.json");
  enForme(p, "galet");
  const k = cotes(p);
  assert.equal(k.fermeture, "clips");
  assert.equal(k.fermetureAuto, true);
  assert.equal(k.postes.length, 0, "pas de colonnes");
  assert.ok(k.clips.length >= 2);
  const g = geometrie(p);
  assert.equal(g.couvercle.filter((m) => m.nom === "Languette du clip").length, k.clips.length);
  assert.ok(!g.couvercle.some((m) => m.nom === "Bossage de vis") && !g.fond.some((m) => /Colonne/.test(m.nom)));
  for (const m of [...g.fond, ...g.couvercle]) assert.ok(estFerme(m) && volume(m) > 0, m.nom);
  assert.ok(!alertesBoitier(p).some((a) => /clip/.test(a)), "aucune ouverture sur un clip");
  assert.match(materielBoitier(p)[0]!, /clips/);
  // sans clips, il faudrait un boîtier plus grand pour loger les colonnes des vis
  const vis = cotes(p, "vis");
  assert.equal(vis.postes.length, 4);
  assert.ok(vis.Lo * vis.Wo > k.Lo * k.Wo);
  assert.ok(fichierBoitier(p).length > 1000);
});

test("clips : un grand boîtier reste vissé, le membre peut forcer clips ou vis", () => {
  const p = lire("exemple-2-thermostat-ventilateur.json");
  assert.equal(cotes(p).fermeture, "vis");
  initialiserBoitier(p).fermeture = "clips";
  const k = cotes(p);
  assert.equal(k.fermeture, "clips");
  assert.equal(k.fermetureAuto, false);
  assert.equal(validerProjet(p).valide, true);
  for (const m of geometrie(p).couvercle) assert.ok(estFerme(m), m.nom);
});

test("esquisse à la forme réelle (Florian, 13.12.2026) : socle du pupitre sous les parois, dessus bombé du galet", () => {
  const p = lire("exemple-2-thermostat-ventilateur.json");
  enForme(p, "pupitre");
  const k = cotes(p);
  const h1 = k.socle!.h0 + k.Wo * Math.tan((k.socle!.angle * Math.PI) / 180);
  const hauteurs = (f: "avant" | "arriere" | "gauche" | "droite") => silhouetteFace(k, f).socle!.slice(2).map(([, v]) => -v);
  assert.deepEqual(hauteurs("avant"), [k.socle!.h0, k.socle!.h0]);
  for (const v of hauteurs("arriere")) assert.ok(Math.abs(v - h1) < 1e-9);
  // côté gauche vu de dehors : l'arrière (haut) est à gauche ; côté droit : à droite
  const [gd, gg] = hauteurs("gauche");
  assert.ok(gg! > gd!);
  const [dd, dg] = hauteurs("droite");
  assert.ok(dd! > dg!);
  assert.equal(silhouetteFace(k, "dessus").socle, undefined);
  const g = lire("exemple-1-temoin-led.json");
  enForme(g, "galet");
  const kg = cotes(g);
  const d = silhouetteFace(kg, "avant").dessus!;
  const [U] = tailleFace(kg, "avant");
  assert.ok(Math.abs(Math.max(...d.map(([, v]) => v)) - kg.zHaut) < 0.01, "le bombé monte jusqu'au sommet du boîtier");
  assert.ok(d.every(([u]) => u >= 0 && u <= U));
  assert.equal(silhouetteFace(kg, "avant").socle, undefined);
});
