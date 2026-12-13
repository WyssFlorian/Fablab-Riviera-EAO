import { test, expect, type Page } from "@playwright/test";
import { ouvrirExemple, toutDeplier, modeConfirme } from "./outils.ts";
import { readFileSync } from "node:fs";

const INVENTAIRE = readFileSync(new URL("../donnees/inventaire-test.json", import.meta.url));

const REPONSE = `Voici une proposition.

\`\`\`json
{
  "pieces": [
    { "designation": "Résistance 1/4 W", "valeur": "10 kΩ", "quantite": 1, "role": "Diviseur", "inventaire_id": "t2-res-10k" },
    { "designation": "Transistor BC547", "quantite": 1, "role": "Commande la LED", "recherche_web": "BC547 TO-92" }
  ],
  "points_a_verifier": ["Seuil de la LDR"]
}
\`\`\``;

async function sansDebord(page: Page) {
  const debord = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
}

test.beforeEach(async ({ page }) => {
  // Le guide d'accueil s'ouvre à la première visite : on le considère comme déjà vu (testé dans guide.spec.ts).
  await page.addInitScript(() => localStorage.setItem("eao.guide-vu", "oui"));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto("/");
  await page.getByLabel("Nom de la carte").fill("Veilleuse");
  await page.getByRole("button", { name: "Nouveau projet" }).click();
  await page.locator("#questionnaire textarea").fill("Une veilleuse qui s'allume la nuit");
});

test("chercher dans l'inventaire, ajouter, retirer", async ({ page }) => {
  const z = page.locator("#pieces");
  await expect(z.locator("#inventaire")).toContainText(/\d+ fiches, copie du \d{1,2} \p{L}+ \d{4}/u);
  await z.locator("#ouvrir-inventaire").setInputFiles({ name: "inventaire.json", mimeType: "application/json", buffer: INVENTAIRE });
  await expect(z.locator("#inventaire")).toContainText("6 fiches");
  await z.getByLabel("Nom, valeur ou référence").fill("4k7");
  const res = z.locator("#resultats-inventaire li");
  await expect(res).toHaveCount(1);
  await expect(res.first()).toContainText("Tiroir T2 · R1-C3");
  await res.first().getByRole("button", { name: "Ajouter" }).click();
  await expect(res.first().getByRole("button")).toHaveText("Ajouté (R1)");
  await expect(z.locator("#liste-pieces")).toContainText("R1");
  await expect(z.locator("[data-r=web] a").first()).toHaveAttribute("href", /distrelec\.ch\/search\?q=4k7/);
  await sansDebord(page);
  await z.locator("#liste-pieces").getByRole("button", { name: "Retirer R1" }).click();
  await expect(z.locator("#liste-pieces")).toContainText("Aucune pièce");
});

test("liste de pièces par copier-coller depuis claude.ai", async ({ page }) => {
  const z = page.locator("#pieces");
  await z.locator("#ouvrir-inventaire").setInputFiles({ name: "inventaire.json", mimeType: "application/json", buffer: INVENTAIRE });
  const d = z.locator("#dialogue-pieces");
  await d.getByText("Voir l'invite").click();
  await expect(d.locator("[data-r=invite]")).toHaveValue(/t2-res-10k/);
  await d.getByLabel("Colle ici toute la réponse de Claude").fill(REPONSE);
  await d.getByRole("button", { name: "Lire la réponse" }).click();
  const liste = z.locator("#liste-pieces");
  await expect(liste).toContainText("Tiroir T2 · R1-C2");
  await expect(liste).toContainText("À commander");
  await expect(liste.getByRole("link", { name: "AliExpress" })).toHaveAttribute("href", /aliexpress\.com\/w\/wholesale-/);
  await expect(liste).toContainText("Seuil de la LDR");
  await expect(d.locator("[data-r=messages]")).toContainText("dont 1 dans l'inventaire");
  await sansDebord(page);
});

test("remplacer une pièce par une recherche manuelle dans l'inventaire", async ({ page }) => {
  const z = page.locator("#pieces");
  await z.locator("#ouvrir-inventaire").setInputFiles({ name: "inventaire.json", mimeType: "application/json", buffer: INVENTAIRE });
  await z.getByLabel("Nom, valeur ou référence").fill("10k");
  await z.locator("#resultats-inventaire li").first().getByRole("button", { name: "Ajouter" }).click();
  await z.locator("#liste-pieces").getByRole("button", { name: "Remplacer R1" }).click();

  const fen = page.getByRole("dialog", { name: "Remplacer R1" });
  await expect(fen).toBeVisible();
  // catégorie de la pièce actuelle présélectionnée, pièce actuelle marquée
  await expect(fen.getByLabel("Catégorie")).toHaveValue("Résistances");
  await expect(fen.locator("[data-r=liste] li.actuelle")).toContainText("10 kΩ");
  // en faisant défiler toute la liste
  await fen.getByLabel("Catégorie").selectOption("");
  await expect(fen.locator("[data-r=compte]")).toHaveText("6 fiches");
  // par tiroir, depuis les tuiles (photo pour T1 et T2 dans l'inventaire de test, pas pour T3)
  await fen.getByRole("tab", { name: "Tiroirs en photo" }).click();
  await expect(fen.getByRole("button", { name: /Tiroir T2/ }).locator("img")).toHaveAttribute("src", "photos/tiroir-t2.jpg");
  await expect(fen.getByRole("button", { name: /Tiroir T3/ }).locator("img")).toHaveCount(0);
  await fen.getByRole("button", { name: /Tiroir T3/ }).click();
  await expect(fen.locator('[data-f="tiroir"]')).toHaveValue("T3");
  await expect(fen.locator("[data-r=liste] li")).toHaveCount(1);
  await sansDebord(page);
  // par mot-clé
  await fen.locator('[data-f="tiroir"]').selectOption("");
  await fen.getByLabel("Mot-clé").fill("4k7");
  await fen.locator("[data-r=liste] li").first().getByRole("button", { name: "Choisir" }).click();
  await expect(fen).toBeHidden();
  const liste = z.locator("#liste-pieces");
  await expect(liste).toContainText("4,7 kΩ");
  await expect(liste).toContainText("Tiroir T2 · R1-C3");
  await expect(liste.locator(".ref")).toHaveText(["R1"]);
});

test("voir une pièce sur la photo de son tiroir, avertissement des tiroirs privés", async ({ page }) => {
  const z = page.locator("#pieces");
  await z.getByLabel("Nom, valeur ou référence").fill("BC547");
  const res = z.locator("#resultats-inventaire li").filter({ hasText: "Tiroir P1" }).first();
  await expect(res).toContainText("Tiroir privé : demander à Florian avant de prendre un article.");
  await res.getByRole("button", { name: /^Voir / }).click();
  const fen = page.locator("dialog.fenetre-photo");
  await expect(fen).toBeVisible();
  await expect(fen).toContainText("Tiroir privé");
  const img = fen.locator("img");
  await expect(img).toHaveAttribute("src", "photos/tiroir-p1.jpg");
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
  await expect(fen.locator(".repere:not(.nouveau)")).toBeVisible();
  await sansDebord(page);
  // corriger le repère : un clic sur la photo pose le nouveau repère
  await fen.getByRole("button", { name: "Corriger le repère" }).click();
  await expect(fen.getByRole("button", { name: "Corriger le repère" })).toHaveAttribute("aria-pressed", "true");
  await img.click({ position: { x: 20, y: 20 } });
  await expect(fen.locator(".repere.nouveau")).toBeVisible();
  await fen.getByRole("button", { name: "Envoyer la correction" }).click();
  // version de test sans relais : la page le dit au lieu de prétendre l'avoir envoyé
  await expect(fen.locator('[data-r="etat-signal"]')).toContainText(/relais|Merci|transmets-le/);
  await fen.getByRole("button", { name: "Pièce introuvable ici" }).click();
  await expect(fen.locator('[data-r="etat-signal"]')).toContainText(/relais|Merci|transmets-le/);
  await fen.getByRole("button", { name: "Fermer" }).click();
  await expect(fen).toHaveCount(0);
});

test("pièce commandée : lien lu par Claude, statut, compléments pour le stock", async ({ page }) => {
  const z = page.locator("#pieces");
  await z.locator("#ouvrir-inventaire").setInputFiles({ name: "inventaire.json", mimeType: "application/json", buffer: INVENTAIRE });
  const d = z.locator("#dialogue-pieces");
  await d.getByLabel("Colle ici toute la réponse de Claude").fill(REPONSE);
  await d.getByRole("button", { name: "Lire la réponse" }).click();
  const liste = z.locator("#liste-pieces");
  // compléter seulement : la pièce ne passe pas en « commande en cours »
  const aCommander = liste.locator("li", { hasText: "À commander" }).first();
  await aCommander.getByRole("button", { name: /^Compléter/ }).click();
  const fen = page.locator("dialog.fenetre-complement");
  await expect(fen).toBeVisible();
  await expect(fen.getByLabel(/Compléter seulement/)).toBeChecked();
  await expect(fen.getByLabel("Quantité commandée")).toBeHidden();
  await fen.getByLabel("Numéro exact de l'article").fill("BC547B");
  await fen.getByRole("button", { name: "Enregistrer" }).click();
  await expect(fen).toHaveCount(0);
  await expect(liste).not.toContainText("commande en cours");
  await aCommander.getByRole("button", { name: /^Compléter/ }).click();
  await expect(fen).toBeVisible();
  await fen.getByLabel(/Pièce commandée \(statut/).check();
  // bouton « Coller le lien » : lit le presse-papiers et garde seulement l'adresse d'un texte de partage
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() => navigator.clipboard.writeText("Regarde cet article ! https://exemple.org/partage-42, merci"));
  await fen.getByRole("button", { name: "Coller le lien" }).click();
  const champLien = fen.getByLabel("Lien (fiche technique, page de l'article ou de la commande)");
  await expect(champLien).toHaveValue("https://exemple.org/partage-42");
  await champLien.fill("Super prix https://exemple.org/bc547-lot-10");
  await expect(champLien).toHaveValue("https://exemple.org/bc547-lot-10");
  await fen.getByText("Voir l'invite").click();
  await expect(fen.locator("[data-r=invite]")).toHaveValue(/bc547-lot-10/);
  await fen.getByLabel("Colle ici toute la réponse de Claude").fill(
    'Lot de 10.\n```json\n{"reference": "BC547B", "quantite_lot": 10, "dimensions": {"longueur_mm": 4.6, "largeur_mm": 3.6, "hauteur_mm": 4.6, "pas_mm": 1.27}, "points_a_verifier": []}\n```',
  );
  // photo ou capture d'écran : vignette, invite qui l'annonce, conseil pour la joindre dans claude.ai
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await fen.getByLabel("Ajouter une photo ou une capture d'écran de l'article").setInputFiles({ name: "capture.png", mimeType: "image/png", buffer: png });
  await expect(fen.locator(".vignettes img")).toHaveCount(1);
  await expect(fen.locator("[data-r=invite]")).toHaveValue(/1 image jointe/);
  await expect(fen.locator('[data-r="note-photos"]')).toContainText("joins la photo");
  await sansDebord(page);
  await fen.getByRole("button", { name: "Retirer l'image 1" }).click();
  await expect(fen.locator(".vignettes img")).toHaveCount(0);
  await fen.getByRole("button", { name: "Lire la réponse" }).click();
  await expect(fen.locator("[data-dim=pas_mm]")).toHaveValue("1.27");
  await expect(fen.getByLabel("Quantité commandée")).toHaveValue("10");
  await sansDebord(page);
  await fen.getByRole("button", { name: "Enregistrer" }).click();
  await expect(fen).toHaveCount(0);
  await expect(liste).toContainText("commande en cours, emplacement à confirmer");
  await expect(liste).toContainText("4.6 × 3.6 × 4.6 mm");
  await expect(liste.locator(".complements-stock")).toContainText("Compléments pour le stock du Fablab");
  await expect(liste).toContainText("à contrôler au pied à coulisse");
});

test("ajout manuel au stock : cotes standard du boîtier, saisie obligatoire, fichier si pas de relais", async ({ page }) => {
  await modeConfirme(page);
  const z = page.locator("#pieces");
  await z.getByRole("button", { name: "Ajout manuel au stock" }).click();
  const fen = page.locator("dialog.fenetre-ajout");
  await expect(fen).toBeVisible();
  // version de test sans relais : un seul bouton, qui fait télécharger le fichier à transmettre
  await expect(fen).toContainText("rien ne part tout seul vers l'inventaire");
  const envoi = fen.getByRole("button", { name: "Télécharger le fichier pour le stock" });
  await envoi.click();
  await expect(fen.locator(".message.erreur")).toHaveCount(3);
  await fen.getByLabel("Nom de l'article *").fill("Minuterie NE555");
  await fen.getByLabel("Boîtier").fill("DIP-8");
  await expect(fen.locator("[data-dim=entraxe_rangees_mm]")).toHaveValue("7.62");
  await expect(fen.locator('[data-r="cotes-standard"]')).toContainText("DIP-8");
  await fen.getByLabel("Quantité *").fill("12");
  await fen.getByLabel("Emplacement * (meuble, tiroir, case)").fill("Armoire A2, bac 3");
  await sansDebord(page);
  await envoi.click();
  // version de test sans relais : la page le dit et propose le fichier
  await expect(fen.locator('[data-r="msg"]')).toContainText(/relais|Merci|transmets-le/);
  await fen.getByRole("button", { name: "Fermer" }).click();
  await expect(fen).toHaveCount(0);
});

test("pièce commandée sans lien : le statut change quand même", async ({ page }) => {
  const z = page.locator("#pieces");
  await z.locator("#ouvrir-inventaire").setInputFiles({ name: "inventaire.json", mimeType: "application/json", buffer: INVENTAIRE });
  const d = z.locator("#dialogue-pieces");
  await d.getByLabel("Colle ici toute la réponse de Claude").fill(REPONSE);
  await d.getByRole("button", { name: "Lire la réponse" }).click();
  const liste = z.locator("#liste-pieces");
  const aCommander = liste.locator("li", { hasText: "À commander" }).first();
  await aCommander.getByRole("button", { name: /^Compléter/ }).click();
  const fen = page.locator("dialog.fenetre-complement");
  await fen.getByLabel(/Pièce commandée \(statut/).check();
  await fen.getByRole("button", { name: "Enregistrer" }).click();
  await expect(fen).toHaveCount(0);
  await expect(liste).toContainText("commande en cours, emplacement à confirmer");
});

test("pièces identiques groupées sur une ligne (thermostat : U1, U2)", async ({ page }) => {
  await ouvrirExemple(page, "Exemple intermédiaire : thermostat");
  const liste = page.locator("#liste-pieces");
  const groupe = liste.locator("li.groupe", { hasText: "LM3914" });
  await expect(groupe).toHaveCount(1);
  await expect(groupe.locator(".ref")).toHaveText("U1, U2");
  await expect(groupe).toContainText("× 2");
  await groupe.getByRole("button", { name: /^Compléter/ }).click();
  const fen = page.locator("dialog.fenetre-complement");
  await expect(fen.locator("#titre-complement")).toHaveText("Compléter U1, U2");
  await fen.getByLabel("Numéro exact de l'article").fill("LM3914N-1");
  await fen.getByRole("button", { name: "Enregistrer" }).click();
  await expect(fen).toHaveCount(0);
  await sansDebord(page);
});

test("remplacer une résistance : valeurs proches du stock, à commander, mode combiner", async ({ page }) => {
  await ouvrirExemple(page, "Exemple intermédiaire : thermostat");
  await page.getByRole("button", { name: "Remplacer R5" }).click();
  const d = page.locator("dialog");
  await expect(d.locator(".suggestions-valeur")).toContainText("Valeurs les plus proches dans le stock (1 MΩ voulu)");
  await expect(d.locator(".suggestions-valeur")).toContainText("valeur exacte");
  await expect(d.locator('[data-r="combis"]')).toBeHidden();
  await d.getByLabel(/combiner des composants/).check();
  await expect(d.locator('[data-r="combis"]')).toBeVisible();
  await d.getByRole("button", { name: "À acheter" }).first().click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Remplacer R5" }).click();
  await expect(page.locator('dialog [data-r="combis"]')).toBeVisible();
});

test("liste de pièces : image du code (bagues, marquage) et du boîtier", async ({ page }) => {
  await ouvrirExemple(page, "Exemple intermédiaire : thermostat");
  const liste = page.locator("#liste-pieces");
  const r1 = liste.locator("li", { has: page.locator(".ref", { hasText: /^R1$/ }) });
  await expect(r1.getByRole("img", { name: /Bagues : rouge, rouge, rouge, or/ })).toBeVisible();
  await expect(liste.locator("li", { hasText: "Condensateur céramique" }).getByRole("img", { name: /Marquage : 104/ })).toBeVisible();
  await expect(liste.locator("li.groupe", { hasText: "LM3914" }).getByRole("img", { name: /DIP-18/ })).toBeVisible();
  await expect(liste.locator("li", { hasText: "BC337" }).getByRole("img", { name: /TO-92/ })).toBeVisible();
  await sansDebord(page);
});

test("liste de pièces : quantité non garantie et pièce pas encore rangée", async ({ page }) => {
  await ouvrirExemple(page, "Exemple intermédiaire : thermostat");
  const d1 = page.locator("#liste-pieces li", { hasText: "1N4007" });
  await expect(d1.locator(".note-stock")).toContainText("Quantité non garantie");
  await expect(d1.locator(".note-stock")).toContainText("pas encore de case dans le tiroir T2");
  await expect(page.locator("#liste-pieces li", { hasText: "Résistance 1/4 W" }).first().locator(".note-stock")).toHaveCount(0);
});
