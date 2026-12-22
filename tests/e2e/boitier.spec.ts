import { test, expect, type Page } from "@playwright/test";
import { ouvrirExemple, toutDeplier, reinitialiser, modeConfirme } from "./outils.ts";
import { readFileSync } from "node:fs";

async function sansDebord(page: Page) {
  const debord = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("eao.guide-vu", "oui"));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto("/");
});

test("étape 8 : mesures d'abord, esquisse déplaçable, aperçu 3D et fichier 3MF", async ({ page }) => {
  await ouvrirExemple(page, "Exemple Arduino : réveil lever de soleil");
  await reinitialiser(page, 8);
  const b = page.locator("#boitier");
  await b.getByLabel("Imprimer en 3D").check();
  // aperçu provisoire tout de suite, mais pas de fichier tant que la carte n'est pas mesurée (Florian, 22.12.2026)
  await expect(b.locator("#boitier-provisoire")).toContainText("cotes estimées");
  await expect(b.locator("#boitier-vue svg image")).toBeVisible();
  await expect(b.getByRole("button", { name: "Télécharger le fichier 3MF (fond et couvercle)" })).toBeDisabled();
  await b.locator('[data-mesure="dessus_mm"]').fill("18");
  await b.locator('[data-mesure="dessus_mm"]').blur();
  await b.getByLabel("J'ai mesuré ma carte montée au pied à coulisse").check();
  await expect(b.locator("#boitier-esquisse")).toContainText("Boîtier de");
  await expect(b.locator("tr[data-ligne]")).toHaveCount(7);
  await expect(b.locator('.toile-face [data-glisser]')).toHaveCount(5);
  await expect(b.locator("#boitier-esquisse")).toContainText("La prise USB de U1");
  // glisser le bouton SW1 vers la droite sur le couvercle
  const sw1 = b.locator('[data-face-svg="dessus"] [data-glisser]').filter({ hasText: "SW1" });
  const x0 = Number(await b.locator('tr[data-ligne] input[data-cle="x_mm"]').nth(3).inputValue());
  await sw1.scrollIntoViewIfNeeded();
  const boite = (await sw1.boundingBox())!;
  await page.mouse.move(boite.x + boite.width / 2, boite.y + boite.height / 2);
  await page.mouse.down();
  await page.mouse.move(boite.x + boite.width / 2 + 20, boite.y + boite.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => Number(await b.locator('tr[data-ligne] input[data-cle="x_mm"]').nth(3).inputValue())).toBeGreaterThan(x0);
  // les autres faces par les onglets : la vue 3D se tourne vers la face choisie
  const image = () => b.locator("#boitier-vue svg image").getAttribute("href");
  const avant3d = await image();
  await b.locator('button[data-face="droite"]').click();
  await expect(b.locator('[data-face-svg="droite"] [data-glisser]')).toHaveCount(1);
  expect(await image()).not.toBe(avant3d);
  for (const vue of ["Ouvert", "Transparent", "À imprimer", "Fermé"]) {
    const avantVue = await image();
    await b.getByRole("button", { name: vue, exact: true }).click();
    expect(await image()).not.toBe(avantVue);
  }
  const telechargement = page.waitForEvent("download");
  await b.getByRole("button", { name: "Télécharger le fichier 3MF (fond et couvercle)" }).click();
  const d = await telechargement;
  expect(d.suggestedFilename()).toMatch(/^Fablab-Riviera-boitier-.*\.3mf$/);
  const octets = readFileSync((await d.path())!);
  expect(octets.readUInt32LE(0)).toBe(0x04034b50);
  expect(octets.toString("latin1")).toContain("3D/3dmodel.model");
  const modifiable = page.waitForEvent("download");
  await b.getByRole("button", { name: "Télécharger le boîtier modifiable (STEP pour Fusion 360, STL pour Tinkercad)" }).click();
  const m = await modifiable;
  expect(m.suggestedFilename()).toMatch(/^Fablab-Riviera-boitier-.*-modifiable\.zip$/);
  const z = readFileSync((await m.path())!).toString("latin1");
  expect(z).toContain("-fond.step");
  expect(z).toContain("-couvercle.stl");
  await sansDebord(page);
});

test("étape 8 : boîtier du commerce, dimensions intérieures à chercher", async ({ page }) => {
  await ouvrirExemple(page, "Exemple Arduino : réveil lever de soleil");
  const b = page.locator("#boitier");
  await b.getByLabel("Acheter un boîtier du commerce").check();
  await b.getByLabel("J'ai mesuré ma carte montée au pied à coulisse").check();
  await expect(b.locator("#boitier-commerce")).toContainText("au moins 82 × 58 ×");
  await expect(b.locator("#boitier-commerce")).toContainText("Ouvertures à percer");
  await sansDebord(page);
});

test("étape 8 : sortie de câble en encoche, cotes à vérifier en orange avec lien vers la fiche", async ({ page }) => {
  await modeConfirme(page);
  await ouvrirExemple(page, "Exemple Arduino : réveil lever de soleil");
  const b = page.locator("#boitier");
  await b.getByLabel("Imprimer en 3D").check();
  await b.getByLabel("J'ai mesuré ma carte montée au pied à coulisse").check();
  const ligne = b.locator("tr[data-ligne]").filter({ has: page.locator('select[data-cle="sortie"] option[selected][value="presse_etoupe"]') });
  await expect(ligne).toHaveCount(1);
  await ligne.locator('select[data-cle="sortie"]').selectOption("encoche");
  await expect(b.locator("#boitier-apercu")).toContainText("encoche de 5,6 mm");
  await expect(b.locator(".ouverture-boitier.a-verifier").first()).toBeVisible();
  await expect(b.locator("#boitier-esquisse .a-verifier-liste")).toContainText("Compléter la fiche de U3");
  await b.locator("#boitier-esquisse .a-verifier-liste").getByRole("link", { name: "Compléter la fiche de U3" }).click();
  await expect(page.locator("dialog.fenetre-complement")).toBeVisible();
  await expect(page.locator("dialog.fenetre-complement")).toContainText("Compléter U3");
  await page.keyboard.press("Escape");
  await expect(page.locator("#montage .a-verifier-liste")).toContainText("Compléter la fiche de");
  await sansDebord(page);
});

test("étape 8 : grille et alignement, vue des composants en 3D, réagencement de la carte", async ({ page }) => {
  await modeConfirme(page);
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  const b = page.locator("#boitier");
  await b.getByLabel("Imprimer en 3D").check();
  await b.getByLabel("J'ai mesuré ma carte montée au pied à coulisse").check();
  await expect(b.locator(".grille-esquisse").first()).toBeAttached();
  // choisir la LED dans le tableau, puis l'aligner au milieu du couvercle
  const ligne = b.locator("tr[data-ligne]").filter({ has: page.locator('input[value*="LED"]') });
  await ligne.locator('input[data-cle="nom"]').focus();
  await expect(b.locator(".outils-esquisse")).toContainText("Aligner « Trou du support de LED D1 »");
  await b.getByRole("button", { name: "Milieu", exact: true }).click();
  const largeur = Number((await b.locator('[data-face-svg="dessus"]').getAttribute("data-largeur"))!);
  await expect.poll(async () => Number(await b.locator("tr[data-ligne]").filter({ has: page.locator('input[value*="LED"]') }).locator('input[data-cle="x_mm"]').inputValue())).toBeCloseTo(largeur / 2, 1);
  // vue des composants
  await b.getByRole("button", { name: "Transparent", exact: true }).click();
  await expect(b.locator("#boitier-vue svg image")).toBeVisible();
  await expect(b.locator('[data-r="a-corriger"]')).toContainText("aucune pièce ne se touche");
  // réagencer : deux clics
  await b.getByRole("button", { name: "Réagencer la carte d'après le boîtier" }).click();
  await expect(b.locator(".reagencer")).toContainText("Si ta carte est déjà gravée ou soudée");
  await b.getByRole("button", { name: "Confirmer : réagencer la carte et refaire les étapes 4 à 6" }).click();
  await expect(b.locator(".reagencer .message.succes")).toContainText("Carte réagencée", { timeout: 20000 });
  await sansDebord(page);
});

test("étape 8 : forme particulière générée (galet, pupitre) et instructions pour Claude", async ({ page }) => {
  await ouvrirExemple(page, "Exemple Arduino : réveil lever de soleil");
  const b = page.locator("#boitier");
  await b.getByLabel("Imprimer en 3D").check();
  await b.getByLabel("J'ai mesuré ma carte montée au pied à coulisse").check();
  const taille = async () => (await b.locator("#boitier-esquisse p").first().textContent()) ?? "";
  const avant = await taille();
  await b.locator('input[name="boitier-forme"][value="libre"]').check();
  await b.getByLabel("Décris la forme voulue (pupitre incliné, galet, forme d'un objet…)").fill("Galet");
  await b.getByLabel("Décris la forme voulue (pupitre incliné, galet, forme d'un objet…)").blur();
  await expect(b.locator('input[name="boitier-forme"][value="galet"]')).toBeChecked();
  await expect(b.locator("#boitier-forme")).toContainText("dessus bombé");
  await expect.poll(taille).not.toBe(avant);
  await expect(b.getByLabel("Arrondi du dessus (mm)")).toBeVisible();
  await expect(b).toContainText("Galet : le couvercle bombé s'imprime à l'envers sans support");
  await b.locator('input[name="boitier-forme"][value="pupitre"]').check();
  await expect(b.locator("#boitier-esquisse")).toContainText("sur un socle incliné à 15°");
  // instructions supplémentaires : ajoutées à l'invite du boîtier
  await b.getByLabel("Tes instructions pour régénérer l'étape").fill("mets le bouton SW1 au centre du dessus");
  await b.getByRole("button", { name: "Régénérer l'étape avec ces instructions" }).click();
  const zone = b.locator('[data-r="dialogue-boitier"]');
  await expect(zone).toContainText("Régénérer le boîtier avec Claude");
  await expect(zone.locator('[data-r="invite"]')).toHaveValue(/mets le bouton SW1 au centre du dessus/);
  // basculer la vue 3D vers le haut et vers le bas (Florian, 13.12.2026)
  const svg = async () => (await b.locator("#boitier-vue .apercu-3d").innerHTML()).length;
  const av = await svg();
  await b.getByRole("button", { name: "Voir plus par-dessous" }).click();
  await b.getByRole("button", { name: "Voir plus par-dessous" }).click();
  await expect.poll(svg).not.toBe(av);
  for (let i = 0; i < 5; i++) await b.getByRole("button", { name: "Voir plus par-dessus" }).click();
  await expect(b.getByRole("button", { name: "Voir plus par-dessus" })).toBeDisabled();
  await sansDebord(page);
});

test("instructions supplémentaires à la fin des étapes 2, 3, 4, 7 et 8", async ({ page }) => {
  await ouvrirExemple(page, "Exemple Arduino : réveil lever de soleil");
  await page.locator("#boitier").getByLabel("Imprimer en 3D").check();
  await page.locator("#boitier").getByLabel("J'ai mesuré ma carte montée au pied à coulisse").check();
  for (const [id, etape] of [["#pieces", "pieces"], ["#schema", "schema"], ["#carte", "carte"], ["#programmation", "programmation"], ["#boitier", "boitier"]])
    await expect(page.locator(`${id} [data-instructions="${etape}"]`)).toHaveCount(1);
  const s = page.locator("#schema");
  await s.getByLabel("Tes instructions pour régénérer l'étape").fill("ajoute une LED témoin d'alimentation");
  await s.getByRole("button", { name: "Régénérer l'étape avec ces instructions" }).click();
  await expect(s.locator("#dialogue-schema [data-r='invite']")).toHaveValue(/ajoute une LED témoin d'alimentation/);
  await sansDebord(page);
});

test("étape 8 : le galet du témoin LED se ferme par clips, le membre peut choisir les vis", async ({ page }) => {
  await modeConfirme(page);
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  const b = page.locator("#boitier");
  await expect(b.locator('[data-r="fermeture"]')).toContainText("2 clips");
  await expect(b).toContainText("pousse chaque crochet par sa fenêtre");
  await b.locator('[data-r="fermeture-choix"]').selectOption("vis");
  await expect(b.locator('[data-r="fermeture"]')).toContainText("4 vis");
  await expect(b).toContainText("4 inserts laiton");
  await sansDebord(page);
});

test("fiche de façade : dessin technique coté dans « Compléter », la cote saisie efface l'orange", async ({ page }) => {
  await ouvrirExemple(page, "Exemple intermédiaire : thermostat");
  const b = page.locator("#boitier");
  const liste = b.locator("#boitier-esquisse .a-verifier-liste");
  await expect(liste).toContainText("cotes de façade à compléter");
  await liste.getByRole("link", { name: "Compléter la fiche de RV1" }).click();
  const fen = page.locator("dialog.fenetre-complement");
  await expect(fen).toBeVisible();
  const dessin = fen.locator("svg.dessin-facade");
  await expect(dessin).toBeVisible();
  await expect(dessin).toContainText("Vue de face");
  await expect(dessin.locator('[data-cote="decoupe_diametre_mm"]')).toHaveClass(/a-confirmer/);
  await expect(fen.locator('[data-facade="decoupe_diametre_mm"]')).toHaveAttribute("placeholder", "≈ 7.2");
  await fen.locator('[data-facade="decoupe_diametre_mm"]').fill("7.4");
  await fen.locator('[data-facade="profondeur_mm"]').fill("19");
  await expect(dessin.locator('[data-cote="decoupe_diametre_mm"]')).toHaveClass(/connue/);
  await expect(dessin.locator('[data-cote="decoupe_diametre_mm"]')).toContainText("7,4");
  const debord = await fen.evaluate((d) => d.scrollWidth - d.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
  await fen.locator('[data-r="enregistrer"]').click();
  await expect(fen).toBeHidden();
  await expect(liste.getByRole("link", { name: "Compléter la fiche de RV1" })).toHaveCount(0);
  await sansDebord(page);
});

test("esquisse à la forme réelle : pupitre posé sur son socle, galet bombé", async ({ page }) => {
  await ouvrirExemple(page, "Exemple intermédiaire : thermostat");
  const b = page.locator("#boitier-esquisse");
  await expect(b.locator('figure[data-face="dessus"] figcaption')).toContainText("incliné à 15° vers toi");
  for (const f of ["gauche", "arriere", "droite", "avant"]) {
    await b.locator(`button[data-face="${f}"]`).click();
    await expect(b.locator(`figure[data-face="${f}"] figcaption`)).toContainText("socle incliné (vert)");
    await expect(b.locator(`[data-face-svg="${f}"] .photo-face`)).toHaveCount(1);
    const cadre = b.locator(`[data-face-svg="${f}"] g.vue-face`);
    if (f === "gauche" || f === "droite") await expect(cadre).toHaveAttribute("transform", /rotate\(/);
    else await expect(cadre).not.toHaveAttribute("transform", /.*/);
  }
  await sansDebord(page);
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  await b.locator('button[data-face="avant"]').click();
  await expect(b.locator('[data-face-svg="avant"] .photo-face')).toHaveCount(1);
  await expect(b.locator('figure[data-face="avant"] figcaption')).toContainText("sous le dessus bombé");
});

test("étape 8.3 : « Actualiser ma demande » applique la description modifiée de la forme", async ({ page }) => {
  await ouvrirExemple(page, "Exemple simple : témoin LED");
  const f = page.locator("#boitier-forme");
  await expect(f.locator('input[name="boitier-forme"][value="galet"]')).toBeChecked();
  await f.locator('[data-r="forme-demandee"]').fill("Un petit pupitre incliné vers moi");
  await f.getByRole("button", { name: "Actualiser ma demande" }).click();
  await expect(f.locator('[data-r="msg-forme"]')).toContainText("Pupitre incliné");
  await expect(f.locator('input[name="boitier-forme"][value="pupitre"]')).toBeChecked();
  await page.locator('button[data-face="gauche"]').click();
  await expect(page.locator('figure[data-face="gauche"] figcaption')).toContainText("socle incliné (vert)");
  await sansDebord(page);
});

test("étape 8.3 : forme décrite générée par Claude, consignes de placement respectées (feu de signalisation)", async ({ page }) => {
  // projet de Florian (19.12.2026) : « Forme de feu de signalisation routière. U2 en haut au-dessus des LED. SW1 en dessous du boîtier. »
  const p = JSON.parse(readFileSync(new URL("../donnees/projet-feu-signalisation.json", import.meta.url), "utf8"));
  await page.goto("/");
  await page.locator("#ouvrir").setInputFiles({ name: "feu.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(p)) });
  await toutDeplier(page);
  const f = page.locator("#boitier-forme");
  await f.getByRole("button", { name: "Actualiser ma demande" }).click();
  const msg = f.locator('[data-r="msg-forme"]');
  await expect(msg).toContainText("ne sait pas dessiner seule cette forme");
  await expect(msg).toContainText("2 consignes de placement sur 2 appliquées");
  await expect(msg).not.toContainText("Demande actualisée");
  await page.locator('button[data-face="dessous"]').click();
  await expect(page.locator('figure[data-face="dessous"] [data-glisser]')).toContainText("SW1");
  const d = f.locator('[data-r="dialogue-forme"]');
  await expect(d).toContainText("Générer la forme avec Claude");
  // réponse de Claude collée (voie copier-coller) : feu debout, LED alignées, visières
  const o = (ref: string, x: number, y: number, face = "dessus") => ({ ...p.boitier.ouvertures.find((q: { ref: string }) => q.ref === ref), face, x_mm: x, y_mm: y });
  const reponse = {
    boitier: {
      forme: "particuliere", modele_forme: "libre", orientation: "debout", interieur: { largeur_mm: 70, profondeur_mm: 150 },
      ouvertures: [o("D6", 45, 100), o("D5", 45, 72), o("D4", 45, 44), { nom: "Lentille du détecteur U2", ref: "U2", face: "dessus", forme: "rond", largeur_mm: 23.5, hauteur_mm: 23.5, x_mm: 45, y_mm: 133, profondeur_mm: 25 }, o("SW1", 45, 20, "avant")],
      ajouts: [100, 72, 44].map((y, i) => ({ nom: `Visière ${i + 1}`, type: "visiere", face: "dessus", x_mm: 45, y_mm: y, largeur_mm: 20, saillie_mm: 15, tour_deg: 200 })),
    },
  };
  await d.locator('[data-r="collee"]').fill(`Voici ton feu.\n\`\`\`json\n${JSON.stringify(reponse)}\n\`\`\``);
  await d.getByRole("button", { name: "Lire la réponse" }).click();
  await expect(msg).toContainText("Forme générée par Claude");
  await expect(msg).toContainText("Toutes tes consignes de placement sont respectées");
  await page.locator('button[data-face="dessus"]').click();
  await expect(page.locator('figure[data-face="dessus"] figcaption')).toContainText("Façade");
  await expect(page.locator('figure[data-face="dessus"] .ajout-boitier')).toHaveCount(3);
  await expect(f.locator(".ajouts-boitier li")).toHaveCount(3);
  await sansDebord(page);
});

test("étape 8 : « Où va chaque pièce ? », logement d'un module et vue 3D tournée au doigt", async ({ page }) => {
  const p = JSON.parse(readFileSync(new URL("../../exemples/exemple-3-reveil-lever-de-soleil.json", import.meta.url), "utf8"));
  delete p.boitier;
  p.composants.push({ ref: "U9", designation: "Mini convertisseur abaisseur 5 V", quantite: 1, source: "inventaire", pose: "fils" });
  await page.locator("#ouvrir").setInputFiles({ name: "essai.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(p)) });
  await toutDeplier(page);
  const b = page.locator("#boitier");
  await b.getByLabel("Imprimer en 3D").check();
  const taille = async () => (await b.locator("#boitier-esquisse p").first().textContent()) ?? "";
  // le module reste dans le boîtier : logement, pas de presse-étoupe
  await expect(b.locator('[data-lieu="U9"]')).toHaveValue("dedans");
  await expect(b.locator('tr[data-ligne] input[value*="U9"]')).toHaveCount(0);
  const avant = await taille();
  await b.locator('[data-taille="U9"][data-dim="largeur_mm"]').fill("40");
  await b.locator('[data-taille="U9"][data-dim="largeur_mm"]').blur();
  await expect.poll(taille).not.toBe(avant);
  await b.locator('[data-lieu="U9"]').selectOption("dehors");
  await expect(b.locator('tr[data-ligne] input[value*="U9"]')).toHaveCount(1);
  // tourner la vue 3D en glissant l'image
  const vue = b.locator("#boitier-vue .apercu-3d");
  const image = () => vue.locator("image").getAttribute("href");
  const depart = await image();
  await vue.scrollIntoViewIfNeeded();
  const z = (await vue.boundingBox())!;
  await page.mouse.move(z.x + z.width / 2, z.y + z.height / 2);
  await page.mouse.down();
  await page.mouse.move(z.x + z.width / 2 + 60, z.y + z.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(image).not.toBe(depart);
  await sansDebord(page);
});
