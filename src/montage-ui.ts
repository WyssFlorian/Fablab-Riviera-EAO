// Interface de l'étape 6 : montage (ordre de soudure, fils), contrôles avant tension, validation 230 V,
// première mise sous tension et tests, aide au dépannage, retrait des pièces du stock.
import { nomFichier, type Projet } from "./lib/projet.ts";
import { listeAVerifier } from "./a-verifier-ui.ts";
import { empreintesAVerifier } from "./lib/a-verifier.ts";
import { dessinerImplantation, echelle1 } from "./lib/dessin-carte.ts";
import { enregistrerFichier } from "./lib/telechargement.ts";
import type { EtatIA } from "./lib/ia.ts";
import type { FicheInventaire } from "./lib/pieces.ts";
import { composantsCarte } from "./lib/carte.ts";
import { concerneSecteur } from "./lib/pre-etude.ts";
import { cocher, estCoche } from "./lib/schema.ts";
import {
  cablageFils,
  construireInviteDepannage,
  controlesAvantTension,
  enregistrerValidation230,
  etapesMiseSousTension,
  ordreSoudure,
  numerosMontage,
  etiquettesMontage,
  pretPourTension,
  validation230,
  type Controle,
} from "./lib/assemblage.ts";
import { DialogueIA, echapper } from "./dialogue-ia.ts";
import { brancherRetrait, panneauRetrait } from "./retrait-ui.ts";
import { vignette } from "./lib/vignettes.ts";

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

  /** Valeur de la pièce et son dessin (bagues de couleur, marquage, boîtier), comme dans la liste de pièces. */
  private valeurEtDessin(p: Projet, ref: string, designation: string): string {
    const c = p.composants.find((x) => x.ref === ref);
    if (!c) return "";
    const v = c.valeur?.trim();
    const valeur = v && !designation.toLowerCase().includes(v.toLowerCase()) ? ` <span class="valeur">${echapper(v)}</span>` : "";
    const vig = vignette(c, c.inventaire_id ? this.fiches.find((f) => f.id === c.inventaire_id) : undefined);
    const dessin = vig
      ? `<span class="dessin-piece"><span class="vignette" role="img" aria-label="${echapper(vig.texte)}" title="${echapper(vig.texte)}">${vig.svg}</span><span class="note code-piece">${echapper(vig.texte)}</span></span>`
      : "";
    return `${valeur}${dessin}`;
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
    const numeros = numerosMontage(p);
    const numSoude = new Map(numeros.filter((x) => !x.enfiche).map((x) => [x.ref, x.n]));
    const enfiches = numeros.filter((x) => x.enfiche);
    const etiquettes = etiquettesMontage(p);

    this.racine.innerHTML = `
      ${secteur ? `<div class="danger" role="alert"><b>Secteur 230 V.</b> Rien n'est branché sur le secteur avant le contrôle et la validation d'un·e membre expérimenté·e (plus bas). Tous les contrôles se font carte débranchée.</div>` : ""}
      <div class="panneau" id="soudure">
        <h3>1. Ordre de soudure</h3>
        <p class="astuce"><b>Astuce :</b> on soude des pièces les plus basses aux plus hautes : posée à l'envers sur la table, la carte tient la pièce toute seule. Fer vers 330 °C (à confirmer selon la soudure de l'atelier), 2 à 3 secondes par point.</p>
        <h4>Schéma d'implantation numéroté</h4>
        <p class="note explication">Chaque pièce porte son numéro dans l'ordre de montage (pastille bleue, ponts en rouge).${enfiches.length ? ` Deux numéros sur une pièce (« ${echapper(etiquettes.numeros.get(enfiches[0]!.place!) ?? "")} ») : le support se soude au premier, la pièce s'enfiche au second, après le premier test de tension (${enfiches.map((x) => `${x.n} ${echapper(x.ref)}`).join(", ")}).` : ""}</p>
        <div class="carte-svg" tabindex="0" aria-label="Schéma d'implantation numéroté (fais défiler si besoin)">${dessinerImplantation(p, etiquettes)}</div>
        ${listeAVerifier(empreintesAVerifier(p))}
        <div class="ligne"><button class="btn discret" type="button" data-r="implantation-num">Télécharger le schéma numéroté (échelle 1)</button></div>
        <p class="note" data-r="etat-implantation" aria-live="polite"></p>
        ${ordre
          .map(
            (e) => `<h4>${echapper(e.titre)}</h4>${e.conseil ? `<p class="note">${echapper(e.conseil)}</p>` : ""}
          <ul class="verifs montage">${e.pieces
            .map((x) => {
              const lib = `Soudé : ${x.ref}`;
              return `<li><label><input type="checkbox" data-coche="${echapper(lib)}" ${estCoche(p, lib, ETAPE) ? "checked" : ""}> <span class="num-montage">${numSoude.get(x.ref) ?? ""}</span> <span class="texte-piece"><b>${echapper(x.ref)}</b> ${echapper(x.designation)}${this.valeurEtDessin(p, x.ref, x.designation)}</span></label>${x.sens ? `<span class="note sens">Sens : ${echapper(x.sens)}</span>` : ""}</li>`;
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
          <b>Contrôle du 230 V par un·e membre expérimenté·e (obligatoire).</b>
          ${
            valide
              ? `<p>Validé : ${echapper(valide)}.</p><button class="btn discret" type="button" data-r="annuler-230">Annuler la validation</button>`
              : `<p>Un·e membre expérimenté·e refait les contrôles 230 V avec toi, puis inscrit son nom. Sans cette validation, ne branche pas la carte sur le secteur.</p>
          <div class="ligne"><label class="champ"><span>Nom du ou de la membre expérimenté·e</span><input type="text" data-r="membre-230" maxlength="80" autocomplete="off"></label>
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
      ${panneauRetrait(p, this.fiches, "montage")}`;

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

    this.racine.querySelector('[data-r="implantation-num"]')?.addEventListener("click", async () => {
      const err = await enregistrerFichier(`${nomFichier(p).replace(/\.json$/, "")}-implantation-numerotee.svg`, echelle1(dessinerImplantation(p, etiquettesMontage(p))), "image/svg+xml");
      const e = this.racine.querySelector<HTMLElement>('[data-r="etat-implantation"]');
      if (e) e.textContent = err ?? "";
    });
    brancherRetrait(this.racine, p, this.fiches, "montage", () => this.lien.modifie());
  }
}
