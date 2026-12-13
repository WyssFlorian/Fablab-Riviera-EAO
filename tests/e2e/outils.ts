import type { Page } from "@playwright/test";

/**
 * Ouvre un exemple puis déplie toutes les étapes : depuis la version 2, les étapes faites
 * se replient à l'ouverture d'un projet (testé dans navigation.spec.ts).
 */
export async function ouvrirExemple(page: Page, nom: string): Promise<void> {
  await page.getByRole("button", { name: nom }).click();
  await toutDeplier(page);
}

export async function toutDeplier(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-ouvrir]")) if (b.offsetParent) b.click();
  });
}
