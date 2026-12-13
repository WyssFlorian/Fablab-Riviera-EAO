import { test, expect } from "@playwright/test";
import { ouvrirExemple, toutDeplier } from "./outils.ts";

test.beforeEach(async ({ page }) => {
  // Le guide d'accueil s'ouvre à la première visite : on le considère comme déjà vu (testé dans guide.spec.ts).
  await page.addInitScript(() => localStorage.setItem("eao.guide-vu", "oui"));
  // Les polices Google ne sont pas nécessaires au test et peuvent être bloquées hors ligne.
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto("/");
});

test("la page s'affiche en français, sans défilement horizontal", async ({ page }) => {
  await expect(page).toHaveTitle("EAO Fablab-Riviera");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Créer une carte électronique");
  await expect(page.locator("section.etape-bloc")).toHaveCount(8);
  await expect(page.locator("#barre-etapes a")).toHaveCount(8);
  const debord = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
  await expect(page.getByText("CC BY-SA 4.0")).toBeVisible();
});

test("le numéro de version s'affiche en haut à droite", async ({ page }) => {
  const v = page.locator(".hero .version");
  await expect(v).toHaveText(/^V\.[12]\.(\d+|dev)$/);
  const boite = (await v.boundingBox())!;
  const largeur = page.viewportSize()!.width;
  expect(boite.y).toBeLessThan(80);
  expect(boite.x + boite.width).toBeGreaterThan(largeur * 0.75);
});

test("sans relais ni artefact, l'IA passe par le copier-coller et la page reste en mode navigateur", async ({ page }) => {
  await expect(page.locator("#etat-ia")).toHaveText("IA : copier-coller vers claude.ai");
  await expect(page.locator("#etat-moteur")).toHaveText("Moteur : navigateur");
  await expect(page.locator("#bandeau-moteur")).toContainText("à vérifier");
});

test("le mode confirmé remplace intro, astuces et aide par la check-list de l'étape", async ({ page }) => {
  const premiere = page.locator("section.etape-bloc").first();
  await expect(premiere.locator(".astuce-etape")).toBeVisible();
  await expect(premiere.locator(".intro-etape")).toBeVisible();
  await expect(premiere.locator(".checklist-etape")).toBeHidden();
  await page.getByRole("radio", { name: "Confirmé" }).check();
  await expect(premiere.locator(".astuce-etape")).toBeHidden();
  await expect(premiere.locator(".intro-etape")).toBeHidden();
  await expect(premiere.locator("details.aide")).toBeHidden();
  await expect(premiere.locator(".checklist-etape")).toBeVisible();
  await page.reload();
  await expect(page.locator("body")).toHaveAttribute("data-mode", "confirme");
});

test("créer un projet puis l'enregistrer", async ({ page }) => {
  await page.getByLabel("Nom de la carte").fill("Veilleuse de nuit");
  await page.getByRole("button", { name: "Nouveau projet" }).click();
  await expect(page.locator("#resume-projet")).toContainText("Veilleuse de nuit");
  const [telechargement] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Enregistrer" }).click(),
  ]);
  expect(telechargement.suggestedFilename()).toBe("Fablab-Riviera-EAO-veilleuse-de-nuit.json");
});

test("l'exemple s'ouvre et un fichier invalide est refusé", async ({ page }) => {
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  await expect(page.locator("#resume-projet")).toContainText("Témoin LED sur pile 9 V");
  await page.locator("#ouvrir").setInputFiles({ name: "faux.json", mimeType: "application/json", buffer: Buffer.from('{"format":"autre"}') });
  await expect(page.locator(".message.erreur")).toContainText("ne peut pas être ouvert");
});

test("la case « PC de l'atelier » choisie au début est enregistrée dans le projet", async ({ page }) => {
  await page.getByLabel("Nom de la carte").fill("Minuterie");
  await page.getByLabel(/Calculer sur le PC de l'atelier quand il répond/).check();
  await page.getByRole("button", { name: "Nouveau projet" }).click();
  await expect(page.locator("#resume-projet")).toContainText("PC de l'atelier quand il répond");
  const [telechargement] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Enregistrer" }).click()]);
  const json = JSON.parse(await (await telechargement.createReadStream()).toArray().then((b) => Buffer.concat(b).toString("utf8")));
  expect(json.meta.pc_atelier).toBe(true);
  // l'exemple n'a pas la case : elle se décoche à l'ouverture
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  await expect(page.getByLabel(/Calculer sur le PC de l'atelier quand il répond/)).not.toBeChecked();
});
