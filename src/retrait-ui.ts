// Panneau « Confirmer le retrait des pièces du stock » (Florian, 12.12.2026), affiché après la recherche de
// pièces (étape 2) et après le montage et les tests (étape 6). Le retrait part dans la file privée des
// compléments, reprise par un·e animateur·ice pour le projet Inventaire.
import type { Projet } from "./lib/projet.ts";
import type { FicheInventaire } from "./lib/pieces.ts";
import { complementsSortie, enregistrerSortie, estExemple, sortieDeStock, type EtapeRetrait } from "./lib/assemblage.ts";
import { NOTE_SANS_RELAIS, libelleEnvoi, merciTransmission, sansRelais, transmettreComplements } from "./lib/transmission.ts";
import { enregistrerFichier } from "./lib/telechargement.ts";
import { echapper } from "./dialogue-ia.ts";
import { fichesIntrouvables } from "./lib/pieces.ts";

const TEXTES: Record<EtapeRetrait, { intro: string; deja: string }> = {
  pieces: {
    intro: "Une fois les pièces sorties des tiroirs, confirme ce que tu as pris. Le Fablab sait alors quoi racheter. Les pièces ajoutées plus tard (borniers de l'étape 4, pièce abîmée) se confirment à l'étape 6.",
    deja: "Retrait déjà confirmé pour toutes les pièces de la liste.",
  },
  montage: {
    intro: "Confirme les pièces prises en plus depuis la recherche de pièces : borniers ajoutés, pièce abîmée ou perdue au montage. Ce qui est déjà confirmé n'est pas compté deux fois.",
    deja: "Retrait déjà confirmé pour toutes les pièces du projet. Si tu as pris d'autres pièces (pièce abîmée), corrige la quantité et confirme à nouveau.",
  },
};

/** HTML du panneau ; `id` distingue les deux étapes dans la page. */
export function panneauRetrait(p: Projet, fiches: FicheInventaire[], etape: EtapeRetrait): string {
  const lignes = sortieDeStock(p, fiches);
  const id = `retrait-${etape}`;
  const exemple = estExemple(p);
  // pièces dont la fiche a disparu de l'inventaire : pas de retrait possible, à signaler (Inventaire, 15.12.2026)
  const perdues = fichesIntrouvables(p.composants, fiches);
  const notePerdues = perdues.length
    ? `<p class="message avertissement">Plus de fiche dans l'inventaire pour ${echapper(perdues.map((c) => c.ref).join(", "))} (retirée ou fusionnée) : leur retrait ne peut pas être compté. Remplace-les à l'étape 2 (« Remplacer »), ou signale-le à un·e animateur·ice.</p>`
    : "";
  if (exemple && !lignes.length)
    return `<div class="panneau retrait-stock" id="${id}"><h3>Retrait des pièces du stock</h3><p class="note">Projet d'exemple : aucune pièce n'est retirée du stock.</p></div>`;
  if (!lignes.length)
    return `<div class="panneau retrait-stock" id="${id}"><h3>Retrait des pièces du stock</h3>${notePerdues}<p class="note">Aucune ${perdues.length ? "autre " : ""}pièce du stock du Fablab dans ce projet.</p></div>`;
  const reste = lignes.some((l) => l.quantite > 0);
  const dejaCol = lignes.some((l) => l.deja > 0);
  const corps = (contenu: string) =>
    exemple
      ? // Florian (13.12.2026) : dans un exemple, un retrait reste possible, avec une double confirmation
        `<p class="note">Projet d'exemple : aucune pièce n'est retirée du stock, sauf si tu as vraiment pris des pièces dans les tiroirs pour le réaliser.</p>
    <details class="retrait-exemple"><summary>J'ai vraiment pris des pièces du stock pour cet exemple</summary>
    ${contenu}
    </details>`
      : contenu;
  return `<div class="panneau retrait-stock" id="${id}">
    <h3>Retrait des pièces du stock</h3>
    ${notePerdues}
    ${corps(`<p class="astuce"><b>Astuce :</b> ${TEXTES[etape].intro} L'envoi part dans une file privée, reprise par un·e animateur·ice.</p>
    <table class="sortie"><thead><tr><th>Pièce</th><th>Tiroir</th><th>Pour</th>${dejaCol ? "<th>Déjà retiré</th>" : ""}<th>À retirer</th></tr></thead><tbody>${lignes
      .map(
        (l, i) =>
          `<tr><td>${echapper(l.nom)}</td><td>${echapper(l.tiroir ?? "")}</td><td>${echapper(l.refs.join(", "))}</td>${dejaCol ? `<td>${l.deja}</td>` : ""}<td><input type="number" min="0" max="999" step="1" inputmode="numeric" data-sortie="${i}" value="${l.quantite}" aria-label="Quantité à retirer : ${echapper(l.nom)}"></td></tr>`,
      )
      .join("")}</tbody></table>
    ${reste ? "" : `<p class="message succes">${TEXTES[etape].deja}</p>`}
    ${exemple ? `<label class="case"><input type="checkbox" data-r="confirme-exemple" /> Ces pièces sont vraiment sorties des tiroirs du Fablab (première confirmation)</label>` : ""}
    ${sansRelais() ? `<p class="message avertissement">${echapper(NOTE_SANS_RELAIS)}</p>` : ""}
    <div class="ligne"><button class="btn" type="button" data-r="envoyer-sortie"${exemple ? " disabled" : ""}>${libelleEnvoi("Confirmer le retrait des pièces du stock", "Confirmer le retrait et télécharger le fichier")}</button>${sansRelais() ? "" : `<button class="btn discret" type="button" data-r="telecharger-sortie">Télécharger le fichier</button>`}</div>
    <p class="note" data-r="etat-sortie" aria-live="polite"></p>`)}
  </div>`;
}

/** Branche les boutons du panneau rendu par `panneauRetrait` dans `racine`. */
export function brancherRetrait(racine: HTMLElement, p: Projet, fiches: FicheInventaire[], etape: EtapeRetrait, modifie: () => void): void {
  const zone = racine.querySelector<HTMLElement>(`#retrait-${etape}`);
  if (!zone) return;
  const lignes = sortieDeStock(p, fiches);
  const quantites = () =>
    lignes.map((l, i) => {
      const v = Number((zone.querySelector<HTMLInputElement>(`[data-sortie="${i}"]`)?.value ?? "").replace(",", "."));
      return { ...l, quantite: Number.isFinite(v) && v >= 0 ? Math.round(v) : l.quantite };
    });
  const etat = zone.querySelector<HTMLElement>('[data-r="etat-sortie"]');
  const bouton = zone.querySelector<HTMLButtonElement>('[data-r="envoyer-sortie"]');
  const caseExemple = zone.querySelector<HTMLInputElement>('[data-r="confirme-exemple"]');
  let secondeConfirmation = false;
  caseExemple?.addEventListener("change", () => {
    bouton!.disabled = !caseExemple.checked;
    secondeConfirmation = false;
    bouton!.textContent = libelleEnvoi("Confirmer le retrait des pièces du stock", "Confirmer le retrait et télécharger le fichier");
  });
  bouton?.addEventListener("click", async () => {
    const ls = quantites().filter((l) => l.quantite > 0);
    if (!ls.length) return void (etat!.textContent = "Rien à retirer : toutes les quantités sont à 0.");
    if (caseExemple && !secondeConfirmation) {
      // projet d'exemple : seconde confirmation avant l'envoi
      const n = ls.reduce((t, l) => t + l.quantite, 0);
      secondeConfirmation = true;
      bouton.textContent = `Oui, retirer ${n} pièce${n > 1 ? "s" : ""} du stock (seconde confirmation)`;
      etat!.textContent = "Projet d'exemple : clique encore une fois pour confirmer que ces pièces sont sorties du stock.";
      return;
    }
    etat!.textContent = "Envoi…";
    const t = await transmettreComplements(complementsSortie(p, ls), "Fablab-Riviera-retrait-stock");
    if (t.erreur) return void (etat!.textContent = t.erreur);
    enregistrerSortie(p, ls, etape);
    modifie();
    // le panneau se redessine avec les quantités restantes (s'il est encore dans la page)
    const actuel = racine.querySelector<HTMLElement>(`#retrait-${etape}`);
    if (actuel === zone) {
      zone.outerHTML = panneauRetrait(p, fiches, etape);
      brancherRetrait(racine, p, fiches, etape, modifie);
    }
    const total = ls.reduce((t, l) => t + l.quantite, 0);
    const e = racine.querySelector<HTMLElement>(`#retrait-${etape} [data-r="etat-sortie"]`);
    if (e) e.textContent = merciTransmission(t, `Retrait confirmé : ${total} pièce${total > 1 ? "s" : ""}. Merci !`);
  });
  zone.querySelector('[data-r="telecharger-sortie"]')?.addEventListener("click", async () => {
    const ls = quantites().filter((l) => l.quantite > 0);
    const err = await enregistrerFichier(`Fablab-Riviera-retrait-stock-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ complements: complementsSortie(p, ls) }, null, 2), "application/json");
    if (err) etat!.textContent = err;
  });
}
