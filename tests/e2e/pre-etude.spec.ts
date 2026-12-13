import { test, expect, type Page } from "@playwright/test";

const REPONSE_CLAUDE = `J'ai bien compris : une veilleuse USB.

\`\`\`json
{
  "resume": "Veilleuse USB qui allume une LED quand la lumière baisse.",
  "fonctions": ["Mesurer la lumière ambiante", "Allumer la LED sous un seuil"],
  "contraintes": { "alimentation": "USB 5 V", "tension_v": 5 },
  "questions_ouvertes": ["Le seuil doit-il être réglable ?"],
  "points_a_verifier": ["Courant de la LED avec la résistance choisie"]
}
\`\`\``;

async function nouveauProjet(page: Page, titre = "Veilleuse de nuit") {
  await page.getByLabel("Nom de la carte").fill(titre);
  await page.getByRole("button", { name: "Nouveau projet" }).click();
}

async function sansDebord(page: Page) {
  const debord = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(debord).toBeLessThanOrEqual(0);
}

test.beforeEach(async ({ page }) => {
  // Le guide d'accueil s'ouvre à la première visite : on le considère comme déjà vu (testé dans guide.spec.ts).
  await page.addInitScript(() => localStorage.setItem("eao.guide-vu", "oui"));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
});

test("débutant : questions pas à pas, puis copier-coller vers claude.ai", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  await page.goto("/");
  await expect(page.locator("#pre-etude")).toContainText("Crée un nouveau projet");
  await nouveauProjet(page);

  const q = page.locator("#questionnaire");
  await expect(q).toContainText("Question 1 sur 10");
  await expect(q.locator(".astuce")).toContainText("Pourquoi on te le demande");
  await q.locator("textarea").fill("Une veilleuse qui s'allume quand il fait nuit");
  await q.getByRole("button", { name: "Suivant" }).click();
  await q.locator("textarea").fill("Mesurer la lumière\nAllumer la LED");
  await q.getByRole("button", { name: "Suivant" }).click();
  await q.getByRole("button", { name: "Suivant" }).click();
  await q.getByRole("button", { name: "Suivant" }).click();
  await expect(q).toContainText("Comment la carte sera-t-elle alimentée ?");
  await q.getByRole("radio", { name: "USB 5 V" }).check();
  await expect(page.locator("#cahier")).toContainText("USB 5 V");
  await q.getByRole("button", { name: "Précédent" }).click();
  await q.getByRole("button", { name: "Suivant" }).click();
  await expect(q.getByRole("radio", { name: "USB 5 V" })).toBeChecked();
  await sansDebord(page);

  // Copier-coller : l'invite contient la description, la réponse collée remplit le cahier.
  const d = page.locator("#dialogue-ia");
  await d.getByText("Voir l'invite").click();
  await expect(d.locator("#invite")).toHaveValue(/Une veilleuse qui s'allume/);
  await expect(d.getByRole("link", { name: "Ouvrir claude.ai" })).toHaveAttribute("href", "https://claude.ai/new");
  await d.getByRole("button", { name: "Copier l'invite" }).click();
  await expect(d.locator("#messages-ia")).toContainText(/copi/i);

  await d.getByLabel("Colle ici toute la réponse de Claude").fill("rien d'utile");
  await d.getByRole("button", { name: "Lire la réponse" }).click();
  await expect(d.locator(".message.erreur")).toContainText("bloc");

  await d.getByLabel("Colle ici toute la réponse de Claude").fill(REPONSE_CLAUDE);
  await d.getByRole("button", { name: "Lire la réponse" }).click();
  const cahier = page.locator("#cahier");
  await expect(cahier).toContainText("Veilleuse USB qui allume une LED");
  await expect(cahier).toContainText("Mesurer la lumière ambiante");
  await expect(cahier).toContainText("Courant de la LED");
  await expect(d.locator("#sortie-ia")).toContainText("J'ai bien compris");

  await cahier.getByLabel("Le seuil doit-il être réglable ?").fill("Oui, avec un potentiomètre");
  await cahier.getByRole("button", { name: "Enregistrer mes réponses" }).click();
  await expect(cahier).toContainText("Pas de question ouverte");
  await expect(d.locator("#invite")).toHaveValue(/potentiomètre/);
  await sansDebord(page);

  // Tout est gardé dans le brouillon du navigateur.
  await page.reload();
  await expect(page.locator("#cahier")).toContainText("Veilleuse USB qui allume une LED");
});

test("confirmé : formulaire compact et check-list", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "Confirmé" }).check();
  await nouveauProjet(page, "Thermomètre");
  const q = page.locator("#questionnaire");
  await expect(q.locator(".grille-compacte .cellule")).toHaveCount(10);
  await expect(q.locator(".astuce")).toHaveCount(0);
  await q.getByLabel("Que doit faire ta carte ?").fill("Afficher la température sur un écran OLED");
  await q.getByRole("radio", { name: "Pile 9 V" }).check();
  await q.getByLabel("Largeur max (mm)").fill("60");
  await q.getByLabel("Hauteur max (mm)").fill("40");
  const verifs = page.locator("#cahier .verifs");
  await expect(verifs.locator("li.ok")).toHaveCount(4);
  await expect(page.locator("#cahier")).toContainText("60 × 40 mm");
  await sansDebord(page);
});

test("dans un artefact claude.ai, Claude répond directement avec le compte de la personne", async ({ page }) => {
  // Simule le moteur d'artefact de claude.ai : window.claude.use("sample").
  await page.addInitScript((reponse) => {
    const sample = async (_entree: string, o: { onText?: (u: { text: string; delta: string }) => void } = {}) => {
      await new Promise((r) => setTimeout(r, 50));
      o.onText?.({ text: reponse.slice(0, 20), delta: reponse.slice(0, 20) });
      o.onText?.({ text: reponse, delta: reponse.slice(20) });
      return { text: reponse, truncated: false };
    };
    (window as unknown as { claude: unknown }).claude = { use: async (n: string) => (n === "sample" ? sample : null) };
  }, REPONSE_CLAUDE);
  await page.goto("/");
  await expect(page.locator("#etat-ia")).toHaveText("IA : Claude (ton compte)");
  await nouveauProjet(page);
  await page.locator("#questionnaire textarea").fill("Une veilleuse");
  const d = page.locator("#dialogue-ia");
  await d.getByRole("button", { name: "Demander à Claude" }).click();
  await expect(page.locator("#cahier")).toContainText("Veilleuse USB qui allume une LED");
  await expect(d.locator("details.secours")).toBeVisible();
});

test("dans un artefact, un refus d'accès à Claude bascule vers le copier-coller", async ({ page }) => {
  await page.addInitScript(() => {
    const sample = async () => {
      throw { code: "not_granted", message: "refusé" };
    };
    (window as unknown as { claude: unknown }).claude = { use: async (n: string) => (n === "sample" ? sample : null) };
  });
  await page.goto("/");
  await nouveauProjet(page);
  await page.locator("#questionnaire textarea").fill("Une veilleuse");
  const d = page.locator("#dialogue-ia");
  await d.getByRole("button", { name: "Demander à Claude" }).click();
  await expect(d.locator(".message.erreur")).toContainText("copier-coller");
  await expect(d.locator("details.secours")).toHaveAttribute("open", "");
});

test("un projet sur le secteur 230 V affiche l'avertissement et les exigences", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "Confirmé" }).check();
  await nouveauProjet(page, "Lampe");
  await page.locator("#questionnaire").getByRole("radio", { name: "Secteur 230 V (directement)" }).check();
  const alerte = page.locator("#cahier .danger");
  await expect(alerte).toContainText("secteur 230 V");
  await expect(alerte).toContainText("Fusible obligatoire");
  await expect(alerte).toContainText("Mise à la terre");
  await expect(alerte).toContainText("membre expérimenté·e avant la première mise sous tension");
  await expect(page.locator("#dialogue-ia #invite")).toHaveValue(/230 V est autorisée/);
  await sansDebord(page);
});

test("« Actualiser ma demande » sous les champs de texte de la pré-étude", async ({ page }) => {
  await page.goto("/");
  await nouveauProjet(page);
  const q = page.locator("#questionnaire");
  await q.locator("textarea[data-q]").first().fill("Une veilleuse pour la chambre des enfants");
  await q.getByRole("button", { name: "Actualiser ma demande" }).click();
  await expect(q.locator('[data-r="msg-actualiser"]')).toContainText("cahier des charges et invite mis à jour");
  await sansDebord(page);
});
