import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validerProjet, type Composant, type Projet } from "../../src/lib/projet.ts";
import { brochesVersPastilles, choisirEmpreinte, dip } from "../../src/lib/empreintes.ts";
import { composantsPlaces, netsSecteur, pastillesPonts, placerAutomatiquement } from "../../src/lib/carte.ts";
import { simplifier } from "../../src/lib/routage.ts";
import { controlerDRC, distSegments } from "../../src/lib/drc.ts";
import { excellon, fichiersFabrication, gerberContour, gerberCuivre } from "../../src/lib/gerber.ts";
import { appliquerPropositionCarte, choisirFormat, changerFaces, controlerCarte, doubleFaceConseillee, IMPRESSION, placerEtRouter, routerANouveau, SEUIL_PONTS_DOUBLE_FACE } from "../../src/lib/etape-carte.ts";
import { construireInviteCarte, lireReponseCarte } from "../../src/lib/conseil-carte.ts";
import { cocher } from "../../src/lib/schema.ts";
import { dessinerCarte } from "../../src/lib/dessin-carte.ts";

const lire = (f: string): Projet => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const exemple = () => lire("../../exemples/projet-exemple.json");
const p555 = () => lire("../donnees/projet-555.json");
const erreurs = (p: Projet) => controlerDRC(p).filter((d) => d.niveau === "erreur").map((d) => d.message);

test("empreintes : DIP-8 numérotée en U, LED cathode sur la pastille 1, résistance axiale", () => {
  const d = dip(8);
  assert.deepEqual(d.pastilles.map((x) => [x.n, x.x, Number(x.y.toFixed(2))]), [
    [1, 0, 0], [2, 0, 2.54], [3, 0, 5.08], [4, 0, 7.62], [5, 7.62, 7.62], [6, 7.62, 5.08], [7, 7.62, 2.54], [8, 7.62, 0],
  ]);
  const led: Composant = { ref: "D1", designation: "LED rouge 5 mm", quantite: 1, source: "inventaire", broches: [{ numero: "A", nom: "Anode" }, { numero: "K", nom: "Cathode" }] };
  const e = choisirEmpreinte(led);
  assert.match(e.nom, /LED/);
  const m = brochesVersPastilles(led, e);
  assert.equal(m.get("K")!.n, 1);
  assert.equal(m.get("A")!.n, 2);
  assert.match(choisirEmpreinte({ ref: "R1", designation: "Résistance", quantite: 1, source: "inventaire", broches: [{ numero: "1", nom: "1" }, { numero: "2", nom: "2" }] }).nom, /axiale/);
  assert.equal(choisirEmpreinte({ ref: "J1", designation: "Bornier 3 points", quantite: 1, source: "inventaire", broches: [1, 2, 3].map((n) => ({ numero: String(n), nom: String(n) })) }).pastilles.length, 3);
});

test("empreintes : carte ESP sans cotes = deux rangées de broches, pas une rangée de 10 cm", () => {
  const broches = (n: number) => Array.from({ length: n }, (_, i) => ({ numero: String(i + 1), nom: String(i + 1) }));
  const esp = choisirEmpreinte({ ref: "U1", designation: "Cartes adaptateur à borniers pour ESP8266 (NodeMCU)", quantite: 1, source: "inventaire", broches: broches(38) });
  assert.equal(esp.pastilles.length, 38);
  assert.ok(esp.approx);
  const xs = esp.pastilles.map((p) => p.x);
  assert.equal(Math.max(...xs) - Math.min(...xs), 22.86);
  assert.ok(esp.corps.y1 - esp.corps.y0 < 55);
  // un petit capteur garde sa rangée unique
  const capteur = choisirEmpreinte({ ref: "U2", designation: "Module capteur HC-SR04", quantite: 1, source: "inventaire", broches: broches(4) });
  assert.equal(new Set(capteur.pastilles.map((p) => p.y)).size, 1);
});

test("empreintes : Wemos D1 mini avec les cotes de sa fiche (pas sans écart) = 2 × 8 broches, corps 25,6 × 34,2 mm", () => {
  const broches = Array.from({ length: 16 }, (_, i) => ({ numero: String(i + 1), nom: String(i + 1) }));
  const e = choisirEmpreinte({ ref: "U1", designation: "Cartes Wemos D1 mini (ESP8266)", quantite: 1, source: "inventaire", broches, dimensions: { longueur_mm: 34.2, largeur_mm: 25.6, pas_mm: 2.54 } });
  const xs = e.pastilles.map((p) => p.x);
  assert.equal(new Set(xs).size, 2);
  assert.equal(Math.max(...xs) - Math.min(...xs), 22.86);
  assert.ok(Math.abs(e.corps.x1 - e.corps.x0 - 25.6) < 0.01);
  assert.ok(Math.abs(e.corps.y1 - e.corps.y0 - 34.2) < 0.01);
  assert.ok(e.approx, "écart entre rangées supposé : reste à vérifier");
  // avec l'écart entre rangées dans la fiche, l'empreinte est sûre
  const sure = choisirEmpreinte({ ref: "U1", designation: "Cartes Wemos D1 mini (ESP8266)", quantite: 1, source: "inventaire", broches, dimensions: { longueur_mm: 34.2, largeur_mm: 25.6, pas_mm: 2.54, entraxe_rangees_mm: 22.86 } });
  assert.equal(sure.approx, false);
  assert.ok(Math.abs(sure.corps.y1 - sure.corps.y0 - 34.2) < 0.01);
});

test("placement : tout dans la carte, sans chevauchement", () => {
  const p = p555();
  const r = placerAutomatiquement(p);
  assert.deepEqual(r.horsCarte, []);
  Object.assign(p.carte, { largeur_mm: r.largeur, hauteur_mm: r.hauteur, placements: r.placements });
  const places = composantsPlaces(p);
  assert.equal(places.length, 9);
  for (const q of places) assert.ok(q.boite.x0 >= 0 && q.boite.y0 >= 0 && q.boite.x1 <= r.largeur && q.boite.y1 <= r.hauteur, q.c.ref);
  for (let i = 0; i < places.length; i++)
    for (let j = i + 1; j < places.length; j++) {
      const a = places[i]!.boite;
      const b = places[j]!.boite;
      assert.ok(!(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1), `${places[i]!.c.ref}/${places[j]!.c.ref}`);
    }
});

test("exemple : placé, routé sans pont ni erreur DRC, projet toujours valide", () => {
  const p = exemple();
  const b = placerEtRouter(p);
  assert.equal(b.ponts, 0);
  assert.equal(b.pistes, 3);
  assert.deepEqual(controlerDRC(p), []);
  assert.ok(validerProjet(p).valide, validerProjet(p).erreurs.join(" "));
  assert.ok(p.carte.pistes.every((t) => t.face === "dessous"));
  assert.equal(p.historique.at(-1)?.par, "moteur-navigateur");
});

test("clignotant 555 : routé, sans erreur DRC (les ponts éventuels sont signalés)", () => {
  const p = p555();
  const b = placerEtRouter(p);
  assert.ok(b.ponts <= 2, `${b.ponts} ponts`);
  assert.deepEqual(erreurs(p), []);
  assert.equal(controlerDRC(p).filter((d) => d.message.startsWith("Pont")).length, b.ponts);
  assert.ok(validerProjet(p).valide);
});

test("DRC : écart trop faible, piste coupée, composant hors de la carte", () => {
  const p = exemple();
  placerEtRouter(p);
  const t = p.carte.pistes[0]!;
  // une piste d'un autre net posée sur une pastille
  const autre = p.carte.pistes.find((x) => x.net !== t.net)!;
  p.carte.pistes.push({ net: autre.net, largeur_mm: 0.8, face: "dessous", points: [t.points[0]!, t.points[t.points.length - 1]!] });
  assert.ok(erreurs(p).some((m) => m.includes("trop pr")));
  const q = exemple();
  placerEtRouter(q);
  q.carte.pistes = q.carte.pistes.slice(1);
  assert.ok(erreurs(q).some((m) => m.includes("pas entièrement relié")));
  q.carte.placements[0]!.x = -20;
  assert.ok(erreurs(q).some((m) => m.includes("dépasse du bord")));
});

test("secteur 230 V : nets secteur reconnus, écart de 3 mm exigé", () => {
  const p = exemple();
  p.besoins.contraintes.tension_v = 230;
  p.netlist.nets[0]!.nom = "L";
  assert.ok(netsSecteur(p).has("L"));
  placerEtRouter(p);
  for (const t of p.carte.pistes.filter((x) => x.net === "L")) assert.ok(t.largeur_mm >= 1.5);
  assert.ok(controlerCarte(p).some((c) => c.libelle.includes("Isolement secteur")));
  // pastilles serrées : pas d'erreur imprévue, mais la règle de 3 mm s'applique
  p.carte.regles = { ...p.carte.regles, ecart_secteur_mm: 30 };
  routerANouveau(p);
  assert.ok(erreurs(p).length > 0);
});

test("fichiers Gerber et Excellon bien formés", () => {
  const p = exemple();
  placerEtRouter(p);
  const cu = gerberCuivre(p);
  assert.match(cu, /%FSLAX46Y46\*%/);
  assert.match(cu, /%MOMM\*%/);
  assert.match(cu, /%TF\.FileFunction,Copper,L1,Bot\*%/);
  assert.ok(cu.trimEnd().endsWith("M02*"));
  const definis = new Set([...cu.matchAll(/%ADD(\d+)C,[\d.]+\*%/g)].map((m) => m[1]));
  const utilises = new Set([...cu.matchAll(/^D(\d+)\*$/gm)].map((m) => m[1]));
  for (const d of utilises) assert.ok(definis.has(d), `D${d}`);
  for (const l of cu.split("\n")) if (!l.startsWith("%") && l) assert.match(l, /^(G04 .*|G01|D\d+|X-?\d+Y-?\d+D0[123]|M02)\*$/, l);
  assert.equal((cu.match(/D03\*/g) ?? []).length, composantsPlaces(p).flatMap((q) => q.pastilles).length);
  assert.match(gerberContour(p), /X30000000Y20000000D01\*/);
  const drl = excellon(p);
  assert.match(drl, /^M48\n/);
  assert.match(drl, /METRIC/);
  assert.match(drl, /T1C0\.800/);
  assert.ok(drl.trimEnd().endsWith("M30"));
  assert.equal(fichiersFabrication(p, "x").length, 3);
});

test("conseil de Claude : centres convertis, composant oublié refusé, routage refait", () => {
  const p = exemple();
  placerEtRouter(p);
  assert.match(construireInviteCarte(p), /J1/);
  const rep = (o: unknown) => `Je regroupe tout en ligne.\n\`\`\`json\n${JSON.stringify(o)}\n\`\`\``;
  assert.ok(!lireReponseCarte(rep({ placements: [{ ref: "J1", x: 6, y: 10 }] }), p).ok);
  const r = lireReponseCarte(rep({ largeur_mm: 40, hauteur_mm: 20, placements: [{ ref: "J1", x: 7, y: 10, rotation: 0 }, { ref: "R1", x: 20, y: 10, rotation: 0 }, { ref: "D1", x: 32, y: 10, rotation: 91 }], conseils: ["Mets la LED au bord"] }), p);
  assert.ok(r.ok, r.erreurs.join(" "));
  assert.equal(r.proposition!.placements.find((x) => x.ref === "D1")!.rotation, 90);
  cocher(p, IMPRESSION, true, "carte");
  appliquerPropositionCarte(p, r.proposition!);
  assert.ok(p.carte.largeur_mm! < 40, "format auto : la page recadre la carte de Claude");
  assert.ok(!controlerCarte(p).find((c) => c.manuel === IMPRESSION)!.ok, "l'impression est à refaire");
  assert.ok(p.verifications.some((v) => v.etape === "carte" && v.message === "Mets la LED au bord"));
  const centre = (ref: string) => {
    const q = composantsPlaces(p).find((x) => x.c.ref === ref)!;
    return (q.boite.x0 + q.boite.x1) / 2;
  };
  assert.ok(Math.abs(centre("R1") - centre("J1") - 13) < 1e-3, "positions relatives de Claude gardées");
  // taille fixe : la taille proposée par Claude est ignorée, les positions sont prises telles quelles
  choisirFormat(p, { auto: false, largeur_mm: 50, hauteur_mm: 30, trous_fixation: false });
  appliquerPropositionCarte(p, r.proposition!);
  assert.deepEqual([p.carte.largeur_mm, p.carte.hauteur_mm], [50, 30]);
  assert.ok(Math.abs(centre("R1") - 20) < 1e-6);
});

test("outils géométriques et aperçu SVG", () => {
  assert.equal(distSegments([0, 0], [10, 0], [5, -5], [5, 5]), 0);
  assert.equal(distSegments([0, 0], [10, 0], [0, 3], [10, 3]), 3);
  assert.deepEqual(simplifier([[0, 0], [1, 0], [2, 0], [3, 1], [4, 2]]), [[0, 0], [2, 0], [4, 2]]);
  const p = exemple();
  placerEtRouter(p);
  const svg = dessinerCarte(p, { vue: "dessous" });
  assert.ok(svg.startsWith("<svg") && svg.includes("côté cuivre"));
  assert.equal((svg.match(/class="piste"/g) ?? []).length, 3);
});

test("double face : moins de ponts, pistes du dessus contrôlées, Gerber F_Cu, retour en simple face", () => {
  const p = lire("../../exemples/exemple-2-thermostat-ventilateur.json");
  // l'exemple est enregistré en double face (prêt pour le montage) : on repart de la simple face
  assert.equal(p.carte.faces, 2);
  changerFaces(p, 1);
  const simple = p.carte.ponts?.length ?? 0;
  assert.ok(simple > SEUIL_PONTS_DOUBLE_FACE);
  assert.equal(doubleFaceConseillee(p), true);
  const b = changerFaces(p, 2);
  assert.equal(p.carte.faces, 2);
  assert.ok(b.ponts < simple, `${b.ponts} ponts en double face contre ${simple}`);
  assert.ok(b.dessus > 0);
  assert.equal(doubleFaceConseillee(p), false);
  assert.deepEqual(erreurs(p), []);
  assert.deepEqual(validerProjet(p).erreurs, []);
  const noms = fichiersFabrication(p, "t").map((f) => f.nom);
  assert.ok(noms.includes("t-F_Cu.gbr") && noms.includes("t-B_Cu.gbr"));
  const haut = gerberCuivre(p, "dessus");
  assert.match(haut, /Copper,L1,Top/);
  assert.match(gerberCuivre(p), /Copper,L2,Bot/);
  assert.match(dessinerCarte(p, { vue: "dessus" }), /data-face="dessus"/);
  assert.ok(controlerCarte(p).some((c) => /Double face/.test(c.libelle)));
  // deux pistes de faces différentes peuvent se croiser ; sur la même face, c'est une erreur
  const t = p.carte.pistes.find((x) => x.face === "dessus")!;
  const croise = { ...t, net: "AUTRE_NET_TEST" };
  p.netlist.nets.push({ nom: "AUTRE_NET_TEST", connexions: [] });
  p.carte.pistes.push({ ...croise, face: "dessous" });
  assert.ok(!erreurs(p).some((m) => /AUTRE_NET_TEST.*trop proches|trop proches.*AUTRE_NET_TEST/.test(m) && /Pistes/.test(m) && m.includes(t.net)));
  p.carte.pistes.pop();
  p.carte.pistes.push({ ...croise, face: "dessus" });
  assert.ok(erreurs(p).some((m) => /Pistes/.test(m) && m.includes("AUTRE_NET_TEST") && m.includes(t.net)));
  p.carte.pistes.pop();
  p.netlist.nets.pop();
  changerFaces(p, 1);
  assert.equal(p.carte.pistes.some((x) => x.face === "dessus"), false);
  assert.ok(p.carte.ponts!.length > b.ponts);
});

test("ponts : leurs bouts se soudent dans des trous à part, hors des corps, percés et sans erreur DRC", () => {
  const p = JSON.parse(readFileSync(new URL("../../exemples/exemple-2-thermostat-ventilateur.json", import.meta.url), "utf8")) as Projet;
  const ponts = p.carte.ponts ?? [];
  assert.ok(ponts.length > 0);
  const trous = pastillesPonts(p);
  assert.ok(trous.length >= 6, `${trous.length} trous de pont seulement`);
  const places = composantsPlaces(p);
  const pattes = places.flatMap((q) => q.pastilles);
  for (const t of trous) {
    // jamais sous un corps de composant, jamais sur une patte
    assert.ok(!places.some((q) => t.x > q.boite.x0 && t.x < q.boite.x1 && t.y > q.boite.y0 && t.y < q.boite.y1), `${t.ref}.${t.n} sous un composant`);
    assert.ok(pattes.every((q) => Math.hypot(q.x - t.x, q.y - t.y) > (q.diametre + t.diametre) / 2), `${t.ref}.${t.n} sur une patte`);
  }
  // un bout sans trou à lui reste sur la pastille d'une patte
  for (const [i, x] of ponts.entries())
    for (const [bout, a] of [[x.de, x.trou_de], [x.a, x.trou_a]] as const)
      if (!a) assert.ok(pattes.some((q) => Math.hypot(q.x - bout[0], q.y - bout[1]) < 1e-6), `pont ${i + 1}`);
  assert.deepEqual(controlerDRC(p).filter((d) => d.niveau === "erreur"), []);
  const nbTrous = (excellon(p).match(/^X/gm) ?? []).length;
  assert.equal(nbTrous, pattes.length + trous.length);
  assert.equal(validerProjet(p).valide, true);
});
