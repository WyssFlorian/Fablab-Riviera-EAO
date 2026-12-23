import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";

/**
 * Ouvre un exemple puis déplie toutes les étapes : depuis la version 2, les étapes faites
 * se replient à l'ouverture d'un projet (testé dans navigation.spec.ts).
 */
export async function ouvrirExemple(page: Page, nom: string): Promise<void> {
  await page.getByRole("button", { name: nom }).click();
  // un projet commencé et pas enregistré : la page demande avant de le remplacer (testé dans protection.spec.ts)
  const continuer = page.getByRole("button", { name: "Continuer sans enregistrer" });
  if (await continuer.isVisible()) await continuer.click();
  await toutDeplier(page);
}

export async function toutDeplier(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-ouvrir]")) if (b.offsetParent) b.click();
  });
}

/** Les exemples sont remplis jusqu'à l'étape 8 : remet l'étape n et les suivantes à zéro (deux clics, comme un membre). */
export async function reinitialiser(page: Page, n: number): Promise<void> {
  await page.getByRole("button", { name: `Réinitialiser l'étape ${n} et les suivantes` }).click();
  await page.getByRole("button", { name: `Confirmer : effacer l'étape ${n} et les suivantes` }).click();
  await toutDeplier(page);
}

/**
 * Ouvre un exemple tel qu'il était avant le montage (étape 6), par « Ouvrir un fichier », comme un projet de membre :
 * un exemple ne retire jamais de pièces du stock, la copie prend donc un autre identifiant.
 */
export async function ouvrirAvantMontage(page: Page, fichier: string): Promise<void> {
  const p = JSON.parse(readFileSync(new URL(`../../exemples/${fichier}`, import.meta.url), "utf8"));
  p.verifications = p.verifications.filter((v: { etape: string }) => !["montage", "programmation", "boitier"].includes(v.etape));
  delete p.retraits_stock;
  p.meta.id = `essai-${p.meta.id}`;
  delete p.programme;
  delete p.boitier;
  await page.locator("#ouvrir").setInputFiles({ name: fichier, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(p)) });
  await toutDeplier(page);
}

/** Passe en mode confirmé : réglages avancés visibles, menus « Personnaliser » ouverts (le débutant les a masqués). */
export async function modeConfirme(page: Page): Promise<void> {
  await page.getByRole("radio", { name: "Confirmé" }).check();
}
