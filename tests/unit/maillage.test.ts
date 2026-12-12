import { test } from "node:test";
import assert from "node:assert/strict";
import { cercle, crc32, estFerme, extruder, fichier3mf, rectArrondi, rectangle, secteurAnneau, trianguler, tube, volume, type Repere } from "../../src/lib/maillage.ts";

test("triangulation d'un carré percé de deux trous : aire conservée", () => {
  const contour = rectangle(0, 0, 40, 20);
  const trous = [cercle(10, 10, 4, 24), rectangle(25, 5, 35, 15)].map((x) => [...x].reverse());
  const pts = [...contour, ...trous.flat()];
  const t = trianguler(contour, trous);
  const aire = t.reduce((s, [a, b, c]) => {
    const [p, q, r] = [pts[a]!, pts[b]!, pts[c]!];
    return s + Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) / 2;
  }, 0);
  const attendu = 800 - 100 - (24 / 2) * 16 * Math.sin((2 * Math.PI) / 24);
  assert.ok(Math.abs(aire - attendu) < 0.01, `${aire} ≠ ${attendu}`);
});

test("extrusions : volumes fermés et orientés vers l'extérieur, même dans un repère retourné", () => {
  const plaque = extruder("plaque", rectArrondi(0, 0, 60, 40, 5), [cercle(15, 20, 3), rectangle(30, 10, 50, 30), cercle(8, 8, 1, 12)], 0, 2);
  assert.ok(estFerme(plaque));
  assert.ok(volume(plaque) > 0);
  const paroi: Repere = { origine: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1], w: [0, 1, 0] }; // déterminant négatif
  const p2 = extruder("paroi", rectangle(0, 0, 50, 30), [cercle(25, 15, 4)], 0, 2, paroi);
  assert.ok(estFerme(p2));
  assert.ok(volume(p2) > 0);
  assert.ok(Math.abs(volume(p2) - (1500 - 32 * 0.5 * 16 * Math.sin(Math.PI / 16)) * 2) < 1);
  const coin = extruder("coin", secteurAnneau(5, 5, 5, 3, 180, 270), [], 0, 10);
  assert.ok(estFerme(coin) && volume(coin) > 0);
  const t = tube("poteau", 0, 0, 4, 2, 0, 10);
  assert.ok(estFerme(t) && volume(t) > 0);
});

test("3MF : archive ZIP lisible (signatures, CRC) avec le modèle", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const f = fichier3mf([{ nom: "Fond", volumes: [tube("t", 0, 0, 4, 2, 0, 5)] }], "Essai");
  assert.equal(new DataView(f.buffer).getUint32(0, true), 0x04034b50);
  const texte = new TextDecoder().decode(f);
  assert.match(texte, /3D\/3dmodel\.model/);
  assert.match(texte, /<components><component objectid="1"\/><\/components>/);
  assert.match(texte, /unit="millimeter"/);
});
