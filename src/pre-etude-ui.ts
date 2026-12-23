// Interface de la pré-étude : questionnaire (pas à pas ou compact) et dialogue avec Claude.
import type { Mode, Projet } from "./lib/projet.ts";
import {
  QUESTIONS,
  appliquerReponses,
  construireInvite,
  controlerPreEtude,
  integrerCahier,
  lireReponseIA,
  questionsOuvertes,
  repondreQuestion,
  reponsesDepuisProjet,
  QUESTION_REFORMULATION,
  PREFIXE_SECTEUR,
  EXIGENCES_SECTEUR,
  concerneSecteur,
  type QuestionPreEtude,
  type ReponsesPreEtude,
} from "./lib/pre-etude.ts";
import { ADRESSE_CLAUDE, ErreurIA, demander, detecterVoie, type EtatIA } from "./lib/ia.ts";

export interface LienPreEtude {
  projet(): Projet | null;
  mode(): Mode;
  /** À appeler après chaque modification du projet (brouillon, résumé). */
  modifie(): void;
}

export function echapper(texte: string): string {
  return texte.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function el<T extends HTMLElement = HTMLElement>(racine: ParentNode, selecteur: string): T {
  const x = racine.querySelector<T>(selecteur);
  if (!x) throw new Error(`Élément manquant : ${selecteur}`);
  return x;
}

export class PreEtude {
  private reponses: ReponsesPreEtude = {};
  private pas = 0;
  private etatIA: EtatIA = { voie: "copier-coller", libelle: "IA : copier-coller vers claude.ai" };
  private enCours: AbortController | null = null;
  private idProjet = "";

  constructor(
    private readonly racine: HTMLElement,
    private readonly lien: LienPreEtude,
  ) {}

  /** Voie IA détectée (artefact, relais ou copier-coller). */
  voieIA(): EtatIA {
    return this.etatIA;
  }

  async demarrer(): Promise<void> {
    this.rendre();
    this.etatIA = await detecterVoie();
    const puce = document.getElementById("etat-ia");
    if (puce) {
      puce.textContent = this.etatIA.libelle;
      puce.className = this.etatIA.voie === "copier-coller" ? "puce info" : "puce ok";
    }
    this.rendre();
  }

  /** Nouveau projet ouvert, ou changement de mode. */
  /** Après une réinitialisation : la pré-étude repart de la première question. */
  oublier(): void {
    this.idProjet = "";
    this.pas = 0;
  }

  rendre(): void {
    const p = this.lien.projet();
    if (!p) {
      this.racine.innerHTML = `<p class="vide">Crée un nouveau projet ou ouvre un fichier ci-dessus pour commencer la pré-étude.</p>`;
      return;
    }
    if (p.meta.id !== this.idProjet) {
      this.idProjet = p.meta.id;
      this.pas = 0;
    }
    this.reponses = reponsesDepuisProjet(p);
    const debutant = this.lien.mode() === "debutant";
    this.racine.innerHTML = `
      <div class="panneau" id="questionnaire">${debutant ? this.gabaritPasAPas() : this.gabaritCompact()}</div>
      <div class="panneau" id="dialogue-ia">${this.gabaritDialogue()}</div>
      <div class="panneau" id="cahier"></div>`;
    this.lierQuestionnaire();
    this.lierDialogue();
    this.rendreCahier();
  }

  // --- Questionnaire -------------------------------------------------------

  private champ(q: QuestionPreEtude, compact: boolean): string {
    const v = (id: string) => echapper(this.reponses[id] ?? "");
    const ex = q.exemple ? ` placeholder="${echapper(q.exemple.split("\n")[0]!)}"` : "";
    const etiquette = compact ? `<span>${echapper(q.question)}</span>` : "";
    switch (q.type) {
      case "texte":
      case "lignes":
        return `<label class="champ large">${etiquette}<textarea data-q="${q.id}" rows="${q.type === "lignes" ? 4 : compact ? 2 : 3}"${ex} aria-label="${echapper(q.question)}">${v(q.id)}</textarea></label>`;
      case "nombre":
        return `<label class="champ court">${etiquette}<input type="text" inputmode="decimal" data-q="${q.id}" value="${v(q.id)}" aria-label="${echapper(q.question)}" /></label>`;
      case "dimensions":
        return `<div class="ligne dims">${compact ? `<span class="etiquette">${echapper(q.question)}</span>` : ""}
          <label class="champ court"><span>Largeur max (mm)</span><input type="text" inputmode="decimal" data-q="largeur" value="${v("largeur")}" /></label>
          <label class="champ court"><span>Hauteur max (mm)</span><input type="text" inputmode="decimal" data-q="hauteur" value="${v("hauteur")}" /></label></div>`;
      case "choix": {
        const actuel = this.reponses[q.id] ?? "";
        const autre = actuel.startsWith("autre:") ? `<label class="option"><input type="radio" name="q-${q.id}" value="${echapper(actuel)}" checked data-q="${q.id}" /><span>${echapper(actuel.slice(6))}</span></label>` : "";
        return `<fieldset class="options" aria-label="${echapper(q.question)}">${compact ? `<legend>${echapper(q.question)}</legend>` : ""}
          ${q.options!.map((o) => `<label class="option"><input type="radio" name="q-${q.id}" value="${o.valeur}" data-q="${q.id}" ${actuel === o.valeur ? "checked" : ""} /><span>${echapper(o.libelle)}</span></label>`).join("")}${autre}
        </fieldset>`;
      }
    }
  }

  private gabaritPasAPas(): string {
    const q = QUESTIONS[this.pas]!;
    const dernier = this.pas === QUESTIONS.length - 1;
    return `
      <div class="progression" aria-hidden="true"><span style="width:${Math.round(((this.pas + 1) / QUESTIONS.length) * 100)}%"></span></div>
      <p class="eyebrow">Question ${this.pas + 1} sur ${QUESTIONS.length} · ${echapper(q.titre)}</p>
      <h3 id="question-courante">${echapper(q.question)}</h3>
      <div class="astuce visible"><b>Pourquoi on te le demande :</b> ${echapper(q.aide)}</div>
      ${this.champ(q, false)}
      ${q.type === "texte" || q.type === "lignes" ? `<div class="ligne"><button class="btn discret" type="button" data-r="actualiser-demande">Actualiser ma demande</button><span class="note" data-r="msg-actualiser" aria-live="polite"></span></div>` : ""}
      <div class="ligne navigation">
        <button class="btn discret" type="button" id="q-precedent" ${this.pas === 0 ? "disabled" : ""}>Précédent</button>
        <button class="btn" type="button" id="q-suivant">${dernier ? "Terminer" : "Suivant"}</button>
      </div>`;
  }

  private gabaritCompact(): string {
    return `
      <h3>Besoin et contraintes</h3>
      <div class="grille-compacte">${QUESTIONS.map((q) => `<div class="cellule ${q.type === "texte" || q.type === "lignes" ? "large" : ""}">${this.champ(q, true)}</div>`).join("")}</div>
      <div class="ligne"><button class="btn discret" type="button" data-r="actualiser-demande">Actualiser ma demande</button><span class="note" data-r="msg-actualiser" aria-live="polite"></span></div>`;
  }

  private lierQuestionnaire(): void {
    const zone = el(this.racine, "#questionnaire");
    const maj = (ev: Event) => {
      const cible = ev.target as HTMLInputElement | HTMLTextAreaElement;
      const id = cible.dataset.q;
      if (!id) return;
      if (cible instanceof HTMLInputElement && cible.type === "radio" && !cible.checked) return;
      this.reponses[id] = cible.value;
      const p = this.lien.projet();
      if (!p) return;
      appliquerReponses(p, this.reponses);
      this.lien.modifie();
      this.rendreCahier();
      this.majInvite();
    };
    zone.addEventListener("input", maj);
    zone.addEventListener("change", maj);
    // « Actualiser ma demande » (Florian, 13.12.2026) : reprend tous les champs, recalcule le cahier et l'invite
    zone.querySelector('[data-r="actualiser-demande"]')?.addEventListener("click", () => {
      zone.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("[data-q]").forEach((c) => {
        if (c instanceof HTMLInputElement && c.type === "radio" && !c.checked) return;
        this.reponses[c.dataset.q!] = c.value;
      });
      const p = this.lien.projet();
      if (!p) return;
      appliquerReponses(p, this.reponses);
      this.lien.modifie();
      this.rendreCahier();
      this.majInvite();
      const m = zone.querySelector<HTMLElement>('[data-r="msg-actualiser"]');
      if (m) m.textContent = "Demande actualisée : cahier des charges et invite mis à jour.";
    });
    zone.querySelector("#q-precedent")?.addEventListener("click", () => this.allerA(this.pas - 1));
    zone.querySelector("#q-suivant")?.addEventListener("click", () => {
      if (this.pas === QUESTIONS.length - 1) {
        document.getElementById("dialogue-ia")?.scrollIntoView({ behavior: "smooth", block: "start" });
        (document.querySelector("#dialogue-ia .btn") as HTMLElement | null)?.focus({ preventScroll: true });
      } else this.allerA(this.pas + 1);
    });
  }

  private allerA(pas: number): void {
    this.pas = Math.max(0, Math.min(QUESTIONS.length - 1, pas));
    el(this.racine, "#questionnaire").innerHTML = this.gabaritPasAPas();
    this.lierQuestionnaire();
    (this.racine.querySelector("#questionnaire [data-q]") as HTMLElement | null)?.focus();
  }

  // --- Dialogue avec Claude ------------------------------------------------

  private gabaritDialogue(): string {
    const voie = this.etatIA.voie;
    const copier = `
      <ol class="etapes-copie">
        <li><div class="ligne"><button class="btn" type="button" id="copier-invite">Copier l'invite</button>
          <a class="btn discret" href="${ADRESSE_CLAUDE}" target="_blank" rel="noopener">Ouvrir claude.ai</a></div>
          <p class="note">Colle l'invite dans une nouvelle conversation claude.ai (ton propre compte, l'offre gratuite suffit).</p>
          <details><summary>Voir l'invite</summary><textarea id="invite" rows="10" readonly aria-label="Invite pour Claude"></textarea></details></li>
        <li><label class="champ large"><span>Colle ici toute la réponse de Claude</span><textarea id="reponse-collee" rows="6"></textarea></label>
          <div class="ligne"><button class="btn" type="button" id="lire-reponse">Lire la réponse</button></div></li>
      </ol>`;
    const direct =
      voie === "artefact"
        ? `<p class="note">Claude répond avec ton compte claude.ai. La première fois, claude.ai te demande d'autoriser cette page.</p>
           <div class="ligne"><button class="btn" type="button" id="demander">Demander à Claude</button><button class="btn discret" type="button" id="arreter" hidden>Arrêter</button></div>`
        : voie === "relais"
          ? `<div class="ligne"><label class="champ court"><span>Code membre</span><input type="text" id="code-membre" autocomplete="off" /></label>
             <button class="btn" type="button" id="demander">Demander à Claude</button></div>`
          : "";
    return `
      <h3>Demander à Claude</h3>
      <p class="intro">Claude relit ton besoin, te pose les questions qui manquent et propose un cahier des charges. Tu peux recommencer autant de fois que tu veux après avoir répondu.</p>
      ${direct}
      ${direct ? `<details class="secours"><summary>Ou passer par le copier-coller vers claude.ai</summary>${copier}</details>` : copier}
      <div class="sortie-ia" id="sortie-ia" aria-live="polite" hidden></div>
      <div class="messages" id="messages-ia" aria-live="polite"></div>`;
  }

  private majInvite(): void {
    const p = this.lien.projet();
    const zone = this.racine.querySelector<HTMLTextAreaElement>("#invite");
    if (p && zone) zone.value = construireInvite(p);
  }

  private message(type: "erreur" | "avertissement" | "succes", texte: string): void {
    const zone = this.racine.querySelector("#messages-ia");
    if (zone) zone.innerHTML = texte ? `<div class="message ${type}">${echapper(texte)}</div>` : "";
  }

  private lierDialogue(): void {
    this.majInvite();
    this.racine.querySelector("#copier-invite")?.addEventListener("click", () => void this.copierInvite());
    this.racine.querySelector("#lire-reponse")?.addEventListener("click", () => {
      this.traiterReponse(el<HTMLTextAreaElement>(this.racine, "#reponse-collee").value, "copier-coller");
    });
    this.racine.querySelector("#demander")?.addEventListener("click", () => void this.demanderDirect());
    this.racine.querySelector("#arreter")?.addEventListener("click", () => this.enCours?.abort());
  }

  private async copierInvite(): Promise<void> {
    const p = this.lien.projet();
    if (!p) return;
    const texte = construireInvite(p);
    try {
      await navigator.clipboard.writeText(texte);
      this.message("succes", "Invite copiée. Colle-la dans claude.ai, puis recopie toute la réponse ici.");
    } catch {
      const zone = el<HTMLTextAreaElement>(this.racine, "#invite");
      (zone.closest("details") as HTMLDetailsElement).open = true;
      zone.select();
      const ok = document.execCommand?.("copy") ?? false;
      this.message(ok ? "succes" : "avertissement", ok ? "Invite copiée." : "Copie automatique impossible : l'invite est sélectionnée, copie-la avec Ctrl+C (ou Cmd+C).");
    }
  }

  private async demanderDirect(): Promise<void> {
    const p = this.lien.projet();
    if (!p) return;
    if (!p.besoins.description.trim()) {
      this.message("avertissement", "Décris d'abord ce que ta carte doit faire (première question).");
      return;
    }
    const bouton = el<HTMLButtonElement>(this.racine, "#demander");
    const arreter = this.racine.querySelector<HTMLButtonElement>("#arreter");
    const sortie = el(this.racine, "#sortie-ia");
    this.enCours = new AbortController();
    bouton.disabled = true;
    if (arreter) arreter.hidden = false;
    sortie.hidden = false;
    sortie.textContent = "Claude réfléchit…";
    this.message("succes", "");
    try {
      const texte = await demander(this.etatIA.voie, construireInvite(p), {
        signal: this.enCours.signal,
        codeMembre: this.racine.querySelector<HTMLInputElement>("#code-membre")?.value.trim(),
        onTexte: (t) => (sortie.textContent = t),
      });
      this.traiterReponse(texte, this.etatIA.voie);
    } catch (e) {
      const err = e instanceof ErreurIA ? e : new ErreurIA("Claude n'a pas pu répondre.", false);
      sortie.textContent = err.partiel ?? "";
      sortie.hidden = !err.partiel;
      if (err.message !== "Demande arrêtée.") this.message("erreur", err.message);
      if (err.basculer) {
        const details = this.racine.querySelector<HTMLDetailsElement>("details.secours");
        if (details) details.open = true;
      }
    } finally {
      this.enCours = null;
      bouton.disabled = false;
      if (arreter) arreter.hidden = true;
    }
  }

  private traiterReponse(texte: string, voie: string): void {
    const p = this.lien.projet();
    if (!p) return;
    const r = lireReponseIA(texte);
    if (!r.ok || !r.cahier) {
      this.message("erreur", r.erreurs.join(" "));
      return;
    }
    integrerCahier(p, r.cahier);
    this.lien.modifie();
    const sortie = el(this.racine, "#sortie-ia");
    sortie.hidden = !r.explication;
    sortie.textContent = r.explication;
    const collee = this.racine.querySelector<HTMLTextAreaElement>("#reponse-collee");
    if (collee) collee.value = "";
    // Le questionnaire reprend les fonctions et contraintes proposées.
    this.reponses = reponsesDepuisProjet(p);
    const q = el(this.racine, "#questionnaire");
    q.innerHTML = this.lien.mode() === "debutant" ? this.gabaritPasAPas() : this.gabaritCompact();
    this.lierQuestionnaire();
    this.rendreCahier();
    this.majInvite();
    const n = r.cahier.questions_ouvertes.length;
    const origine = voie === "artefact" ? "par Claude" : voie === "relais" ? "par le relais" : "depuis claude.ai";
    this.message(
      "succes",
      n
        ? `Cahier des charges mis à jour ${origine}. Claude a encore ${n} question${n > 1 ? "s" : ""} : réponds-y plus bas, puis redemande.`
        : `Cahier des charges mis à jour ${origine}. Vérifie-le avec un·e animateur·ice avant de passer aux pièces.`,
    );
  }

  // --- Cahier des charges -------------------------------------------------

  private rendreCahier(): void {
    const p = this.lien.projet();
    const zone = this.racine.querySelector("#cahier");
    if (!p || !zone) return;
    const b = p.besoins;
    const c = b.contraintes;
    const reformulation = b.questions_reponses.find((q) => q.question === QUESTION_REFORMULATION)?.reponse;
    const ouvertes = questionsOuvertes(p);
    const points = p.verifications.filter((v) => v.etape === "pre-etude" && !v.message.startsWith(PREFIXE_SECTEUR));
    const secteur = concerneSecteur(p);
    const ligne = (t: string, v: string | number | undefined) => `<div><dt>${t}</dt><dd>${v === undefined || v === "" ? "<span class=\"a-definir\">à définir</span>" : echapper(String(v))}</dd></div>`;
    const controles = controlerPreEtude(p);
    zone.innerHTML = `
      ${
        secteur
          ? `<div class="danger" role="alert"><b>Attention : ce projet touche au secteur 230 V.</b> C'est autorisé, mais une erreur peut tuer ou provoquer un incendie. Ces règles sont obligatoires :<ul>${EXIGENCES_SECTEUR.map((m) => `<li>${echapper(m)}</li>`).join("")}</ul><p class="note">Rien n'est branché sur le secteur ? Réponds « Non » à la question du secteur, et corrige ta description si elle en parle.</p></div>`
          : ""
      }
      <h3>Cahier des charges</h3>
      ${reformulation ? `<p class="reformulation">${echapper(reformulation)}</p>` : ""}
      <dl class="resume">
        ${ligne("Alimentation", c.alimentation)}
        ${ligne("Tension", c.tension_v !== undefined ? `${String(c.tension_v).replace(".", ",")} V` : undefined)}
        ${ligne("Taille max", c.largeur_max_mm && c.hauteur_max_mm ? `${c.largeur_max_mm} × ${c.hauteur_max_mm} mm` : undefined)}
        ${ligne("Faces", c.faces ? (c.faces === 1 ? "Simple face" : "Double face") : undefined)}
        ${ligne("Budget", c.budget_chf !== undefined ? `${c.budget_chf} CHF` : undefined)}
      </dl>
      ${b.fonctions.length ? `<div><h4>Fonctions</h4><ul class="liste">${b.fonctions.map((f) => `<li>${echapper(f)}</li>`).join("")}</ul></div>` : ""}
      ${
        ouvertes.length
          ? `<div class="questions-ouvertes"><h4>Questions de Claude</h4>${ouvertes
              .map((q, i) => `<label class="champ large"><span>${echapper(q)}</span><input type="text" data-ouverte="${i}" autocomplete="off" /></label>`)
              .join("")}<div class="ligne"><button class="btn" type="button" id="enregistrer-reponses">Enregistrer mes réponses</button></div></div>`
          : ""
      }
      ${points.length ? `<div><h4>À vérifier avec un·e animateur·ice</h4><ul class="liste a-verifier">${points.map((v) => `<li>${echapper(v.message)}</li>`).join("")}</ul></div>` : ""}
      <div><h4>Contrôles avant de passer aux pièces</h4><ul class="verifs">${controles
        .map((x) => `<li class="${x.ok ? "ok" : ""}"><span aria-hidden="true">${x.ok ? "✓" : "☐"}</span> ${echapper(x.libelle)}<span class="sr">${x.ok ? " : fait" : " : à faire"}</span></li>`)
        .join("")}</ul></div>`;
    zone.querySelector("#enregistrer-reponses")?.addEventListener("click", () => {
      const champs = [...zone.querySelectorAll<HTMLInputElement>("[data-ouverte]")];
      let n = 0;
      for (const champ of champs) {
        const q = ouvertes[Number(champ.dataset.ouverte)];
        if (q && champ.value.trim()) {
          repondreQuestion(p, q, champ.value);
          n++;
        }
      }
      if (!n) return;
      this.lien.modifie();
      this.rendreCahier();
      this.majInvite();
      this.message("succes", "Réponses enregistrées. Redemande à Claude pour mettre à jour le cahier des charges.");
    });
  }
}
