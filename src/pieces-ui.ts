// Interface de l'étape 2 : recherche dans l'inventaire du Fablab, liste de pièces, Claude, recherche web.
import type { Composant, Projet } from "./lib/projet.ts";
import { MESSAGE_IMAGES_COPIER, type EtatIA } from "./lib/ia.ts";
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
  prochaineReference,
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
import { panneauInstructions, brancherInstructions } from "./instructions-ui.ts";
import { avecInstructions } from "./lib/instructions.ts";
import {
  CLES_DIMENSIONS,
  LIBELLES_DIMENSIONS,
  LIBELLES_MANQUES,
  STATUT_COMMANDE,
  appliquerComplements,
  appliquerLecture,
  complementsStock,
  signalement,
  construireInviteLien,
  ajoutManuel,
  boitierStandard,
  grouperPieces,
  harmoniserIdentiques,
  piecesIdentiques,
  representant,
  dimensionsAuto,
  extraireLien,
  informationsManquantes,
  lireDimensions,
  lireReponseLien,
  type ComplementStock,
} from "./lib/complements.ts";
import { NOTE_SANS_RELAIS, libelleEnvoi, merciTransmission, sansRelais, transmettreComplements } from "./lib/transmission.ts";
import { appliquerCombinaison, combinaisons, formaterValeur, genreDe, lireValeur, nomGenre, plusProches, texteCommande, valeursACommander, type Combinaison } from "./lib/valeurs.ts";
import { ecrireCombiner, lireCombiner } from "./lib/preferences.ts";
import { enregistrerFichier } from "./lib/telechargement.ts";
import { vignette } from "./lib/vignettes.ts";
import { empreinteKicadComposant } from "./lib/empreintes.ts";
import { nomCourtKicad } from "./lib/kicad.ts";
import { raccordsFils } from "./lib/carte.ts";
import { ficheBornier } from "./lib/assemblage.ts";
import { brancherRetrait, panneauRetrait } from "./retrait-ui.ts";
import { noteStock, quantiteAffichee } from "./lib/pieces.ts";
import { COTES_FAMILLE, LIBELLES_FACADE, NOMS_FAMILLES, cotesFacade, dessinFacade, lireFacade, standardFacade } from "./lib/facade.ts";

const CLE_COMPLEMENTS = "eao.complements-stock";

/** Compléments déjà envoyés depuis ce navigateur : appliqués à l'inventaire en attendant sa mise à jour. */
function complementsEnvoyes(): ComplementStock[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLE_COMPLEMENTS) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function retenirComplements(cs: ComplementStock[]): void {
  try {
    const garde = complementsEnvoyes().filter((x) => !cs.some((y) => y.inventaire_id && y.inventaire_id === x.inventaire_id));
    localStorage.setItem(CLE_COMPLEMENTS, JSON.stringify([...garde, ...cs].slice(-300)));
  } catch {
    /* stockage indisponible : la file du relais garde tout */
  }
}

/** Réduit une photo (côté le plus long 1600 px, JPEG) avant de la joindre ; rend l'original si impossible. */
async function reduireImage(f: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const toile = document.createElement("canvas");
    toile.width = Math.round(bmp.width * k);
    toile.height = Math.round(bmp.height * k);
    toile.getContext("2d")!.drawImage(bmp, 0, 0, toile.width, toile.height);
    bmp.close();
    const b = await new Promise<Blob | null>((ok) => toile.toBlob(ok, "image/jpeg", 0.85));
    return b ?? f;
  } catch {
    return f;
  }
}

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
  ) {
    appliquerComplements(this.inventaire.composants, complementsEnvoyes());
  }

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
        <span class="repere nouveau" aria-hidden="true" hidden></span>
        <figcaption class="note" hidden>Photo non disponible dans cette version de la page.</figcaption>
      </figure>
      <div class="ligne signaler">
        <button class="btn discret" type="button" data-signal="introuvable">Pièce introuvable ici</button>
        <button class="btn discret" type="button" data-signal="repere" aria-pressed="false">Corriger le repère</button>
        <button class="btn" type="button" data-signal="envoyer-repere" hidden>Envoyer la correction</button>
      </div>
      <p class="note" data-r="etat-signal" aria-live="polite"></p>`;
    const img = fen.querySelector("img")!;
    img.addEventListener("error", () => {
      img.hidden = true;
      fen.querySelector<HTMLElement>(".repere")!.hidden = true;
      fen.querySelector<HTMLElement>("figcaption")!.hidden = false;
    });
    // signalements pour le stock : envoyés tout de suite dans la file privée
    const etat = fen.querySelector<HTMLElement>('[data-r="etat-signal"]')!;
    const nouveau = fen.querySelector<HTMLElement>(".repere.nouveau")!;
    const boutonRepere = fen.querySelector<HTMLButtonElement>('[data-signal="repere"]')!;
    const boutonEnvoyer = fen.querySelector<HTMLButtonElement>('[data-signal="envoyer-repere"]')!;
    let place: { x: number; y: number } | null = null;
    const envoyer = async (x: ComplementStock, merci: string) => {
      etat.textContent = "Envoi…";
      const t = await transmettreComplements([x], "Fablab-Riviera-signalement-stock");
      if (t.erreur) {
        etat.textContent = t.erreur;
        return;
      }
      retenirComplements([x]);
      appliquerComplements(this.fiches, [x]);
      etat.textContent = t.fichier ? `${merciTransmission(t, merci)}` : merci;
    };
    const titre = () => this.lien.projet()?.meta.titre ?? "Recherche dans l'inventaire";
    img.addEventListener("click", (ev) => {
      if (boutonRepere.getAttribute("aria-pressed") !== "true") return;
      const r = img.getBoundingClientRect();
      place = { x: ((ev.clientX - r.left) / r.width) * 100, y: ((ev.clientY - r.top) / r.height) * 100 };
      nouveau.style.left = `${place.x}%`;
      nouveau.style.top = `${place.y}%`;
      nouveau.hidden = false;
      boutonEnvoyer.hidden = false;
      etat.textContent = "Nouveau repère posé. Envoie la correction, ou clique ailleurs pour le déplacer.";
    });
    fen.addEventListener("click", (ev) => {
      const t = ev.target as HTMLElement;
      if (t === fen || t.closest("[data-fermer]")) return fen.close();
      const signal = t.closest<HTMLButtonElement>("[data-signal]")?.dataset.signal;
      if (signal === "introuvable") void envoyer(signalement(f, titre(), { introuvable: true }), "Merci : la pièce est signalée introuvable à cet emplacement. Un·e animateur·ice vérifiera le tiroir.");
      if (signal === "repere") {
        const actif = boutonRepere.getAttribute("aria-pressed") !== "true";
        boutonRepere.setAttribute("aria-pressed", String(actif));
        img.classList.toggle("pointer", actif);
        etat.textContent = actif ? "Clique sur la photo à l'endroit où se trouve vraiment la pièce." : "";
      }
      if (signal === "envoyer-repere" && place) void envoyer(signalement(f, titre(), { repere: place }), "Merci : la correction du repère est envoyée.");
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
    // Quand la liste existe déjà, le résultat passe en premier et la demande à Claude se replie (audit UX, 13.12.2026).
    const fait = p.composants.length > 0;
    const inventaire = `
      <div class="panneau" id="inventaire">
        <h3>Chercher dans l'inventaire du Fablab</h3>
        <p class="intro" data-r="etat-inventaire">${
          n
            ? `${n} fiches, copie du ${echapper(new Date(this.inventaire.date).toLocaleDateString("fr-CH", { day: "numeric", month: "long", year: "numeric" }))}. Les quantités sont estimées : vérifie dans le tiroir.`
            : "L'inventaire du Fablab n'est pas encore chargé dans cette page. Tu peux ouvrir un fichier d'inventaire, ou passer directement par Claude et la recherche web."
        }</p>
        <div class="ligne">
          <label class="champ"><span>Nom, valeur ou référence</span><input type="search" id="recherche-inventaire" placeholder="Par exemple : 10k, LED, relais, LM7805" autocomplete="off" /></label>
          <span class="fichier avance"><span class="btn discret" aria-hidden="true">Ouvrir un inventaire</span><input type="file" id="ouvrir-inventaire" accept="application/json,.json" aria-label="Ouvrir un fichier d'inventaire" /></span>
          <button class="btn discret avance" type="button" id="ajout-manuel">Ajout manuel au stock</button>
        </div>
        <ul class="resultats" id="resultats-inventaire" aria-live="polite"></ul>
        <div data-r="web"></div>
      </div>`;
    this.racine.innerHTML = `
      ${fait ? "" : inventaire}
      ${fait ? "" : `<div class="panneau" id="dialogue-pieces"></div>`}
      <div class="panneau" id="liste-pieces"></div>
      ${fait ? inventaire.replace('class="panneau" id="inventaire"', 'class="panneau avance" id="inventaire"') : ""}
      ${fait ? `<details class="panneau redemander"><summary>Redemander la liste de pièces à Claude</summary><div id="dialogue-pieces"></div></details>` : ""}
      <div data-r="retrait"></div>
      ${panneauInstructions(p, "pieces")}`;
    this.racine.querySelector("#ajout-manuel")!.addEventListener("click", () => this.ouvrirAjoutManuel());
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
      invite: () => avecInstructions(construireInvitePieces(this.lien.projet()!, this.fiches, this.inventaire.tiroirs), this.lien.projet()!, "pieces"),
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
    brancherInstructions(this.racine, p, "pieces", { modifie: () => { this.lien.modifie(); this.dialogue?.majInvite(); }, lancer: () => this.dialogue?.lancer() });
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
              <span class="ou">${echapper(emplacement(f))}${quantiteAffichee(f) ? ` · ${echapper(quantiteAffichee(f)!)}` : ""}${f.prix_estimatif_chf ? ` · ≈ ${f.prix_estimatif_chf.toFixed(2)} CHF` : ""}${f.statut === "à vérifier" ? " · à vérifier" : ""}</span>${this.avert(f)}</div>
              <span class="actions-piece">${this.boutonPhoto(f)}<button class="btn discret" type="button" data-ajouter="${echapper(f.id)}">Ajouter</button></span></li>`,
          )
          .join("")
      : `<li class="vide-liste">Rien dans l'inventaire pour « ${echapper(q)} ».</li>`;
    web.innerHTML = `<p class="note">Pas dans les tiroirs ? Chercher « ${echapper(q)} » chez un fournisseur (liste à confirmer) :
      ${liensRecherche(q)
        .map((l) => `<a class="lien-fournisseur" href="${echapper(l.url)}" target="_blank" rel="noopener">${echapper(l.nom)}</a>`)
        .join(" · ")}</p>`;
  }

  private rendreListe(): void {
    const p = this.lien.projet();
    const zone = this.racine.querySelector("#liste-pieces");
    if (!p || !zone) return;
    const parId = new Map(this.fiches.map((f) => [f.id, f]));
    const points = p.verifications.filter((v) => v.etape === "pieces");
    // pièces identiques regroupées sur une ligne (U1, U2) : les boutons agissent sur tout le groupe
    const lignes = grouperPieces(p.composants).map((g) => {
      const c = representant(g);
      const refs = g.map((x) => x.ref);
      const nomRefs = refs.join(", ");
      const quantite = g.reduce((t, x) => t + x.quantite, 0);
      const f = c.inventaire_id ? parId.get(c.inventaire_id) : undefined;
      const disparue = c.source === "inventaire" && !!c.inventaire_id && !f && this.fiches.length > 0;
      const ou =
        disparue
          ? `<span class="puce warn">Fiche retirée de l'inventaire</span> <span class="note">Cette pièce n'a plus de fiche (retirée ou fusionnée lors d'une mise à jour de l'inventaire) : choisis-la à nouveau avec « Remplacer ». Le signalement part avec les compléments pour le stock.</span>`
          : c.source === "inventaire"
          ? `<span class="puce ok">${echapper(f ? emplacement(f) : "Inventaire")}</span>`
          : c.source === "web"
            ? `<span class="puce warn">À commander</span> ${liensRecherche(`${c.designation} ${c.valeur ?? ""}`)
                .map((l) => `<a class="lien-fournisseur" href="${echapper(l.url)}" target="_blank" rel="noopener">${echapper(l.nom)}</a>`)
                .join(" · ")}`
            : `<span class="puce none">À définir</span>`;
      const manques = informationsManquantes(c, f);
      const commande = c.commande
        ? `<span class="puce warn">${echapper(c.commande.statut)}</span> <span class="note">${c.commande.quantite_commandee} commandée${c.commande.quantite_commandee > 1 ? "s" : ""}</span>`
        : "";
      const aCompleter = manques.length
        ? `<span class="a-completer">À compléter : ${manques.map((m) => echapper(LIBELLES_MANQUES[m])).join(", ")}.</span>`
        : "";
      const auto = dimensionsAuto(c, f);
      const dims = auto?.dimensions;
      const cotes = dims?.longueur_mm && dims.largeur_mm ? `<span class="note">${dims.longueur_mm} × ${dims.largeur_mm}${dims.hauteur_mm ? ` × ${dims.hauteur_mm}` : ""} mm${auto?.standard ? ` (${echapper(auto.boitier ?? "")} standard)` : ""}</span>` : "";
      // empreinte KiCad (Florian, 17.12.2026) : visible en mode confirmé
      const k = empreinteKicadComposant(c);
      const kicad = k.empreinte
        ? `<span class="note avance kicad" title="${echapper([k.bibliotheque, k.raison].filter(Boolean).join(" : "))}">Empreinte KiCad : ${echapper(nomCourtKicad(k.empreinte))}${k.confiance === "sure" ? "" : " (à vérifier)"}</span>`
        : k.confiance === "a_verifier"
          ? `<span class="note avance kicad" title="${echapper(k.raison ?? "")}">Empreinte KiCad : à vérifier</span>`
          : "";
      // « Compléter » : saisir ce qui manque sans changer le statut ; la commande se coche dans la fenêtre
      const boutonCompleter =
        c.source === "inventaire" && !manques.length && !c.commande
          ? ""
          : `<button class="btn discret" type="button" data-completer="${echapper(c.ref)}" aria-label="Compléter ${echapper(nomRefs)}">Compléter</button>`;
      const vig = vignette(c, f);
      const ns = c.source === "inventaire" && f ? noteStock(f) : undefined;
      const note = ns ? `<span class="note note-stock">${echapper(ns.charAt(0).toUpperCase() + ns.slice(1))}</span>` : "";
      const image = vig ? `<span class="vignette" role="img" aria-label="${echapper(vig.texte)}" title="${echapper(vig.texte)}">${vig.svg}</span>` : "";
      const legende = vig ? `<span class="note code-piece">${echapper(vig.texte)}</span>` : "";
      return `<li${g.length > 1 ? ` class="groupe"` : ""}><span class="ref">${echapper(nomRefs)}</span>${image}<div class="fiche"><b>${echapper(c.designation)}</b>${c.valeur ? ` <span class="valeur">${echapper(c.valeur)}</span>` : ""} × ${quantite}<span class="ou">${c.commande ? commande : ou}</span>${legende}${note}${cotes}${kicad}${aCompleter}${c.source === "inventaire" ? this.avert(f) : ""}</div>
        <span class="actions-piece">${c.source === "inventaire" ? this.boutonPhoto(f) : ""}${boutonCompleter}<button class="btn discret" type="button" data-remplacer="${echapper(c.ref)}" aria-label="Remplacer ${echapper(nomRefs)}">Remplacer</button><button class="btn discret" type="button" data-retirer="${echapper(refs.join(","))}" aria-label="Retirer ${echapper(nomRefs)}">Retirer</button></span></li>`;
    });
    // borniers ajoutés par l'étape 4 pour les pièces « par fils » (Florian, 11.12.2026)
    for (const b of raccordsFils(p).borniers) {
      const f = ficheBornier(b.designation, this.fiches);
      const ou = f ? `<span class="puce ok">${echapper(emplacement(f))}</span>` : `<span class="puce none">À définir</span>`;
      lignes.push(`<li class="ajoute-fils"><span class="ref">${echapper(b.ref)}</span><div class="fiche"><b>${echapper(b.designation)}</b> × 1<span class="ou">${ou}</span><span class="note">Ajouté par l'étape 4 pour les pièces reliées par des fils. Pour le retirer, décoche « par fils » à l'étape 4.</span></div></li>`);
    }
    const complements = complementsStock(p, this.fiches);
    zone.innerHTML = `
      <h3>Pièces de ta carte</h3>
      ${lignes.length ? `<ul class="resultats pieces">${lignes.join("")}</ul>` : `<p class="note">Aucune pièce pour l'instant : cherche dans l'inventaire ou demande à Claude.</p>`}
      ${points.length ? `<div><h4>À vérifier avec un·e animateur·ice</h4><ul class="liste a-verifier">${points.map((v) => `<li>${echapper(v.message)}</li>`).join("")}</ul></div>` : ""}
      ${complements.length ? `<div class="complements-stock"><h4>Compléments pour le stock du Fablab (${complements.length})</h4>
        <p class="note explication">Ce que tu as complété ou commandé est envoyé dans une file privée. Un·e animateur·ice le reprend dans l'inventaire : la prochaine personne n'aura pas à le saisir. Les liens de commande restent privés.</p>
        ${sansRelais() ? `<p class="message avertissement">${echapper(NOTE_SANS_RELAIS)}</p>` : ""}
        <div class="ligne"><button class="btn" type="button" data-r="envoyer-complements">${libelleEnvoi("Envoyer au stock")}</button>${sansRelais() ? "" : `<button class="btn discret" type="button" data-r="telecharger-complements">Télécharger le fichier</button>`}</div>
        <p class="note" data-r="etat-complements" aria-live="polite"></p></div>` : ""}
      <div><h4>Contrôles avant de passer au schéma</h4><ul class="verifs">${controlerPieces(p)
        .map((x) => `<li class="${x.ok ? "ok" : ""}"><span aria-hidden="true">${x.ok ? "✓" : "☐"}</span> ${echapper(x.libelle)}<span class="sr">${x.ok ? " : fait" : " : à faire"}</span></li>`)
        .join("")}</ul></div>`;
    zone.querySelectorAll<HTMLButtonElement>("[data-photo]").forEach((b) => b.addEventListener("click", () => this.montrerDansTiroir(b.dataset.photo)));
    zone.querySelectorAll<HTMLButtonElement>("[data-completer]").forEach((b) => b.addEventListener("click", () => this.ouvrirComplement(b.dataset.completer!)));
    const etatC = zone.querySelector<HTMLElement>('[data-r="etat-complements"]');
    zone.querySelector('[data-r="envoyer-complements"]')?.addEventListener("click", async () => {
      etatC!.textContent = "Envoi…";
      const t = await transmettreComplements(complements, "Fablab-Riviera-complements-stock");
      if (t.erreur) {
        etatC!.textContent = t.erreur;
        return;
      }
      retenirComplements(complements);
      appliquerComplements(this.fiches, complements);
      etatC!.textContent = merciTransmission(t, `Envoyé : ${complements.length} complément${complements.length > 1 ? "s" : ""}. Merci !`);
    });
    zone.querySelector('[data-r="telecharger-complements"]')?.addEventListener("click", async () => {
      const err = await enregistrerFichier(`Fablab-Riviera-complements-stock-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ complements }, null, 2), "application/json");
      if (err) etatC!.textContent = err;
      else retenirComplements(complements);
    });
    zone.querySelectorAll<HTMLButtonElement>("[data-remplacer]").forEach((b) => b.addEventListener("click", () => this.ouvrirRemplacement(b.dataset.remplacer!)));
    zone.querySelectorAll<HTMLButtonElement>("[data-retirer]").forEach((b) =>
      b.addEventListener("click", () => {
        // groupe : on retire les pièces qui ne sont pas reliées au schéma
        const refs = (b.dataset.retirer ?? "").split(",");
        const libres = refs.filter((ref) => !p.netlist.nets.some((n) => n.connexions.some((c) => c.ref === ref)));
        if (!libres.length) return;
        p.composants = p.composants.filter((c) => !libres.includes(c.ref));
        rappelsTiroirsPrives(p, this.inventaire);
        conseilsAtelier(p, this.fiches);
        this.lien.modifie();
        this.rendreListe();
      }),
    );
    this.rendreRetrait();
  }

  /** « Confirmer le retrait des pièces du stock » après la liste (Florian, 12.12.2026). */
  private rendreRetrait(): void {
    const p = this.lien.projet();
    const zone = this.racine.querySelector<HTMLElement>('[data-r="retrait"]');
    if (!p || !zone) return;
    zone.innerHTML = panneauRetrait(p, this.fiches, "pieces");
    brancherRetrait(zone, p, this.fiches, "pieces", () => this.lien.modifie());
  }

  /** Pièce qui sort du boîtier : dessin technique coté et cotes de façade à compléter (Florian, 13.12.2026). */
  private partieFacade(c: Composant, f?: FicheInventaire): string {
    const r = cotesFacade(c, f);
    if (!r) return "";
    const deja = { ...f?.facade, ...c.facade } as Record<string, unknown>;
    const std = standardFacade(c)?.cotes as Record<string, unknown> | undefined;
    return `<fieldset class="facade-piece"><legend>3. Cotes de façade pour le boîtier</legend>
          <p class="note">${echapper(NOMS_FAMILLES[r.famille].replace(/^./, (x) => x.toUpperCase()))} : la pièce sort du boîtier. Mesure-la au pied à coulisse ou relève les cotes sur le dessin de la fiche technique (Claude les lit avec le lien). En noir : cotes saisies ; en orange « ≈ » : valeur courante${r.modele ? ` (${echapper(r.modele)})` : ""} à confirmer ; en orange « ? » : à compléter.</p>
          <div class="dessin-facade-zone" data-r="dessin-facade">${dessinFacade(r, c.ref)}</div>
          <div class="grille-cotes">${COTES_FAMILLE[r.famille]
            .map(
              (k) =>
                `<label class="champ court"><span>${echapper(LIBELLES_FACADE[k])}</span><input ${k === "filetage" ? 'type="text" maxlength="20"' : 'type="number" min="0" step="0.1"'} data-facade="${k}" value="${deja[k] !== undefined ? echapper(String(deja[k])) : ""}" placeholder="${std?.[k] !== undefined ? echapper(`≈ ${String(std[k])}`) : ""}" /></label>`,
            )
            .join("")}</div>
          ${std ? `<div class="ligne"><button class="btn discret" type="button" data-r="facade-courantes">Reprendre les valeurs courantes dans les cases vides</button></div>` : ""}
        </fieldset>`;
  }

  /**
   * Fenêtre « Compléter » : lien de la pièce commandée ou de la fiche technique, lu par Claude
   * (dimensions, référence, quantité du lot), puis saisie à la main de ce qui manque encore.
   */
  ouvrirComplement(ref: string): void {
    const p = this.lien.projet();
    const c = p?.composants.find((x) => x.ref === ref);
    if (!p || !c) return;
    const f = c.inventaire_id ? this.fiches.find((x) => x.id === c.inventaire_id) : undefined;
    const enStock = c.source === "inventaire";
    const auto = dimensionsAuto(c, f);
    const dims = auto?.dimensions ?? {};
    const fen = document.createElement("dialog");
    fen.className = "fenetre-inventaire fenetre-complement";
    fen.setAttribute("aria-labelledby", "titre-complement");
    const manques = informationsManquantes(c, f);
    fen.innerHTML = `
      <div class="fenetre-tete">
        <h3 id="titre-complement">Compléter ${echapper([ref, ...piecesIdentiques(p, ref).map((x) => x.ref)].join(", "))}</h3>
        <button class="btn discret" type="button" data-fermer aria-label="Fermer">Fermer</button>
      </div>
      <p class="note"><b>${echapper([c.designation, c.valeur].filter(Boolean).join(" "))}</b>${manques.length ? ` · à compléter : ${manques.map((m) => echapper(LIBELLES_MANQUES[m])).join(", ")}` : ""}</p>
      <div class="fenetre-corps">
        <fieldset><legend>1. Lien de la pièce</legend>
          <div class="ligne">
            <label class="choix"><input type="radio" name="genre-lien" value="fiche" ${c.commande ? "" : "checked"} /> Compléter seulement (fiche technique ou page de l'article, sans commande)</label>
            <label class="choix"><input type="radio" name="genre-lien" value="commande" ${c.commande ? "checked" : ""} /> Pièce commandée (statut « ${STATUT_COMMANDE} »)</label>
          </div>
          <label class="champ large"><span>Lien (fiche technique, page de l'article ou de la commande)</span><input type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" data-c="lien" placeholder="https://…" value="${echapper(c.commande?.lien ?? "")}" /></label>
          <div class="ligne"><button class="btn discret" type="button" data-r="coller">Coller le lien</button></div>
          <div data-quantite><label class="champ court"><span>Quantité commandée</span><input type="number" min="1" step="1" data-c="quantite_commandee" value="${c.commande?.quantite_commandee ?? ""}" /></label>
          <p class="note">Statut : « ${STATUT_COMMANDE} ». Quantité et tiroir se complètent à la réception.</p></div>
          <div class="photos-piece">
            <span class="fichier"><span class="btn discret" aria-hidden="true">Photo ou capture d'écran</span><input type="file" accept="image/*" multiple data-c="photos" aria-label="Ajouter une photo ou une capture d'écran de l'article" /></span>
            <span class="note">Quand la page ne se laisse pas lire ni copier : capture de la fiche de l'article (caractéristiques, dimensions, contenu du lot) ou photo de la pièce. Jusqu'à 4 images.</span>
            <div class="vignettes" data-r="vignettes"></div>
            <p class="note" data-r="note-photos" hidden></p>
          </div>
          <details><summary>Claude ne peut pas ouvrir le lien ?</summary>
            <label class="champ large"><span>Colle ici le texte de la page ou les cotes de la fiche technique</span><textarea data-c="texte" rows="4"></textarea></label></details>
          <div data-r="dialogue-lien"></div>
        </fieldset>
        <fieldset><legend>2. Ce qui manque encore</legend>
          <label class="champ large"><span>Lien vers la fiche technique</span><input type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" data-c="fiche_technique" placeholder="https://…" value="${echapper(c.fiche_technique ?? f?.fiche_technique ?? "")}" /></label>
          <label class="champ"><span>Numéro exact de l'article</span><input type="text" data-c="reference" maxlength="80" value="${echapper(c.reference ?? f?.reference ?? "")}" /></label>
          ${auto?.standard ? `<p class="note" data-r="cotes-standard">Cotes standard du boîtier ${echapper(auto.boitier ?? "")} remplies automatiquement : contrôle-les au pied à coulisse.</p>` : ""}
          <div class="grille-cotes">${CLES_DIMENSIONS.map(
            (k) => `<label class="champ court"><span>${LIBELLES_DIMENSIONS[k]}</span><input type="number" min="0" step="0.01" data-dim="${k}" value="${dims[k] ?? ""}" /></label>`,
          ).join("")}</div>
          ${enStock ? `<div class="ligne">
            <label class="champ court"><span>Quantité en stock</span><input type="text" data-c="stock_quantite" maxlength="60" value="${echapper(c.stock?.quantite ?? "")}" placeholder="${echapper(f?.quantite ?? "")}" /></label>
            <label class="champ court"><span>Emplacement (tiroir-case)</span><input type="text" data-c="stock_emplacement" maxlength="60" value="${echapper(c.stock?.emplacement ?? "")}" placeholder="${echapper(f?.emplacement ?? "")}" /></label></div>` : ""}
        </fieldset>
        ${this.partieFacade(c, f)}
        <div class="ligne"><button class="btn" type="button" data-r="enregistrer">Enregistrer</button></div>
        <div class="messages" data-r="msg" aria-live="polite"></div>
      </div>`;
    document.body.append(fen);
    const val = (k: string) => fen.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-c="${k}"]`)?.value.trim() ?? "";
    const genre = () => fen.querySelector<HTMLInputElement>('input[name="genre-lien"]:checked')?.value ?? "fiche";
    const majGenre = () => (fen.querySelector<HTMLElement>("[data-quantite]")!.hidden = genre() !== "commande");
    majGenre();
    fen.querySelectorAll('input[name="genre-lien"]').forEach((r) => r.addEventListener("change", majGenre));
    const remplirChamps = () => {
      const x = p.composants.find((y) => y.ref === ref)!;
      for (const k of CLES_DIMENSIONS) {
        const v = x.dimensions?.[k];
        if (v !== undefined) fen.querySelector<HTMLInputElement>(`[data-dim="${k}"]`)!.value = String(v);
      }
      if (x.reference) fen.querySelector<HTMLInputElement>('[data-c="reference"]')!.value = x.reference;
      if (x.fiche_technique) fen.querySelector<HTMLInputElement>('[data-c="fiche_technique"]')!.value = x.fiche_technique;
      if (x.commande) fen.querySelector<HTMLInputElement>('[data-c="quantite_commandee"]')!.value = String(x.commande.quantite_commandee);
      for (const [k, v] of Object.entries(x.facade ?? {})) {
        const i = fen.querySelector<HTMLInputElement>(`[data-facade="${k}"]`);
        if (i) i.value = String(v);
      }
      majFacade();
    };
    // dessin technique de façade : redessiné à chaque saisie (cotes saisies en noir, courantes et manquantes en orange)
    const lireSaisieFacade = () => {
      const brut: Record<string, string> = {};
      fen.querySelectorAll<HTMLInputElement>("[data-facade]").forEach((i) => i.value.trim() && (brut[i.dataset.facade!] = i.value.trim()));
      return lireFacade(brut);
    };
    const majFacade = () => {
      const zone = fen.querySelector<HTMLElement>('[data-r="dessin-facade"]');
      if (!zone) return;
      const saisie = lireSaisieFacade();
      const r = cotesFacade({ ...c, facade: saisie }, f);
      if (r) zone.innerHTML = dessinFacade(r, c.ref);
    };
    fen.querySelectorAll<HTMLInputElement>("[data-facade]").forEach((i) => i.addEventListener("input", majFacade));
    fen.querySelector('[data-r="facade-courantes"]')?.addEventListener("click", () => {
      const std = standardFacade(c);
      for (const [k, v] of Object.entries(std?.cotes ?? {})) {
        const i = fen.querySelector<HTMLInputElement>(`[data-facade="${k}"]`);
        if (i && !i.value.trim()) i.value = String(v);
      }
      majFacade();
    });
    // photos ou captures jointes : réduites dans la page, jamais envoyées au stock ni publiées
    const photos: { blob: Blob; url: string }[] = [];
    const vignettes = fen.querySelector<HTMLElement>('[data-r="vignettes"]')!;
    const rendreVignettes = () => {
      vignettes.innerHTML = photos
        .map((x, i) => `<figure><img src="${x.url}" alt="Image ${i + 1}" /><button class="btn discret" type="button" data-retirer-photo="${i}" aria-label="Retirer l'image ${i + 1}">Retirer</button></figure>`)
        .join("");
      const note = fen.querySelector<HTMLElement>('[data-r="note-photos"]')!;
      note.hidden = !photos.length || this.lien.etatIA().voie === "artefact";
      note.textContent = MESSAGE_IMAGES_COPIER;
      dialogue.majInvite();
    };
    vignettes.addEventListener("click", (ev) => {
      const i = Number((ev.target as HTMLElement).closest<HTMLElement>("[data-retirer-photo]")?.dataset.retirerPhoto ?? NaN);
      if (Number.isNaN(i)) return;
      URL.revokeObjectURL(photos[i]!.url);
      photos.splice(i, 1);
      rendreVignettes();
    });
    fen.querySelector<HTMLInputElement>('[data-c="photos"]')!.addEventListener("change", async (ev) => {
      const input = ev.target as HTMLInputElement;
      for (const f of Array.from(input.files ?? []).slice(0, 4 - photos.length)) {
        const blob = await reduireImage(f);
        photos.push({ blob, url: URL.createObjectURL(blob) });
      }
      input.value = "";
      rendreVignettes();
    });
    const dialogue = new DialogueIA(fen.querySelector<HTMLElement>('[data-r="dialogue-lien"]')!, this.lien.etatIA, {
      tache: "pieces",
      titre: "Lire le lien avec Claude",
      intro: "Claude lit la page ou la fiche technique et donne les dimensions, la référence exacte et la quantité du lot. Contrôle toujours les cotes sur la pièce.",
      invite: () => construireInviteLien(c, val("lien") || "(pas de lien)", val("texte"), photos.length),
      images: () => photos.map((x) => x.blob),
      avant: () =>
        /^https?:\/\//.test(val("lien")) || photos.length || val("texte")
          ? null
          : "Colle d'abord le lien de la pièce (il commence par https://), ou ajoute une photo ou une capture d'écran.",
      traiter: (texte) => {
        const r = lireReponseLien(texte);
        if (!r.ok || !r.lecture) throw new Error(r.erreurs.join(" "));
        const qte = Number(val("quantite_commandee")) || undefined;
        appliquerLecture(p, ref, val("lien"), r.lecture, genre() === "commande", qte);
        harmoniserIdentiques(p, ref);
        remplirChamps();
        this.lien.modifie();
        this.rendreListe();
        const d = r.lecture.dimensions;
        return {
          explication: r.explication,
          message: `Lu : ${[r.lecture.reference, d?.longueur_mm && d.largeur_mm ? `${d.longueur_mm} × ${d.largeur_mm}${d.hauteur_mm ? ` × ${d.hauteur_mm}` : ""} mm` : "", r.lecture.quantite_lot ? `lot de ${r.lecture.quantite_lot}` : ""].filter(Boolean).join(" · ") || "rien d'utile"}. Complète ce qui manque puis enregistre.`,
        };
      },
    });
    dialogue.rendre();
    const champLien = fen.querySelector<HTMLInputElement>('[data-c="lien"]')!;
    // Texte de partage d'une boutique (« Regarde… https://… ») : on ne garde que l'adresse.
    const nettoyerLien = () => {
      const propre = extraireLien(champLien.value);
      if (propre !== champLien.value) champLien.value = propre;
      dialogue.majInvite();
    };
    champLien.addEventListener("input", nettoyerLien);
    champLien.addEventListener("change", nettoyerLien);
    // Bouton « Coller » : sur téléphone, le menu « Coller » n'apparaît pas toujours dans une fenêtre.
    fen.querySelector<HTMLButtonElement>('[data-r="coller"]')!.addEventListener("click", async () => {
      const msg = fen.querySelector<HTMLElement>('[data-r="msg"]')!;
      try {
        const texte = await navigator.clipboard.readText();
        if (!texte.trim()) throw new Error("vide");
        champLien.value = extraireLien(texte);
        nettoyerLien();
        msg.innerHTML = "";
      } catch {
        msg.innerHTML = `<div class="message avertissement">Le navigateur ne laisse pas lire le presse-papiers. Appuie longuement dans le champ puis « Coller », ou colle le lien dans la zone « Claude ne peut pas ouvrir le lien ? ».</div>`;
      }
    });
    fen.querySelector<HTMLTextAreaElement>('[data-c="texte"]')!.addEventListener("input", (ev) => {
      const t = (ev.target as HTMLTextAreaElement).value;
      if (!champLien.value.trim() && /https?:\/\//i.test(t)) champLien.value = extraireLien(t);
      dialogue.majInvite();
    });
    fen.addEventListener("click", (ev) => {
      const t = ev.target as HTMLElement;
      if (t === fen || t.closest("[data-fermer]")) return fen.close();
      if (!t.closest('[data-r="enregistrer"]')) return;
      const x = p.composants.find((y) => y.ref === ref)!;
      const msg = fen.querySelector<HTMLElement>('[data-r="msg"]')!;
      const lien = extraireLien(val("lien"));
      const ft = extraireLien(val("fiche_technique"));
      if ((lien && !/^https?:\/\//.test(lien)) || (ft && !/^https?:\/\//.test(ft))) {
        msg.innerHTML = `<div class="message erreur">Un lien doit commencer par https://</div>`;
        return;
      }
      const brut: Record<string, string> = {};
      fen.querySelectorAll<HTMLInputElement>("[data-dim]").forEach((i) => i.value && (brut[i.dataset.dim!] = i.value));
      const d = lireDimensions(brut);
      if (d) x.dimensions = d;
      else delete x.dimensions;
      if (val("reference")) x.reference = val("reference");
      if (ft) x.fiche_technique = ft;
      if (fen.querySelector("[data-facade]")) {
        const fac = lireSaisieFacade();
        if (fac) x.facade = fac;
        else delete x.facade;
      }
      if (genre() === "commande") {
        // le lien de commande est utile (privé) mais pas obligatoire : le statut change dès qu'on coche « Pièce commandée »
        const l = lien || x.commande?.lien;
        x.commande = { ...(l ? { lien: l } : {}), quantite_commandee: Math.max(1, Math.round(Number(val("quantite_commandee")) || x.quantite)), statut: STATUT_COMMANDE };
        x.source = "web";
      } else if (genre() === "fiche") {
        // compléter seulement : la pièce ne passe pas (ou plus) en « commande en cours »
        delete x.commande;
        if (lien && !ft) x.fiche_technique = lien;
      }
      if (enStock) {
        const stock = { quantite: val("stock_quantite") || undefined, emplacement: val("stock_emplacement") || undefined };
        if (stock.quantite || stock.emplacement) x.stock = JSON.parse(JSON.stringify(stock));
      }
      harmoniserIdentiques(p, ref);
      this.lien.modifie();
      this.rendreListe();
      fen.close();
    });
    fen.addEventListener("close", () => {
      for (const x of photos) URL.revokeObjectURL(x.url);
      fen.remove();
    });
    fen.showModal();
  }

  /**
   * Fenêtre « Ajout manuel au stock » (demande de Florian, 5.12.2026) : un article hors des tiroirs
   * d'électronique (moteur, capteur, outil, visserie…) part dans la file privée des compléments,
   * le projet Inventaire le reprend après validation. Cotes standard remplies quand le boîtier est connu.
   */
  private ouvrirAjoutManuel(): void {
    const familles = [...new Set(this.fiches.map((f) => f.famille).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
    const fen = document.createElement("dialog");
    fen.className = "fenetre-inventaire fenetre-complement fenetre-ajout";
    fen.setAttribute("aria-labelledby", "titre-ajout");
    const champ = (k: string, libelle: string, attrs = "", classe = "champ") =>
      `<label class="${classe}"><span>${libelle}</span><input type="text" data-a="${k}" ${attrs} /></label>`;
    fen.innerHTML = `
      <div class="fenetre-tete">
        <h3 id="titre-ajout">Ajout manuel au stock</h3>
        <button class="btn discret" type="button" data-fermer aria-label="Fermer">Fermer</button>
      </div>
      <p class="note explication">Pour un article qui n'est pas dans les tiroirs d'électronique. Il part dans une file privée : un·e animateur·ice le valide avant qu'il apparaisse dans l'inventaire. Les liens de commande restent privés.</p>
      <div class="fenetre-corps">
        <fieldset><legend>Article</legend>
          ${champ("nom", "Nom de l'article *", 'maxlength="200" autocomplete="off"', "champ large")}
          <div class="ligne">
            ${champ("valeur", "Valeur", 'maxlength="60" placeholder="10 kΩ, 5 V…"', "champ court")}
            <label class="champ"><span>Famille</span><input type="text" data-a="famille" maxlength="60" list="familles-ajout" autocomplete="off" /></label>
            <datalist id="familles-ajout">${familles.map((x) => `<option value="${echapper(x)}"></option>`).join("")}</datalist>
            ${champ("boitier", "Boîtier", 'maxlength="40" placeholder="DIP-8, TO-92, LED 5 mm…" autocomplete="off"', "champ court")}
          </div>
          ${champ("reference", "Numéro exact de l'article", 'maxlength="80" autocomplete="off"')}
          <div class="ligne">
            ${champ("quantite", "Quantité *", 'maxlength="60" inputmode="numeric"', "champ court")}
            ${champ("emplacement", "Emplacement * (meuble, tiroir, case)", 'maxlength="60" placeholder="Armoire A2, bac 3"')}
          </div>
          ${champ("fiche_technique", "Lien vers la fiche technique", 'inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://…"', "champ large")}
          ${champ("lien_commande", "Lien de la commande (privé)", 'inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://…"', "champ large")}
        </fieldset>
        <fieldset><legend>Dimensions</legend>
          <p class="note" data-r="cotes-standard" aria-live="polite"></p>
          <div class="grille-cotes">${CLES_DIMENSIONS.map(
            (k) => `<label class="champ court"><span>${LIBELLES_DIMENSIONS[k]}</span><input type="number" min="0" step="0.01" data-dim="${k}" /></label>`,
          ).join("")}</div>
          <label class="champ large"><span>Remarque</span><textarea data-a="remarque" rows="2" maxlength="300"></textarea></label>
        </fieldset>
        ${sansRelais() ? `<p class="message avertissement">${echapper(NOTE_SANS_RELAIS)}</p>` : ""}
        <div class="ligne"><button class="btn" type="button" data-r="envoyer">${libelleEnvoi("Envoyer au stock")}</button>${sansRelais() ? "" : `<button class="btn discret" type="button" data-r="telecharger">Télécharger le fichier</button>`}</div>
        <div class="messages" data-r="msg" aria-live="polite"></div>
      </div>`;
    document.body.append(fen);
    const v = (k: string) => fen.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-a="${k}"]`)!.value;
    const noteCotes = fen.querySelector<HTMLElement>('[data-r="cotes-standard"]')!;
    const msg = fen.querySelector<HTMLElement>('[data-r="msg"]')!;
    // cotes proposées par le boîtier : remplies seulement dans les cases vides ou déjà proposées
    const proposees = new Set<string>();
    const majCotes = () => {
      const std = boitierStandard([v("boitier"), v("nom"), v("valeur"), v("reference")].join(" "));
      for (const k of CLES_DIMENSIONS) {
        const i = fen.querySelector<HTMLInputElement>(`[data-dim="${k}"]`)!;
        if (i.value && !proposees.has(k)) continue;
        const val = std?.dimensions[k];
        i.value = val === undefined ? "" : String(val);
        if (val === undefined) proposees.delete(k);
        else proposees.add(k);
      }
      noteCotes.textContent = std ? `Cotes standard du boîtier ${std.nom} remplies automatiquement : contrôle-les au pied à coulisse.` : "";
    };
    for (const k of ["nom", "valeur", "boitier", "reference"]) fen.querySelector(`[data-a="${k}"]`)!.addEventListener("input", majCotes);
    fen.querySelectorAll<HTMLInputElement>("[data-dim]").forEach((i) => i.addEventListener("input", () => proposees.delete(i.dataset.dim!)));
    const saisie = () => {
      const brut: Record<string, string> = {};
      fen.querySelectorAll<HTMLInputElement>("[data-dim]").forEach((i) => i.value && (brut[i.dataset.dim!] = i.value));
      return ajoutManuel(
        {
          nom: v("nom"), valeur: v("valeur"), famille: v("famille"), boitier: v("boitier"), reference: v("reference"), quantite: v("quantite"),
          emplacement: v("emplacement"), fiche_technique: v("fiche_technique"), lien_commande: v("lien_commande"), dimensions: lireDimensions(brut), remarque: v("remarque"),
        },
        this.lien.projet()?.meta.titre ?? "Ajout manuel",
      );
    };
    const montrerErreurs = (e: string[]) => (msg.innerHTML = e.map((x) => `<div class="message erreur">${echapper(x)}</div>`).join(""));
    fen.addEventListener("click", async (ev) => {
      const t = ev.target as HTMLElement;
      if (t === fen || t.closest("[data-fermer]")) return fen.close();
      const action = t.closest<HTMLButtonElement>("[data-r=envoyer], [data-r=telecharger]")?.dataset.r;
      if (!action) return;
      const r = saisie();
      if (!r.complement) return montrerErreurs(r.erreurs);
      if (action === "telecharger") {
        const err = await enregistrerFichier(`Fablab-Riviera-ajout-stock-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ complements: [r.complement] }, null, 2), "application/json");
        msg.innerHTML = err ? `<div class="message erreur">${echapper(err)}</div>` : `<div class="message succes">Fichier prêt : transmets-le à un·e animateur·ice.</div>`;
        return;
      }
      msg.innerHTML = `<div class="message">Envoi…</div>`;
      const tr = await transmettreComplements([r.complement], "Fablab-Riviera-ajout-stock");
      if (tr.erreur) {
        msg.innerHTML = `<div class="message avertissement">${echapper(tr.erreur)} Tu peux télécharger le fichier et le transmettre à un·e animateur·ice.</div>`;
        return;
      }
      retenirComplements([r.complement]);
      msg.innerHTML = `<div class="message succes">${echapper(merciTransmission(tr, `Merci : « ${r.complement.nom} » est envoyé. Il apparaîtra dans l'inventaire après validation.`))}</div>`;
      fen.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("[data-a], [data-dim]").forEach((i) => (i.value = ""));
      proposees.clear();
      noteCotes.textContent = "";
    });
    fen.addEventListener("close", () => fen.remove());
    fen.showModal();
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
    // résistance, condensateur ou self avec une valeur : valeurs du stock les plus proches, puis à commander, puis combinaisons (mode optionnel)
    const genre = genreDe(c);
    const cible = genre ? lireValeur(c.valeur, genre) : undefined;
    const proches = genre && cible ? plusProches(cible, genre, fiches, 4) : [];
    const aCommander = genre && cible ? valeursACommander(cible, genre) : [];
    const combis: Combinaison[] = genre && cible ? combinaisons(cible, genre, fiches) : [];
    const pct = (e: number) => (Math.abs(e) < 0.0005 ? "valeur exacte" : `${e > 0 ? "+" : "−"}${Math.abs(e * 100).toLocaleString("fr-CH", { maximumFractionDigits: 1 })} %`);
    const suggestions =
      genre && cible
        ? `<div class="suggestions-valeur">
        <h4>Valeurs les plus proches dans le stock (${echapper(formaterValeur(cible, genre))} voulu)</h4>
        <ul class="resultats">${proches
          .map(
            (x) => `<li${x.fiche.id === actuelle?.id ? ' class="actuelle"' : ""}><div class="fiche"><b>${echapper(x.fiche.nom)}</b> <span class="valeur">${echapper(formaterValeur(x.valeur, genre))}</span> <span class="puce ${Math.abs(x.ecart) < 0.05 ? "ok" : "warn"}">${pct(x.ecart)}</span>
            <span class="ou">${echapper(emplacement(x.fiche))}${x.fiche.quantite ? ` · ${echapper(x.fiche.quantite)}` : ""}</span>${this.avert(x.fiche)}</div>
            <span class="actions-piece">${this.boutonPhoto(x.fiche)}${x.fiche.id === actuelle?.id ? `<span class="puce ok">Actuelle</span>` : `<button class="btn" type="button" data-choisir="${echapper(x.fiche.id)}">Choisir</button>`}</span></li>`,
          )
          .join("") || `<li class="vide-liste">Aucune ${nomGenre(genre)} de valeur lisible dans le stock.</li>`}</ul>
        <h4>À commander</h4>
        <ul class="resultats">${aCommander
          .map(
            (v) => `<li><div class="fiche"><b>${echapper(formaterValeur(v, genre))}</b> <span class="puce ${Math.abs(v - cible) / cible < 0.005 ? "ok" : "warn"}">${pct((v - cible) / cible)}</span>
            <span class="ou">${liensRecherche(texteCommande(v, genre, c.designation)).map((l) => `<a class="lien-fournisseur" href="${echapper(l.url)}" target="_blank" rel="noopener">${echapper(l.nom)}</a>`).join(" · ")}</span></div>
            <span class="actions-piece"><button class="btn discret" type="button" data-acheter="${v}">À acheter</button></span></li>`,
          )
          .join("")}</ul>
        <label class="case"><input type="checkbox" data-combiner ${lireCombiner() ? "checked" : ""}/> Mode « combiner des composants » : deux pièces du stock en série ou en parallèle, au lieu d'acheter</label>
        <div data-r="combis" ${lireCombiner() ? "" : "hidden"}>
          <p class="note">À n'utiliser que si la valeur exacte compte et qu'on ne peut pas attendre l'achat : deux pièces prennent plus de place et ajoutent des soudures. La page met le schéma à jour ; refais ensuite le placement de la carte.</p>
          <ul class="resultats">${combis
            .map(
              (k, i) => `<li><div class="fiche"><b>${echapper(formaterValeur(k.va, genre))} ${k.montage === "serie" ? "en série avec" : "en parallèle avec"} ${echapper(formaterValeur(k.vb, genre))}</b> = <span class="valeur">${echapper(formaterValeur(k.valeur, genre))}</span> <span class="puce ${Math.abs(k.ecart) < 0.01 ? "ok" : "warn"}">${pct(k.ecart)}</span>
              <span class="ou">${echapper(emplacement(k.a))}${k.a.id !== k.b.id ? ` et ${echapper(emplacement(k.b))}` : " (deux fois)"}</span></div>
              <span class="actions-piece"><button class="btn" type="button" data-combinaison="${i}">Choisir</button></span></li>`,
            )
            .join("") || `<li class="vide-liste">Aucune combinaison de deux pièces du stock ne fait mieux que la pièce seule la plus proche.</li>`}</ul>
        </div>
        <h4>Toutes les pièces du stock</h4>
      </div>`
        : "";
    const fen = document.createElement("dialog");
    fen.className = "fenetre-inventaire";
    fen.setAttribute("aria-labelledby", "titre-remplacer");
    fen.innerHTML = `
      <div class="fenetre-tete">
        <h3 id="titre-remplacer">Remplacer ${echapper([ref, ...piecesIdentiques(p, ref).map((x) => x.ref)].join(", "))}</h3>
        <button class="btn discret" type="button" data-fermer aria-label="Fermer">Fermer</button>
      </div>
      <p class="note">Actuellement : <b>${echapper([c.designation, c.valeur].filter(Boolean).join(" "))}</b>. Choisis la pièce du Fablab qui la remplace. La référence ${echapper(ref)} et ses liaisons restent.</p>
      ${suggestions}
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
              <span class="ou">${echapper(emplacement(f))} · ${echapper(f.famille)}${quantiteAffichee(f) ? ` · ${echapper(quantiteAffichee(f)!)}` : ""}${f.statut === "à vérifier" ? " · à vérifier" : ""}</span>${this.avert(f)}</div>
              <span class="actions-piece">${this.boutonPhoto(f)}${f.id === actuelle?.id ? `<span class="puce ok">Actuelle</span>` : `<button class="btn" type="button" data-choisir="${echapper(f.id)}">Choisir</button>`}</span></li>`,
            )
            .join("")
        : `<li class="vide-liste">Aucune fiche avec ces filtres. Enlève un filtre ou essaie un autre mot.${
            champ("texte").value.trim()
              ? ` Pas au Fablab ? Chercher « ${echapper(champ("texte").value.trim())} » chez : ${liensRecherche(champ("texte").value)
                  .map((l) => `<a class="lien-fournisseur" href="${echapper(l.url)}" target="_blank" rel="noopener">${echapper(l.nom)}</a>`)
                  .join(" · ")}`
              : ""
          }</li>`;
    };
    fen.querySelector<HTMLInputElement>("[data-combiner]")?.addEventListener("change", (ev) => {
      const oui = (ev.target as HTMLInputElement).checked;
      ecrireCombiner(oui);
      fen.querySelector<HTMLElement>('[data-r="combis"]')!.hidden = !oui;
    });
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
      const identiques = piecesIdentiques(p, ref).map((x) => x.ref);
      const acheter = t.closest<HTMLButtonElement>("[data-acheter]");
      if (acheter && genre) {
        const v = formaterValeur(Number(acheter.dataset.acheter), genre);
        for (const r of [ref, ...identiques]) {
          const x = p.composants.find((y) => y.ref === r)!;
          x.valeur = v;
          x.source = "web";
          delete x.inventaire_id;
        }
        p.historique.push({ date: new Date().toISOString(), etape: "pieces", action: `${[ref, ...identiques].join(", ")} : ${v} à acheter`, par: "membre" });
        fen.close();
        this.lien.modifie();
        this.rendreListe();
        return;
      }
      const combi = t.closest<HTMLButtonElement>("[data-combinaison]");
      if (combi) {
        const k = combis[Number(combi.dataset.combinaison)];
        if (k) for (const r of [ref, ...identiques]) appliquerCombinaison(p, r, k, (prefixe) => prochaineReference(p, prefixe));
        rappelsTiroirsPrives(p, this.inventaire);
        fen.close();
        this.lien.modifie();
        this.rendreListe();
        return;
      }
      const choix = t.closest<HTMLButtonElement>("[data-choisir]");
      const f = choix && fiches.find((x) => x.id === choix.dataset.choisir);
      if (f && remplacerParInventaire(p, ref, f)) {
        for (const autre of identiques) remplacerParInventaire(p, autre, f);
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
