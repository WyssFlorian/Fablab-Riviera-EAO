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

test("étape 7 : réveil Arduino Nano, broches du schéma, test de vie, programme collé gardé", async ({ page }) => {
  await page.getByRole("button", { name: "Exemple Arduino : réveil lever de soleil" }).click();
  const prog = page.locator("#programmation");
  await expect(prog.locator("#prog-ide")).toContainText("Arduino Nano");
  await expect(prog.locator("#prog-broches tbody tr")).toHaveCount(9);
  await expect(prog.locator("#prog-broches")).toContainText("PIN_RUBAN");
  await expect(prog.locator('[data-r="code-test"]')).toHaveValue(/pinMode\(PIN_BTN_REGLAGE, INPUT_PULLUP\)/);
  await expect(prog.locator("#prog-tests input[type=checkbox]")).toHaveCount(6);
  // programme collé par le membre : gardé dans le projet, broche fausse signalée
  const zone = prog.locator('[data-r="code-complet"]');
  await zone.fill("const uint8_t PIN_RUBAN = 8;\nvoid setup() {}\nvoid loop() {}");
  await zone.blur();
  await expect(prog.locator('[data-r="msg-prog"]')).toContainText("PIN_RUBAN vaut 8");
  await expect(prog.locator('[data-r="telecharger-complet"]')).toBeEnabled();
  await sansDebord(page);
});

test("étape 7 : rien à programmer sans microcontrôleur", async ({ page }) => {
  await page.getByRole("button", { name: "Exemple simple : témoin LED" }).click();
  await expect(page.locator("#programmation")).toContainText("rien à programmer");
});
