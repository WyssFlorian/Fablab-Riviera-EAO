import { test, expect, type Page } from "@playwright/test";

async function sansDebord(page: Page) {
  const debord = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("eao.guide-vu", "oui"));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto("/");
});

test("étape 6 : ordre de soudure, contrôles, mise sous tension débloquée, sortie de stock", async ({ page }) => {
  await page.getByRole("button", { name: "Exemple simple : témoin LED" }).click();
  const m = page.locator("#montage");
  await expect(m.locator("#soudure")).toContainText("Ordre de soudure");
  await expect(m.locator("#soudure")).toContainText("R1");
  // mise sous tension verrouillée tant que les contrôles ne sont pas cochés
  await expect(m.locator("#tension")).toContainText("Avant de brancher, il reste");
  await expect(m.locator("#tension input[type=checkbox]").first()).toBeDisabled();
  const n = await m.locator("#controles-montage input[type=checkbox]").count();
  for (let i = 0; i < n; i++) await page.locator("#montage #controles-montage input[type=checkbox]").nth(i).check();
  await expect(m.locator("#tension")).toContainText("tu peux passer à la mise sous tension");
  await expect(m.locator("#tension input[type=checkbox]").first()).toBeEnabled();
  // sortie de stock : la page n'a pas de relais en test, on télécharge le fichier
  await expect(m.locator("#sortie-stock")).toContainText("Sortie de stock");
  // dépannage : la demande à Claude contient le symptôme
  await m.locator('[data-r="symptome"]').fill("La LED ne s'allume pas");
  await m.locator("#depannage").getByText("Voir l'invite").click();
  await expect(m.locator('#depannage [data-r="invite"]')).toHaveValue(/La LED ne s'allume pas/);
  await sansDebord(page);
});
