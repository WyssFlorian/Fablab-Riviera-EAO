// Fil de calcul : le placement et le routage durent plusieurs secondes, la page reste utilisable pendant ce temps.
import { executerCalcul, type DemandeCarte } from "./lib/calcul-carte.ts";
import type { Projet } from "./lib/projet.ts";

const fil = globalThis as unknown as { onmessage: (e: MessageEvent<{ projet: Projet; demande: DemandeCarte }>) => void; postMessage(m: unknown): void };

fil.onmessage = (e) => {
  try {
    const { projet, demande } = e.data;
    const bilan = executerCalcul(projet, demande);
    fil.postMessage({ projet, bilan });
  } catch (x) {
    fil.postMessage({ erreur: x instanceof Error ? x.message : String(x) });
  }
};
fil.postMessage({ pret: true });
