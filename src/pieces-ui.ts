// Interface de l'étape 2 : recherche dans l'inventaire du Fablab, liste de pièces, Claude, recherche web.
import type { Projet } from "./lib/projet.ts";
import type { EtatIA } from "./lib/ia.ts";
import {
  ajouterDepuisInventaire,
  chercher,
  compterPar,
  filtrerInventaire,
  nomTiroir,
  photoRepere,
  avertissementTiroir,
  rappelsTiroirsPrives,
  conseilsAtelier,
  remplacerParInventaire,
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

  /** Avertissement du tiroir (tiroir privé), en puce. */
  private avert(f: FicheInventaire | undefined): string {
    const a = f && avertissementTiroir(this.inventaire, f);
    return a ? `<span class="puce warn avert-tiroir">${echapper(a)}</span>` : "";
  }

  /** Bouton « Voir dans le tiroir » si la fiche a un repère sur une photo publiée. */
  private boutonPhoto(f: FicheInventaire | undefined): string {
    return f && photoRepere(this.inventaire, f)
      ? `<button class="btn discret" type="button" data-photo="${echapper(f.id)}" aria-label="Voir ${echapper(f.nom)} sur la photo du tiroir">Voir</button>`
      : "";
  }

  /** Ouvre la photo du tiroir avec un repère sur la pièce. */
  private montrerDansTiroir(id: string | undefined): void {
    const f = id ? this.fiches.find((x) => x.id === id) : undefined;
    const pr = f && photoRepere(this.inventaire, f);
    if (!f || !pr) return;
    const approx = pr.repere.precision === "zone";
    const fen = document.createElement("dialog");
    fen.className = "fenetre-inventaire fenetre-photo";
    fen.setAttribute("aria-labelledby", "titre-photo");
    fen.innerHTML = `
      <div class="fenetre-tete">
        <h3 id="titre-photo">${echapper(f.nom)}${f.valeur ? ` <span class="valeur">${echapper(f.valeur)}</span>` : ""}</h3>
        <button class="btn discret" type="button" data-fermer aria-label="Fermer">Fermer</button>
      </div>
      <p class="note">${echapper(emplacement(f))}${approx ? " · repère approximatif : cherche autour du cercle" : ""}. La photo peut dater d'avant un rangement.</p>
      ${this.avert(f)}
      <figure class="photo-tiroir">
        <img src="${echapper(pr.photo)}" alt="Photo du ${echapper(nomTiroir(f.tiroir).toLowerCase())}" />
        <span class="repere${approx ? " approx" : ""}" style="left:${pr.repere.x}%;top:${pr.repere.y}%" aria-hidden="true"></span>
        <figcaption class="note" hidden>Photo non disponible dans cette version de la page.</figcaption>
      </figure>`;
    const img = fen.querySelector("img")!;
    img.addEventListener("error", () => {
      img.hidden = true;
      fen.querySelector<HTMLElement>(".repere")!.hidden = true;
      fen.querySelector<HTMLElement>("figcaption")!.hidden = false;
    });
    fen.addEventListener("click", (ev) => {
      const t = ev.target as HTMLElement;
      if (t === fen || t.closest("[data-fermer]")) fen.close();
    });
    fen.addEventListener("close", () => fen.remove());
    document.body.append(fen);
    fen.showModal();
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
      const vue = (ev.target as HTMLElement).closest<HTMLButtonElement>("[data-photo]");
      if (vue) return this.montrerDansTiroir(vue.dataset.photo);
      const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("[data-ajouter]");
      const f = b && this.fiches.find((x) => x.id === b.dataset.ajouter);
      if (!f) return;
      const c = ajouterDepuisInventaire(p, f);
      rappelsTiroirsPrives(p, this.inventaire);
        conseilsAtelier(p, this.fiches);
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
      invite: () => construireInvitePieces(this.lien.projet()!, this.fiches, this.inventaire.tiroirs),
      avant: () => (this.lien.projet()?.besoins.description.trim() ? null : "Remplis d'abord la pré-étude (au moins la description de ta carte)."),
      traiter: (texte) => {
        const r = lireReponsePieces(texte, this.fiches);
        if (!r.ok || !r.liste) throw new Error(r.erreurs.join(" "));
        integrerPieces(p, r.liste, this.fiches);
        rappelsTiroirsPrives(p, this.inventaire);
        conseilsAtelier(p, this.fiches);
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
              <span class="ou">${echapper(emplacement(f))}${f.quantite ? ` · ${echapper(f.quantite)}` : ""}${f.prix_estimatif_chf ? ` · ≈ ${f.prix_estimatif_chf.toFixed(2)} CHF` : ""}${f.statut === "à vérifier" ? " · à vérifier" : ""}</span>${this.avert(f)}</div>
              <span class="actions-piece">${this.boutonPhoto(f)}<button class="btn discret" type="button" data-ajouter="${echapper(f.id)}">Ajouter</button></span></li>`,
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
                .map((l) => `<a href="${echapper(l.url)}" target="_blank" rel="noopener">${echapper(l.nom)}</a>`)
                .join(" · ")}`
            : `<span class="puce none">À définir</span>`;
      return `<li><span class="ref">${echapper(c.ref)}</span><div class="fiche"><b>${echapper(c.designation)}</b>${c.valeur ? ` <span class="valeur">${echapper(c.valeur)}</span>` : ""} × ${c.quantite}<span class="ou">${ou}</span>${c.source === "inventaire" ? this.avert(f) : ""}</div>
        <span class="actions-piece">${c.source === "inventaire" ? this.boutonPhoto(f) : ""}<button class="btn discret" type="button" data-remplacer="${echapper(c.ref)}" aria-label="Remplacer ${echapper(c.ref)}">Remplacer</button><button class="btn discret" type="button" data-retirer="${echapper(c.ref)}" aria-label="Retirer ${echapper(c.ref)}">Retirer</button></span></li>`;
    });
    zone.innerHTML = `
      <h3>Pièces de ta carte</h3>
      ${lignes.length ? `<ul class="resultats pieces">${lignes.join("")}</ul>` : `<p class="note">Aucune pièce pour l'instant : cherche dans l'inventaire ou demande à Claude.</p>`}
      ${points.length ? `<div><h4>À vérifier avec un·e animateur·ice</h4><ul class="liste a-verifier">${points.map((v) => `<li>${echapper(v.message)}</li>`).join("")}</ul></div>` : ""}
      <div><h4>Contrôles avant de passer au schéma</h4><ul class="verifs">${controlerPieces(p)
        .map((x) => `<li class="${x.ok ? "ok" : ""}"><span aria-hidden="true">${x.ok ? "✓" : "☐"}</span> ${echapper(x.libelle)}<span class="sr">${x.ok ? " : fait" : " : à faire"}</span></li>`)
        .join("")}</ul></div>`;
    zone.querySelectorAll<HTMLButtonElement>("[data-photo]").forEach((b) => b.addEventListener("click", () => this.montrerDansTiroir(b.dataset.photo)));
    zone.querySelectorAll<HTMLButtonElement>("[data-remplacer]").forEach((b) => b.addEventListener("click", () => this.ouvrirRemplacement(b.dataset.remplacer!)));
    zone.querySelectorAll<HTMLButtonElement>("[data-retirer]").forEach((b) =>
      b.addEventListener("click", () => {
        const ref = b.dataset.retirer;
        const relie = p.netlist.nets.some((n) => n.connexions.some((c) => c.ref === ref));
        if (relie) return;
        p.composants = p.composants.filter((c) => c.ref !== ref);
        rappelsTiroirsPrives(p, this.inventaire);
        conseilsAtelier(p, this.fiches);
        this.lien.modifie();
        this.rendreListe();
      }),
    );
  }

  /** Fenêtre de recherche manuelle dans l'inventaire : mot-clé, catégorie, tiroir, photos des tiroirs. */
  private ouvrirRemplacement(ref: string): void {
    const p = this.lien.projet();
    const c = p?.composants.find((x) => x.ref === ref);
    if (!p || !c) return;
    const fiches = this.fiches;
    const actuelle = c.inventaire_id ? fiches.find((f) => f.id === c.inventaire_id) : undefined;
    const ordre = (this.inventaire.tiroirs ?? []).map((t) => t.id);
    const tiroirs = compterPar(fiches, "tiroir", ordre);
    const photos = new Map((this.inventaire.tiroirs ?? []).filter((t) => t.photo).map((t) => [t.id, t.photo!]));
    const infos = new Map((this.inventaire.tiroirs ?? []).map((t) => [t.id, t]));
    const fen = document.createElement("dialog");
    fen.className = "fenetre-inventaire";
    fen.setAttribute("aria-labelledby", "titre-remplacer");
    fen.innerHTML = `
      <div class="fenetre-tete">
        <h3 id="titre-remplacer">Remplacer ${echapper(ref)}</h3>
        <button class="btn discret" type="button" data-fermer aria-label="Fermer">Fermer</button>
      </div>
      <p class="note">Actuellement : <b>${echapper([c.designation, c.valeur].filter(Boolean).join(" "))}</b>. Choisis la pièce du Fablab qui la remplace. La référence ${echapper(ref)} et ses liaisons restent.</p>
      <div class="filtres">
        <label class="champ"><span>Mot-clé</span><input type="search" data-f="texte" placeholder="Par exemple : 10k, BC547, bornier" autocomplete="off" /></label>
        <label class="champ"><span>Catégorie</span><select data-f="famille"><option value="">Toutes</option>${compterPar(fiches, "famille")
          .map((x) => `<option value="${echapper(x.valeur)}">${echapper(x.valeur)} (${x.n})</option>`)
          .join("")}</select></label>
        <label class="champ"><span>Tiroir</span><select data-f="tiroir"><option value="">Tous</option>${tiroirs
          .map((x) => `<option value="${echapper(x.valeur)}">${echapper(nomTiroir(x.valeur))} (${x.n})</option>`)
          .join("")}</select></label>
      </div>
      <div class="onglets" role="tablist" aria-label="Affichage">
        <button type="button" role="tab" data-vue="liste" aria-selected="true">Liste</button>
        <button type="button" role="tab" data-vue="tiroirs" aria-selected="false">Tiroirs en photo</button>
      </div>
      <p class="note" data-r="compte" aria-live="polite"></p>
      <div class="fenetre-corps">
        <ul class="resultats" data-r="liste"></ul>
        <div class="grille-tiroirs" data-r="tiroirs" hidden>
          <p class="note">${photos.size ? "Tiroirs du meuble, du haut vers le bas. Choisis un tiroir pour voir son contenu." : "Les photos des tiroirs ne sont pas encore dans l'inventaire public. Choisis un tiroir pour voir son contenu."}</p>
          ${tiroirs
            .map(
              (t) => `<button type="button" class="tuile-tiroir" data-tiroir="${echapper(t.valeur)}">${
                photos.has(t.valeur) ? `<img src="${echapper(photos.get(t.valeur)!)}" alt="Photo du ${echapper(nomTiroir(t.valeur).toLowerCase())}" loading="lazy" />` : `<span class="sans-photo" aria-hidden="true">${echapper(t.valeur)}</span>`
              }<span>${echapper(nomTiroir(t.valeur))} · ${t.n}</span>${infos.get(t.valeur)?.nom ? `<span class="note">${echapper(infos.get(t.valeur)!.nom!)}</span>` : ""}${infos.get(t.valeur)?.avertissement ? `<span class="puce warn">Privé</span>` : ""}</button>`,
            )
            .join("")}
        </div>
      </div>`;
    document.body.append(fen);
    const champ = (n: string) => fen.querySelector<HTMLInputElement & HTMLSelectElement>(`[data-f="${n}"]`)!;
    if (actuelle) champ("famille").value = actuelle.famille;
    const liste = fen.querySelector<HTMLElement>('[data-r="liste"]')!;
    const grille = fen.querySelector<HTMLElement>('[data-r="tiroirs"]')!;
    const compte = fen.querySelector<HTMLElement>('[data-r="compte"]')!;
    const vue = (v: "liste" | "tiroirs") => {
      liste.hidden = v !== "liste";
      grille.hidden = v !== "tiroirs";
      fen.querySelectorAll<HTMLButtonElement>("[data-vue]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.vue === v)));
      compte.hidden = v !== "liste";
    };
    const afficher = () => {
      const res = filtrerInventaire(fiches, { texte: champ("texte").value, famille: champ("famille").value, tiroir: champ("tiroir").value }, ordre);
      compte.textContent = res.length ? `${res.length} fiche${res.length > 1 ? "s" : ""}` : "";
      liste.innerHTML = res.length
        ? res
            .map(
              (f) => `<li${f.id === actuelle?.id ? ' class="actuelle"' : ""}><div class="fiche"><b>${echapper(f.nom)}</b>${f.valeur ? ` <span class="valeur">${echapper(f.valeur)}</span>` : ""}
              <span class="ou">${echapper(emplacement(f))} · ${echapper(f.famille)}${f.quantite ? ` · ${echapper(f.quantite)}` : ""}${f.statut === "à vérifier" ? " · à vérifier" : ""}</span>${this.avert(f)}</div>
              <span class="actions-piece">${this.boutonPhoto(f)}${f.id === actuelle?.id ? `<span class="puce ok">Actuelle</span>` : `<button class="btn" type="button" data-choisir="${echapper(f.id)}">Choisir</button>`}</span></li>`,
            )
            .join("")
        : `<li class="vide-liste">Aucune fiche avec ces filtres. Enlève un filtre ou essaie un autre mot.${
            champ("texte").value.trim()
              ? ` Pas au Fablab ? Chercher « ${echapper(champ("texte").value.trim())} » chez : ${liensRecherche(champ("texte").value)
                  .map((l) => `<a href="${echapper(l.url)}" target="_blank" rel="noopener">${echapper(l.nom)}</a>`)
                  .join(" · ")}`
              : ""
          }</li>`;
    };
    fen.addEventListener("input", (ev) => {
      if ((ev.target as HTMLElement).matches("[data-f]")) {
        vue("liste");
        afficher();
      }
    });
    fen.addEventListener("click", (ev) => {
      const t = ev.target as HTMLElement;
      if (t === fen || t.closest("[data-fermer]")) return fen.close();
      const vuePhoto = t.closest<HTMLButtonElement>("[data-photo]");
      if (vuePhoto) return this.montrerDansTiroir(vuePhoto.dataset.photo);
      const onglet = t.closest<HTMLButtonElement>("[data-vue]");
      if (onglet) return vue(onglet.dataset.vue as "liste" | "tiroirs");
      const tuile = t.closest<HTMLButtonElement>("[data-tiroir]");
      if (tuile) {
        champ("tiroir").value = tuile.dataset.tiroir!;
        vue("liste");
        return afficher();
      }
      const choix = t.closest<HTMLButtonElement>("[data-choisir]");
      const f = choix && fiches.find((x) => x.id === choix.dataset.choisir);
      if (f && remplacerParInventaire(p, ref, f)) {
        rappelsTiroirsPrives(p, this.inventaire);
        conseilsAtelier(p, this.fiches);
        fen.close();
        this.lien.modifie();
        this.rendreListe();
      }
    });
    fen.addEventListener("close", () => fen.remove());
    afficher();
    fen.showModal();
    champ("texte").focus();
  }
}
