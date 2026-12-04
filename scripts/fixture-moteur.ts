// Crée la donnée de test du moteur Python : l'exemple placé et routé par la page, avec sa géométrie.
// Usage : npx tsx scripts/fixture-moteur.ts > moteur/tests/donnees/exemple.json
import { readFileSync } from "node:fs";
import { placerEtRouter } from "../src/lib/etape-carte.ts";
import { geometrieCarte } from "../src/lib/moteur.ts";

const p = JSON.parse(readFileSync(new URL("../exemples/projet-exemple.json", import.meta.url), "utf8"));
placerEtRouter(p, undefined, new Date("2026-12-04T12:00:00Z"));
process.stdout.write(JSON.stringify({ projet: p, geometrie: geometrieCarte(p) }, null, 1) + "\n");
