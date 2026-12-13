// Interface de l'étape 7 : programmation de la carte (Arduino Nano et autres cartes programmables).
import type { Projet } from "./lib/projet.ts";
import type { EtatIA } from "./lib/ia.ts";
import { estCoche } from "./lib/schema.ts";
import {
  bibliothequesProbables,
  brochesProgramme,
  carteProgrammable,
  cocherProgrammation,
  construireInviteProgramme,
  controlesProgrammation,
  enregistrerProgramme,
  lireReponseProgramme,
  nomCroquis,
  PREPARER_IDE,
  programmeTest,
  texteRole,
} from "./lib/programmation.ts";
import { enregistrerFichier } from "./lib/telechargement.ts";
import { panneauInstructions, brancherInstructions } from "./instructions-ui.ts";
import { avecInstructions } from "./lib/instructions.ts";
import { DialogueIA, echapper } from "./dialogue-ia.ts";

export interface LienProgrammation {
  projet(): Projet | null;
  etatIA(): EtatIA;
  modifie(): void;
}

const ETAPE = "programmation" as const;

export class Programmation {
  private dialogue: DialogueIA | null = null;
  private avertissements: string[] = [];
  /** Vrai pendant l'enregistrement d'une réponse de Claude : l'étape n'est pas redessinée, l'explication reste visible. */
  private garderAffichage = false;

  constructor(
    private readonly racine: HTMLElement,
    private readonly lien: LienProgrammation,
  ) {}

  rafraichir(): void {
    if (this.garderAffichage) return;
    this.rendre();
  }

  private caseCoche(p: Projet, libelle: string): string {
    return `<li><label><input type="checkbox" data-coche="${echapper(libelle)}" ${estCoche(p, libelle, ETAPE) ? "checked" : ""}> ${echapper(libelle)}</label></li>`;
  }

  rendre(): void {
    const p = this.lien.projet();
    if (!p) {
      this.racine.innerHTML = `<p class="vide">Crée ou ouvre un projet pour programmer sa carte.</p>`;
      return;
    }
    const carte = carteProgrammable(p);
    if (!carte) {
      this.racine.innerHTML = `<p class="vide">Pas de carte programmable (Arduino, ESP, Pico…) dans ce projet : rien à programmer. Passe à l'étape suivante.</p>`;
      return;
    }
    const broches = brochesProgramme(p);
    const libs = bibliothequesProbables(p);
    const test = programmeTest(p) ?? "";
    const code = p.programme?.code ?? "";
    const controles = controlesProgrammation(p);

    this.racine.innerHTML = `
      <div class="panneau" id="prog-ide">
        <h3>1. Préparer l'IDE Arduino</h3>
        <p class="note">Carte trouvée au schéma : <b>${echapper(carte.ref)}</b>, ${echapper(carte.nom)}. Logiciel : Arduino IDE 2 (gratuit), installé sur le PC de l'atelier (à confirmer).</p>
        <ol class="liste">${carte.ide.map((x) => `<li>${echapper(x)}</li>`).join("")}</ol>
        <p class="astuce"><b>Astuce :</b> branche la carte par USB <b>sans</b> le bloc d'alimentation pendant le téléversement : tu ne risques pas de mettre deux alimentations en parallèle (à confirmer selon la carte).</p>
        <ul class="verifs montage">${this.caseCoche(p, PREPARER_IDE)}</ul>
      </div>
      <div class="panneau" id="prog-broches">
        <h3>2. Broches de ta carte</h3>
        <p class="note explication">Lues sur ton schéma : le programme utilise ces noms. Si tu changes un fil, refais le schéma.</p>
        ${
          broches.length
            ? `<table class="sortie broches-prog"><thead><tr><th>Broche</th><th>Nom dans le code</th><th>Rôle</th><th>Branchée à</th></tr></thead><tbody>${broches
                .map((b) => `<tr><td><b>${echapper(b.broche)}</b></td><td><code>${echapper(b.constante)}</code></td><td>${echapper(texteRole(b.role))}${b.pullup ? " (INPUT_PULLUP)" : ""}</td><td>${echapper(b.vers)}</td></tr>`)
                .join("")}</tbody></table>`
            : `<p class="message avertissement">Aucune broche de ${echapper(carte.ref)} n'est reliée au schéma. Termine d'abord le schéma (étape 3).</p>`
        }
      </div>
      <div class="panneau" id="prog-test">
        <h3>3. Test de vie</h3>
        <p class="astuce"><b>Astuce :</b> téléverse d'abord ce petit programme, sans bibliothèque. La LED « L » de la carte clignote, le moniteur série (9600 bauds) affiche l'état des boutons quand tu appuies, le buzzer bipe au démarrage : la carte et le câblage sont bons.</p>
        <textarea class="code" readonly rows="12" aria-label="Programme de test de vie" data-r="code-test">${echapper(test)}</textarea>
        <div class="ligne"><button class="btn discret" type="button" data-r="telecharger-test">Télécharger ${echapper(nomCroquis(p, "_test"))}.ino</button><button class="btn discret" type="button" data-r="copier-test">Copier</button></div>
        <p class="note" data-r="etat-test" aria-live="polite"></p>
        <ul class="verifs montage">${this.caseCoche(p, controles[1]!)}</ul>
      </div>
      <div class="panneau" id="prog-complet">
        <h3>4. Programme complet</h3>
        <p class="note explication">Claude écrit le programme à partir des fonctions de ta pré-étude et des broches ci-dessus. Tu peux aussi coller ou corriger le programme toi-même : il est gardé dans le projet.</p>
        ${libs.length ? `<p class="note"><b>Bibliothèques probables</b> (Croquis → Inclure une bibliothèque → Gérer les bibliothèques, puis chercher le nom ; nom exact à confirmer) : ${libs.map((b) => `${echapper(b.nom)} pour ${echapper(b.pour)}`).join(" ; ")}.</p>` : ""}
        ${p.programme ? `<details class="redemander"><summary>Redemander le programme à Claude</summary><div data-r="dialogue-prog"></div></details>` : `<div data-r="dialogue-prog"></div>`}
        <label class="champ large"><span>Programme (.ino)</span><textarea class="code" rows="16" data-r="code-complet" spellcheck="false" placeholder="Le programme de Claude arrive ici. Tu peux aussi coller le tien.">${echapper(code)}</textarea></label>
        <div class="ligne"><button class="btn discret" type="button" data-r="actualiser-programme">Actualiser le programme</button></div>
        ${p.programme?.bibliotheques.length ? `<p class="note"><b>À installer :</b> ${p.programme.bibliotheques.map(echapper).join(", ")}.</p>` : ""}
        <div class="messages" data-r="msg-prog" aria-live="polite">${this.avertissements.map((a) => `<div class="message avertissement">${echapper(a)}</div>`).join("")}</div>
        <div class="ligne"><button class="btn discret" type="button" data-r="telecharger-complet" ${code ? "" : "disabled"}>Télécharger ${echapper(nomCroquis(p))}.ino</button></div>
        <p class="note explication">L'IDE Arduino veut le fichier dans un dossier du même nom (${echapper(nomCroquis(p))}). Il le propose tout seul à l'ouverture.</p>
        <ul class="verifs montage">${this.caseCoche(p, controles[2]!)}</ul>
      </div>
      <div class="panneau" id="prog-tests">
        <h3>5. Tester les fonctions une par une</h3>
        <p class="astuce"><b>Astuce :</b> si une fonction ne marche pas, ouvre le moniteur série et ajoute des <code>Serial.println</code> : tu vois où le programme passe. Tu peux aussi demander à Claude en collant le message d'erreur.</p>
        <ul class="verifs montage">${controles.slice(3).map((c) => this.caseCoche(p, c)).join("") || `<li class="note">Ajoute des fonctions à la pré-étude pour avoir la liste des tests.</li>`}</ul>
      </div>
      ${panneauInstructions(p, "programmation")}`;

    this.racine.querySelectorAll<HTMLInputElement>("[data-coche]").forEach((i) =>
      i.addEventListener("change", () => {
        cocherProgrammation(p, i.dataset.coche!, i.checked);
        this.lien.modifie();
      }),
    );
    const etatTest = this.racine.querySelector<HTMLElement>('[data-r="etat-test"]')!;
    this.racine.querySelector('[data-r="telecharger-test"]')?.addEventListener("click", async () => {
      const err = await enregistrerFichier(`${nomCroquis(p, "_test")}.ino`, test, "text/plain");
      etatTest.textContent = err ?? "";
    });
    this.racine.querySelector('[data-r="copier-test"]')?.addEventListener("click", async () => {
      const zone = this.racine.querySelector<HTMLTextAreaElement>('[data-r="code-test"]')!;
      try {
        await navigator.clipboard.writeText(test);
        etatTest.textContent = "Copié : colle-le dans un nouveau croquis de l'IDE Arduino.";
      } catch {
        zone.focus();
        zone.select();
        etatTest.textContent = "Le texte est sélectionné : copie-le avec Ctrl+C (ou Cmd+C).";
      }
    });
    const zoneCode = this.racine.querySelector<HTMLTextAreaElement>('[data-r="code-complet"]')!;
    // programme collé ou modifié à la main : l'ancien message du copier-coller (« Invite copiée… ») n'a plus lieu d'être
    zoneCode.addEventListener("input", () => this.dialogue?.message("succes", ""));
    const boutonCode = this.racine.querySelector<HTMLButtonElement>('[data-r="actualiser-programme"]')!;
    // programme modifié : vérifié et enregistré en quittant le champ, ou par « Actualiser le programme » (Florian, 13.12.2026)
    const appliquerCode = (expres: boolean) => {
      const v = zoneCode.value.trim();
      if (!expres && v === (p.programme?.code ?? "").trim()) return;
      if (!v) {
        delete p.programme;
      } else {
        const r = lireReponseProgramme(p, v);
        this.avertissements = [...r.erreurs, ...r.avertissements];
        enregistrerProgramme(p, v, r.bibliotheques.length ? r.bibliotheques : (p.programme?.bibliotheques ?? []), "membre");
      }
      this.lien.modifie();
      this.rendre();
      if (expres) {
        const z = this.racine.querySelector('[data-r="msg-prog"]');
        if (z) z.insertAdjacentHTML("afterbegin", `<div class="message succes">Programme actualisé et revérifié contre le schéma.</div>`);
      }
    };
    zoneCode.addEventListener("focusout", (e) => {
      if ((e as FocusEvent).relatedTarget === boutonCode) return;
      appliquerCode(false);
    });
    boutonCode.addEventListener("click", () => appliquerCode(true));
    this.racine.querySelector('[data-r="telecharger-complet"]')?.addEventListener("click", async () => {
      const err = await enregistrerFichier(`${nomCroquis(p)}.ino`, p.programme?.code ?? zoneCode.value, "text/plain");
      const z = this.racine.querySelector('[data-r="msg-prog"]');
      if (err && z) z.innerHTML = `<div class="message erreur">${echapper(err)}</div>`;
    });
    this.dialogue = new DialogueIA(this.racine.querySelector('[data-r="dialogue-prog"]')!, this.lien.etatIA, {
      tache: "programmation",
      titre: "Demander le programme à Claude",
      libelleCollee: "Colle ici toute la réponse de Claude, ou seulement le programme",
      intro: "Claude voit ta pré-étude, les broches de ton schéma et les pièces, et écrit un programme commenté en français.",
      invite: () => avecInstructions(construireInviteProgramme(this.lien.projet()!), this.lien.projet()!, "programmation"),
      avant: () => (brochesProgramme(this.lien.projet()!).length ? null : "Aucune broche de la carte n'est reliée au schéma : termine d'abord le schéma."),
      traiter: (texte) => {
        const r = lireReponseProgramme(p, texte);
        if (!r.ok || !r.code) throw new Error(r.erreurs.join(" "));
        enregistrerProgramme(p, r.code, r.bibliotheques, "ia");
        this.avertissements = r.avertissements;
        this.garderAffichage = true;
        try {
          this.lien.modifie();
        } finally {
          this.garderAffichage = false;
        }
        // sans redessiner l'étape : la réponse de Claude (comment tester) reste affichée
        zoneCode.value = r.code;
        const tel = this.racine.querySelector<HTMLButtonElement>('[data-r="telecharger-complet"]');
        if (tel) tel.disabled = false;
        const z = this.racine.querySelector('[data-r="msg-prog"]');
        if (z)
          z.innerHTML = [
            ...(r.bibliotheques.length ? [`<div class="message"><b>À installer :</b> ${r.bibliotheques.map(echapper).join(", ")}.</div>`] : []),
            ...r.avertissements.map((a) => `<div class="message avertissement">${echapper(a)}</div>`),
          ].join("");
        return { message: `Programme reçu (${r.code.split("\n").length} lignes)${r.avertissements.length ? ", avec des points à vérifier" : ""}. Il est dans la zone « Programme » ci-dessous.`, explication: r.conseils };
      },
    });
    this.dialogue.rendre();
    brancherInstructions(this.racine, p, "programmation", { modifie: () => { this.lien.modifie(); this.dialogue?.majInvite(); }, lancer: () => this.dialogue?.lancer() });
  }
}
