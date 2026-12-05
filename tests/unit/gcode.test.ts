import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validerProjet, type Projet } from "../../src/lib/projet.ts";
import { composantsPlaces } from "../../src/lib/carte.ts";
import { changerFaces } from "../../src/lib/etape-carte.ts";
import { contoursIsolation, dureeMinutes, fichiersCNC, REGLAGES_CNC, reglagesCNC, verifierWegstr } from "../../src/lib/gcode.ts";

const lire = (f: string): Projet => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const led = () => lire("../../exemples/exemple-1-temoin-led.json");

test("G-code simple face : ordre des fichiers, format accepté par la Wegstr, un trou par pastille", () => {
  const p = led();
  const f = fichiersCNC(p, "t");
  const noms = f.map((x) => x.nom);
  assert.equal(noms[0], "t-1-isolation.nc");
  assert.equal(noms[noms.length - 1], "t-3-detourage.nc");
  assert.ok(noms.slice(1, -1).every((n) => /^t-2-percage-\d\.\dmm\.nc$/.test(n)));
  for (const x of f) {
    assert.deepEqual(verifierWegstr(x.contenu), [], x.nom);
    assert.doesNotMatch(x.contenu, /G21|G90|G17|\(|;|\bS\d|\bT\d/);
    const l = x.contenu.trim().split("\n");
    assert.deepEqual(l.slice(0, 2), ["G0 Z2.00", "M3"]);
    assert.deepEqual(l.slice(-4), ["G0 Z2.00", "M5", "G0 X0 Y0", "M30"]);
    assert.ok(dureeMinutes(x.contenu) > 0);
  }
  const trous = f.filter((x) => x.nom.includes("percage")).reduce((n, x) => n + (x.contenu.match(/G1 Z-1\.8 F40/g) ?? []).length, 0);
  assert.equal(trous, composantsPlaces(p).flatMap((c) => c.pastilles).length);
});

test("isolation : la fraise passe à une demi-largeur de fraise du cuivre, en miroir côté dessous", () => {
  const p = led();
  const W = p.carte.largeur_mm!;
  const H = p.carte.hauteur_mm!;
  const pads = composantsPlaces(p).flatMap((c) => c.pastilles);
  const seg = (x: number, y: number, a: number[], b: number[]) => {
    const vx = b[0]! - a[0]!;
    const vy = b[1]! - a[1]!;
    const t = Math.max(0, Math.min(1, ((x - a[0]!) * vx + (y - a[1]!) * vy) / (vx * vx + vy * vy || 1)));
    return Math.hypot(a[0]! + t * vx - x, a[1]! + t * vy - y);
  };
  const distCuivre = (x: number, y: number) =>
    Math.min(
      ...pads.map((q) => Math.hypot(q.x - x, q.y - y) - q.diametre / 2),
      ...p.carte.pistes.flatMap((t) => t.points.slice(1).map((b, i) => seg(x, y, t.points[i]!, b) - t.largeur_mm / 2)),
    );
  const d = REGLAGES_CNC.v_largeur / 2;
  const anneaux = contoursIsolation(p, "dessous", d);
  assert.ok(anneaux.length >= 3);
  for (const a of anneaux)
    for (const [x, y] of a) {
      const auBord = Math.min(x, y, W - x, H - y) < 0.1;
      if (!auBord) assert.ok(Math.abs(distCuivre(x, y) - d) < 0.03, `point ${x} ${y} à ${distCuivre(x, y)} mm du cuivre`);
    }
  // la première coupe de l'isolation est le premier anneau, vu en miroir (x machine = largeur - x)
  const iso = fichiersCNC(p, "t")[0]!.contenu;
  const m = /G0 X(-?[\d.]+) Y(-?[\d.]+)/.exec(iso)!;
  assert.ok(Math.abs(W - Number(m[1]) - anneaux[0]![0]![0]) < 1e-3);
});

test("réglages : avance plafonnée à 170, valeurs du membre gardées dans le projet valide", () => {
  const p = led();
  p.fabrication.reglages_cnc = { avance_xy: 400, iso_z: -0.1 };
  const r = reglagesCNC(p);
  assert.equal(r.avance_xy, 170);
  assert.equal(r.iso_z, -0.1);
  assert.equal(r.percage_z, REGLAGES_CNC.percage_z);
  assert.doesNotMatch(fichiersCNC(p, "t").map((x) => x.contenu).join("\n"), /F(1[89]\d|[2-9]\d\d)/);
  p.fabrication.reglages_cnc = { avance_xy: 150 };
  assert.deepEqual(validerProjet(p).erreurs, []);
});

test("contrôle Wegstr : commentaire, G21, avance trop haute et fin manquante refusés", () => {
  const pb = verifierWegstr("G0 Z2.00\nM3\nG21\nG1 X1 Y1 F200 (essai)\nM30\n");
  assert.ok(pb.some((x) => /G21/.test(x)));
  assert.ok(pb.some((x) => /commentaire/.test(x)));
  assert.ok(pb.some((x) => /avance 200/.test(x)));
  assert.ok(pb.some((x) => /en-tête ou fin/.test(x)));
});

test("double face : trous de repère sur l'axe de retournement, isolation du dessus sans miroir", () => {
  const p = lire("../../exemples/exemple-2-thermostat-ventilateur.json");
  changerFaces(p, 2);
  const W = p.carte.largeur_mm!;
  const H = p.carte.hauteur_mm!;
  const f = fichiersCNC(p, "t");
  const noms = f.map((x) => x.nom);
  assert.equal(noms[0], "t-0-reperes.nc");
  assert.equal(noms[1], "t-1-isolation-dessous.nc");
  assert.ok(noms.includes("t-3-isolation-dessus.nc"));
  assert.equal(noms[noms.length - 1], "t-4-detourage.nc");
  for (const x of f) assert.deepEqual(verifierWegstr(x.contenu), [], x.nom);
  const rep = f[0]!.contenu;
  assert.match(rep, new RegExp(`G0 X${W / 2} Y-5\\b`));
  assert.match(rep, new RegExp(`G0 X${W / 2} Y${H + 5}\\b`));
  assert.match(rep, /G1 Z-2\.5 F40/);
  const dessus = contoursIsolation(p, "dessus", REGLAGES_CNC.v_largeur / 2)[0]![0]!;
  const m = /G0 X(-?[\d.]+) Y(-?[\d.]+)/.exec(f.find((x) => x.nom.endsWith("isolation-dessus.nc"))!.contenu)!;
  assert.ok(Math.abs(Number(m[1]) - dessus[0]) < 1e-3);
});
