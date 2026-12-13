// Champ « Instructions supplémentaires » à la fin des étapes 2, 3, 4, 7 et 8 (Florian, 13.12.2026).
import type { Projet } from "./lib/projet.ts";
import { EXEMPLES_INSTRUCTIONS, noterInstructions, type EtapeInstructions } from "./lib/instructions.ts";
import { echapper } from "./dialogue-ia.ts";

/** Gabarit du panneau ; à brancher avec brancherInstructions. */
export function panneauInstructions(p: Projet, etape: EtapeInstructions, actif = true): string {
  return `
    <div class="panneau instructions-etape" data-instructions="${etape}">
      <h3>Instructions supplémentaires</h3>
      <p class="note">Écris ce que tu veux changer : faire un choix, déplacer ou remplacer quelque chose, ajouter ou retirer un élément. Claude repart du résultat actuel et ne change que ça ; la page recontrôle tout.</p>
      <label class="champ large"><span>Tes instructions pour régénérer l'étape</span>
        <textarea rows="3" maxlength="4000" data-r="instructions" placeholder="${echapper(EXEMPLES_INSTRUCTIONS[etape])}">${echapper(p.instructions?.[etape] ?? "")}</textarea></label>
      <div class="ligne">
        <button class="btn" type="button" data-r="regenerer" ${actif ? "" : "disabled"}>Régénérer l'étape avec ces instructions</button>
        <button class="btn discret" type="button" data-r="effacer-instructions">Effacer</button>
      </div>
      <div class="messages" data-r="msg-instructions" aria-live="polite"></div>
    </div>`;
}

/** Branche le panneau : enregistre le texte dans le projet, puis lance la demande à Claude de l'étape. */
export function brancherInstructions(racine: HTMLElement, p: Projet, etape: EtapeInstructions, o: { modifie: () => void; lancer: () => void; avant?: () => string | null }): void {
  const zone = racine.querySelector<HTMLElement>(`[data-instructions="${etape}"]`);
  if (!zone) return;
  const texte = zone.querySelector<HTMLTextAreaElement>('[data-r="instructions"]')!;
  const msg = zone.querySelector<HTMLElement>('[data-r="msg-instructions"]')!;
  let enregistre = p.instructions?.[etape] ?? "";
  const noter = () => {
    noterInstructions(p, etape, texte.value);
    if ((p.instructions?.[etape] ?? "") !== enregistre) {
      enregistre = p.instructions?.[etape] ?? "";
      o.modifie();
    }
  };
  const bouton = zone.querySelector<HTMLButtonElement>('[data-r="regenerer"]')!;
  // le texte est gardé à chaque frappe ; l'enregistrement (qui redessine l'étape) attend la sortie du champ,
  // sauf vers le bouton « Régénérer » qui enregistre lui-même (sinon le clic serait perdu)
  texte.addEventListener("input", () => noterInstructions(p, etape, texte.value));
  texte.addEventListener("focusout", (e) => {
    if ((e as FocusEvent).relatedTarget === bouton) return;
    noter();
  });
  zone.querySelector('[data-r="effacer-instructions"]')!.addEventListener("click", () => {
    texte.value = "";
    noter();
    msg.innerHTML = "";
  });
  bouton.addEventListener("click", () => {
    noter();
    if (!p.instructions?.[etape]) {
      msg.innerHTML = `<div class="message avertissement">Écris d'abord tes instructions.</div>`;
      return;
    }
    const empeche = o.avant?.();
    if (empeche) {
      msg.innerHTML = `<div class="message avertissement">${echapper(empeche)}</div>`;
      return;
    }
    msg.innerHTML = "";
    o.lancer();
  });
}
