import { test, expect } from "@playwright/test";
import { ouvrirExemple, toutDeplier, modeConfirme } from "./outils.ts";

test.beforeEach(async ({ page }) => {
  // Le guide d'accueil s'ouvre à la première visite : on le considère comme déjà vu (testé dans guide.spec.ts).
  await page.addInitScript(() => localStorage.setItem("eao.guide-vu", "oui"));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto("/");
});

test("étape 5 : G-code Wegstr calculé, trajets affichés, fichiers téléchargés, réglages modifiables", async ({ page }) => {
  await modeConfirme(page);
  const z = page.locator("#cnc");
  await expect(z).toContainText("Crée ou ouvre un projet");
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  await expect(z.getByRole("button", { name: /-1-isolation\.nc$/ })).toBeVisible();
  await expect(z.getByRole("button", { name: /-3-detourage\.nc$/ })).toBeVisible();
  await expect(z.locator(".carte-svg svg path").first()).toBeAttached();
  const dl = page.waitForEvent("download");
  await z.getByRole("button", { name: /-1-isolation\.nc$/ }).click();
  const fichier = await dl;
  expect(fichier.suggestedFilename()).toMatch(/-1-isolation\.nc$/);
  const contenu = await (await import("node:fs/promises")).readFile((await fichier.path())!, "utf8");
  expect(contenu.startsWith("G0 Z2.00\nM3\n")).toBe(true);
  expect(contenu).not.toMatch(/G21|G90|\(/);
  await z.getByRole("button", { name: "Voir les trajets" }).last().click();
  await expect(z.locator("h3").filter({ hasText: "Trajets" })).toContainText("detourage");
  await z.getByLabel("Avance (mm/min, 170 au plus)").fill("90");
  await z.getByLabel("Avance (mm/min, 170 au plus)").dispatchEvent("change");
  await expect(z.getByRole("button", { name: "Revenir aux valeurs éprouvées" })).toBeEnabled();
  await z.getByLabel("Avance (mm/min, 170 au plus)").fill("400");
  await z.getByLabel("Avance (mm/min, 170 au plus)").dispatchEvent("change");
  await expect(z.locator('[data-r="msg-reglages"]')).toContainText("entre");
  await z.getByLabel("Plaque collée à plat sur la martyre, cuivre en haut").check();
  await expect(z.getByLabel("Plaque collée à plat sur la martyre, cuivre en haut")).toBeChecked();
  const debord = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
});
