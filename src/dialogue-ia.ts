// Bloc « Demander à Claude » réutilisable : artefact claude.ai, relais, ou copier-coller vers claude.ai.
import { ADRESSE_CLAUDE, ErreurIA, demander, type EtatIA } from "./lib/ia.ts";
import type { Tache } from "./lib/relais.ts";

export function echapper(texte: string): string {
  return texte.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export interface ResultatDialogue {
  message: string;
  explication: string;
}

export interface ConfigDialogue {
  tache: Tache;
  titre: string;
  intro: string;
  /** L'invite complète, recalculée à chaque usage. */
  invite(): string;
  /** Rend un message d'empêchement (rien à demander encore), ou null. */
  avant?(): string | null;
  /** Photos ou captures d'écran à joindre (voie artefact) ; vide = texte seul. */
  images?(): Blob[];
  /** Traite la réponse ; rend le message de succès ou lève une Error avec un message pour la personne. */
  traiter(texte: string, voie: string): ResultatDialogue | Promise<ResultatDialogue>;
  /** Libellé de la zone où coller la réponse (défaut : « Colle ici toute la réponse de Claude »). */
  libelleCollee?: string;
}

export class DialogueIA {
  private enCours: AbortController | null = null;

  constructor(
    private readonly zone: HTMLElement,
    private readonly etat: () => EtatIA,
    private readonly c: ConfigDialogue,
  ) {}

  rendre(): void {
    const voie = this.etat().voie;
    const copier = `
      <ol class="etapes-copie">
        <li><div class="ligne"><button class="btn" type="button" data-r="copier">Copier l'invite</button>
          <a class="btn discret" href="${ADRESSE_CLAUDE}" target="_blank" rel="noopener">Ouvrir claude.ai</a></div>
          <p class="note">Colle l'invite dans une nouvelle conversation claude.ai (ton propre compte).</p>
          <details><summary>Voir l'invite</summary><textarea data-r="invite" rows="10" readonly aria-label="Invite pour Claude"></textarea></details></li>
        <li><label class="champ large"><span>${echapper(this.c.libelleCollee ?? "Colle ici toute la réponse de Claude")}</span><textarea data-r="collee" rows="6"></textarea></label>
          <div class="ligne"><button class="btn" type="button" data-r="lire">Lire la réponse</button></div></li>
      </ol>`;
    const direct =
      voie === "artefact"
        ? `<p class="note">Claude répond avec ton compte claude.ai.</p>
           <div class="ligne"><button class="btn" type="button" data-r="demander">Demander à Claude</button><button class="btn discret" type="button" data-r="arreter" hidden>Arrêter</button></div>`
        : voie === "relais"
          ? `<div class="ligne"><label class="champ court"><span>Code membre</span><input type="text" data-r="code" autocomplete="off" /></label>
             <button class="btn" type="button" data-r="demander">Demander à Claude</button></div>`
          : "";
    this.zone.innerHTML = `
      <h3>${echapper(this.c.titre)}</h3>
      <p class="intro">${echapper(this.c.intro)}</p>
      ${direct}
      ${direct ? `<details class="secours"><summary>Ou passer par le copier-coller vers claude.ai</summary>${copier}</details>` : copier}
      <div class="sortie-ia" data-r="sortie" aria-live="polite" hidden></div>
      <div class="messages" data-r="messages" aria-live="polite"></div>`;
    this.majInvite();
    this.el("copier")?.addEventListener("click", () => void this.copier());
    this.el("lire")?.addEventListener("click", () => void this.traiter((this.el("collee") as HTMLTextAreaElement).value, "copier-coller"));
    this.el("demander")?.addEventListener("click", () => void this.demanderDirect());
    this.el("arreter")?.addEventListener("click", () => this.enCours?.abort());
  }

  /** Relance la demande (instructions supplémentaires) : directe si possible, sinon montre le copier-coller. */
  lancer(message = "Instructions ajoutées à l'invite : copie-la à nouveau vers claude.ai, puis colle la réponse ici."): void {
    this.majInvite();
    const parent = this.zone.closest("details");
    if (parent) parent.open = true;
    if (this.el("demander")) {
      void this.demanderDirect();
      return;
    }
    this.zone.scrollIntoView({ behavior: "smooth", block: "start" });
    this.message("succes", message);
  }

  majInvite(): void {
    const t = this.el("invite") as HTMLTextAreaElement | null;
    if (t) t.value = this.c.invite();
  }

  private el(r: string): HTMLElement | null {
    return this.zone.querySelector(`[data-r="${r}"]`);
  }

  message(type: "erreur" | "avertissement" | "succes", texte: string): void {
    const z = this.el("messages");
    if (z) z.innerHTML = texte ? `<div class="message ${type}">${echapper(texte)}</div>` : "";
  }

  private async copier(): Promise<void> {
    const texte = this.c.invite();
    try {
      await navigator.clipboard.writeText(texte);
      this.message("succes", "Invite copiée. Colle-la dans claude.ai, puis recopie toute la réponse ici.");
    } catch {
      const t = this.el("invite") as HTMLTextAreaElement;
      (t.closest("details") as HTMLDetailsElement).open = true;
      t.select();
      const ok = document.execCommand?.("copy") ?? false;
      this.message(ok ? "succes" : "avertissement", ok ? "Invite copiée." : "Copie automatique impossible : l'invite est sélectionnée, copie-la avec Ctrl+C (ou Cmd+C).");
    }
  }

  private async demanderDirect(): Promise<void> {
    const empeche = this.c.avant?.();
    if (empeche) {
      this.message("avertissement", empeche);
      return;
    }
    const bouton = this.el("demander") as HTMLButtonElement;
    const arreter = this.el("arreter");
    const sortie = this.el("sortie")!;
    this.enCours = new AbortController();
    bouton.disabled = true;
    if (arreter) arreter.hidden = false;
    sortie.hidden = false;
    sortie.textContent = "Claude réfléchit…";
    this.message("succes", "");
    try {
      const texte = await demander(this.etat().voie, this.c.invite(), {
        signal: this.enCours.signal,
        tache: this.c.tache,
        codeMembre: (this.el("code") as HTMLInputElement | null)?.value.trim(),
        onTexte: (t) => (sortie.textContent = t),
        images: this.c.images?.(),
      });
      await this.traiter(texte, this.etat().voie);
    } catch (e) {
      const err = e instanceof ErreurIA ? e : new ErreurIA("Claude n'a pas pu répondre.", false);
      sortie.textContent = err.partiel ?? "";
      sortie.hidden = !err.partiel;
      if (err.message !== "Demande arrêtée.") this.message("erreur", err.message);
      if (err.basculer) {
        const d = this.zone.querySelector<HTMLDetailsElement>("details.secours");
        if (d) d.open = true;
      }
    } finally {
      this.enCours = null;
      bouton.disabled = false;
      if (arreter) arreter.hidden = true;
    }
  }

  private async traiter(texte: string, voie: string): Promise<void> {
    try {
      const r = await this.c.traiter(texte, voie);
      const sortie = this.el("sortie")!;
      sortie.hidden = !r.explication;
      sortie.textContent = r.explication;
      const collee = this.el("collee") as HTMLTextAreaElement | null;
      if (collee) collee.value = "";
      this.majInvite();
      this.message("succes", r.message);
    } catch (e) {
      this.message("erreur", e instanceof Error ? e.message : String(e));
    }
  }
}
