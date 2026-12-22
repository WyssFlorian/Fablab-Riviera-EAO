import { test, expect, type Page } from "@playwright/test";
import { ouvrirExemple, toutDeplier, modeConfirme } from "./outils.ts";

async function sansDebord(page: Page) {
  const debord = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
}

test.beforeEach(async ({ page }) => {
  // Le guide d'accueil s'ouvre à la première visite : on le considère comme déjà vu (testé dans guide.spec.ts).
  await page.addInitScript(() => localStorage.setItem("eao.guide-vu", "oui"));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto("/");
});

test("l'exemple est placé, routé, contrôlé, et les fichiers Gerber se téléchargent", async ({ page }) => {
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  const z = page.locator("#carte");
  await z.getByRole("button", { name: "Placer et router" }).click();
  await expect(z.locator('[data-r="msg-routage"]')).toContainText("3 pistes, 0 pont");
  await expect(z.locator(".carte-svg svg .piste")).toHaveCount(3);
  await expect(z.locator("#drc")).toContainText("Aucune erreur");
  await z.getByRole("button", { name: "Côté cuivre (miroir)" }).click();
  await expect(z.locator(".carte-svg svg")).toContainText("côté cuivre");
  const dl = page.waitForEvent("download");
  await z.getByRole("button", { name: /B_Cu\.gbr$/ }).click();
  expect((await dl).suggestedFilename()).toMatch(/-B_Cu\.gbr$/);
  await z.getByLabel("Carte imprimée à l'échelle 1, composants posés dessus").check();
  await expect(z.getByLabel("Carte imprimée à l'échelle 1, composants posés dessus")).toBeChecked();
  await sansDebord(page);
});

test("placement proposé par Claude en copier-coller", async ({ page }) => {
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  const z = page.locator("#carte");
  await z.getByRole("button", { name: "Placer et router" }).click();
  await expect(z.locator('[data-r="msg-routage"]')).toContainText("pistes");
  const d = z.locator("#dialogue-carte");
  await d.getByText("Voir l'invite").click();
  await expect(d.locator("[data-r=invite]")).toHaveValue(/VBAT/);
  const rep = { largeur_mm: 40, hauteur_mm: 20, placements: [{ ref: "J1", x: 7, y: 10, rotation: 0 }, { ref: "R1", x: 20, y: 10, rotation: 0 }, { ref: "D1", x: 32, y: 10, rotation: 0 }], conseils: ["LED au bord de la carte"] };
  await d.getByLabel("Colle ici toute la réponse de Claude").fill("Tout en ligne.\n```json\n" + JSON.stringify(rep) + "\n```");
  await d.getByRole("button", { name: "Lire la réponse" }).click();
  await expect(d.locator("[data-r=messages]")).toContainText("Placement de Claude appliqué");
  await expect(z.locator("#controles-carte")).toContainText("LED au bord de la carte");
  await expect(z.locator(".carte-svg svg")).toContainText("37.7 × 14 mm"); // format auto : recadrée à 3 mm des composants
  await sansDebord(page);
});

test("exemple intermédiaire : thermostat rempli jusqu'à la carte routée", async ({ page }) => {
  await ouvrirExemple(page, "Exemple intermédiaire : thermostat");
  await expect(page.locator("#messages")).toContainText("Thermostat à ventilateur");
  await expect(page.locator("#liste-pieces")).toContainText("LM3914");
  await expect(page.locator("#liste-pieces")).toContainText("Barre de 10 LED");
  await expect(page.locator("#schema svg").first()).toContainText("U3");
  const z = page.locator("#carte");
  await expect(z.locator(".carte-svg svg .piste").first()).toBeVisible();
  await expect(z.locator("#drc")).toContainText("Pont à souder");
  await expect(z.locator("#controles-carte")).toContainText("Contrôle DRC sans erreur");
  await sansDebord(page);
});

test("trop de ponts : passage en double face puis retour en simple face", async ({ page }) => {
  await modeConfirme(page);
  test.setTimeout(60_000);
  await ouvrirExemple(page, "Exemple intermédiaire : thermostat");
  const z = page.locator("#carte");
  // l'exemple est enregistré en double face (prêt pour le montage) : retour en simple face d'abord
  await expect(z.locator('[data-r="faces"]')).toContainText("des deux côtés");
  await z.getByRole("button", { name: "Revenir en simple face" }).click();
  await expect(z.locator('[data-r="faces"]')).toContainText("c'est beaucoup", { timeout: 30_000 });
  await z.getByRole("button", { name: "Passer en double face" }).click();
  await expect(z.locator('[data-r="msg-routage"]')).toContainText("côté composants (double face)", { timeout: 30_000 });
  await expect(z.locator(".carte-svg svg .piste[data-face=dessus]").first()).toBeAttached();
  await expect(z.getByRole("button", { name: /F_Cu\.gbr$/ })).toBeVisible();
  await expect(z.locator("#controles-carte")).toContainText("Contrôle DRC sans erreur");
  await expect(z.locator('[data-r="faces"]')).toContainText("des deux côtés");
  await expect(page.locator("#cnc").getByRole("button", { name: /-0-reperes\.nc$/ })).toBeVisible();
  await expect(page.locator("#cnc").getByRole("button", { name: /-3-isolation-dessus\.nc$/ })).toBeVisible();
  await sansDebord(page);
  await z.getByRole("button", { name: "Revenir en simple face" }).click();
  await expect(z.getByRole("button", { name: "Passer en double face" })).toBeVisible({ timeout: 30_000 });
  await expect(z.getByRole("button", { name: /F_Cu\.gbr$/ })).toHaveCount(0);
});

test("une pièce cochée « par fils » quitte la carte et laisse un bornier", async ({ page }) => {
  await modeConfirme(page);
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  const z = page.locator("#carte");
  await z.getByRole("button", { name: "Placer et router" }).click();
  await expect(z.locator('[data-r="msg-routage"]')).toContainText("pistes");
  const pose = z.locator("#pose");
  await expect(pose).toContainText("Sur la carte ou reliée par des fils ?");
  await pose.locator('[data-pose="D1"]').check();
  await expect(z.locator('[data-r="msg-pose"]')).toContainText("relance « Placer et router »");
  await expect(z.locator("#pose")).toContainText(/D1 : fils jusqu'à X1/);
  await z.getByRole("button", { name: "Placer et router" }).click();
  await expect(z.locator('[data-r="msg-routage"]')).toContainText("pistes");
  await expect(z.locator(".carte-svg svg")).toContainText("X1");
  await expect(z.locator('[data-pose="D1"]')).toBeChecked();
  // le bornier rejoint la liste de pièces (étape 2)
  await expect(page.locator("#liste-pieces li.ajoute-fils")).toContainText("X1");
  await expect(page.locator("#liste-pieces li.ajoute-fils")).toContainText("fils vers D1");
  await sansDebord(page);
});

test("format de carte auto, trous de fixation et taille fixe (Florian, 22.12.2026)", async ({ page }) => {
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  const z = page.locator("#carte");
  const msg = z.locator('[data-r="msg-routage"]');
  await expect(z.getByLabel(/Format de carte auto/)).toBeChecked();
  await z.getByLabel("Distance entre le bord et les composants (mm)").fill("5");
  await z.getByLabel(/Trous de fixation/).check();
  await expect(z.locator('[data-r="format-note"]')).toContainText("Ajuster la carte");
  await expect(z.locator("#apercu-carte .trou-fixation")).toHaveCount(0);
  await z.getByRole("button", { name: "Ajuster la carte sans déplacer les pièces" }).click();
  await expect(msg).toContainText("0 pont");
  await expect(z.locator("#apercu-carte .trou-fixation")).toHaveCount(4);
  await expect(z.getByLabel("Distance entre le bord et les composants (mm)")).toHaveValue("5");
  await expect(z.getByRole("button", { name: /NPTH\.drl$/ })).toBeVisible();
  await expect(z.locator("#drc")).toContainText("dépasse la taille maximale du cahier des charges (30 × 20 mm)");
  await expect(z.locator("#controles-carte")).toContainText("Contrôle DRC sans erreur");
  await z.getByLabel(/Format de carte auto/).uncheck();
  await expect(z.getByLabel("Distance entre le bord et les composants (mm)")).toBeHidden();
  await z.getByLabel("Largeur (mm)").fill("70");
  await z.getByLabel("Hauteur (mm)").fill("50");
  await z.getByRole("button", { name: "Ajuster la carte sans déplacer les pièces" }).click();
  await expect(msg).toContainText("Carte 70 × 50 mm");
  await sansDebord(page);
});
