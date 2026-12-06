// Interface de l'étape 3 : schéma proposé par Claude, contrôle électrique (ERC), dessin et check-list.
import type { Projet } from "./lib/projet.ts";
import type { EtatIA } from "./lib/ia.ts";
import { concerneSecteur } from "./lib/pre-etude.ts";
import { cocher, effacerSchema, construireInviteSchema, controlerERC, controlerSchema, integrerSchema, lireReponseSchema } from "./lib/schema.ts";
import { dessinerSchema, netlistTexte } from "./lib/dessin-schema.ts";
import { enregistrerFichier } from "./lib/telechargement.ts";
import { accesMoteur, schemaRobuste, type ReponseSchemaKiCad } from "./lib/moteur.ts";
import { ecrireCodeMembre, lireCodeMembre } from "./lib/preferences.ts";
import { adresseRelais } from "./lib/relais.ts";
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
  /** Dernier résultat de KiCad, pour ne pas le recalculer à chaque affichage du même schéma. */
  private kicad: { cle: string; r: ReponseSchemaKiCad } | null = null;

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
           <button class="btn discret" type="button" data-r="effacer" aria-describedby="note-effacer">Effacer le schéma</button>
         </div>
         <p class="note" id="note-effacer">« Effacer le schéma » enlève les liaisons et les broches mais garde la liste de pièces : utile si la liste a changé et que le schéma ne lui correspond plus. Refais ensuite la demande à Claude.</p>
         <div class="messages" data-r="msg-dessin" aria-live="polite"></div>
         ${
           adresseRelais()
             ? `<details class="robuste" data-r="kicad"${p.meta.pc_atelier ? " open" : ""}>
           <summary>KiCad sur le PC de l'atelier : fichier .kicad_sch et contrôle de KiCad</summary>
           <p class="note">Le PC de l'atelier refait le schéma avec les symboles officiels de KiCad et lance son contrôle électrique. Le dessin ci-dessus reste la référence ; le fichier sert à reprendre le projet dans KiCad. Sur le PC de l'atelier lui-même, aucun code n'est demandé.</p>
           <div class="ligne"><label>Code membre <input type="password" data-r="code-kicad" autocomplete="off" size="10" value="${echapper(lireCodeMembre())}"></label>
           <button class="btn" type="button" data-r="lancer-kicad">Préparer le fichier KiCad</button></div>
           <div data-r="resultat-kicad" aria-live="polite"></div>
         </details>`
             : ""
         }`;
    const base = nomFichier(p).replace(/\.json$/, "");
    const afficher = (m: string | null) => {
      const z = zoneDessin.querySelector('[data-r="msg-dessin"]');
      if (z) z.innerHTML = m ? `<div class="message erreur">${echapper(m)}</div>` : "";
    };
    zoneDessin.querySelector('[data-r="svg"]')?.addEventListener("click", async () => afficher(await enregistrerFichier(`${base}-schema.svg`, dessinerSchema(p), "image/svg+xml")));
    const effacer = zoneDessin.querySelector<HTMLButtonElement>('[data-r="effacer"]');
    effacer?.addEventListener("click", () => {
      // deux clics : le premier demande confirmation sur le bouton lui-même
      if (effacer.dataset.confirmer !== "1") {
        effacer.dataset.confirmer = "1";
        effacer.textContent = "Confirmer : effacer le schéma";
        effacer.classList.add("danger-btn");
        return;
      }
      effacerSchema(p);
      this.lien.modifie();
      this.rendreResultat();
    });
    zoneDessin.querySelector('[data-r="netlist"]')?.addEventListener("click", async () => afficher(await enregistrerFichier(`${base}-netlist.txt`, netlistTexte(p), "text/plain")));

    const zKicad = zoneDessin.querySelector<HTMLElement>('[data-r="resultat-kicad"]');
    const afficherKicad = (r: ReponseSchemaKiCad) => {
      if (!zKicad) return;
      const erreurs = (r.erc ?? []).filter((x) => x.niveau === "erreur");
      zKicad.innerHTML =
        (r.erc === null
          ? `<p class="note">KiCad n'est pas installé sur le PC : pas de contrôle KiCad.</p>`
          : r.erc.length
            ? `<div class="message ${erreurs.length ? "erreur" : ""}">Contrôle de KiCad : ${erreurs.length} erreur${erreurs.length > 1 ? "s" : ""}, ${r.erc.length - erreurs.length} avertissement${r.erc.length - erreurs.length > 1 ? "s" : ""} (en anglais, à lire avec un·e animateur·ice) :<ul>${r.erc.map((x) => `<li>${echapper(x.message)}</li>`).join("")}</ul></div>`
            : `<p class="message succes">Contrôle de KiCad : aucune erreur.</p>`) +
        (r.avertissements.length ? `<ul class="liste a-verifier">${r.avertissements.map((x) => `<li>${echapper(x)}</li>`).join("")}</ul>` : "") +
        `<ul class="fichiers">${r.fichiers.map((f, i) => `<li><button class="btn discret" type="button" data-kicad="${i}">${echapper(f.nom)}</button></li>`).join("")}</ul>` +
        `<p class="note">Placement automatique de KiCad : juste électriquement, mais à réarranger dans KiCad avant de l'imprimer.</p>`;
      zKicad.querySelectorAll<HTMLButtonElement>("[data-kicad]").forEach((b) =>
        b.addEventListener("click", async () => {
          const f = r.fichiers[Number(b.dataset.kicad)]!;
          afficher(await enregistrerFichier(f.nom, f.contenu, "application/x-kicad-schematic"));
        }),
      );
    };
    const lancerKicad = async (auto: boolean) => {
      if (!zKicad) return;
      const code = zoneDessin.querySelector<HTMLInputElement>('[data-r="code-kicad"]')?.value.trim() ?? "";
      const cle = JSON.stringify(p.composants) + JSON.stringify(p.netlist);
      if (auto && this.kicad?.cle === cle) return afficherKicad(this.kicad.r);
      zKicad.innerHTML = `<p class="note">Recherche du moteur…</p>`;
      const acces = await accesMoteur(code);
      if (!acces) {
        zKicad.innerHTML = auto
          ? `<p class="note">Le PC de l'atelier n'est pas joignable directement : saisis ton code membre puis clique « Préparer le fichier KiCad ».</p>`
          : `<div class="message erreur">Saisis ton code membre.</div>`;
        return;
      }
      zKicad.innerHTML = `<p class="note">KiCad prépare le schéma (quelques secondes)…</p>`;
      try {
        const r = await schemaRobuste(p, acces.code);
        if (acces.code) ecrireCodeMembre(acces.code);
        this.kicad = { cle, r };
        afficherKicad(r);
      } catch (e) {
        zKicad.innerHTML = `<div class="message erreur">${echapper(e instanceof Error ? e.message : String(e))} Le dessin de la page reste valable.</div>`;
      }
    };
    zoneDessin.querySelector('[data-r="lancer-kicad"]')?.addEventListener("click", () => void lancerKicad(false));
    if (!vide && p.meta.pc_atelier) void lancerKicad(true);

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
