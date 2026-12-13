import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validerProjet, type Projet } from "../../src/lib/projet.ts";
import { controlerERC, supportsTenus } from "../../src/lib/schema.ts";
import { controlerDRC } from "../../src/lib/drc.ts";

const lire = (f: string): Projet => JSON.parse(readFileSync(new URL(`../../exemples/${f}`, import.meta.url), "utf8")) as Projet;
const EXEMPLES = ["exemple-1-temoin-led.json", "exemple-2-thermostat-ventilateur.json", "exemple-3-reveil-lever-de-soleil.json"];

for (const f of EXEMPLES) {
  test(`${f} : valide, schéma sans erreur, carte routée sans erreur DRC`, () => {
    const p = lire(f);
    assert.deepEqual(validerProjet(p).erreurs, []);
    assert.deepEqual(controlerERC(p).map((e) => e.message), [], "ni erreur ni avertissement ERC");
    assert.ok(p.carte.placements.length && p.carte.pistes.length, "carte placée et routée (node scripts/exemples.ts)");
    assert.deepEqual(controlerDRC(p).filter((d) => d.niveau === "erreur").map((d) => d.message), []);
  });
}

test("thermostat : un support DIP-18 tient un LM3914, le DIP-8 tient le LM358", () => {
  const t = supportsTenus(lire(EXEMPLES[1]!));
  assert.equal(t.get("XS3")?.ref, "U3");
  assert.deepEqual([t.get("XS1")?.ref, t.get("XS2")?.ref].sort(), ["U1", "U2"]);
});

test("DRC : une broche reliée sans pastille (empreinte trop petite) est une erreur", () => {
  const p = lire(EXEMPLES[1]!);
  // le jack J1 n'a que 3 pastilles : une broche 9 reliée n'a nulle part où se souder
  p.netlist.nets[0]!.connexions.push({ ref: "J1", broche: "9" });
  const manque = controlerDRC(p).filter((d) => /n'a pas de pastille/.test(d.message));
  assert.equal(manque.length, 1);
  assert.match(manque[0]!.message, /J1\.9 \(net VIN\)/);
});

test("exemples remplis jusqu'à l'étape 8 : gravure, montage, programme, boîtier dessiné (impression à faire)", async () => {
  const { IMPRESSION } = await import("../../src/lib/etape-carte.ts");
  const { CONTROLES_CNC } = await import("../../src/lib/gcode.ts");
  const { estCoche } = await import("../../src/lib/schema.ts");
  for (const f of EXEMPLES) {
    const p = lire(f);
    assert.ok(estCoche(p, IMPRESSION, "carte"), f);
    assert.ok(estCoche(p, CONTROLES_CNC.multimetre, "cnc"), f);
    assert.ok(p.verifications.some((v) => v.etape === "montage" && v.statut === "ok"), f);
    assert.equal(p.boitier?.choix, "imprime", f);
    assert.ok(p.boitier?.mesures?.confirme && p.boitier.ouvertures?.length, f);
    assert.ok(!p.verifications.some((v) => v.etape === "boitier" && /Inserts laiton posés/.test(v.message)), `${f} : impression pas encore faite`);
  }
  const reveil = lire("exemple-3-reveil-lever-de-soleil.json");
  assert.match(reveil.programme!.code, /PIN_RUBAN = 6/);
  assert.equal(lire("exemple-2-thermostat-ventilateur.json").boitier!.modele_forme, "pupitre");
});
