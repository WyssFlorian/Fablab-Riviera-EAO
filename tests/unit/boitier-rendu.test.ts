import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import type { Projet } from "../../src/lib/projet.ts";
import { validerProjet } from "../../src/lib/projet.ts";
import { alertesTriees, cotes, fichierBoitier, geometrie, initialiserBoitier, lieuPiece, materielBoitier, ouverturesDecoupees, pilesALoger, piecesParFils, plateauImpression, reproposerOuvertures, taillePlateau, versBoite } from "../../src/lib/boitier.ts";
import { apercuSvg, imageFace } from "../../src/lib/apercu3d.ts";
import { composantsPlaces, orientationPiece } from "../../src/lib/carte.ts";
import { compresser, png } from "../../src/lib/png.ts";
import { estFerme, pave, REPERE_XY, volume } from "../../src/lib/maillage.ts";
import { sceneBoitier, vueComposants } from "../../src/lib/vue-composants.ts";

const lire = (n: string): Projet => {
  const p = JSON.parse(readFileSync(new URL(`../../exemples/${n}`, import.meta.url), "utf8")) as Projet;
  delete p.boitier;
  return p;
};
const piece = (ref: string, designation: string) => ({ ref, designation, quantite: 1, source: "inventaire", pose: "fils" }) as Projet["composants"][number];

/** Pixel (x, y) d'une image PNG écrite par la page. */
function lirePng(b64: string): { L: number; H: number; pixel: (x: number, y: number) => number[] } {
  const d = Buffer.from(b64.replace(/^data:image\/png;base64,/, ""), "base64");
  const [L, H] = [d.readUInt32BE(16), d.readUInt32BE(20)];
  const brut = inflateSync(d.subarray(41, 41 + d.readUInt32BE(33)));
  const rvb = Buffer.alloc(L * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < L * 3; x++) rvb[y * L * 3 + x] = brut[y * (L * 3 + 1) + 1 + x]! + (y ? rvb[(y - 1) * L * 3 + x]! : 0);
  return { L, H, pixel: (x, y) => [...rvb.subarray((y * L + x) * 3, (y * L + x) * 3 + 3)] };
}

test("PNG : la compression se relit à l'identique, les aplats prennent peu de place", () => {
  const d = Uint8Array.from({ length: 5000 }, (_, i) => (i < 3000 ? 7 : (i * i) % 251));
  assert.deepEqual(new Uint8Array(inflateSync(compresser(d))), d);
  assert.deepEqual(new Uint8Array(inflateSync(compresser(new Uint8Array(0)))), new Uint8Array(0));
  assert.ok(png(new Uint8Array(300 * 200 * 3).fill(255), 300, 200).length < 2000);
});

test("rendu 3D : ce qui est derrière est caché, même un grand volume traversé par la vue", () => {
  // une petite colonne rouge derrière une longue paroi bleue (l'ancien tri des triangles la dessinait devant)
  const paroi = { volumes: [pave("paroi", 0, 0, 0, 100, 2, 30)], couleur: [0, 0, 200] as [number, number, number] };
  const colonne = { volumes: [pave("colonne", 45, 3, 0, 55, 13, 28)], couleur: [200, 0, 0] as [number, number, number] };
  const face = { origine: [0, 0, 0] as [number, number, number], u: [1, 0, 0] as [number, number, number], v: [0, 0, 1] as [number, number, number], w: [0, -1, 0] as [number, number, number] };
  const devant = lirePng(imageFace([paroi, colonne], face, { u0: 0, v0: 0, u1: 100, v1: 30 }, 2));
  assert.deepEqual([devant.L, devant.H], [200, 60]);
  for (let x = 4; x < 196; x += 8) assert.ok(devant.pixel(x, 30)[0]! < 20 && devant.pixel(x, 30)[2]! > 60, `x = ${x}`);
  const dessus = lirePng(imageFace([paroi, colonne], REPERE_XY, { u0: 0, v0: 0, u1: 100, v1: 20 }, 2));
  assert.ok(dessus.pixel(100, 24)[0]! > 60, "vue de dessus : la colonne se voit");
});

test("esquisse : un trou du couvercle est percé dans l'image à sa place exacte", () => {
  const p = lire("exemple-3-reveil-lever-de-soleil.json");
  initialiserBoitier(p);
  const k = cotes(p);
  const o = ouverturesDecoupees(p, "dessus", k).find((x) => x.ref === "SW1")!;
  const im = lirePng(imageFace([{ volumes: geometrie(p).couvercle, couleur: [200, 200, 200] }], { ...REPERE_XY }, { u0: 0, v0: 0, u1: k.Lo, v1: k.Wo }, 2));
  assert.deepEqual(im.pixel(Math.round(o.x_mm * 2), Math.round((k.Wo - o.y_mm) * 2)), [255, 255, 255], "au centre du trou, rien");
  assert.notDeepEqual(im.pixel(Math.round((o.x_mm + o.largeur_mm / 2 + 1.5) * 2), Math.round((k.Wo - o.y_mm) * 2)), [255, 255, 255], "à côté, le couvercle");
});

test("vue « À imprimer » : les volumes du fichier 3MF ; toutes les formes sont fermées", () => {
  for (const modele of [undefined, "galet", "pupitre", "pans"] as const) {
    const p = lire("exemple-3-reveil-lever-de-soleil.json");
    p.composants.push(piece("BT1", "Accus Ni-MH AA 1,2 V (4 en série)"), piece("SW9", "Boîtier 4 × AA avec câble et interrupteur"), piece("U8", "Module tactile capacitif TTP223"), piece("U9", "Mini convertisseur abaisseur 5 V"));
    p.boitier = modele ? { choix: "imprime", forme: "particuliere", modele_forme: modele } : { choix: "imprime" };
    initialiserBoitier(p);
    const pl = plateauImpression(p);
    for (const m of pl.flatMap((x) => x.volumes)) assert.ok(estFerme(m) && volume(m) > 0, `${modele ?? "simple"} : ${m.nom}`);
    const s = sceneBoitier(p, "plateau");
    assert.equal(s.groupes.slice(1).flatMap((g) => g.volumes).length, pl.flatMap((x) => x.volumes).length);
    assert.ok(taillePlateau(p)[0] > cotes(p).Lo * 2);
    assert.ok(fichierBoitier(p).length > 1000);
    assert.equal(validerProjet(p).valide, true);
    for (const v of ["ferme", "ouvert", "interieur"] as const) assert.match(apercuSvg(sceneBoitier(p, v, { reperes: true }).groupes, 20, 30, 200, 140), /<image href="data:image\/png;base64,/);
    // accus et leur support : une seule place ; convertisseur logé, pas de presse-étoupe ; tactile sous le couvercle
    assert.deepEqual(pilesALoger(p).map((x) => x.ref), ["SW9", "U9"]);
    assert.equal(pilesALoger(p)[0]!.nom, "4 × AA");
    assert.equal(lieuPiece(p, p.composants.find((c) => c.ref === "U8")!), "sous_couvercle");
    const o = p.boitier!.ouvertures!;
    assert.ok(!o.some((x) => x.ref === "U9") && o.find((x) => x.ref === "U8")?.forme === "tactile");
    assert.deepEqual(vueComposants(p).collisions, [], modele);
    assert.deepEqual(alertesTriees(p).filter((a) => a.grave), [], modele);
  }
});

test("le membre choisit où va une pièce et la taille d'un module", () => {
  const p = lire("exemple-3-reveil-lever-de-soleil.json");
  p.composants.push(piece("U9", "Mini convertisseur abaisseur 5 V"));
  p.boitier = { choix: "imprime", lieux: { U9: "dehors" } };
  initialiserBoitier(p);
  assert.equal(p.boitier.ouvertures!.find((x) => x.ref === "U9")?.sortie, "presse_etoupe");
  p.boitier.lieux = {};
  p.boitier.a_loger = [{ nom: "U9", ref: "U9", longueur_mm: 50, largeur_mm: 30, hauteur_mm: 40 }];
  reproposerOuvertures(p);
  assert.ok(cotes(p).Hi >= 43);
  assert.equal(validerProjet(p).valide, true);
});

test("carte percée : vissée sur 4 colonnes à inserts, sans appuis ni presseurs", () => {
  const p = lire("exemple-3-reveil-lever-de-soleil.json");
  p.carte.trous_fixation = true;
  initialiserBoitier(p);
  const g = geometrie(p);
  assert.equal(g.fond.filter((m) => /Colonne de la carte/.test(m.nom)).length, 4);
  assert.ok(![...g.fond, ...g.couvercle].some((m) => /Appui|Butée de la carte|Presseur/.test(m.nom)));
  assert.ok(g.cotes.appui >= g.cotes.insert.profondeur_mm);
  assert.ok(materielBoitier(p).some((x) => /Carte vissée/.test(x)));
});

test("profil ajouté : pièce de contour libre dressée sur le couvercle, fermée et imprimée à plat", () => {
  const p = lire("exemple-1-temoin-led.json");
  const b = initialiserBoitier(p);
  const k = cotes(p);
  b.ajouts = [{ nom: "Bras", type: "profil", face: "dessus", x_mm: k.Lo / 2, y_mm: k.Wo / 2, largeur_mm: 4, saillie_mm: 40, pose: "debout_x", contour: [[-5, 0], [5, 0], [5, 40], [-5, 40]], trous: [{ x_mm: 0, y_mm: 30, diametre_mm: 5 }] }];
  assert.equal(validerProjet(p).valide, true);
  const m = geometrie(p).ajouts[0]!;
  assert.ok(estFerme(m) && volume(m) > 0);
  assert.ok(Math.abs(Math.max(...m.sommets.map((s) => s[2])) - (k.zHaut + 40)) < 0.01);
  const couche = plateauImpression(p).at(-1)!.volumes[0]!;
  assert.ok(Math.abs(Math.max(...couche.sommets.map((s) => s[2])) - 4) < 0.01, "couché sur son épaisseur");
});

test("le boîtier n'est pas l'image miroir de la carte : même sens vu de dessus, prises vers leur paroi", () => {
  const p = lire("exemple-3-reveil-lever-de-soleil.json");
  initialiserBoitier(p);
  const k = cotes(p);
  // origine en bas à gauche de la carte = coin avant gauche du boîtier, x et y gardent leur sens
  const [o, x, y] = [versBoite(k, 0, 0), versBoite(k, 10, 0), versBoite(k, 0, 10)];
  assert.deepEqual([o[0], o[1]], [k.bx0, k.by0]);
  assert.ok(x[0] > o[0] && y[1] > o[1]);
  const v = vueComposants(p).carte;
  for (const ref of ["U1", "J1"]) {
    const b = v.find((q) => q.ref === ref)!;
    const r = composantsPlaces(p).find((q) => q.c.ref === ref)!.boite;
    assert.ok(Math.abs(b.min[0] - k.bx0 - r.x0) < 0.01 && Math.abs(b.min[1] - k.by0 - r.y0) < 0.01, ref);
  }
});

test("prise à l'arrière et accus : les accus passent devant, la prise reste contre sa paroi", () => {
  const p = lire("exemple-3-reveil-lever-de-soleil.json");
  // la carte tourne d'un quart de tour pour que l'entrée de l'embase regarde l'arrière
  const [L, H] = [p.carte.largeur_mm!, p.carte.hauteur_mm!];
  const j = composantsPlaces(p).find((q) => q.c.ref === "J1")!;
  assert.deepEqual(orientationPiece(j), [1, 0]);
  for (const q of p.carte.placements) Object.assign(q, { x: H - q.y, y: q.x, rotation: ((q.rotation ?? 0) + 90) % 360 });
  Object.assign(p.carte, { largeur_mm: H, hauteur_mm: L });
  p.composants.push(piece("SW9", "Boîtier 4 × AA avec câble et interrupteur"));
  initialiserBoitier(p);
  const k = cotes(p);
  assert.equal(p.boitier!.ouvertures!.find((x) => x.ref === "J1")!.face, "arriere");
  assert.ok(k.piles[0]!.y1 < k.by0);
  assert.ok(k.Wo - k.by0 - k.W < 15);
  assert.ok(!alertesTriees(p).some((a) => /J1 est à/.test(a.texte)));
  assert.deepEqual(vueComposants(p).collisions, []);
});

test("maintien d'un module : à côté de l'ouverture percée au-dessus, simple découpe sans pièce fantôme", () => {
  const p = lire("exemple-3-reveil-lever-de-soleil.json");
  p.composants.push(piece("SW9", "Boîtier 4 × AA avec câble et interrupteur"));
  initialiserBoitier(p);
  const q = cotes(p).piles[0]!;
  p.boitier!.ouvertures!.push({ nom: "Accès", face: "dessus", forme: "rectangle", largeur_mm: 20, hauteur_mm: 14, x_mm: (q.x0 + q.x1) / 2, y_mm: (q.y0 + q.y1) / 2 });
  const m = geometrie(p).couvercle.find((x) => /^Maintien/.test(x.nom))!;
  assert.ok(m.sommets.every((s) => Math.abs(s[0] - (q.x0 + q.x1) / 2) > 10));
  assert.deepEqual(vueComposants(p).collisions, []);
});

test("ruban de LED gardé dans le boîtier : anneau contre les parois, pas de logement au fond", () => {
  const p = lire("exemple-3-reveil-lever-de-soleil.json");
  initialiserBoitier(p);
  const avant = cotes(p).Wo;
  p.boitier!.lieux = { D1: "dedans" };
  reproposerOuvertures(p);
  assert.equal(cotes(p).Wo, avant);
  assert.ok(!p.boitier!.ouvertures!.some((o) => o.ref === "D1"));
  assert.ok(materielBoitier(p).some((x) => /D1 .*collé en anneau/.test(x)));
});

test("pièce « dehors » montée à la main dans le couvercle : montrée en façade", () => {
  const p = lire("exemple-3-reveil-lever-de-soleil.json");
  p.composants.push(piece("LS1", "Transducteur à ultrasons 40 kHz"));
  initialiserBoitier(p);
  const lieu = () => piecesParFils(p).find((x) => x.c.ref === "LS1")!.lieu;
  assert.equal(lieu(), "dehors");
  p.boitier!.ouvertures!.push({ nom: "Logement", ref: "LS1", face: "dessus", forme: "rond", largeur_mm: 16.3, hauteur_mm: 16.3, x_mm: 40, y_mm: 30, profondeur_mm: 12 });
  assert.equal(lieu(), "facade");
});

test("boîte simple très arrondie : les colonnes de vis ne dépassent pas de l'angle", () => {
  const p = lire("exemple-3-reveil-lever-de-soleil.json");
  p.boitier = { choix: "imprime", rayon_mm: 30 };
  initialiserBoitier(p);
  const k = cotes(p);
  const [x, y] = k.postes[0]!;
  assert.ok(Math.hypot(k.R - x, k.R - y) + k.dp / 2 <= k.R + 0.01);
});
