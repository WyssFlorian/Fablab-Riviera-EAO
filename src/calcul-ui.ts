// Lance un calcul de carte en tâche de fond, avec le temps écoulé et un bouton « Arrêter ».
import FilCalcul from "./calcul.worker.ts?worker&inline";
import { empreinteProjet, executerCalcul, inchange, reporterCalcul, type BilanCalcul, type DemandeCarte } from "./lib/calcul-carte.ts";
import type { Projet } from "./lib/projet.ts";

export class CalculArrete extends Error {
  constructor() {
    super("Calcul arrêté : la carte n'a pas changé.");
  }
}

let arreterEnCours: (() => void) | null = null;

/** Un calcul de carte à la fois : le précédent est abandonné. */
export function arreterCalcul(): void {
  arreterEnCours?.();
}

/** Calcule hors de la page. Rend `undefined` si le navigateur n'accepte pas de fil de calcul. */
function dansUnFil(projet: Projet, demande: DemandeCarte): Promise<{ projet: Projet; bilan: BilanCalcul } | undefined> {
  return new Promise((ok, echec) => {
    let fil: Worker;
    try {
      fil = new FilCalcul();
    } catch {
      return ok(undefined);
    }
    let pret = false;
    // claude.ai ou un navigateur ancien peut refuser le fil sans le dire : on n'attend pas plus de 4 s qu'il réponde
    const attente = setTimeout(() => finir(() => ok(undefined)), 4000);
    const finir = (suite: () => void) => {
      clearTimeout(attente);
      arreterEnCours = null;
      fil.terminate();
      suite();
    };
    arreterEnCours = () => finir(() => echec(new CalculArrete()));
    fil.onerror = (e) => {
      e.preventDefault?.();
      finir(() => (pret ? echec(new Error(e.message || "Le calcul de la carte a échoué.")) : ok(undefined)));
    };
    fil.onmessage = (e: MessageEvent<{ pret?: boolean; erreur?: string; projet?: Projet; bilan?: BilanCalcul }>) => {
      const m = e.data;
      if (m.pret) {
        pret = true;
        clearTimeout(attente);
        fil.postMessage({ projet, demande });
      } else if (m.projet && m.bilan) finir(() => ok({ projet: m.projet!, bilan: m.bilan! }));
      else finir(() => echec(new Error(m.erreur ?? "Le calcul de la carte a échoué.")));
    };
  });
}

/**
 * Calcule la carte et reporte le résultat dans `p`. `zone` montre le temps écoulé et « Arrêter ».
 * Rejette si la personne arrête, ou si elle a changé le projet entre-temps (le résultat ne vaudrait plus).
 */
export async function calculerCarte(p: Projet, demande: DemandeCarte, zone: Element | null): Promise<BilanCalcul> {
  arreterCalcul();
  const debut = Date.now();
  const avant = empreinteProjet(p);
  const nHistorique = p.historique.length;
  if (zone) {
    zone.innerHTML = `<div class="message calcul-en-cours"><span>Calcul en cours… <span data-r="ecoule" aria-hidden="true">0 s</span> (15 secondes au plus en général)</span> <button class="btn discret" type="button" data-r="arreter-calcul">Arrêter</button></div>`;
    zone.querySelector('[data-r="arreter-calcul"]')!.addEventListener("click", arreterCalcul);
  }
  const horloge = setInterval(() => {
    const s = zone?.querySelector('[data-r="ecoule"]');
    if (s) s.textContent = `${Math.round((Date.now() - debut) / 1000)} s`;
  }, 1000);
  try {
    const r = await dansUnFil(structuredClone(p), demande);
    if (!r) {
      // pas de fil de calcul ici : même calcul dans la page, qui se fige le temps de finir
      zone?.querySelector('[data-r="arreter-calcul"]')?.remove();
      await new Promise((suite) => setTimeout(suite, 30));
      return executerCalcul(p, demande);
    }
    if (!inchange(p, avant)) throw new Error("Le projet a changé pendant le calcul : relance-le pour en tenir compte.");
    reporterCalcul(p, r.projet, nHistorique);
    return r.bilan;
  } finally {
    clearInterval(horloge);
  }
}
