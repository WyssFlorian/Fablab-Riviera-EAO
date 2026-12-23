import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("eao.guide-vu", "oui"));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto("/");
});

test("barre d'étapes : état lu dans le projet, étapes faites repliées, reprise à l'étape en cours", async ({ page }) => {
  const barre = page.locator("#barre-etapes");
  await expect(barre).toContainText("Crée ou ouvre un projet");
  await page.getByRole("button", { name: "Exemple simple : témoin LED" }).click();
  // pas d'Arduino : la programmation n'a rien à faire ; les étapes 1 à 4 sont faites
  await expect(page.locator('[data-pastille="schema"]')).toHaveAttribute("data-statut", "faite");
  await expect(page.locator('[data-pastille="programmation"]')).toHaveAttribute("data-statut", "sans_objet");
  const courante = barre.locator('[aria-current="step"]');
  await expect(courante).toHaveCount(1);
  await expect(page.locator("#messages")).toContainText("Tu en es à l'étape");
  // étapes faites repliées, l'étape en cours ouverte
  await expect(page.locator('[data-corps="schema"]')).toBeHidden();
  await expect(page.locator('[data-resume="schema"]')).toBeVisible();
  // la barre ouvre une étape repliée et y amène la page
  await page.locator('[data-pastille="schema"]').click();
  await expect(page.locator('[data-corps="schema"]')).toBeVisible();
  await expect(page.locator("#titre-schema")).toBeInViewport();
  // le schéma existe : le résultat d'abord, la demande à Claude repliée en bas
  await expect(page.locator("#schema details.redemander")).toHaveCount(1);
  await expect(page.locator("#schema details.redemander")).not.toHaveAttribute("open", "");
  // « Replier l'étape » puis « Étape suivante »
  await page.locator('[data-replier="schema"]').click();
  await expect(page.locator(`[data-ouvrir="schema"]`)).toHaveText("Déplier l'étape 3");
  await expect(page.locator('[data-corps="schema"]')).toBeHidden();
  await page.locator('[data-ouvrir="carte"]').click();
  await page.locator('[data-suivante="cnc"]').click();
  await expect(page.locator('[data-corps="cnc"]')).toBeVisible();
  // libellé court des fichiers G-code, nom complet dessous
  await expect(page.locator("#cnc").getByRole("button", { name: /^1 · Isolation/ })).toBeVisible();
  const debord = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
});

test("dessin agrandi en plein écran, avec zoom et fermeture", async ({ page }) => {
  await page.getByRole("button", { name: "Exemple intermédiaire : thermostat" }).click();
  await page.locator('[data-pastille="schema"]').click();
  await page.locator("#schema").getByRole("button", { name: "Agrandir le dessin" }).click();
  const fen = page.locator("dialog.fenetre-zoom");
  await expect(fen).toBeVisible();
  const avant = await fen.locator("svg").first().getAttribute("viewBox");
  await fen.getByRole("button", { name: "Zoomer", exact: true }).click();
  expect(await fen.locator("svg").first().getAttribute("viewBox")).not.toBe(avant);
  await fen.getByRole("button", { name: "Tout voir" }).click();
  expect(await fen.locator("svg").first().getAttribute("viewBox")).toBe(avant);
  await fen.getByRole("button", { name: "Fermer" }).click();
  await expect(fen).toHaveCount(0);
});

test("check-list du mode confirmé cochée et gardée dans le projet", async ({ page }) => {
  await page.getByRole("radio", { name: "Confirmé" }).check();
  await page.getByLabel("Nom de la carte").fill("Essai check-list");
  await page.getByRole("button", { name: "Nouveau projet" }).click();
  const c = page.locator('[data-checklist="pre-etude"]').getByLabel("Alimentation et tension connues");
  await c.check();
  await page.reload();
  await expect(page.locator('[data-checklist="pre-etude"]').getByLabel("Alimentation et tension connues")).toBeChecked();
  await expect(page.locator("#messages")).toContainText("repris là où tu l'avais laissé");
});

test("étape repliée : court résumé de son travail (Florian, 20.12.2026)", async ({ page }) => {
  await page.locator("#exemple-3").click();
  const resume = (id: string) => page.locator(`[data-resume-contenu="${id}"]`);
  // les étapes faites avant l'étape en cours sont repliées et résumées
  await expect(resume("pre-etude")).toContainText("Besoin :");
  await expect(resume("pieces")).toContainText("composants utilisés");
  await expect(resume("pieces")).toContainText("à compléter");
  await expect(resume("pieces")).toContainText("en commande");
  await expect(resume("schema").locator("svg")).toHaveCount(1);
  await expect(resume("carte")).toContainText("Trajet de la fraise");
  await expect(resume("cnc").locator("svg")).toHaveCount(1);
  await expect(resume("montage")).toContainText("étapes de montage et de test faites");
  await expect(resume("programmation").locator("textarea.code")).toHaveCount(1);
  await expect(resume("programmation")).toContainText("tests effectués");
  // une étape repliée à la main est résumée aussi : le boîtier, en vue 3D
  await page.locator('[data-pastille="boitier"]').click();
  await page.locator('[data-replier="boitier"]').click();
  await expect(resume("boitier").locator("svg")).toHaveCount(1);
  const debord = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
});

test("la barre suit la lecture, montre l'étape à faire et si le projet est enregistré", async ({ page }) => {
  const barre = page.locator("#barre-etapes");
  await expect(page.locator("#enregistrer-barre")).toBeHidden();
  await page.getByRole("button", { name: "Exemple intermédiaire : thermostat" }).click();
  await expect(barre).toContainText("Tu lis : ton projet");
  await expect(barre).toContainText("À faire : 8 · Boîtier");
  await page.locator('[data-pastille="schema"]').click();
  await expect(barre).toContainText("Tu lis : 3 · Schéma");
  await expect(page.locator('[data-pastille="schema"]')).toHaveClass(/lue/);
  // enregistrer sans remonter en haut de la page
  const bouton = page.locator("#enregistrer-barre");
  await expect(bouton).toHaveText("Enregistré");
  await page.locator('#controles-schema input[type="checkbox"]').first().click();
  await expect(bouton).toHaveText("Enregistrer");
  await expect(bouton).toBeInViewport();
  const [fichier] = await Promise.all([page.waitForEvent("download"), bouton.click()]);
  expect(fichier.suggestedFilename()).toMatch(/\.json$/);
  await expect(bouton).toHaveText("Enregistré");
  await barre.getByRole("link", { name: "À faire : 8 · Boîtier" }).click();
  await expect(barre).toContainText("Tu lis : 8 · Boîtier");
  const debord = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
});
