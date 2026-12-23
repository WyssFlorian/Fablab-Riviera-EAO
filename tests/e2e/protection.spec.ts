// Le travail de la personne est protégé : remplacement confirmé, projets récents, démarrage de secours, étape en panne isolée.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { modeConfirme, toutDeplier } from "./outils.ts";

const exemple = (f: string) => JSON.parse(readFileSync(new URL(`../../exemples/${f}`, import.meta.url), "utf8"));
const fichier = (p: unknown, name = "essai.json") => ({ name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(p)) });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("eao.guide-vu", "oui"));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto("/");
});

test("un projet modifié n'est jamais remplacé sans confirmation, et se retrouve dans les récents", async ({ page }) => {
  await page.getByLabel("Nom de la carte").fill("Ma veilleuse");
  await page.getByRole("button", { name: "Nouveau projet" }).click();
  await page.locator("#questionnaire textarea").fill("Une veilleuse qui s'allume la nuit");
  await page.getByRole("button", { name: "Exemple simple : témoin LED" }).click();
  const demande = page.locator("#confirmer-remplacement");
  await expect(demande).toContainText("« Ma veilleuse » a des changements qui ne sont dans aucun fichier");
  await demande.getByRole("button", { name: "Annuler" }).click();
  await expect(page.locator("#resume-projet")).toContainText("Ma veilleuse");
  await expect(page.locator("#recents")).toBeHidden();

  await page.getByRole("button", { name: "Exemple simple : témoin LED" }).click();
  await demande.getByRole("button", { name: "Continuer sans enregistrer" }).click();
  await expect(page.locator("#resume-projet")).toContainText("Témoin LED");
  // l'exemple n'a pas changé : retour direct au projet mis de côté, avec son contenu
  await page.locator("#recents").getByRole("button", { name: "Ma veilleuse" }).click();
  await expect(page.locator("#resume-projet")).toContainText("Ma veilleuse");
  await toutDeplier(page);
  await expect(page.locator("#questionnaire textarea").first()).toHaveValue("Une veilleuse qui s'allume la nuit");
  const debord = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
});

test("« Enregistrer, puis continuer » enregistre le fichier avant d'ouvrir l'autre projet", async ({ page }) => {
  await page.getByLabel("Nom de la carte").fill("Ma veilleuse");
  await page.getByRole("button", { name: "Nouveau projet" }).click();
  await page.locator("#questionnaire textarea").fill("Une veilleuse");
  await page.getByLabel("Nom de la carte").fill("Autre carte");
  await page.getByRole("button", { name: "Nouveau projet" }).click();
  const attente = page.waitForEvent("download");
  await page.getByRole("button", { name: "Enregistrer, puis continuer" }).click();
  expect((await attente).suggestedFilename()).toBe("Fablab-Riviera-EAO-ma-veilleuse.json");
  await expect(page.locator("#resume-projet")).toContainText("Autre carte");
});

test("page figée la dernière fois : le projet n'est pas rouvert d'office, et rien n'est perdu", async ({ page }) => {
  await page.getByRole("button", { name: "Exemple simple : témoin LED" }).click();
  await page.evaluate(() => localStorage.setItem("eao.affichage-en-cours", "oui"));
  await page.reload();
  const secours = page.locator("#secours");
  await expect(secours).toContainText("n'a pas été rouvert");
  await expect(page.locator("#resume-projet")).toHaveCount(0);
  await secours.getByRole("button", { name: "Réessayer de l'ouvrir" }).click();
  await expect(page.locator("#resume-projet")).toContainText("Témoin LED");
  await page.reload();
  await expect(page.locator("#resume-projet")).toContainText("Témoin LED");
  await expect(secours).toHaveCount(0);
});

test("réglages CNC dangereux et carte démesurée : la page reste vivante et le dit", async ({ page }) => {
  const p = exemple("exemple-1-temoin-led.json");
  p.fabrication.reglages_cnc = { detourage_passe: 0, z_securite: -3 };
  await page.locator("#ouvrir").setInputFiles(fichier(p));
  await toutDeplier(page);
  await expect(page.locator("#reglages-ecartes")).toContainText("Hauteur de sécurité : -3");
  await expect(page.locator("#cnc").getByRole("button", { name: /Détourage/ })).toBeVisible();

  p.fabrication.reglages_cnc = {};
  p.carte.largeur_mm = 5000;
  p.carte.hauteur_mm = 5000;
  await page.locator("#ouvrir").setInputFiles(fichier(p));
  await expect(page.locator('[data-echec="cnc"]')).toBeAttached(); // le fichier est lu
  await toutDeplier(page);
  await expect(page.locator('[data-echec="cnc"]')).toContainText("trop grande");
  await expect(page.locator("#montage .panneau").first()).toBeVisible();
});

test("fraise V trop large : les nets qui resteraient reliés sont nommés", async ({ page }) => {
  await page.getByRole("button", { name: "Exemple intermédiaire : thermostat" }).click();
  await modeConfirme(page);
  await toutDeplier(page);
  await expect(page.locator("#defauts-isolation")).toHaveCount(0);
  const champ = page.locator('[data-cnc="v_largeur"]');
  await champ.fill("0.6");
  await champ.press("Tab");
  await expect(page.locator("#defauts-isolation")).toContainText("GND");
});
