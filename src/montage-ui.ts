// Interface de l'étape 6 : montage (ordre de soudure, fils), contrôles avant tension, validation 230 V,
// première mise sous tension et tests, aide au dépannage, sortie de stock.
import type { Projet } from "./lib/projet.ts";
import type { EtatIA } from "./lib/ia.ts";
import type { FicheInventaire } from "./lib/pieces.ts";
import { composantsCarte } from "./lib/carte.ts";
import { concerneSecteur } from "./lib/pre-etude.ts";
import { cocher, estCoche } from "./lib/schema.ts";
import {
  MESSAGE_SORTIE,
  cablageFils,
  complementsSortie,
  construireInviteDepannage,
  controlesAvantTension,
  enregistrerSortie,
  enregistrerValidation230,
  etapesMiseSousTension,
  ordreSoudure,
  pretPourTension,
  sortieDeStock,
  validation230,
  type Controle,
} from "./lib/assemblage.ts";
import { deposerComplements } from "./lib/relais.ts";
import { enregistrerFichier } from "./lib/telechargement.ts";
import { DialogueIA, echapper } from "./dialogue-ia.ts";

export interface LienMontage {
  projet(): Projet | null;
  etatIA(): EtatIA;
  modifie(): void;
}

const ETAPE = "montage" as const;

export class Montage {
  private dialogue: DialogueIA | null = null;
  private symptome = "";

  constructor(
    private readonly racine: HTMLElement,
    private readonly fiches: FicheInventaire[],
    private readonly lien: LienMontage,
  ) {}

  rafraichir(): void {
    this.rendre();
  }

  private cases(p: Projet, liste: Controle[], actif = true): string {
    return `<ul class="verifs montage">${liste
      .map(
        (c) => `<li><label><input type="checkbox" data-coche="${echapper(c.libelle)}" ${estCoche(p, c.libelle, ETAPE) ? "checked" : ""} ${actif ? "" : "disabled"}> ${echapper(c.libelle)}</label>${c.detail ? `<span class="note">${echapper(c.detail)}</span>` : ""}</li>`,
      )
      .join("")}</ul>`;
  }

  rendre(): void {
    const p = this.lien.projet();
    if (!p) {
      this.racine.innerHTML = `<p class="vide">Crée ou ouvre un projet pour préparer son montage.</p>`;
      return;
    }
    if (!p.carte.placements.length || !composantsCarte(p).length) {
      this.racine.innerHTML = `<p class="vide">Il faut d'abord une carte placée et routée (étape 4).</p>`;
      return;
    }
    const secteur = concerneSecteur(p);
    const ordre = ordreSoudure(p);
    const fils = cablageFils(p);
    const pret = pretPourTension(p);
    const valide = validation230(p);
    const lignes = sortieDeStock(p, this.fiches);
    const sortieFaite = estCoche(p, MESSAGE_SORTIE, ETAPE);

    this.racine.innerHTML = `
      ${secteur ? `<div class="danger" role="alert"><b>Secteur 230 V.</b> Rien n'est branché sur le secteur avant le contrôle et la validation d'un membre expérimenté (plus bas). Tous les contrôles se font carte débranchée.</div>` : ""}
      <div class="panneau" id="soudure">
        <h3>1. Ordre de soudure</h3>
        <p class="astuce"><b>Astuce :</b> on soude des pièces les plus basses aux plus hautes : posée à l'envers sur la table, la carte tient la pièce toute seule. Fer vers 330 °C (à confirmer selon la soudure de l'atelier), 2 à 3 secondes par point.</p>
        ${ordre
          .map(
            (e) => `<h4>${echapper(e.titre)}</h4>${e.conseil ? `<p class="note">${echapper(e.conseil)}</p>` : ""}
          <ul class="verifs montage">${e.pieces
            .map((x) => {
              const lib = `Soudé : ${x.ref}`;
              return `<li><label><input type="checkbox" data-coche="${echapper(lib)}" ${estCoche(p, lib, ETAPE) ? "checked" : ""}> <b>${echapper(x.ref)}</b> ${echapper(x.designation)}</label>${x.sens ? `<span class="note sens">Sens : ${echapper(x.sens)}</span>` : ""}</li>`;
            })
            .join("")}</ul>`,
          )
          .join("")}
      </div>
      ${
        fils.length
          ? `<div class="panneau" id="fils">
        <h3>2. Câblage des pièces reliées par des fils</h3>
        <p class="astuce"><b>Astuce :</b> fil souple, une couleur par liaison si possible (rouge pour le +, noir pour la masse). Gaine thermorétractable sur chaque soudure de fil, et au plus 2 fils sous une même borne à vis.</p>
        <ul class="liste">${fils.map((x) => `<li>${echapper(x.de)} → ${echapper(x.a)} <span class="note">(${echapper(x.net)}${x.secteur ? ", 230 V : fil de section adaptée" : ""})</span></li>`).join("")}</ul>
      </div>`
          : ""
      }
      <div class="panneau" id="controles-montage">
        <h3>${fils.length ? "3" : "2"}. Contrôles avant la première mise sous tension</h3>
        <p class="astuce"><b>Astuce :</b> carte débranchée, multimètre sur la position « bip » (continuité) puis ohmmètre.</p>
        ${this.cases(p, controlesAvantTension(p))}
        ${
          secteur
            ? `<div class="danger validation-230">
          <b>Contrôle du 230 V par un membre expérimenté (obligatoire).</b>
          ${
            valide
              ? `<p>Validé : ${echapper(valide)}.</p><button class="btn discret" type="button" data-r="annuler-230">Annuler la validation</button>`
              : `<p>Un membre expérimenté refait les contrôles 230 V avec toi, puis inscrit son nom. Sans cette validation, ne branche pas la carte sur le secteur.</p>
          <div class="ligne"><label class="champ"><span>Nom du membre expérimenté</span><input type="text" data-r="membre-230" maxlength="80" autocomplete="off"></label>
          <button class="btn" type="button" data-r="valider-230">Valider le contrôle 230 V</button></div>`
          }
        </div>`
            : ""
        }
      </div>
      <div class="panneau" id="tension">
        <h3>${fils.length ? "4" : "3"}. Première mise sous tension et tests</h3>
        ${
          pret.pret
            ? `<p class="message succes">Contrôles faits : tu peux passer à la mise sous tension.</p>`
            : `<p class="message avertissement">Avant de brancher, il reste : ${echapper(pret.manque.join(" ; "))}.</p>`
        }
        ${this.cases(p, etapesMiseSousTension(p), pret.pret)}
      </div>
      <div class="panneau" id="depannage">
        <label class="champ large"><span>Un test ne marche pas ? Décris ce que tu observes (tensions mesurées, ce qui chauffe, ce qui ne s'allume pas)</span><textarea data-r="symptome" rows="3">${echapper(this.symptome)}</textarea></label>
        <div data-r="dialogue-depannage"></div>
      </div>
      <div class="panneau" id="sortie-stock">
        <h3>Sortie de stock</h3>
        <p class="astuce"><b>Astuce :</b> confirme les pièces que tu as vraiment prises dans les tiroirs. Le Fablab sait alors quoi racheter. L'envoi part dans une file privée, reprise par un·e animateur·ice.</p>
        ${
          lignes.length
            ? `<table class="sortie"><thead><tr><th>Pièce</th><th>Tiroir</th><th>Pour</th><th>Prises</th></tr></thead><tbody>${lignes
                .map((l, i) => `<tr><td>${echapper(l.nom)}</td><td>${echapper(l.tiroir ?? "")}</td><td>${echapper(l.refs.join(", "))}</td><td><input type="number" min="0" max="999" step="1" inputmode="numeric" data-sortie="${i}" value="${l.quantite}" aria-label="Quantité prise : ${echapper(l.nom)}"></td></tr>`)
                .join("")}</tbody></table>
          ${sortieFaite ? `<p class="message succes">Sortie de stock déjà confirmée. Tu peux la renvoyer si tu as pris d'autres pièces.</p>` : ""}
          <div class="ligne"><button class="btn" type="button" data-r="envoyer-sortie">Confirmer la sortie de stock</button><button class="btn discret" type="button" data-r="telecharger-sortie">Télécharger le fichier</button></div>
          <p class="note" data-r="etat-sortie" aria-live="polite"></p>`
            : `<p class="note">Aucune pièce du stock du Fablab dans ce projet.</p>`
        }
      </div>`;

    this.racine.querySelectorAll<HTMLInputElement>("[data-coche]").forEach((i) =>
      i.addEventListener("change", () => {
        cocher(p, i.dataset.coche!, i.checked, ETAPE);
        this.lien.modifie();
      }),
    );
    this.racine.querySelector('[data-r="valider-230"]')?.addEventListener("click", () => {
      const nom = (this.racine.querySelector('[data-r="membre-230"]') as HTMLInputElement).value;
      if (!nom.trim()) return;
      enregistrerValidation230(p, nom);
      this.lien.modifie();
    });
    this.racine.querySelector('[data-r="annuler-230"]')?.addEventListener("click", () => {
      enregistrerValidation230(p, "");
      this.lien.modifie();
    });
    const zoneSymptome = this.racine.querySelector<HTMLTextAreaElement>('[data-r="symptome"]')!;
    zoneSymptome.addEventListener("input", () => {
      this.symptome = zoneSymptome.value;
      this.dialogue?.majInvite();
    });
    this.dialogue = new DialogueIA(this.racine.querySelector('[data-r="dialogue-depannage"]')!, this.lien.etatIA, {
      tache: "montage",
      titre: "Demander de l'aide à Claude pour dépanner",
      intro: "Claude voit le schéma, les contrôles faits et ce que tu observes, et propose des mesures à faire, de la plus probable à la moins probable.",
      invite: () => construireInviteDepannage(this.lien.projet()!, this.symptome),
      avant: () => (this.symptome.trim() ? null : "Décris d'abord ce que tu observes."),
      traiter: (texte) => ({ message: "Réponse de Claude ci-dessus.", explication: texte.trim() }),
    });
    this.dialogue.rendre();

    const quantites = () =>
      lignes.map((l, i) => {
        const v = Number((this.racine.querySelector<HTMLInputElement>(`[data-sortie="${i}"]`)?.value ?? "").replace(",", "."));
        return { ...l, quantite: Number.isFinite(v) && v >= 0 ? Math.round(v) : l.quantite };
      });
    const etat = this.racine.querySelector<HTMLElement>('[data-r="etat-sortie"]');
    this.racine.querySelector('[data-r="envoyer-sortie"]')?.addEventListener("click", async () => {
      const ls = quantites().filter((l) => l.quantite > 0);
      if (!ls.length) return void (etat!.textContent = "Aucune pièce prise.");
      etat!.textContent = "Envoi…";
      const err = await deposerComplements(complementsSortie(p, ls));
      if (err) return void (etat!.textContent = err);
      enregistrerSortie(p, ls);
      this.lien.modifie();
      const e = this.racine.querySelector<HTMLElement>('[data-r="etat-sortie"]');
      if (e) e.textContent = `Envoyé : ${ls.length} ligne${ls.length > 1 ? "s" : ""}. Merci !`;
    });
    this.racine.querySelector('[data-r="telecharger-sortie"]')?.addEventListener("click", async () => {
      const ls = quantites().filter((l) => l.quantite > 0);
      const err = await enregistrerFichier(`Fablab-Riviera-sortie-stock-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ complements: complementsSortie(p, ls) }, null, 2), "application/json");
      if (err) etat!.textContent = err;
    });
  }
}
