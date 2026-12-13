import { test, expect, type Page } from "@playwright/test";
import { ouvrirExemple, reinitialiser, modeConfirme } from "./outils.ts";

async function sansDebord(page: Page) {
  const debord = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("eao.guide-vu", "oui"));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto("/");
});

test("débutant : une seule action guidée à l'étape en cours, avec un bouton qui y amène", async ({ page }) => {
  const guide = page.locator("[data-guide]:not([hidden])");
  await expect(guide).toHaveCount(1);
  await expect(guide).toContainText("Nouveau projet");
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  await reinitialiser(page, 4);
  await expect(guide).toHaveCount(1);
  await expect(page.locator('[data-guide="carte"]')).toContainText("Placer et router");
  await page.locator('[data-guide="carte"] [data-guide-cible]').click();
  await expect(page.locator('#carte [data-r="placer"]')).toBeFocused();
  await sansDebord(page);
  await modeConfirme(page);
  await expect(page.locator("[data-guide]:not([hidden])")).toHaveCount(0);
});

test("débutant : réglages avancés masqués ; confirmé : menus Personnaliser ouverts, explications masquées", async ({ page }) => {
  await ouvrirExemple(page, "Exemple Arduino : réveil lever de soleil");
  const carte = page.locator("#carte");
  await expect(carte.locator('[data-r="perso-gravure"]')).toBeHidden();
  await expect(carte.locator('[data-r="router"]')).toBeHidden();
  await expect(page.locator("#reglages-cnc")).toBeHidden();
  await expect(page.locator("#boitier .outils-esquisse")).toBeHidden();
  await expect(page.locator("#programmation .explication").first()).toBeVisible();
  await modeConfirme(page);
  await expect(carte.locator('[data-r="perso-gravure"]')).toHaveAttribute("open", "");
  await expect(carte.locator('[data-r="profil"]')).toHaveValue("standard");
  await carte.locator('[data-r="profil"]').selectOption("robuste");
  await expect(carte.locator('[data-regle="piste_mm"]')).toHaveValue("1");
  await expect(page.locator("#reglages-cnc")).toHaveAttribute("open", "");
  await expect(page.locator("#boitier .outils-esquisse")).toBeVisible();
  await expect(page.locator("#programmation .explication").first()).toBeHidden();
  await sansDebord(page);
});
