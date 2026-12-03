// Interface de l'étape 3 : schéma proposé par Claude, contrôle électrique (ERC), dessin et check-list.
import type { Projet } from "./lib/projet.ts";
import type { EtatIA } from "./lib/ia.ts";
import { concerneSecteur } from "./lib/pre-etude.ts";
import { cocher, construireInviteSchema, controlerERC, controlerSchema, integrerSchema, lireReponseSchema } from "./lib/schema.ts";
import { dessinerSchema, netlistTexte } from "./lib/dessin-schema.ts";
import { enregistrerFichier } from "./lib/telechargement.ts";
import { nomFichier } from "./lib/projet.ts";
import { DialogueIA, echapper } from "./dialogue-ia.ts";

export interface LienSchema {
  projet(): Projet | null;
  etatIA(): EtatIA;
  modifie(): void;
}

export class Schema {
  private dialogue: DialogueIA | null = null;
  private secteur = false;

  constructor(
    private readonly racine: HTMLElement,
    private readonly lien: LienSchema,
  ) {}

  rendre(): void {
    const p = this.lien.projet();
    if (!p) {
      this.racine.innerHTML = `<p class="vide">Crée ou ouvre un projet pour dessiner son schéma.</p>`;
      return;
    }
    const secteur = (this.secteur = concerneSecteur(p));
    this.racine.innerHTML = `
      ${secteur ? `<div class="danger" role="alert"><b>Secteur 230 V.</b> Le schéma doit contenir un fusible en série sur la phase et la mise à la terre (net PE). Un membre expérimenté contrôle le circuit avant la première mise sous tension.</div>` : ""}
      <div class="panneau" id="dialogue-schema"></div>
      <div class="panneau" id="erc"></div>
      <div class="panneau" id="dessin-schema"></div>
      <div class="panneau" id="controles-schema"></div>`;
    this.dialogue = new DialogueIA(this.racine.querySelector("#dialogue-schema")!, this.lien.etatIA, {
      tache: "schema",
      titre: "Demander le schéma à Claude",
      intro: "Claude relie les pièces de ta liste selon ton cahier des charges : il donne les broches de chaque composant et les liaisons. La page contrôle ensuite le résultat et le dessine.",
      invite: () => construireInviteSchema(this.lien.projet()!),
      avant: () => (this.lien.projet()?.composants.length ? null : "Choisis d'abord les pièces (étape 2)."),
      traiter: (texte) => {
        const projet = this.lien.projet()!;
        const r = lireReponseSchema(texte, projet);
        if (!r.ok || !r.schema) throw new Error(r.erreurs.join(" "));
        integrerSchema(projet, r.schema);
        this.lien.modifie();
        this.rendreResultat();
        const erreurs = controlerERC(projet).filter((x) => x.niveau === "erreur").length;
        return {
          explication: r.explication,
          message: `Schéma mis à jour : ${r.schema.nets.length} liaisons${r.schema.ajoutes.length ? `, ${r.schema.ajoutes.length} composants ajoutés` : ""}. ${erreurs ? `Le contrôle trouve ${erreurs} erreur${erreurs > 1 ? "s" : ""} : lis-les ci-dessous.` : "Relis-le avec un·e animateur·ice."}`,
        };
      },
    });
    this.dialogue.rendre();
    this.rendreResultat();
  }

  rafraichir(): void {
    const p = this.lien.projet();
    // Le bandeau 230 V dépend de la pré-étude : on redessine tout si elle change de statut.
    if (!this.dialogue || (p && concerneSecteur(p) !== this.secteur)) return this.rendre();
    this.dialogue.majInvite();
    this.rendreResultat();
  }

  private rendreResultat(): void {
    const p = this.lien.projet();
    const zoneErc = this.racine.querySelector("#erc");
    const zoneDessin = this.racine.querySelector("#dessin-schema");
    const zoneControles = this.racine.querySelector("#controles-schema");
    if (!p || !zoneErc || !zoneDessin || !zoneControles) return;
    const erc = controlerERC(p);
    const vide = !p.netlist.nets.length;

    const erreurs = erc.filter((x) => x.niveau === "erreur");
    const avert = erc.filter((x) => x.niveau === "avertissement");
    zoneErc.innerHTML = `
      <h3>Contrôle électrique</h3>
      <p class="astuce"><b>Astuce :</b> ce contrôle repère les oublis classiques (masse non reliée, LED sans résistance, deux sorties reliées). Il ne remplace pas une relecture : il ne connaît pas ton intention.</p>
      ${
        vide
          ? `<p class="note">Pas encore de liaisons : demande le schéma à Claude, ou ouvre un projet qui en contient.</p>`
          : erc.length
            ? `<ul class="liste erc">${[...erreurs, ...avert]
                .map((x) => `<li class="${x.niveau}"><span class="puce ${x.niveau === "erreur" ? "bad" : "warn"}">${x.niveau === "erreur" ? "Erreur" : "À vérifier"}</span> ${echapper(x.message)}</li>`)
                .join("")}</ul>`
            : `<p class="message succes">Aucune erreur ni avertissement. Le schéma reste à relire avec un·e animateur·ice.</p>`
      }`;

    zoneDessin.innerHTML = vide
      ? `<h3>Schéma</h3><p class="note">Le dessin apparaîtra ici.</p>`
      : `<h3>Schéma</h3>
         <div class="schema-svg" tabindex="0" aria-label="Dessin du schéma (fais défiler si besoin)">${dessinerSchema(p)}</div>
         <div class="ligne">
           <button class="btn discret" type="button" data-r="svg">Enregistrer le dessin (SVG)</button>
           <button class="btn discret" type="button" data-r="netlist">Enregistrer la netlist (texte)</button>
         </div>
         <div class="messages" data-r="msg-dessin" aria-live="polite"></div>`;
    const base = nomFichier(p).replace(/\.json$/, "");
    const afficher = (m: string | null) => {
      const z = zoneDessin.querySelector('[data-r="msg-dessin"]');
      if (z) z.innerHTML = m ? `<div class="message erreur">${echapper(m)}</div>` : "";
    };
    zoneDessin.querySelector('[data-r="svg"]')?.addEventListener("click", async () => afficher(await enregistrerFichier(`${base}-schema.svg`, dessinerSchema(p), "image/svg+xml")));
    zoneDessin.querySelector('[data-r="netlist"]')?.addEventListener("click", async () => afficher(await enregistrerFichier(`${base}-netlist.txt`, netlistTexte(p), "text/plain")));

    const points = p.verifications.filter((v) => v.etape === "schema" && v.statut === "a_verifier");
    zoneControles.innerHTML = `
      ${points.length ? `<div><h4>À vérifier avec un·e animateur·ice</h4><ul class="liste a-verifier">${points.map((v) => `<li>${echapper(v.message)}</li>`).join("")}</ul></div>` : ""}
      <div><h4>Contrôles avant de passer à la carte</h4><ul class="verifs">${controlerSchema(p, erc)
        .map((x) =>
          x.manuel
            ? `<li class="${x.ok ? "ok" : ""}"><label class="case"><input type="checkbox" data-cocher="${echapper(x.manuel)}" ${x.ok ? "checked" : ""} ${vide ? "disabled" : ""}/> ${echapper(x.libelle)}</label></li>`
            : `<li class="${x.ok ? "ok" : ""}"><span aria-hidden="true">${x.ok ? "✓" : "☐"}</span> ${echapper(x.libelle)}<span class="sr">${x.ok ? " : fait" : " : à faire"}</span></li>`,
        )
        .join("")}</ul></div>`;
    zoneControles.querySelectorAll<HTMLInputElement>("[data-cocher]").forEach((c) =>
      c.addEventListener("change", () => {
        cocher(p, c.dataset.cocher!, c.checked);
        this.lien.modifie();
        this.rendreResultat();
      }),
    );
  }
}
