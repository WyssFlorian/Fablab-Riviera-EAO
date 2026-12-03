import { defineConfig } from "@playwright/test";

// Deux largeurs de contrôle, comme pour les autres pages du Fablab : écran d'atelier et téléphone.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: "http://localhost:4173", trace: "off" },
  projects: [
    { name: "ecran-1200", use: { viewport: { width: 1200, height: 900 } } },
    { name: "telephone-390", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: "npm run preview",
    url: "http://localhost:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
