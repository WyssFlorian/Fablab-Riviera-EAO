import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fuitesInventaire } from "../../src/lib/inventaire-public.ts";
import { reduireInventaire } from "../../src/lib/pieces.ts";

test("la copie publique de l'inventaire ne contient rien sur les achats", () => {
  const inv = JSON.parse(readFileSync(new URL("../../inventaire/inventaire-fablab.json", import.meta.url), "utf8"));
  assert.ok(inv.composants.length > 0);
  assert.deepEqual(fuitesInventaire(inv), []);
});

test("le garde-fou repère une fuite", () => {
  const inv = {
    date: "2026-12-03",
    source: "test",
    composants: [
      { id: "ae-1", nom: "Relais", tiroir: "NL", prix_unitaire: "USD 2" },
      { id: "r-1", nom: "Résistance", tiroir: "A1", reference: "vu sur AliExpress" },
      { id: "r-2", nom: "LED", tiroir: "A2", quantite: "https://exemple.ch/achat" },
    ],
  };
  const f = fuitesInventaire(inv);
  assert.ok(f.some((x) => x.includes("ae-1 : identifiant")));
  assert.ok(f.some((x) => x.includes("prix_unitaire")));
  assert.ok(f.some((x) => /aliexpress/i.test(x)));
  assert.ok(f.some((x) => x.includes("lien dans « quantite »")));
});

test("une source complète réduite ne fuit pas", () => {
  const source = JSON.parse(readFileSync(new URL("../donnees/inventaire-test.json", import.meta.url), "utf8"));
  assert.deepEqual(fuitesInventaire(reduireInventaire(source, "2026-12-03")), []);
});

test("photos de tiroirs : seulement des images publiées, https ou intégrées", () => {
  const base = { date: "2026-12-03", source: "test", composants: [] };
  assert.deepEqual(fuitesInventaire({ ...base, tiroirs: [{ id: "T1", photo: "photos/T1.jpg" }, { id: "T2", nom: "Résistances", photo: "https://exemple.ch/t2.webp" }] }), []);
  const f = fuitesInventaire({ ...base, tiroirs: [{ id: "T3", photo: "javascript:alert(1)" }, { id: "T4", note: "x" }] });
  assert.ok(f.some((x) => x.includes("tiroir T3 : photo non autorisée")));
  assert.ok(f.some((x) => x.includes("tiroir T4 : champ non autorisé « note »")));
});

test("photos et repères : tiroirs gardés, privés sans photo, repères seulement sur une photo publiée", () => {
  const source = {
    composants: [
      { id: "a", nom: "Résistance", tiroir: "T2", repere: { x: 12.345, y: 20, precision: "case", maj: "2026-12-03" } },
      { id: "b", nom: "Transistor", tiroir: "P1", repere: { x: 10, y: 10, precision: "manuel" } },
      { id: "c", nom: "Pince", tiroir: "T6", repere: { x: 5, y: 5 } },
      { id: "d", nom: "Relais", tiroir: "T1", repere: { x: 140, y: 5 } },
      { id: "ae-1", nom: "Module", tiroir: "NL", repere: null },
    ],
    tiroirs: [
      { id: "T2", libelle: "Passifs", ordre: 4, photo: "tiroir-t2.jpg" },
      { id: "T1", libelle: "Actifs", ordre: 3, photo: "tiroir-t1.jpg" },
      { id: "P1", libelle: "Privé", ordre: 1, photo: "tiroir-p1.jpg", prive: true },
      { id: "T6", libelle: "Outils", ordre: 8, photo: "tiroir-t6.jpg" },
      { id: "NL", libelle: "Non localisé", ordre: 99, photo: "" },
    ],
  };
  const dispo = new Set(["tiroir-t1.jpg", "tiroir-t2.jpg", "tiroir-p1.jpg"]);
  const sansPrive = reduireInventaire(source, "2026-12-04", undefined, { tiroirsGardes: new Set(["T1", "T2"]), photosDisponibles: dispo });
  assert.deepEqual(sansPrive.composants.map((f) => f.id), ["a", "d", "nl-1"]);
  const sansListe = reduireInventaire(source, "2026-12-04", undefined, { photosDisponibles: dispo });
  assert.deepEqual(sansListe.tiroirs?.find((t) => t.id === "P1"), { id: "P1", nom: "Privé" }, "privé sans liste : pas de photo");
  const avert = "Tiroir privé : demander avant de prendre un article.";
  const inv = reduireInventaire(source, "2026-12-04", undefined, { tiroirsGardes: new Set(["T1", "T2", "P1"]), photosDisponibles: dispo, avertissementPrive: avert });
  assert.deepEqual(inv.composants.map((f) => f.id), ["a", "b", "d", "nl-1"]);
  assert.deepEqual(inv.tiroirs, [
    { id: "P1", nom: "Privé", avertissement: avert, photo: "photos/tiroir-p1.jpg" },
    { id: "T1", nom: "Actifs", photo: "photos/tiroir-t1.jpg" },
    { id: "T2", nom: "Passifs", photo: "photos/tiroir-t2.jpg" },
    { id: "NL", nom: "Non localisé" },
  ]);
  assert.deepEqual(inv.composants[0]!.repere, { x: 12.3, y: 20, precision: "case" });
  assert.deepEqual(inv.composants[1]!.repere, { x: 10, y: 10, precision: "manuel" }, "tiroir privé gardé : repère publié");
  assert.equal(sansListe.composants.find((f) => f.id === "b")!.repere, undefined, "tiroir privé non listé : pas de repère");
  assert.equal(inv.composants[2]!.repere, undefined, "repère hors de la photo ignoré");
  assert.deepEqual(fuitesInventaire(inv), []);
});

test("photo absente du site : tiroir publié sans photo ni repère", () => {
  const inv = reduireInventaire(
    { composants: [{ id: "a", nom: "R", tiroir: "T2", repere: { x: 1, y: 1 } }], tiroirs: [{ id: "T2", photo: "tiroir-t2.jpg" }] },
    "2026-12-04",
    undefined,
    { photosDisponibles: new Set() },
  );
  assert.deepEqual(inv.tiroirs, [{ id: "T2" }]);
  assert.equal(inv.composants[0]!.repere, undefined);
});

test("le garde-fou refuse un repère mal formé", () => {
  const base = { date: "2026-12-04", source: "test" };
  const f = fuitesInventaire({
    ...base,
    composants: [
      { id: "a", nom: "R", famille: "x", tiroir: "T2", repere: { x: 10, y: 200 } },
      { id: "b", nom: "R", famille: "x", tiroir: "T2", repere: { x: 10, y: 10, maj: "2026-12-03" } },
      { id: "c", nom: "R", famille: "x", tiroir: "T2", repere: { x: 10, y: 10, precision: "devinée" } },
      { id: "d", nom: "R", famille: "x", tiroir: "T2", repere: "R1-C1" },
    ],
  });
  assert.ok(f.some((x) => x.includes("a : repère hors de la photo")));
  assert.ok(f.some((x) => x.includes("b : champ non autorisé « repere.maj »")));
  assert.ok(f.some((x) => x.includes("c : précision de repère inconnue")));
  assert.ok(f.some((x) => x.includes("d : repère illisible")));
});

test("copie publiée : chaque photo citée est dans public/photos, aucune photo en trop, repères sur tiroirs photographiés", () => {
  const inv = JSON.parse(readFileSync(new URL("../../inventaire/inventaire-fablab.json", import.meta.url), "utf8"));
  const dossier = new URL("../../public/photos/", import.meta.url);
  const fichiers = new Set(existsSync(dossier) ? readdirSync(dossier) : []);
  const citees = new Set<string>();
  for (const t of inv.tiroirs ?? []) {
    if (!t.photo) continue;
    assert.match(t.photo, /^photos\/tiroir-[a-z0-9-]+\.(jpe?g|png|webp)$/);
    const nom = t.photo.replace(/^photos\//, "");
    assert.ok(fichiers.has(nom), `photo manquante : ${nom}`);
    citees.add(nom);
  }
  for (const f of fichiers) assert.ok(citees.has(f), `photo publiée sans tiroir dans la copie : ${f}`);
  const avecPhoto = new Set((inv.tiroirs ?? []).filter((t: { photo?: string }) => t.photo).map((t: { id: string }) => t.id));
  for (const c of inv.composants) if (c.repere) assert.ok(avecPhoto.has(c.tiroir), `${c.id} : repère sans photo de tiroir`);
});

test("vignettes : seul un SVG de 72 × 32 sans script ni lien est publié, rien d'autre n'est recopié", () => {
  const svg = '<svg viewBox="0 0 72 32" aria-hidden="true"><rect x="1" y="1" width="2" height="2" fill="#111"/><text x="5" y="9" font-size="5">LM358N</text></svg>';
  const fiche = { id: "a", nom: "R", famille: "x", tiroir: "T2" };
  const inv = reduireInventaire({
    composants: [
      { ...fiche, vignette: { svg, texte: "Boîtier DIP-8", code: "104", note: "privé" } },
      { ...fiche, id: "b", vignette: { svg: svg.replace("<rect", "<script>x</script><rect"), texte: "t" } },
      { ...fiche, id: "c", vignette: { svg: svg.replace('fill="#111"', 'href="https://x.ch"'), texte: "t" } },
      { ...fiche, id: "d", vignette: { svg: svg.replace('viewBox="0 0 72 32"', 'viewBox="0 0 10 10"'), texte: "t" } },
      { ...fiche, id: "e", vignette: { svg: svg.replace("<rect", '<rect onclick="x()"'), texte: "t" } },
    ],
  }, "2026-12-05");
  assert.deepEqual(inv.composants[0]!.vignette, { svg, texte: "Boîtier DIP-8", code: "104" });
  for (const f of inv.composants.slice(1)) assert.equal(f.vignette, undefined, f.id);
  assert.deepEqual(fuitesInventaire(inv), []);
  const mauvais = fuitesInventaire({ date: "x", source: "x", composants: [{ ...fiche, vignette: { svg, texte: "t", note: "privé" } }, { ...fiche, id: "z", vignette: { svg: "<svg/>", texte: "t" } }] });
  assert.equal(mauvais.filter((x) => x.includes("vignette illisible")).length, 2);
});

test("un prix exact dans « valeur » n'est jamais publié", () => {
  const source = { composants: [
    { id: "ae-1", nom: "Régulateur", tiroir: "NL", valeur: "0.02", prix_unitaire: "CHF 0.84" },
    { id: "ae-2", nom: "Boîtiers", tiroir: "NL", valeur: "4", prix_unitaire: "CHF 1.66" },
    { id: "cmd-3", nom: "Jack", tiroir: "NL", valeur: "0,08" },
    { id: "t1-4", nom: "Condensateur", tiroir: "T1", valeur: "104" },
    { id: "t1-5", nom: "Régulateur", tiroir: "T1", valeur: "5.94" },
    { id: "t1-6", nom: "Résistance", tiroir: "T1", valeur: "4,7 kΩ" },
  ] };
  const pub = reduireInventaire(source, "2026-12-20");
  const par = Object.fromEntries(pub.composants.map((f) => [f.id, f.valeur]));
  assert.equal(par["nl-1"], undefined);
  assert.equal(par["nl-2"], undefined);
  assert.equal(par["cmd-3"], undefined);
  assert.equal(par["t1-4"], "104");
  assert.equal(par["t1-5"], undefined);
  assert.equal(par["t1-6"], "4,7 kΩ");
  assert.equal(pub.composants.find((f) => f.id === "nl-1")!.prix_estimatif_chf, 0.85);
  assert.deepEqual(fuitesInventaire(pub), []);
  assert.ok(fuitesInventaire({ date: "x", source: "x", composants: [{ id: "nl-9", nom: "x", tiroir: "NL", valeur: "0,17" }] }).some((x) => x.includes("prix exact")));
});
