// Interface de l'étape 2 : recherche dans l'inventaire du Fablab, liste de pièces, Claude, recherche web.
import type { Projet } from "./lib/projet.ts";
import type { EtatIA } from "./lib/ia.ts";
import {
  ajouterDepuisInventaire,
  chercher,
  construireInvitePieces,
  controlerPieces,
  emplacement,
  integrerPieces,
  liensRecherche,
  lireReponsePieces,
  reduireInventaire,
  type FicheInventaire,
  type Inventaire,
} from "./lib/pieces.ts";
import { DialogueIA, echapper } from "./dialogue-ia.ts";

export interface LienPieces {
  projet(): Projet | null;
  etatIA(): EtatIA;
  modifie(): void;
}

export class Pieces {
  private dialogue: DialogueIA | null = null;

  constructor(
    private readonly racine: HTMLElement,
    private inventaire: Inventaire,
    private readonly lien: LienPieces,
  ) {}

  private get fiches(): FicheInventaire[] {
    return this.inventaire.composants;
  }

  rendre(): void {
    const p = this.lien.projet();
    if (!p) {
      this.racine.innerHTML = `<p class="vide">Crée ou ouvre un projet pour choisir les pièces.</p>`;
      return;
    }
    const n = this.fiches.length;
    this.racine.innerHTML = `
      <div class="panneau" id="inventaire">
        <h3>Chercher dans l'inventaire du Fablab</h3>
        <p class="intro" data-r="etat-inventaire">${
          n
            ? `${n} fiches, copie du ${echapper(new Date(this.inventaire.date).toLocaleDateString("fr-CH", { day: "numeric", month: "long", year: "numeric" }))}. Les quantités sont estimées : vérifie dans le tiroir.`
            : "L'inventaire du Fablab n'est pas encore chargé dans cette page. Tu peux ouvrir un fichier d'inventaire, ou passer directement par Claude et la recherche web."
        }</p>
        <div class="ligne">
          <label class="champ"><span>Nom, valeur ou référence</span><input type="search" id="recherche-inventaire" placeholder="Par exemple : 10k, LED, relais, LM7805" autocomplete="off" /></label>
          <span class="fichier"><span class="btn discret" aria-hidden="true">Ouvrir un inventaire</span><input type="file" id="ouvrir-inventaire" accept="application/json,.json" aria-label="Ouvrir un fichier d'inventaire" /></span>
        </div>
        <ul class="resultats" id="resultats-inventaire" aria-live="polite"></ul>
        <div data-r="web"></div>
      </div>
      <div class="panneau" id="dialogue-pieces"></div>
      <div class="panneau" id="liste-pieces"></div>`;
    const champ = this.racine.querySelector<HTMLInputElement>("#recherche-inventaire")!;
    champ.addEventListener("input", () => this.rendreResultats(champ.value));
    this.racine.querySelector("#resultats-inventaire")!.addEventListener("click", (ev) => {
      const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("[data-ajouter]");
      const f = b && this.fiches.find((x) => x.id === b.dataset.ajouter);
      if (!f) return;
      const c = ajouterDepuisInventaire(p, f);
      this.lien.modifie();
      this.rendreListe();
      b.textContent = `Ajouté (${c.ref})`;
      b.disabled = true;
    });
    this.racine.querySelector<HTMLInputElement>("#ouvrir-inventaire")!.addEventListener("change", async (ev) => {
      const input = ev.target as HTMLInputElement;
      const fichier = input.files?.[0];
      input.value = "";
      if (!fichier) return;
      try {
        const inv = reduireInventaire(JSON.parse(await fichier.text()), new Date().toISOString().slice(0, 10), fichier.name);
        if (!inv.composants.length) throw new Error("vide");
        this.inventaire = inv;
        this.rendre();
      } catch {
        this.racine.querySelector('[data-r="etat-inventaire"]')!.textContent = "Ce fichier n'est pas un inventaire lisible (il faut un JSON avec une liste « composants »).";
      }
    });
    this.dialogue = new DialogueIA(this.racine.querySelector("#dialogue-pieces")!, this.lien.etatIA, {
      tache: "pieces",
      titre: "Demander la liste de pièces à Claude",
      intro: "Claude lit ton cahier des charges et l'inventaire du Fablab, puis propose les pièces : d'abord celles qu'on a en tiroir, sinon des références à commander.",
      invite: () => construireInvitePieces(this.lien.projet()!, this.fiches),
      avant: () => (this.lien.projet()?.besoins.description.trim() ? null : "Remplis d'abord la pré-étude (au moins la description de ta carte)."),
      traiter: (texte) => {
        const r = lireReponsePieces(texte, this.fiches);
        if (!r.ok || !r.liste) throw new Error(r.erreurs.join(" "));
        integrerPieces(p, r.liste, this.fiches);
        this.lien.modifie();
        this.rendreListe();
        const enStock = r.liste.pieces.filter((x) => x.inventaire_id).length;
        return {
          explication: r.explication,
          message: `Liste mise à jour : ${r.liste.pieces.length} pièces, dont ${enStock} dans l'inventaire du Fablab. Vérifie chaque pièce dans son tiroir.`,
        };
      },
    });
    this.dialogue.rendre();
    this.rendreListe();
  }

  /** Après un changement de voie IA ou du cahier des charges. */
  rafraichir(): void {
    if (this.dialogue) this.dialogue.majInvite();
    this.rendreListe();
  }

  private rendreResultats(requete: string): void {
    const zone = this.racine.querySelector("#resultats-inventaire")!;
    const web = this.racine.querySelector('[data-r="web"]')!;
    const q = requete.trim();
    if (!q) {
      zone.innerHTML = "";
      web.innerHTML = "";
      return;
    }
    const res = chercher(this.fiches, q, 20);
    zone.innerHTML = res.length
      ? res
          .map(
            (f) => `<li><div class="fiche"><b>${echapper(f.nom)}</b>${f.valeur ? ` <span class="valeur">${echapper(f.valeur)}</span>` : ""}
              <span class="ou">${echapper(emplacement(f))}${f.quantite ? ` · ${echapper(f.quantite)}` : ""}${f.prix_estimatif_chf ? ` · ≈ ${f.prix_estimatif_chf.toFixed(2)} CHF` : ""}${f.statut === "à vérifier" ? " · à vérifier" : ""}</span></div>
              <button class="btn discret" type="button" data-ajouter="${echapper(f.id)}">Ajouter</button></li>`,
          )
          .join("")
      : `<li class="vide-liste">Rien dans l'inventaire pour « ${echapper(q)} ».</li>`;
    web.innerHTML = `<p class="note">Pas dans les tiroirs ? Chercher « ${echapper(q)} » chez un fournisseur (liste à confirmer) :
      ${liensRecherche(q)
        .map((l) => `<a href="${echapper(l.url)}" target="_blank" rel="noopener">${echapper(l.nom)}</a>`)
        .join(" · ")}</p>`;
  }

  private rendreListe(): void {
    const p = this.lien.projet();
    const zone = this.racine.querySelector("#liste-pieces");
    if (!p || !zone) return;
    const parId = new Map(this.fiches.map((f) => [f.id, f]));
    const points = p.verifications.filter((v) => v.etape === "pieces");
    const lignes = p.composants.map((c) => {
      const f = c.inventaire_id ? parId.get(c.inventaire_id) : undefined;
      const ou =
        c.source === "inventaire"
          ? `<span class="puce ok">${echapper(f ? emplacement(f) : "Inventaire")}</span>`
          : c.source === "web"
            ? `<span class="puce warn">À commander</span> ${liensRecherche(`${c.designation} ${c.valeur ?? ""}`)
                .slice(0, 2)
                .map((l) => `<a href="${echapper(l.url)}" target="_blank" rel="noopener">${echapper(l.nom)}</a>`)
                .join(" · ")}`
            : `<span class="puce none">À définir</span>`;
      return `<li><span class="ref">${echapper(c.ref)}</span><div class="fiche"><b>${echapper(c.designation)}</b>${c.valeur ? ` <span class="valeur">${echapper(c.valeur)}</span>` : ""} × ${c.quantite}<span class="ou">${ou}</span></div>
        <button class="btn discret" type="button" data-retirer="${echapper(c.ref)}" aria-label="Retirer ${echapper(c.ref)}">Retirer</button></li>`;
    });
    zone.innerHTML = `
      <h3>Pièces de ta carte</h3>
      ${lignes.length ? `<ul class="resultats pieces">${lignes.join("")}</ul>` : `<p class="note">Aucune pièce pour l'instant : cherche dans l'inventaire ou demande à Claude.</p>`}
      ${points.length ? `<div><h4>À vérifier avec un·e animateur·ice</h4><ul class="liste a-verifier">${points.map((v) => `<li>${echapper(v.message)}</li>`).join("")}</ul></div>` : ""}
      <div><h4>Contrôles avant de passer au schéma</h4><ul class="verifs">${controlerPieces(p)
        .map((x) => `<li class="${x.ok ? "ok" : ""}"><span aria-hidden="true">${x.ok ? "✓" : "☐"}</span> ${echapper(x.libelle)}<span class="sr">${x.ok ? " : fait" : " : à faire"}</span></li>`)
        .join("")}</ul></div>`;
    zone.querySelectorAll<HTMLButtonElement>("[data-retirer]").forEach((b) =>
      b.addEventListener("click", () => {
        const ref = b.dataset.retirer;
        const relie = p.netlist.nets.some((n) => n.connexions.some((c) => c.ref === ref));
        if (relie) return;
        p.composants = p.composants.filter((c) => c.ref !== ref);
        this.lien.modifie();
        this.rendreListe();
      }),
    );
  }
}
