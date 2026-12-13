import { test, expect, type Page } from "@playwright/test";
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
  await page.getByRole("button", { name: "Exemple Arduino : réveil lever de soleil" }).click();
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
  await page.getByRole("button", { name: "Exemple Arduino : réveil lever de soleil" }).click();
  const b = page.locator("#boitier");
  await b.getByLabel("Acheter un boîtier du commerce").check();
  await b.getByLabel("J'ai mesuré ma carte montée au pied à coulisse").check();
  await expect(b.locator("#boitier-commerce")).toContainText("au moins 84 × 64 ×");
  await expect(b.locator("#boitier-commerce")).toContainText("Ouvertures à percer");
  await sansDebord(page);
});

test("étape 8 : sortie de câble en encoche, cotes à vérifier en orange avec lien vers la fiche", async ({ page }) => {
  await page.getByRole("button", { name: "Exemple Arduino : réveil lever de soleil" }).click();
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
  await page.getByRole("button", { name: "Exemple simple : témoin LED" }).click();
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
