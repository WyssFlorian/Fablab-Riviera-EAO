import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
});

test("le guide s'ouvre à la première visite seulement, puis se rouvre par le bouton", async ({ page }) => {
  await page.goto("/");
  const guide = page.locator("dialog.fenetre-guide");
  await expect(guide).toBeVisible();
  await expect(guide.getByRole("heading")).toHaveText("Salut, moi c'est Ledo !");
  await expect(guide.locator(".mascotte")).toBeVisible();
  await expect(guide).toContainText("Guide · 1 sur 11");

  // On parcourt tous les slides jusqu'au dernier, sans débordement.
  for (let n = 2; n <= 11; n++) {
    await guide.getByRole("button", { name: "Suivant" }).click();
    await expect(guide).toContainText(`Guide · ${n} sur 11`);
    const boite = (await guide.boundingBox())!;
    expect(boite.x).toBeGreaterThanOrEqual(0);
    expect(boite.x + boite.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  await expect(guide.getByRole("heading")).toHaveText("À toi de jouer !");
  await guide.getByRole("button", { name: "Précédent" }).click();
  await expect(guide).toContainText("Guide · 10 sur 11");
  await guide.getByRole("button", { name: /Page 11/ }).click();
  await guide.getByRole("button", { name: "C'est parti !" }).click();
  await expect(guide).toHaveCount(0);

  await page.reload();
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.locator("dialog.fenetre-guide")).toHaveCount(0);

  await page.getByRole("button", { name: "Revoir le guide" }).click();
  await expect(guide).toBeVisible();
  await guide.getByRole("button", { name: "Passer le guide" }).click();
  await expect(guide).toHaveCount(0);
  const debord = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
});

test("chaque étape a un encadré « Comment ça marche ? »", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("eao.guide-vu", "oui"));
  await page.goto("/");
  for (const id of ["pre-etude", "pieces", "schema", "carte", "cnc", "montage", "programmation", "boitier"]) {
    await expect(page.locator(`details.aide[data-aide="${id}"]`)).toHaveCount(1);
  }
  const aide = page.locator('details.aide[data-aide="carte"]');
  await expect(aide.locator("ol")).toBeHidden();
  await aide.locator("summary").click();
  await expect(aide).toContainText("double face");
});
