import { test, expect, type Page } from "@playwright/test";
import { ouvrirExemple, toutDeplier, reinitialiser, modeConfirme } from "./outils.ts";
import { readFileSync } from "node:fs";

async function sansDebord(page: Page) {
  const debord = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("eao.guide-vu", "oui"));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto("/");
});

test("étape 8 : mesures d'abord, esquisse déplaçable, aperçu 3D et fichier 3MF", async ({ page }) => {
  await ouvrirExemple(page, "Exemple Arduino : réveil lever de soleil");
  await reinitialiser(page, 8);
  const b = page.locator("#boitier");
  await b.getByLabel("Imprimer en 3D").check();
  await expect(b).toContainText("Mesure d'abord ta carte montée");
  await expect(b.locator("#boitier-esquisse")).toHaveCount(0);
  await b.locator('[data-mesure="dessus_mm"]').fill("18");
  await b.locator('[data-mesure="dessus_mm"]').blur();
  await b.getByLabel("J'ai mesuré ma carte montée au pied à coulisse").check();
  await expect(b.locator("#boitier-esquisse")).toContainText("Boîtier de");
  await expect(b.locator('[data-glisser]')).toHaveCount(7);
  await expect(b.locator("#boitier-esquisse")).toContainText("La prise USB de U1");
  // glisser le bouton SW1 vers la droite sur le couvercle
  const sw1 = b.locator('[data-face-svg="dessus"] [data-glisser]').filter({ hasText: "SW1" });
  const x0 = Number(await b.locator('tr[data-ligne] input[data-cle="x_mm"]').nth(3).inputValue());
  await sw1.scrollIntoViewIfNeeded();
  const boite = (await sw1.boundingBox())!;
  await page.mouse.move(boite.x + boite.width / 2, boite.y + boite.height / 2);
  await page.mouse.down();
  await page.mouse.move(boite.x + boite.width / 2 + 20, boite.y + boite.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => Number(await b.locator('tr[data-ligne] input[data-cle="x_mm"]').nth(3).inputValue())).toBeGreaterThan(x0);
  await expect(b.locator(".apercu-3d svg polygon").first()).toBeVisible();
  const telechargement = page.waitForEvent("download");
  await b.getByRole("button", { name: "Télécharger le fichier 3MF (fond et couvercle)" }).click();
  const d = await telechargement;
  expect(d.suggestedFilename()).toMatch(/^Fablab-Riviera-boitier-.*\.3mf$/);
  const octets = readFileSync((await d.path())!);
  expect(octets.readUInt32LE(0)).toBe(0x04034b50);
  expect(octets.toString("latin1")).toContain("3D/3dmodel.model");
  const modifiable = page.waitForEvent("download");
  await b.getByRole("button", { name: "Télécharger le boîtier modifiable (STEP pour Fusion 360, STL pour Tinkercad)" }).click();
  const m = await modifiable;
  expect(m.suggestedFilename()).toMatch(/^Fablab-Riviera-boitier-.*-modifiable\.zip$/);
  const z = readFileSync((await m.path())!).toString("latin1");
  expect(z).toContain("-fond.step");
  expect(z).toContain("-couvercle.stl");
  await sansDebord(page);
});

test("étape 8 : boîtier du commerce, dimensions intérieures à chercher", async ({ page }) => {
  await ouvrirExemple(page, "Exemple Arduino : réveil lever de soleil");
  const b = page.locator("#boitier");
  await b.getByLabel("Acheter un boîtier du commerce").check();
  await b.getByLabel("J'ai mesuré ma carte montée au pied à coulisse").check();
  await expect(b.locator("#boitier-commerce")).toContainText("au moins 84 × 64 ×");
  await expect(b.locator("#boitier-commerce")).toContainText("Ouvertures à percer");
  await sansDebord(page);
});

test("étape 8 : sortie de câble en encoche, cotes à vérifier en orange avec lien vers la fiche", async ({ page }) => {
  await modeConfirme(page);
  await ouvrirExemple(page, "Exemple Arduino : réveil lever de soleil");
  const b = page.locator("#boitier");
  await b.getByLabel("Imprimer en 3D").check();
  await b.getByLabel("J'ai mesuré ma carte montée au pied à coulisse").check();
  const ligne = b.locator("tr[data-ligne]").filter({ has: page.locator('select[data-cle="sortie"] option[selected][value="presse_etoupe"]') });
  await expect(ligne).toHaveCount(1);
  await ligne.locator('select[data-cle="sortie"]').selectOption("encoche");
  await expect(b.locator("#boitier-apercu")).toContainText("encoche de 5,6 mm");
  await expect(b.locator(".ouverture-boitier.a-verifier").first()).toBeVisible();
  await expect(b.locator("#boitier-esquisse .a-verifier-liste")).toContainText("Compléter la fiche de U3");
  await b.locator("#boitier-esquisse .a-verifier-liste").getByRole("link", { name: "Compléter la fiche de U3" }).click();
  await expect(page.locator("dialog.fenetre-complement")).toBeVisible();
  await expect(page.locator("dialog.fenetre-complement")).toContainText("Compléter U3");
  await page.keyboard.press("Escape");
  await expect(page.locator("#montage .a-verifier-liste")).toContainText("Compléter la fiche de");
  await sansDebord(page);
});

test("étape 8 : grille et alignement, vue des composants en 3D, réagencement de la carte", async ({ page }) => {
  await modeConfirme(page);
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  const b = page.locator("#boitier");
  await b.getByLabel("Imprimer en 3D").check();
  await b.getByLabel("J'ai mesuré ma carte montée au pied à coulisse").check();
  await expect(b.locator(".grille-esquisse").first()).toBeAttached();
  // choisir la LED dans le tableau, puis l'aligner au milieu du couvercle
  const ligne = b.locator("tr[data-ligne]").filter({ has: page.locator('input[value*="LED"]') });
  await ligne.locator('input[data-cle="nom"]').focus();
  await expect(b.locator(".outils-esquisse")).toContainText("Aligner « Trou du support de LED D1 »");
  await b.getByRole("button", { name: "Milieu", exact: true }).click();
  const largeur = Number((await b.locator('[data-face-svg="dessus"]').getAttribute("data-largeur"))!);
  await expect.poll(async () => Number(await b.locator("tr[data-ligne]").filter({ has: page.locator('input[value*="LED"]') }).locator('input[data-cle="x_mm"]').inputValue())).toBeCloseTo(largeur / 2, 1);
  // vue des composants
  await b.getByRole("button", { name: "Voir les composants en 3D" }).click();
  await expect(b.locator("#boitier-composants svg polygon").first()).toBeVisible();
  await expect(b.locator("#boitier-composants")).toContainText("Aucune pièce ne se touche");
  // réagencer : deux clics
  await b.getByRole("button", { name: "Réagencer la carte d'après le boîtier" }).click();
  await expect(b.locator(".reagencer")).toContainText("Si ta carte est déjà gravée ou soudée");
  await b.getByRole("button", { name: "Confirmer : réagencer la carte et refaire les étapes 4 à 6" }).click();
  await expect(b.locator(".reagencer .message.succes")).toContainText("Carte réagencée", { timeout: 20000 });
  await sansDebord(page);
});

test("étape 8 : forme particulière générée (galet, pupitre) et instructions pour Claude", async ({ page }) => {
  await ouvrirExemple(page, "Exemple Arduino : réveil lever de soleil");
  const b = page.locator("#boitier");
  await b.getByLabel("Imprimer en 3D").check();
  await b.getByLabel("J'ai mesuré ma carte montée au pied à coulisse").check();
  const taille = async () => (await b.locator("#boitier-esquisse p").first().textContent()) ?? "";
  const avant = await taille();
  await b.getByLabel("Forme particulière").check();
  await b.getByLabel("Décris la forme voulue (pupitre incliné, galet, forme d'un objet…)").fill("Galet");
  await b.getByLabel("Décris la forme voulue (pupitre incliné, galet, forme d'un objet…)").blur();
  await expect(b.locator('[data-r="modele-forme"]')).toHaveValue("galet");
  await expect(b.locator("#boitier-forme")).toContainText("dessus bombé");
  await expect.poll(taille).not.toBe(avant);
  await expect(b.getByLabel("Arrondi du dessus (mm)")).toBeVisible();
  await expect(b).toContainText("Galet : le couvercle bombé s'imprime à l'envers sans support");
  await b.locator('[data-r="modele-forme"]').selectOption("pupitre");
  await expect(b.locator("#boitier-esquisse")).toContainText("sur un socle incliné à 15°");
  // instructions supplémentaires : ajoutées à l'invite du boîtier
  await b.getByLabel("Tes instructions pour régénérer l'étape").fill("mets le bouton SW1 au centre du dessus");
  await b.getByRole("button", { name: "Régénérer l'étape avec ces instructions" }).click();
  const zone = b.locator('[data-r="dialogue-boitier"]');
  await expect(zone).toContainText("Régénérer le boîtier avec Claude");
  await expect(zone.locator('[data-r="invite"]')).toHaveValue(/mets le bouton SW1 au centre du dessus/);
  // basculer la vue 3D vers le haut et vers le bas (Florian, 13.12.2026)
  const svg = async () => (await b.locator("#boitier-apercu .apercu-3d").innerHTML()).length;
  const av = await svg();
  await b.getByRole("button", { name: "Tourner le boîtier vers le bas (voir plus par-dessous)" }).click();
  await b.getByRole("button", { name: "Tourner le boîtier vers le bas (voir plus par-dessous)" }).click();
  await expect.poll(svg).not.toBe(av);
  for (let i = 0; i < 5; i++) await b.getByRole("button", { name: "Tourner le boîtier vers le haut (voir plus par-dessus)" }).click();
  await expect(b.getByRole("button", { name: "Tourner le boîtier vers le haut (voir plus par-dessus)" })).toBeDisabled();
  await sansDebord(page);
});

test("instructions supplémentaires à la fin des étapes 2, 3, 4, 7 et 8", async ({ page }) => {
  await ouvrirExemple(page, "Exemple Arduino : réveil lever de soleil");
  await page.locator("#boitier").getByLabel("Imprimer en 3D").check();
  await page.locator("#boitier").getByLabel("J'ai mesuré ma carte montée au pied à coulisse").check();
  for (const [id, etape] of [["#pieces", "pieces"], ["#schema", "schema"], ["#carte", "carte"], ["#programmation", "programmation"], ["#boitier", "boitier"]])
    await expect(page.locator(`${id} [data-instructions="${etape}"]`)).toHaveCount(1);
  const s = page.locator("#schema");
  await s.getByLabel("Tes instructions pour régénérer l'étape").fill("ajoute une LED témoin d'alimentation");
  await s.getByRole("button", { name: "Régénérer l'étape avec ces instructions" }).click();
  await expect(s.locator("#dialogue-schema [data-r='invite']")).toHaveValue(/ajoute une LED témoin d'alimentation/);
  await sansDebord(page);
});

test("étape 8 : le galet du témoin LED se ferme par clips, le membre peut choisir les vis", async ({ page }) => {
  await modeConfirme(page);
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  const b = page.locator("#boitier");
  await expect(b.locator('[data-r="fermeture"]')).toContainText("2 clips");
  await expect(b).toContainText("pousse chaque crochet par sa fenêtre");
  await b.locator('[data-r="fermeture-choix"]').selectOption("vis");
  await expect(b.locator('[data-r="fermeture"]')).toContainText("4 vis");
  await expect(b).toContainText("4 inserts laiton");
  await sansDebord(page);
});

test("fiche de façade : dessin technique coté dans « Compléter », la cote saisie efface l'orange", async ({ page }) => {
  await ouvrirExemple(page, "Exemple intermédiaire : thermostat");
  const b = page.locator("#boitier");
  const liste = b.locator("#boitier-esquisse .a-verifier-liste");
  await expect(liste).toContainText("cotes de façade à compléter");
  await liste.getByRole("link", { name: "Compléter la fiche de RV1" }).click();
  const fen = page.locator("dialog.fenetre-complement");
  await expect(fen).toBeVisible();
  const dessin = fen.locator("svg.dessin-facade");
  await expect(dessin).toBeVisible();
  await expect(dessin).toContainText("Vue de face");
  await expect(dessin.locator('[data-cote="decoupe_diametre_mm"]')).toHaveClass(/a-confirmer/);
  await expect(fen.locator('[data-facade="decoupe_diametre_mm"]')).toHaveAttribute("placeholder", "≈ 7.2");
  await fen.locator('[data-facade="decoupe_diametre_mm"]').fill("7.4");
  await fen.locator('[data-facade="profondeur_mm"]').fill("19");
  await expect(dessin.locator('[data-cote="decoupe_diametre_mm"]')).toHaveClass(/connue/);
  await expect(dessin.locator('[data-cote="decoupe_diametre_mm"]')).toContainText("7,4");
  const debord = await fen.evaluate((d) => d.scrollWidth - d.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
  await fen.locator('[data-r="enregistrer"]').click();
  await expect(fen).toBeHidden();
  await expect(liste.getByRole("link", { name: "Compléter la fiche de RV1" })).toHaveCount(0);
  await sansDebord(page);
});

test("esquisse à la forme réelle : pupitre posé sur son socle, galet bombé", async ({ page }) => {
  await ouvrirExemple(page, "Exemple intermédiaire : thermostat");
  const b = page.locator("#boitier-esquisse");
  await expect(b.locator('figure[data-face="dessus"] figcaption')).toContainText("incliné à 15° vers toi");
  for (const f of ["avant", "arriere", "gauche", "droite"]) await expect(b.locator(`[data-face-svg="${f}"] .face-socle`)).toHaveCount(1);
  await expect(b.locator('[data-face-svg="gauche"] g.vue-face')).toHaveAttribute("transform", /rotate\(/);
  await expect(b.locator('[data-face-svg="avant"] g.vue-face')).not.toHaveAttribute("transform", /.*/);
  await sansDebord(page);
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  await expect(b.locator('[data-face-svg="avant"] .face-forme')).toHaveCount(1);
  await expect(b.locator('figure[data-face="avant"] figcaption')).toContainText("sous le dessus bombé");
});

test("étape 8.3 : « Actualiser ma demande » applique la description modifiée de la forme", async ({ page }) => {
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  const f = page.locator("#boitier-forme");
  await expect(f.locator('[data-r="modele-forme"]')).toHaveValue("galet");
  await f.locator('[data-r="forme-demandee"]').fill("Un petit pupitre incliné vers moi");
  await f.getByRole("button", { name: "Actualiser ma demande" }).click();
  await expect(f.locator('[data-r="msg-forme"]')).toContainText("Pupitre incliné");
  await expect(f.locator('[data-r="modele-forme"]')).toHaveValue("pupitre");
  await expect(page.locator('[data-face-svg="gauche"] .face-socle')).toHaveCount(1);
  await sansDebord(page);
});
