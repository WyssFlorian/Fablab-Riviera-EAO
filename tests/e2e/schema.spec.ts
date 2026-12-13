import { test, expect, type Page } from "@playwright/test";
import { ouvrirExemple, toutDeplier } from "./outils.ts";

async function sansDebord(page: Page) {
  const debord = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
}

const REPONSE = `La pile alimente la LED à travers R1, qui limite le courant.

\`\`\`json
{
  "composants": [
    { "ref": "J1", "broches": [{ "numero": "1", "nom": "+9V", "type": "alimentation" }, { "numero": "2", "nom": "GND", "type": "masse" }] },
    { "ref": "R1", "broches": [{ "numero": "1", "nom": "1", "type": "passive" }, { "numero": "2", "nom": "2", "type": "passive" }] },
    { "ref": "D1", "broches": [{ "numero": "A", "nom": "Anode", "type": "passive" }, { "numero": "K", "nom": "Cathode", "type": "passive" }] }
  ],
  "nets": [
    { "nom": "VBAT", "classe": "alimentation", "connexions": [{ "ref": "J1", "broche": "1" }, { "ref": "D1", "broche": "A" }] },
    { "nom": "GND", "classe": "masse", "connexions": [{ "ref": "D1", "broche": "K" }, { "ref": "J1", "broche": "2" }] },
    { "nom": "LIBRE", "connexions": [{ "ref": "R1", "broche": "1" }] }
  ],
  "points_a_verifier": ["Sens de la LED : méplat côté cathode"]
}
\`\`\``;

test.beforeEach(async ({ page }) => {
  // Le guide d'accueil s'ouvre à la première visite : on le considère comme déjà vu (testé dans guide.spec.ts).
  await page.addInitScript(() => localStorage.setItem("eao.guide-vu", "oui"));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto("/");
});

test("l'exemple est dessiné et passe le contrôle électrique", async ({ page }) => {
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  const z = page.locator("#schema");
  await expect(z.locator("#erc")).toContainText("Aucune erreur ni avertissement");
  const svg = z.locator(".schema-svg svg");
  await expect(svg).toBeVisible();
  await expect(svg.locator('[data-ref="D1"]')).toHaveCount(1);
  await expect(svg.locator('[data-net="GND"]')).toHaveCount(1);
  await expect(svg.locator('.connecteur[data-ref="J1"] .borne')).toHaveCount(2);
  const relecture = z.getByLabel("Schéma relu avec un·e animateur·ice");
  await relecture.check();
  await expect(z.getByLabel("Schéma relu avec un·e animateur·ice")).toBeChecked();
  const telechargement = page.waitForEvent("download");
  await z.getByRole("button", { name: "Enregistrer le dessin (SVG)" }).click();
  expect((await telechargement).suggestedFilename()).toMatch(/-schema\.svg$/);
  await sansDebord(page);
});

test("schéma par copier-coller : le contrôle trouve la LED sans résistance", async ({ page }) => {
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  const z = page.locator("#schema");
  const d = z.locator("#dialogue-schema");
  // schéma déjà là : la demande à Claude est repliée sous le résultat
  await z.getByText("Redemander le schéma à Claude").click();
  await d.getByText("Voir l'invite").click();
  await expect(d.locator("[data-r=invite]")).toHaveValue(/D1/);
  await d.getByLabel("Colle ici toute la réponse de Claude").fill(REPONSE);
  await d.getByRole("button", { name: "Lire la réponse" }).click();
  await expect(d.locator("[data-r=messages]")).toContainText("3 liaisons");
  await expect(z.locator("#erc")).toContainText("résistance en série");
  await expect(z.locator("#erc")).toContainText("ne relie qu'une seule broche");
  await expect(z.locator("#controles-schema")).toContainText("Sens de la LED");
  await expect(z.locator("#controles-schema")).toContainText("Erreurs du contrôle électrique (1)");
  await sansDebord(page);
});

test("projet sur secteur 230 V : avertissement et contrôle obligatoire", async ({ page }) => {
  await page.getByLabel("Nom de la carte").fill("Lampe 230 V");
  await page.getByRole("button", { name: "Nouveau projet" }).click();
  await page.locator("#questionnaire textarea").fill("Allumer une lampe 230 V sur le secteur avec un relais");
  const z = page.locator("#schema");
  await expect(z.locator(".danger")).toContainText("fusible");
  await expect(z.locator("#controles-schema")).toContainText("contrôlé par un·e membre expérimenté·e");
  await sansDebord(page);
});

test("l'exemple sur pile 9 V n'affiche aucun avertissement 230 V", async ({ page }) => {
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  await expect(page.locator("#schema #erc")).toContainText("Aucune erreur");
  await expect(page.locator(".danger")).toHaveCount(0);
});

test("réinitialiser l'étape 3 (deux clics) garde les pièces et efface schéma et carte", async ({ page }) => {
  await ouvrirExemple(page, "Exemple intermédiaire : thermostat");
  const z = page.locator("#schema");
  await expect(z.locator(".schema-svg svg")).toBeVisible();
  // les borniers X… ajoutés par la page pour les pièces posées par fils suivent le schéma : ils partent avec lui
  const refs = page.locator("#liste-pieces li .ref").filter({ hasNotText: /^X\d/ });
  const n = await refs.count();
  await page.getByRole("button", { name: "Réinitialiser l'étape 3 et les suivantes" }).click();
  await expect(z.locator(".schema-svg svg")).toBeVisible();
  await page.getByRole("button", { name: "Confirmer : effacer l'étape 3 et les suivantes" }).click();
  await expect(z.locator("#erc")).toContainText("Pas encore de liaisons");
  await expect(refs).toHaveCount(n);
  await expect(page.locator("#resume-projet")).toContainText("Connexions0");
  await page.getByRole("button", { name: "Réinitialiser l'étape 2 et les suivantes" }).click();
  await page.getByRole("button", { name: "Confirmer : effacer l'étape 2 et les suivantes" }).click();
  await expect(page.locator("#liste-pieces li .ref")).toHaveCount(0);
  await expect(page.locator("#resume-projet")).toContainText("Composants0");
  await sansDebord(page);
});
