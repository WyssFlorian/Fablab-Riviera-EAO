import { test, expect, type Page } from "@playwright/test";
import { ouvrirAvantMontage, ouvrirExemple, reinitialiser, toutDeplier } from "./outils.ts";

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
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  await reinitialiser(page, 6);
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
  // dépannage : la demande à Claude contient le symptôme
  await m.locator('[data-r="symptome"]').fill("La LED ne s'allume pas");
  await m.locator("#depannage").getByText("Voir l'invite").click();
  await expect(m.locator('#depannage [data-r="invite"]')).toHaveValue(/La LED ne s'allume pas/);
  await sansDebord(page);
});

test("retrait des pièces du stock : bouton après la recherche de pièces et après le montage", async ({ page }) => {
  await ouvrirAvantMontage(page, "exemple-2-thermostat-ventilateur.json");
  for (const id of ["#retrait-pieces", "#retrait-montage"]) {
    const r = page.locator(id);
    await expect(r).toContainText("Retrait des pièces du stock");
    await expect(r.getByRole("button", { name: "Confirmer le retrait des pièces du stock" })).toBeVisible();
    await expect(r.locator("input[data-sortie]").first()).toHaveValue(/^[1-9]/);
  }
  // les deux panneaux suivent la liste de l'étape 2 : même nombre de lignes
  await expect(page.locator("#retrait-montage input[data-sortie]")).toHaveCount(await page.locator("#retrait-pieces input[data-sortie]").count());
  await sansDebord(page);
});

test("un exemple ouvert ne propose aucun retrait du stock", async ({ page }) => {
  await ouvrirExemple(page, "Exemple intermédiaire : thermostat");
  for (const id of ["#retrait-pieces", "#retrait-montage"]) {
    const r = page.locator(id);
    await expect(r).toContainText("Projet d'exemple : aucune pièce n'est retirée du stock");
    await expect(r.getByRole("button", { name: "Confirmer le retrait des pièces du stock" })).toHaveCount(0);
  }
  await expect(page.locator('[data-pastille="montage"]')).toHaveAttribute("data-statut", "faite");
});

test("schéma d'implantation à l'étape 5, puis numéroté dans l'ordre de montage à l'étape 6", async ({ page }) => {
  await ouvrirExemple(page, "Exemple intermédiaire : thermostat");
  const cnc = page.locator("#implantation-cnc");
  await expect(cnc.locator("svg .piece-impl").first()).toBeVisible();
  await expect(cnc.locator('svg circle[fill="#1f4e8c"]')).toHaveCount(0);
  await expect(cnc.getByRole("button", { name: /Télécharger le schéma/ })).toBeVisible();
  const m = page.locator("#montage #soudure");
  await expect(m).toContainText("Schéma d'implantation numéroté");
  const n = await m.locator("svg .piece-impl").count();
  expect(n).toBeGreaterThan(5);
  await expect(m.locator('svg circle[fill="#1f4e8c"]')).toHaveCount(n);
  await expect(m.locator(".num-montage").first()).toHaveText(/^\d+$/);
  await sansDebord(page);
});

test("ordre de soudure : valeur et dessin de chaque pièce, ponts décrits par composant et broche", async ({ page }) => {
  await ouvrirExemple(page, "Exemple intermédiaire : thermostat");
  const s = page.locator("#montage #soudure");
  const r1 = s.locator("li", { hasText: "R1 Résistance" }).first();
  await expect(r1.locator(".valeur")).toHaveText("2,2 kΩ");
  await expect(r1.locator(".dessin-piece .vignette svg")).toBeVisible();
  await expect(r1).toContainText("Bagues : rouge, rouge, rouge");
  const pont = s.locator("li", { hasText: "Pont 1 " }).first();
  await expect(pont).toContainText(/broche \S+/);
  await expect(pont).not.toContainText(/\(\d+(\.\d+)? ; /);
  await sansDebord(page);
});
