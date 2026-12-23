// Vitesse : une case cochée ne redessine que son étape, le placement ne fige pas la page.
import { test, expect } from "@playwright/test";
import { ouvrirExemple } from "./outils.ts";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("eao.guide-vu", "oui"));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto("/");
});

test("cocher une case ne redessine que son étape, et reste rapide", async ({ page }) => {
  await ouvrirExemple(page, "Exemple intermédiaire : thermostat");
  const caseMontage = page.locator("#montage input[data-coche]").first();
  await expect(caseMontage).toBeVisible();
  // repère posé dans les autres étapes : il disparaît si elles sont redessinées
  await page.evaluate(() => {
    for (const id of ["pieces", "schema", "carte", "cnc", "boitier"]) document.querySelector(`#${id} > *`)!.setAttribute("data-temoin", id);
  });
  const ms = await page.evaluate(() => {
    const t = performance.now();
    document.querySelector<HTMLInputElement>("#montage input[data-coche]")!.click();
    return performance.now() - t;
  });
  expect(ms).toBeLessThan(400); // environ 50 ms sur un ordinateur, 440 ms avant ; large pour une machine chargée
  await page.waitForTimeout(500);
  await expect(page.locator("[data-temoin]")).toHaveCount(5);
});

test("le placement tourne en tâche de fond : la page répond, et « Arrêter » laisse la carte telle quelle", async ({ page }) => {
  await ouvrirExemple(page, "Exemple intermédiaire : thermostat");
  const z = page.locator("#carte");
  const carteAvant = await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem("eao.projet-en-cours")!).carte));
  await z.getByRole("button", { name: "Placer et router" }).click();
  await expect(z.getByRole("button", { name: "Arrêter", exact: true })).toBeVisible();
  // la page n'est pas figée : dix images à la suite sans long blocage
  const pire = await page.evaluate(async () => {
    let pire = 0;
    for (let i = 0, t = performance.now(); i < 30; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      const n = performance.now();
      pire = Math.max(pire, n - t);
      t = n;
    }
    return pire;
  });
  expect(pire).toBeLessThan(1000);
  await z.getByRole("button", { name: "Arrêter", exact: true }).click();
  await expect(z.locator('[data-r="msg-routage"]')).toContainText("Calcul arrêté");
  await expect(z.getByRole("button", { name: "Placer et router" })).toBeEnabled();
  expect(await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem("eao.projet-en-cours")!).carte))).toBe(carteAvant);
});

test("sans fil de calcul (navigateur ou claude.ai qui le refuse), le placement se fait dans la page", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { Worker: unknown }).Worker = class {
      constructor() {
        throw new Error("refusé");
      }
    };
  });
  await page.reload();
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  await page.locator("#carte").getByRole("button", { name: "Placer et router" }).click();
  await expect(page.locator('#carte [data-r="msg-routage"]')).toContainText(/Carte .* mm/, { timeout: 20_000 });
});
