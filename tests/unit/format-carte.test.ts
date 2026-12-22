// Format de carte auto et trous de fixation (Florian, 22.12.2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validerProjet, type Projet } from "../../src/lib/projet.ts";
import { cadreAuto, composantsPlaces, trousFixation } from "../../src/lib/carte.ts";
import { ajusterCarte, choisirFormat, placerEtRouter } from "../../src/lib/etape-carte.ts";
import { controlerDRC } from "../../src/lib/drc.ts";
import { fichiersFabrication } from "../../src/lib/gerber.ts";
import { fichiersCNC, verifierWegstr } from "../../src/lib/gcode.ts";
import { dessinerCarte, dessinerImplantation } from "../../src/lib/dessin-carte.ts";
import { geometrieCarte } from "../../src/lib/moteur.ts";
import { routerCarte } from "../../src/lib/routage.ts";

const lire = (f: string): Projet => JSON.parse(readFileSync(new URL(`../../exemples/${f}`, import.meta.url), "utf8"));
const led = () => lire("exemple-1-temoin-led.json");
const erreurs = (p: Projet) => controlerDRC(p).filter((d) => d.niveau === "erreur").map((d) => d.message);
/** Distances entre les composants et les bords gauche, bas, droit, haut. */
const marges = (p: Projet) => {
  const b = composantsPlaces(p).map((q) => q.boite);
  return [Math.min(...b.map((x) => x.x0)), Math.min(...b.map((x) => x.y0)), p.carte.largeur_mm! - Math.max(...b.map((x) => x.x1)), p.carte.hauteur_mm! - Math.max(...b.map((x) => x.y1))];
};

test("format auto : la marge demandée est tenue des quatre côtés, à 0,05 mm près", () => {
  for (const marge of [1.5, 3, 6]) {
    const p = led();
    ajusterCarte(p, { auto: true, marge_mm: marge, trous_fixation: false });
    for (const m of marges(p)) assert.ok(m >= marge - 1e-3 && m <= marge + 0.051, `marge ${m} pour ${marge}`);
    assert.deepEqual(erreurs(p), []);
    assert.deepEqual(validerProjet(p).erreurs, []);
  }
});

test("ajuster garde la place des pièces et le routage quand tout tient", () => {
  const p = led();
  ajusterCarte(p, { auto: true, marge_mm: 10, trous_fixation: false });
  const avant = structuredClone(p.carte);
  const b = ajusterCarte(p, { auto: true, marge_mm: 4, trous_fixation: false });
  assert.ok(b.routageGarde);
  assert.ok(p.carte.largeur_mm! < avant.largeur_mm! && p.carte.hauteur_mm! < avant.hauteur_mm!);
  const [d0] = p.carte.placements.map((q, i) => q.x - avant.placements[i]!.x);
  p.carte.placements.forEach((q, i) => assert.ok(Math.abs(q.x - avant.placements[i]!.x - d0!) < 1e-3));
  assert.equal(p.carte.pistes.length, avant.pistes.length);
});

test("trous de fixation : la carte grandit du nécessaire, sans gêner composants ni pistes", () => {
  for (const f of ["exemple-1-temoin-led.json", "exemple-2-thermostat-ventilateur.json"]) {
    const p = lire(f);
    ajusterCarte(p, { auto: true, marge_mm: 3, trous_fixation: false });
    const sans = p.carte.largeur_mm! * p.carte.hauteur_mm!;
    ajusterCarte(p, { auto: true, marge_mm: 3, trous_fixation: true });
    assert.ok(p.carte.largeur_mm! * p.carte.hauteur_mm! >= sans, f);
    const t = trousFixation(p);
    assert.deepEqual(t.map((x) => x.diametre), [3.1, 3.1, 3.1, 3.1]);
    assert.deepEqual([t[0]!.x, t[0]!.y], [4, 4]);
    assert.deepEqual(erreurs(p), [], f);
    assert.deepEqual(validerProjet(p).erreurs, []);
  }
});

test("cadreAuto : rien à agrandir quand les coins sont déjà libres", () => {
  const croix = [{ x0: 15, x1: 25, y0: 0, y1: 40 }, { x0: 0, x1: 40, y0: 15, y1: 25 }];
  assert.deepEqual(cadreAuto(croix, 3, true), cadreAuto(croix, 3, false));
  const plein = [{ x0: 0, x1: 40, y0: 0, y1: 40 }];
  const c = cadreAuto(plein, 3, true);
  assert.ok(c.W * c.H > 46 * 46);
});

test("placer et router : taille maximale du cahier des charges tenue, taille fixe respectée", () => {
  const p = led();
  p.besoins.contraintes.largeur_max_mm = 60;
  p.besoins.contraintes.hauteur_max_mm = 50;
  delete p.carte.format;
  placerEtRouter(p);
  assert.ok(p.carte.largeur_mm! <= 60 && p.carte.hauteur_mm! <= 50, "auto par défaut, au plus la taille maximale");
  assert.ok(p.carte.largeur_mm! < 60, "la carte ne remplit plus la taille maximale");
  choisirFormat(p, { auto: false, largeur_mm: 55, hauteur_mm: 45, trous_fixation: true });
  placerEtRouter(p);
  assert.deepEqual([p.carte.largeur_mm, p.carte.hauteur_mm], [55, 45]);
  assert.deepEqual(erreurs(p), []);
});

test("placer et router ne rend jamais une carte plus grande que l'actuelle recadrée", () => {
  const p = led();
  ajusterCarte(p, { auto: true, marge_mm: 3, trous_fixation: false });
  const avant = p.carte.largeur_mm! * p.carte.hauteur_mm! * (1 + 0.15 * (p.carte.ponts?.length ?? 0));
  placerEtRouter(p);
  assert.ok(p.carte.largeur_mm! * p.carte.hauteur_mm! * (1 + 0.15 * (p.carte.ponts?.length ?? 0)) <= avant + 1e-6);
});

test("trous de fixation dans les fichiers : Excellon à part, fraisage avant le contour, dessins, moteur", () => {
  const p = led();
  ajusterCarte(p, { auto: true, trous_fixation: true });
  const npth = fichiersFabrication(p, "t").find((f) => f.nom === "t-NPTH.drl")!;
  assert.match(npth.contenu, /T1C3\.100/);
  assert.equal((npth.contenu.match(/^X/gm) ?? []).length, 4);
  const det = fichiersCNC(p, "t").at(-1)!;
  assert.match(det.consigne, /4 trous de fixation/);
  assert.deepEqual(verifierWegstr(det.contenu), []);
  // rayon de coupe : (3,1 - 1) / 2 = 1,05 mm autour de chaque centre, avant de sortir de la carte
  const W = p.carte.largeur_mm!;
  const pts = [...det.contenu.matchAll(/G1 X(-?[\d.]+) Y(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
  const sortie = pts.findIndex(([x, y]) => x < 0 || y < 0 || x > W);
  for (const t of trousFixation(p)) {
    const r = pts.slice(0, sortie).map(([x, y]) => Math.hypot(x - (W - t.x), y - t.y)).filter((d) => d < 3);
    assert.ok(r.length > 100 && Math.abs(Math.max(...r) - 1.05) < 2e-3, `rayon ${Math.max(...r)}`);
  }
  assert.equal((dessinerCarte(p).match(/class="trou-fixation"/g) ?? []).length, 4);
  assert.equal((dessinerImplantation(p).match(/class="trou-fixation"/g) ?? []).length, 4);
  assert.equal(geometrieCarte(p).trous_fixation?.length, 4);
  delete p.carte.trous_fixation;
  assert.equal(geometrieCarte(p).trous_fixation, undefined);
  assert.ok(!fichiersFabrication(p, "t").some((f) => /NPTH/.test(f.nom)));
});

test("DRC : un composant sous la tête de vis et une carte trop grande sont signalés", () => {
  const p = led();
  ajusterCarte(p, { auto: true, trous_fixation: true });
  Object.assign(p.carte.placements.find((q) => q.ref === "R1")!, { x: 4, y: 4 });
  p.carte.pistes = routerCarte(p).pistes;
  p.besoins.contraintes.largeur_max_mm = 20;
  const m = controlerDRC(p).map((d) => d.message).join("\n");
  assert.match(m, /trou de fixation/);
  assert.match(m, /dépasse la taille maximale/);
});
