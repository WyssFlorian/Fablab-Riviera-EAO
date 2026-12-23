// Interface de l'étape 8 : boîtier imprimé en 3D (ou du commerce) pour la carte montée.
import { ouvertEnConfirme } from "./mode-ui.ts";
import type { Projet } from "./lib/projet.ts";
import { estCoche } from "./lib/schema.ts";
import {
  alertesTriees,
  LIEUX,
  piecesParFils,
  repereFace,
  taillePlateau,
  piecesCarte,
  APERCU_OK,
  appliquerSortie,
  CABLE_DEFAUT,
  cocherBoitier,
  contoursOuverture,
  controlesBoitier,
  cotes,
  dimensionsCommerce,
  encombrement,
  ESQUISSE_OK,
  FACES,
  nomFace,
  estDebout,
  appliquerConsignes,
  consignesBoitier,
  contourAjout,
  ajoutDansFace,
  fichierBoitier,
  initialiserBoitier,
  INSERTS,
  materielBoitier,
  MESURES_OK,
  mesuresParDefaut,
  MATIERES,
  matiereConseillee,
  nomFichierBoitier,
  fichiersModifiables,
  ciblesCarte,
  ouverturesAVerifier,
  ouverturesDecoupees,
  reproposerOuvertures,
  contourPlan,
  MODELES_FORME,
  modeleForme,
  type ModeleForme,
  SORTIES,
  estPrise,
  tailleFace,
  silhouetteFace,
  versBoite,
  ALIGNEMENTS,
  aligner,
  magnetiser,
  PAS_GRILLE,
  type Alignement,
  type Guide,
  type Boitier,
  type Cotes,
  type FaceBoitier,
  type Ouverture,
  type Sortie,
} from "./lib/boitier.ts";
import { apercuSvg, imageFace } from "./lib/apercu3d.ts";
import { cotesExterieures, sceneBoitier, sceneEsquisse, vueComposants, type SceneBoitier, type VueBoitier } from "./lib/vue-composants.ts";
import { calculerCarte } from "./calcul-ui.ts";
import { zip, type P2 } from "./lib/maillage.ts";
import { dansArtefact } from "./lib/ia.ts";
import { enregistrerFichier } from "./lib/telechargement.ts";
import type { EtatIA } from "./lib/ia.ts";
import { DialogueIA, echapper } from "./dialogue-ia.ts";
import { panneauInstructions, brancherInstructions } from "./instructions-ui.ts";
import { appliquerReponseBoitier, consignesNonTenues, construireInviteBoitier, lireReponseBoitier, resumeForme } from "./lib/boitier-ia.ts";
import { listeAVerifier } from "./a-verifier-ui.ts";
import { lienCompleter } from "./lib/a-verifier.ts";

export interface LienBoitier {
  projet(): Projet | null;
  modifie(): void;
  etatIA(): EtatIA;
}

const ETAPE = "boitier" as const;
const n1 = (x: number) => String(Math.round(x * 10) / 10).replace(".", ",");

/** Vues 3D proposées, dans l'ordre des boutons. */
const VUES: { id: VueBoitier; nom: string; aide: string }[] = [
  { id: "ferme", nom: "Fermé", aide: "Le boîtier monté, avec ses pièces." },
  { id: "ouvert", nom: "Ouvert", aide: "Couvercle soulevé : la carte, les piles et les modules sont à leur place." },
  { id: "interieur", nom: "Transparent", aide: "Parois transparentes : pièces et fils ; en rouge, ce qui se touche." },
  { id: "plateau", nom: "À imprimer", aide: "Les pièces du fichier 3MF, telles qu'elles seront posées sur le plateau de l'imprimante." },
];

/** Angles (azimut, élévation) pour regarder une face, boîtier posé à plat ou debout. */
const REGARDS: Record<"a_plat" | "debout", Record<FaceBoitier, [number, number]>> = {
  a_plat: { dessus: [-20, 58], avant: [-18, 18], arriere: [162, 18], gauche: [72, 18], droite: [-108, 18], dessous: [-20, -50] },
  debout: { dessus: [-18, 14], avant: [-20, -50], arriere: [-20, 58], gauche: [72, 14], droite: [-108, 14], dessous: [162, 14] },
};

type FormeCarte = "simple" | ModeleForme;
const FORMES: { id: FormeCarte; nom: string; detail: string }[] = [
  { id: "simple", nom: "Boîte simple", detail: "angles arrondis, la plus facile à imprimer (conseillé)" },
  { id: "galet", nom: "Galet", detail: "très arrondi, dessus bombé" },
  { id: "pupitre", nom: "Pupitre incliné", detail: "façade tournée vers toi" },
  { id: "pans", nom: "Pans coupés", detail: "angles coupés en biais" },
  { id: "libre", nom: "Autre forme", detail: "tu la décris, Claude la dessine" },
];

export class BoitierUI {
  private azimut = -35;
  /** Inclinaison de la vue (degrés) : 90 = vu de dessus, −90 = vu de dessous (Florian, 13.12.2026). */
  private elevation = 28;
  private vue: VueBoitier = "ferme";
  private avecPieces = true;
  private avecReperes = true;
  /** Scène 3D gardée tant que le projet ne change pas : tourner la vue ne recalcule que l'image. */
  private scene: SceneBoitier | null = null;
  /** Face montrée dans l'esquisse. */
  private face: FaceBoitier = "dessus";
  /** Vignettes des formes déjà dessinées (clé : forme et mesures). */
  private vignettes = new Map<string, string>();
  /** Message après « Actualiser ma demande » (forme particulière), gardé d'un rendu à l'autre. */
  private msgForme = "";
  /** Ouvertures choisies (la première sert de référence pour aligner les suivantes). */
  private selection: number[] = [];
  private get choisie(): number | null {
    return this.selection[0] ?? null;
  }
  private set choisie(i: number | null) {
    this.selection = i === null ? [] : [i];
  }
  /** Une ouverture a été déplacée ou changée par le membre : ne plus reproposer les places toutes seules. */
  private placeesALaMain = false;
  private pas = 1;
  private confirmerReagencer = false;
  private bilanReagencement = "";
  private aimant = true;
  private garderAffichage = false;
  private dialogueBoitier: DialogueIA | null = null;
  private dialogueForme: DialogueIA | null = null;
  /** Type du message de la forme (succès, ou avertissement quand la page ne sait pas faire seule). */
  private typeMsgForme: "succes" | "avertissement" = "succes";

  constructor(
    private readonly racine: HTMLElement,
    private readonly lien: LienBoitier,
  ) {}

  rafraichir(): void {
    if (this.garderAffichage) return;
    this.rendre();
  }

  private modifie(): void {
    this.lien.modifie();
  }

  private caseCoche(p: Projet, libelle: string): string {
    return `<li><label><input type="checkbox" data-coche="${echapper(libelle)}" ${estCoche(p, libelle, ETAPE) ? "checked" : ""}> ${echapper(libelle)}</label></li>`;
  }

  rendre(): void {
    const p = this.lien.projet();
    if (!p) {
      this.racine.innerHTML = "";
      return;
    }
    this.scene = null;
    if (!p.carte.placements.length) {
      this.racine.innerHTML = `<p class="note">Place d'abord les pièces sur la carte (étape 4) : le boîtier se calcule d'après la carte.</p>`;
      return;
    }
    const b = p.boitier;
    const choix = b?.choix;
    const m = b?.mesures ?? mesuresParDefaut(p);
    const parties: string[] = [];
    parties.push(`
      <div class="panneau" id="boitier-choix">
        <h3>1. Imprimer ou acheter ?</h3>
        <p class="note explication">Un boîtier imprimé est fait sur mesure : la page le dessine d'après ta carte montée. Un boîtier du commerce est plus rapide si tu en trouves un à la bonne taille ; tu perces ensuite les ouvertures toi-même.</p>
        <div class="ligne">
          <label class="choix"><input type="radio" name="boitier-choix" value="imprime" ${choix === "imprime" ? "checked" : ""}> Imprimer en 3D</label>
          <label class="choix"><input type="radio" name="boitier-choix" value="commerce" ${choix === "commerce" ? "checked" : ""}> Acheter un boîtier du commerce</label>
        </div>
      </div>`);
    if (!choix) {
      this.racine.innerHTML = parties.join("");
      this.brancher(p);
      return;
    }
    parties.push(`
      <div class="panneau" id="boitier-mesures">
        <h3>2. Mesures de ta carte montée</h3>
        <p class="astuce"><b>Astuce :</b> mesure la carte avec ses pièces soudées, au pied à coulisse : longueur et largeur de la plaque, hauteur de la pièce la plus haute au-dessus de la plaque (souvent l'Arduino sur ses barrettes ou un gros condensateur), et ce qui dépasse dessous (pattes coupées, soudures).</p>
        <div class="ligne grille-cotes">
          ${this.champ("Longueur (mm)", "longueur_mm", m.longueur_mm)}
          ${this.champ("Largeur (mm)", "largeur_mm", m.largeur_mm)}
          ${this.champ("Épaisseur de la plaque (mm)", "epaisseur_mm", m.epaisseur_mm)}
          ${this.champ("Plus haute pièce au-dessus, sans les LED (mm)", "dessus_mm", m.dessus_mm)}
          ${this.champ("Dépasse dessous (mm)", "dessous_mm", m.dessous_mm)}
        </div>
        ${m.confirme ? "" : `<p class="note">Valeurs proposées d'après la carte de l'étape 4 et des hauteurs courantes (à confirmer) : remplace-les par tes mesures.</p>`}
        <label class="choix"><input type="checkbox" data-r="mesures-ok" ${m.confirme ? "checked" : ""}> J'ai mesuré ma carte montée au pied à coulisse</label>
      </div>`);
    // Florian (22.12.2026, ergonomie) : le boîtier se dessine tout de suite sur les cotes estimées ; la case « J'ai mesuré »
    // reste obligatoire pour télécharger le fichier à imprimer.
    if (!m.confirme && choix === "commerce") {
      parties.push(`<p class="message avertissement">Mesure d'abord ta carte montée et coche la case : les dimensions du boîtier à acheter apparaissent ensuite.</p>`);
      this.racine.innerHTML = parties.join("");
      this.brancher(p);
      return;
    }
    const bt = initialiserBoitier(p);
    if (choix === "commerce") parties.push(this.partieCommerce(p, bt));
    else {
      if (!m.confirme)
        parties.push(`<p class="message avertissement" id="boitier-provisoire">Aperçu provisoire, d'après des cotes estimées. Tu peux déjà choisir la forme et placer les ouvertures ; mesure ta carte montée avant d'imprimer : le fichier se télécharge ensuite.</p>`);
      parties.push(this.partieForme(p, bt), this.partiePieces(p, bt), this.partieEsquisse(p, bt), this.partieApercu(p, bt));
    }
    const ctrl = controlesBoitier(p).filter((c) => choix === "imprime" || !/imprim|insert|Aperçu|appuis/.test(c)).filter((c) => choix !== "imprime" || ![ESQUISSE_OK, APERCU_OK].includes(c)); // déjà à cocher sous l'esquisse
    parties.push(`
      <div class="panneau" id="boitier-controles">
        <h3>${choix === "imprime" ? "7" : "4"}. Contrôles</h3>
        <ul class="verifs montage">${ctrl.map((c) => this.caseCoche(p, c)).join("")}</ul>
      </div>`);
    parties.push(panneauInstructions(p, "boitier"), `<div class="panneau" data-r="dialogue-boitier"></div>`);
    this.racine.innerHTML = parties.join("");
    this.brancher(p);
    this.brancherDialogue(p);
  }

  private brancherDialogue(p: Projet): void {
    const zone = this.racine.querySelector<HTMLElement>('[data-r="dialogue-boitier"]');
    if (!zone) return;
    const dialogue = new DialogueIA(zone, this.lien.etatIA, {
      tache: "boitier",
      titre: "Régénérer le boîtier avec Claude",
      intro: "Claude lit tes instructions et change la forme, les ouvertures ou les réglages du boîtier. La page recalcule le boîtier et le recontrôle : Claude ne dessine jamais le fichier 3MF.",
      invite: () => construireInviteBoitier(this.lien.projet()!),
      avant: () => (this.lien.projet()?.instructions?.boitier ? null : "Écris d'abord tes instructions ci-dessus."),
      traiter: (texte) => {
        const projet = this.lien.projet()!;
        const r = lireReponseBoitier(texte, projet);
        if (!r.ok || !r.boitier) throw new Error(r.erreurs.join(" "));
        const alertes = appliquerReponseBoitier(projet, r.boitier);
        this.modifie();
        this.rendre();
        return { explication: r.explication, message: `Boîtier régénéré d'après tes instructions.${alertes.length ? ` ${alertes.length} point${alertes.length > 1 ? "s" : ""} à regarder dans l'esquisse.` : ""}` };
      },
    });
    dialogue.rendre();
    this.dialogueBoitier = dialogue;
    // forme décrite par le membre : générée par Claude (Florian, 19.12.2026), pas seulement reconnue par mots-clés
    const zoneForme = this.racine.querySelector<HTMLElement>('[data-r="dialogue-forme"]');
    this.dialogueForme = null;
    if (zoneForme) {
      const df = new DialogueIA(zoneForme, this.lien.etatIA, {
        tache: "boitier",
        titre: "Générer la forme avec Claude",
        intro: "Claude lit ta description et sculpte le boîtier : debout ou à plat, taille, visières, anneaux, pied, et place chaque pièce selon tes consignes. La page recalcule le boîtier et vérifie tes consignes.",
        invite: () => construireInviteBoitier(this.lien.projet()!, "forme"),
        avant: () => (this.lien.projet()?.boitier?.forme_demandee?.trim() ? null : "Décris d'abord la forme voulue ci-dessus."),
        traiter: (texte) => {
          const projet = this.lien.projet()!;
          const r = lireReponseBoitier(texte, projet);
          if (!r.ok || !r.boitier) throw new Error(r.erreurs.join(" "));
          r.boitier.forme = "particuliere";
          r.boitier.forme_demandee ??= projet.boitier?.forme_demandee;
          appliquerReponseBoitier(projet, r.boitier);
          const manque = consignesNonTenues(projet);
          this.typeMsgForme = manque.length ? "avertissement" : "succes";
          this.msgForme = `Forme générée par Claude. ${resumeForme(projet)}${manque.length ? ` Consigne${manque.length > 1 ? "s" : ""} pas respectée${manque.length > 1 ? "s" : ""} : ${manque.join(" ; ")}. Corrige dans l'esquisse ou redemande à Claude.` : consignesBoitier(projet).length ? " Toutes tes consignes de placement sont respectées." : ""}`;
          this.modifie();
          this.rendre();
          return { explication: r.explication, message: this.msgForme };
        },
      });
      df.rendre();
      this.dialogueForme = df;
    }
    brancherInstructions(this.racine, p, "boitier", { modifie: () => { this.modifie(); this.dialogueBoitier?.majInvite(); }, lancer: () => this.dialogueBoitier?.lancer() });
  }

  private champ(libelle: string, cle: string, v: number, attr = 'step="0.1" min="0"'): string {
    return `<label class="champ court"><span>${libelle}</span><input type="number" inputmode="decimal" ${attr} data-mesure="${cle}" value="${v}" /></label>`;
  }

  private partieCommerce(p: Projet, b: Boitier): string {
    const d = dimensionsCommerce(p);
    const ouv = b.ouvertures ?? [];
    return `
      <div class="panneau" id="boitier-commerce">
        <h3>3. Boîtier du commerce</h3>
        <p>Cherche un boîtier dont l'<b>intérieur</b> fait au moins <b>${d.L} × ${d.W} × ${d.H} mm</b> (longueur × largeur × hauteur), en ABS ou en aluminium, avec un couvercle vissé.</p>
        <p class="note explication">Ajoute la place des pièces de façade (écran, boutons) sous le couvercle si elles passent au-dessus de la carte. Pour fixer la carte : entretoises adhésives ou à visser (à confirmer selon le boîtier).</p>
        <div class="ligne">
          <label class="champ"><span>Référence du boîtier</span><input type="text" data-commerce="reference" value="${echapper(b.commerce?.reference ?? "")}" maxlength="120" /></label>
          <label class="champ"><span>Lien de l'article</span><input type="url" data-commerce="lien" value="${echapper(b.commerce?.lien ?? "")}" placeholder="https://" /></label>
        </div>
        ${ouv.length ? `<h4>Ouvertures à percer</h4><ul class="liste-simple">${ouv.map((o) => `<li>${echapper(o.nom)} : ${o.forme === "rond" ? `trou Ø ${n1(o.largeur_mm)} mm` : o.forme === "grille" ? `grille de trous Ø 2 mm sur ${n1(o.largeur_mm)} mm` : `découpe ${n1(o.largeur_mm)} × ${n1(o.hauteur_mm)} mm`}${o.sortie ? ` (${SORTIES.find((x) => x.id === o.sortie)!.nom.toLowerCase()})` : ""}, ${nomFace(b, o.face).toLowerCase()}</li>`).join("")}</ul><p class="note">Cotes courantes, à vérifier au pied à coulisse sur tes pièces avant de percer.</p>` : ""}
      </div>`;
  }

  /** Fermeture du couvercle (Florian, 13.12.2026) : vis et inserts, ou clips quand le boîtier est trop petit pour les vis. */
  private ligneFermeture(p: Projet, b: Boitier): string {
    const k = cotes(p);
    const texte =
      k.fermeture === "clips"
        ? `Couvercle fermé par <b>${k.clips.length} clips</b>${k.fermetureAuto ? " : le boîtier est trop petit pour les colonnes des vis" : ""}. Pour l'ouvrir, pousse chaque crochet par sa fenêtre avec un petit tournevis.`
        : `Couvercle fermé par <b>4 vis</b> dans des inserts laiton, aux angles.`;
    const choix = b.fermeture ?? "auto";
    return `<div class="ligne fermeture-boitier">
        <p class="note" data-r="fermeture">${texte}</p>
        <label class="champ court avance"><span>Fermeture</span><select data-r="fermeture-choix">${[
          ["auto", "Automatique"],
          ["vis", "Vis et inserts"],
          ["clips", "Clips"],
        ]
          .map(([v, nom]) => `<option value="${v}" ${v === choix ? "selected" : ""}>${nom}</option>`)
          .join("")}</select></label>
      </div>`;
  }

  private partieForme(p: Projet, b: Boitier): string {
    const ins = b.insert?.vis ?? "M3";
    const conseil = matiereConseillee(p);
    return `
      <div class="panneau" id="boitier-forme">
        <h3>3. Forme du boîtier</h3>
        <div class="formes-boitier" role="radiogroup" aria-label="Forme du boîtier">
          ${FORMES.map((f) => `<label class="forme-boitier${this.formeChoisie(b) === f.id ? " choisie" : ""}"><input type="radio" name="boitier-forme" value="${f.id}" ${this.formeChoisie(b) === f.id ? "checked" : ""}><span class="vignette-forme" data-vignette="${f.id}" aria-hidden="true">${this.vignettes.get(this.cleVignette(p, f.id)) ?? (f.id === "libre" ? `<span class="crayon">✎</span>` : "")}</span><b>${f.nom}</b><small>${f.detail}</small></label>`).join("")}
        </div>
        ${b.forme === "particuliere" ? `${this.reglagesModele(p, b)}
        <label class="champ large"><span>Décris la forme voulue (pupitre incliné, galet, forme d'un objet…)</span><textarea rows="3" data-r="forme-demandee" maxlength="1000">${echapper(b.forme_demandee ?? "")}</textarea></label>
        <div class="ligne"><button class="btn discret" type="button" data-r="actualiser-forme">Actualiser ma demande</button></div>
        ${this.msgForme ? `<div class="message ${this.typeMsgForme}" data-r="msg-forme" aria-live="polite">${echapper(this.msgForme)}</div>` : ""}
        ${this.listeAjouts(b)}
        <div class="dialogue-forme" data-r="dialogue-forme"></div>` : ""}
        <div class="ligne matiere-boitier">
          <label class="champ court avance"><span>Matière</span><select data-r="materiau">${MATIERES.map((m) => `<option value="${m}" ${m === b.materiau ? "selected" : ""}>${m}${m === conseil.matiere ? " (conseillé)" : ""}</option>`).join("")}</select></label>
          <p class="note">Conseil : ${conseil.matiere}, ${echapper(conseil.raison)}.${b.materiau && b.materiau !== conseil.matiere ? ` Tu as choisi ${echapper(b.materiau)}.` : ""}</p>
        </div>
        ${this.ligneFermeture(p, b)}
        <details class="reglages-boitier avance personnaliser"${ouvertEnConfirme()}><summary>Personnaliser : rayon, parois, inserts, pieds</summary>
          <div class="ligne grille-cotes">
            <label class="champ court"><span>Rayon des angles (mm)</span><input type="number" step="0.5" min="0" max="20" data-reglage="rayon_mm" value="${b.rayon_mm ?? 4}" /></label>
            <label class="champ court"><span>Épaisseur des parois (mm)</span><input type="number" step="0.2" min="1.2" max="5" data-reglage="paroi_mm" value="${b.paroi_mm ?? 2}" /></label>
            <label class="champ court"><span>Jeu autour de la carte (mm)</span><input type="number" step="0.1" min="0.2" max="3" data-reglage="jeu_mm" value="${b.jeu_mm ?? 0.5}" /></label>
            <label class="champ court"><span>Hauteur intérieure minimale (mm)</span><input type="number" step="1" min="0" max="300" data-reglage="hauteur_interieure_mm" value="${b.hauteur_interieure_mm ?? ""}" placeholder="auto" /></label>
            <label class="champ court"><span>Vis et inserts</span><select data-r="vis">${(Object.keys(INSERTS) as (keyof typeof INSERTS)[]).map((v) => `<option value="${v}" ${v === ins ? "selected" : ""}>${v}</option>`).join("")}</select></label>
            <label class="champ court"><span>Trou de l'insert (mm)</span><input type="number" step="0.1" min="1" max="8" data-insert="trou_mm" value="${b.insert?.trou_mm ?? INSERTS[ins].trou_mm}" /></label>
            <label class="champ court"><span>Pieds</span><select data-r="pieds"><option value="patins" ${b.pieds !== "aucun" ? "selected" : ""}>Logements de patins Ø 10</option><option value="aucun" ${b.pieds === "aucun" ? "selected" : ""}>Aucun</option></select></label>
          </div>
          <p class="note explication">Insert laiton : trou conseillé par le fabricant de l'insert, à confirmer avec ceux du Fablab (un essai sur un coin imprimé seul évite de rater tout le boîtier).</p>
        </details>
      </div>`;
  }

  private formeChoisie(b: Boitier): FormeCarte {
    return modeleForme(b) ?? "simple";
  }

  /** Projet tel qu'il serait avec une autre forme (ouvertures reproposées), pour la vignette. */
  private essaiForme(p: Projet, f: FormeCarte): Projet {
    const b = p.boitier!;
    if (this.formeChoisie(b) === f) return p;
    const { ouvertures: _o, ajouts: _a, orientation: _d, interieur: _i, ...reste } = b;
    const q: Projet = { ...p, boitier: { ...structuredClone(reste), forme: f === "simple" ? "simple" : "particuliere", ...(f === "simple" ? {} : { modele_forme: f }) } };
    initialiserBoitier(q);
    return q;
  }

  private cleVignette(p: Projet, f: FormeCarte): string {
    const b = p.boitier ?? {};
    const actuel = this.formeChoisie(b) === f ? JSON.stringify(b) : JSON.stringify([b.mesures, b.lieux, b.a_loger, b.rayon_mm, b.paroi_mm, b.fermeture, b.hauteur_interieure_mm]);
    return `${f}|${p.meta.id}|${p.carte.placements.length}|${actuel}`;
  }

  /** Vignettes dessinées une par une après l'affichage : la page reste fluide. */
  private dessinerVignettes(p: Projet): void {
    const zones = [...this.racine.querySelectorAll<HTMLElement>("[data-vignette]")].filter((z) => z.dataset.vignette !== "libre" || this.formeChoisie(p.boitier!) === "libre");
    const suivante = () => {
      const z = zones.shift();
      if (!z || !z.isConnected) return;
      const f = z.dataset.vignette as FormeCarte;
      const cle = this.cleVignette(p, f);
      let svg = this.vignettes.get(cle);
      if (!svg) {
        const s = sceneBoitier(this.essaiForme(p, f), "ferme");
        svg = apercuSvg(s.groupes, -35, 28, 150, 100, "");
        if (this.vignettes.size > 40) this.vignettes.clear();
        this.vignettes.set(cle, svg);
      }
      z.innerHTML = svg;
      setTimeout(suivante, 0);
    };
    setTimeout(suivante, 0);
  }

  /** « Où va chaque pièce ? » : pièces reliées par fils, dans le boîtier, en façade ou dehors (Florian, 22.12.2026). */
  private partiePieces(p: Projet, b: Boitier): string {
    const liste = piecesParFils(p);
    const autres = (b.a_loger ?? []).map((x, i) => ({ x, i })).filter(({ x }) => !x.ref);
    const dims = (l: number, q: number, h: number, attr: string) =>
      `<span class="dims-piece">${([["longueur_mm", "Longueur", l], ["largeur_mm", "Largeur", q], ["hauteur_mm", "Hauteur", h]] as const).map(([cle, nom, v]) => `<label><span>${nom}</span><input type="number" inputmode="decimal" min="1" step="0.5" ${attr} data-dim="${cle}" value="${v}"></label>`).join("")} mm</span>`;
    return `
      <div class="panneau" id="boitier-pieces">
        <h3>4. Où va chaque pièce ?</h3>
        <p class="note explication">Les pièces soudées sur la carte suivent la carte. Pour chaque pièce reliée par fils, dis si elle se monte dans le boîtier ou dehors : la page prépare son logement, son ouverture ou la sortie de son câble.</p>
        ${
          liste.length
            ? `<ul class="pieces-boitier">${liste
                .map(({ c, lieu, auto, pile, taille }) => {
                  const choix: [string, string][] = [...(auto === "facade" ? [["facade", "En façade"] as [string, string]] : []), ...LIEUX.filter((l) => l.id !== "sous_couvercle" || auto === "sous_couvercle").map((l): [string, string] => [l.id, l.nom])];
                  return `<li><span class="nom-piece"><b>${echapper(c.ref)}</b> ${echapper(c.designation.replace(/\s*\(.*$/, ""))}</span>
                    <select data-lieu="${echapper(c.ref)}" data-auto="${auto}" aria-label="Où va ${echapper(c.ref)}">${choix.map(([id, nom]) => `<option value="${id}" ${id === lieu ? "selected" : ""}>${nom}</option>`).join("")}</select>
                    ${taille ? `${dims(taille.l, taille.p, taille.h, `data-taille="${echapper(c.ref)}"`)}${taille.mesuree ? "" : `<small class="texte-verifier">taille courante, à vérifier sur la pièce</small>`}` : pile ? `<small>logement prêt, tenu par le couvercle</small>` : ""}</li>`;
                })
                .join("")}</ul>`
            : `<p class="note">Aucune pièce reliée par fils : tout est sur la carte.</p>`
        }
        ${autres.length ? `<ul class="pieces-boitier">${autres.map(({ x, i }) => `<li><input type="text" data-loger-nom="${i}" value="${echapper(x.nom)}" maxlength="120" aria-label="Nom de l'objet à loger">${dims(x.longueur_mm, x.largeur_mm, x.hauteur_mm, `data-loger="${i}"`)}<button class="btn discret" type="button" data-loger-retirer="${i}" aria-label="Retirer ${echapper(x.nom)}">×</button></li>`).join("")}</ul>` : ""}
        <div class="ligne"><button class="btn discret" type="button" data-r="loger">Ajouter un objet à loger (module, batterie…)</button></div>
      </div>`;
  }

  private partieEsquisse(p: Projet, b: Boitier): string {
    const k = cotes(p);
    const alertes = alertesTriees(p);
    const v = vueComposants(p, k);
    const ouv = b.ouvertures ?? [];
    const verifs = ouverturesAVerifier(p);
    const aVerifier = new Set(verifs.map((x) => x.index));
    const graves = [...alertes.filter((a) => a.grave).map((a) => a.texte), ...v.collisions];
    const conseils = [...alertes.filter((a) => !a.grave).map((a) => a.texte), ...v.passages];
    return `
      <div class="panneau" id="boitier-esquisse">
        <h3>5. Place les ouvertures</h3>
        <p>Boîtier de <b>${n1(k.Lo)} × ${n1(k.Wo)} × ${n1(k.zHaut)} mm</b>${k.socle ? `, sur un socle incliné à ${k.socle.angle}°` : ""} (intérieur ${n1(k.Lo - 2 * k.t)} × ${n1(k.Wo - 2 * k.t)} × ${n1(k.Hi)} mm). Hauteur fixée par ${echapper(k.hauteurPar)}.</p>${p.boitier?.remarques ? `
        <p class="message" data-r="remarques-boitier"><b>À savoir :</b> ${echapper(p.boitier.remarques)}</p>` : ""}
        <div class="atelier-boitier">
          <div class="esquisse-boitier">
            <div class="onglets-faces" role="group" aria-label="Face à dessiner">${this.ongletsFaces(p, b)}</div>
            <div class="toile-face">${this.dessinFace(p, k, b, this.faceMontree(b))}</div>
            <p class="note">Choisis une face, puis fais glisser une pièce avec la souris ou le doigt<span class="avance">, ou change ses cotes dans le tableau (centre de l'ouverture, mm, face vue de l'extérieur depuis son coin bas gauche)</span>. Tirets verts : la carte et ses pièces ; zone hachurée : interdite.</p>
            ${this.outilsEsquisse(ouv)}
          </div>
          <div class="vue-boitier" id="boitier-vue">
            <div class="onglets-vue" role="group" aria-label="Vue 3D">${VUES.map((x) => `<button type="button" class="btn discret" data-vue="${x.id}" aria-pressed="${x.id === this.vue}">${x.nom}</button>`).join("")}</div>
            <div class="apercu-3d">${this.imageVue(p)}</div>
            <p class="note" data-r="aide-vue">${this.aideVue()}</p>
            <div class="ligne outils-vue">
              <button class="btn discret" type="button" data-tourner="-30,0" aria-label="Tourner à gauche">↺</button>
              <button class="btn discret" type="button" data-tourner="30,0" aria-label="Tourner à droite">↻</button>
              <button class="btn discret" type="button" data-tourner="0,30" aria-label="Voir plus par-dessus">▲</button>
              <button class="btn discret" type="button" data-tourner="0,-30" aria-label="Voir plus par-dessous">▼</button>
              <label class="choix"><input type="checkbox" data-r="avec-pieces" ${this.avecPieces ? "checked" : ""}> Pièces</label>
              <label class="choix"><input type="checkbox" data-r="avec-reperes" ${this.avecReperes ? "checked" : ""}> Repères et cotes</label>
            </div>
          </div>
        </div>
        <div class="messages" data-r="a-corriger">${
          graves.length
            ? `<div class="message avertissement"><b>À corriger avant d'imprimer</b><ul class="liste-simple">${graves.map((a) => `<li>${echapper(a)}</li>`).join("")}</ul></div>`
            : `<div class="message succes">Toutes les ouvertures sont découpées et aucune pièce ne se touche (volumes en partie estimés, à confirmer au pied à coulisse).</div>`
        }</div>
        ${conseils.length ? `<details class="conseils-boitier"${conseils.length <= 2 ? " open" : ""}><summary>${conseils.length} conseil${conseils.length > 1 ? "s" : ""} de montage</summary><ul class="liste-simple">${conseils.map((a) => `<li>${echapper(a)}</li>`).join("")}</ul></details>` : ""}
        ${listeAVerifier(verifs)}
        <div class="defile-tableau avance"><table class="sortie ouvertures-boitier">
          <thead><tr><th>Ouverture</th><th>Face</th><th>Forme</th><th>Sortie de câble</th><th>Câble Ø</th><th>Largeur</th><th>Hauteur</th><th>X</th><th>Y</th><th></th></tr></thead>
          <tbody>${ouv.map((o, i) => this.ligneOuverture(o, i, aVerifier.has(i))).join("")}</tbody>
        </table></div>
        <div class="ligne">
          <button class="btn discret avance" type="button" data-r="ajouter-ouverture">Ajouter une ouverture</button>
          <button class="btn discret" type="button" data-r="reproposer">Reproposer les ouvertures</button>
        </div>
        ${this.partieReagencer(p)}
        <ul class="verifs montage">${this.caseCoche(p, ESQUISSE_OK)}${this.caseCoche(p, APERCU_OK)}</ul>
      </div>`;
  }

  private aideVue(): string {
    return `${VUES.find((x) => x.id === this.vue)!.aide} Fais glisser l'image pour la tourner.`;
  }

  /** Image de la vue 3D ; la scène est gardée, seule la caméra change quand on tourne. */
  private imageVue(p: Projet, finesse = 2): string {
    this.scene ??= sceneBoitier(p, this.vue, { pieces: this.avecPieces, reperes: this.avecReperes, orange: this.vue === "ferme" && this.avecReperes });
    const avecCotes = this.vue === "ferme" && this.avecReperes && !estDebout(p.boitier);
    // sur téléphone, image dessinée à la taille de l'écran : repères et cotes restent lisibles
    const [large, haut] = this.racine.clientWidth < 600 ? [360, 320] : [640, 460];
    return apercuSvg(this.scene.groupes, this.azimut, this.elevation, large, haut, `Vue 3D du boîtier : ${VUES.find((x) => x.id === this.vue)!.nom.toLowerCase()}`, {
      ...this.scene.options,
      ...(avecCotes ? { cotes: cotesExterieures(cotes(p), this.azimut) } : {}),
      finesse,
    });
  }

  private majVue(p: Projet, finesse = 2): void {
    const zone = this.racine.querySelector<HTMLElement>("#boitier-vue .apercu-3d");
    if (zone) zone.innerHTML = this.imageVue(p, finesse);
    this.racine.querySelectorAll<HTMLElement>("[data-vue]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.vue === this.vue)));
    const aide = this.racine.querySelector('[data-r="aide-vue"]');
    if (aide) aide.textContent = this.aideVue();
    this.racine.querySelectorAll<HTMLButtonElement>("[data-tourner]").forEach((x) => {
      const d = Number(x.dataset.tourner!.split(",")[1]);
      x.disabled = (d > 0 && this.elevation >= 90) || (d < 0 && this.elevation <= -90);
    });
  }

  private facesUtiles(b: Boitier): FaceBoitier[] {
    return FACES.map((f) => f.id).filter((f) => f !== "dessous" || (b.ouvertures ?? []).some((o) => o.face === "dessous") || (b.ajouts ?? []).some((a) => a.face === "dessous"));
  }

  private faceMontree(b: Boitier): FaceBoitier {
    if (!this.facesUtiles(b).includes(this.face)) this.face = "dessus";
    return this.face;
  }

  private ongletsFaces(p: Projet, b: Boitier): string {
    const k = cotes(p);
    const montree = this.faceMontree(b);
    return this.facesUtiles(b)
      .map((f) => {
        const liste = (b.ouvertures ?? []).filter((o) => o.face === f);
        const coupees = ouverturesDecoupees(p, f, k).length;
        const nom = nomFace(b, f).replace(/^Face /, "").replace(/ \(.*$/, "");
        return `<button type="button" class="btn discret${coupees < liste.length ? " a-corriger" : ""}" data-face="${f}" aria-pressed="${f === montree}">${echapper(nom[0]!.toUpperCase() + nom.slice(1))}${liste.length ? ` <span class="compte">${liste.length}</span>` : ""}</button>`;
      })
      .join("");
  }

  /** Change la face dessinée sans tout recalculer ; la vue 3D se tourne vers elle. */
  private montrerFace(p: Projet, f: FaceBoitier, tourner = true): void {
    const b = p.boitier!;
    this.face = f;
    const zone = this.racine.querySelector<HTMLElement>(".toile-face");
    if (zone) zone.innerHTML = this.dessinFace(p, cotes(p), b, f);
    this.racine.querySelectorAll<HTMLElement>("[data-face]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.face === f)));
    this.brancherGlisser(p);
    if (!tourner) return;
    if (this.vue === "plateau") {
      this.vue = "ferme";
      this.scene = null;
    }
    [this.azimut, this.elevation] = REGARDS[estDebout(b) ? "debout" : "a_plat"][f];
    this.majVue(p);
  }

  /** Bouton « Réagencer la carte » : la carte suit les ouvertures (étapes 4 à 6 recalculées). */
  private partieReagencer(p: Projet): string {
    const n = ciblesCarte(p).length;
    if (!n) return "";
    const fait = this.bilanReagencement;
    return `<div class="reagencer">
      <h4>La carte suit le boîtier</h4>
      <p class="note explication">Une fois les prises et les ouvertures placées, la page peut replacer les pièces de la carte pour qu'elles tombent sous leurs ouvertures : prises au bord, tournées vers leur paroi ; LED, afficheurs et boutons soudés sous leur trou ; borniers près des pièces posées par fils. La carte est ensuite re-routée, et la gravure (étape 5) et le montage (étape 6) sont à refaire.</p>
      ${
        this.confirmerReagencer
          ? `<div class="message avertissement">Si ta carte est déjà gravée ou soudée, ne fais pas ça : la page refait la carte (placement, pistes, ponts, G-code, ordre de montage). Les cases cochées des étapes 5 et 6 sont décochées.</div>
             <div class="ligne"><button class="btn" type="button" data-r="reagencer-ok">Confirmer : réagencer la carte et refaire les étapes 4 à 6</button><button class="btn discret" type="button" data-r="reagencer-non">Annuler</button></div>`
          : `<div class="ligne"><button class="btn" type="button" data-r="reagencer">Réagencer la carte d'après le boîtier</button></div>`
      }
      ${fait ? `<div class="message succes" aria-live="polite">${echapper(fait)}</div>` : ""}
    </div>`;
  }

  private outilsEsquisse(ouv: Ouverture[]): string {
    const choisies = this.selection.filter((i) => ouv[i]);
    const nom = choisies.length === 1 ? `« ${echapper(ouv[choisies[0]!]!.nom)} »` : `${choisies.length} ouvertures (sur la première)`;
    return `<div class="outils-esquisse avance">
      <label class="champ-court"><span>Grille</span><select data-r="pas">${PAS_GRILLE.map((x) => `<option value="${x}" ${x === this.pas ? "selected" : ""}>${n1(x)} mm</option>`).join("")}</select></label>
      <label class="choix"><input type="checkbox" data-r="aimant" ${this.aimant ? "checked" : ""}> Magnétisme (centres et bords des autres ouvertures, milieu de la face)</label>
      <div class="aligner" role="group" aria-label="Aligner">
        <span>${choisies.length ? `Aligner ${nom} :` : "Choisis une ouverture (Maj + clic pour en choisir plusieurs) pour l'aligner :"}</span>
        ${ALIGNEMENTS.map((a) => `<button class="btn discret" type="button" data-aligner="${a.id}" ${choisies.length ? "" : "disabled"}>${a.nom}</button>`).join("")}
      </div>
    </div>`;
  }

  private ligneOuverture(o: Ouverture, i: number, aVerifier = false): string {
    const sel = (cle: string, options: [string, string][], v: string) => `<select data-ouv="${i}" data-cle="${cle}" aria-label="${cle}">${options.map(([id, nom]) => `<option value="${id}" ${id === v ? "selected" : ""}>${nom}</option>`).join("")}</select>`;
    const num = (cle: keyof Ouverture, v: number) => `<input type="number" inputmode="decimal" step="0.5" data-ouv="${i}" data-cle="${cle}" value="${v}" aria-label="${cle}" />`;
    return `<tr data-ligne="${i}" class="${this.selection.includes(i) ? "choisie" : ""}${aVerifier ? " a-verifier" : ""}">
      <td><input type="text" data-ouv="${i}" data-cle="nom" value="${echapper(o.nom)}" maxlength="120" aria-label="Nom" />${aVerifier && o.ref ? `<a href="${lienCompleter(o.ref)}" class="lien-completer">cotes à vérifier : compléter la fiche de ${echapper(o.ref)}</a>` : ""}</td>
      <td>${sel("face", FACES.map((f) => [f.id, nomFace(this.lien.projet()?.boitier, f.id)]), o.face)}</td>
      <td>${sel("forme", [["rond", "Rond"], ["rectangle", "Rectangle"], ["grille", "Grille"]], o.forme)}</td>
      <td>${sel("sortie", [["", "Aucune"], ...SORTIES.map((x): [string, string] => [x.id, x.nom])], o.sortie ?? "")}</td>
      <td>${o.sortie && !estPrise(o.sortie) ? num("cable_mm", o.cable_mm ?? CABLE_DEFAUT) : ""}</td>
      <td>${num("largeur_mm", o.largeur_mm)}</td>
      <td>${num("hauteur_mm", o.hauteur_mm)}</td>
      <td>${num("x_mm", o.x_mm)}</td>
      <td>${num("y_mm", o.y_mm)}</td>
      <td><button class="btn discret" type="button" data-supprimer="${i}" aria-label="Supprimer ${echapper(o.nom)}">×</button></td>
    </tr>`;
  }

  /** Volumes ajoutés par Claude, avec un bouton pour retirer chacun. */
  private listeAjouts(b: Boitier): string {
    const a = b.ajouts ?? [];
    const pos = estDebout(b) ? `<p class="note">Boîtier <b>debout</b> : posé sur sa face avant, le couvercle devient la façade tournée vers toi.</p>` : "";
    if (!a.length) return pos;
    return `${pos}<h4>Pièces ajoutées (imprimées à part)</h4><ul class="liste-simple ajouts-boitier">${a
      .map((x, i) => `<li>${echapper(x.nom)} : ${x.type === "visiere" ? `visière Ø ${n1(x.largeur_mm)} mm` : x.type === "cylindre" ? `cylindre Ø ${n1(x.largeur_mm)} mm` : x.type === "profil" ? `profil de ${n1(x.pose && x.pose !== "a_plat" ? x.largeur_mm : x.saillie_mm)} mm d'épaisseur, ${{ colle: "collé", visse: "vissé", libre: "mobile" }[x.montage ?? "colle"]}` : `pavé ${n1(x.largeur_mm)} × ${n1(x.hauteur_mm ?? x.largeur_mm)} mm`}, dépasse de ${n1(x.saillie_mm + (x.ecart_mm ?? 0))} mm, ${echapper(nomFace(b, x.face).toLowerCase())} <button class="btn discret" type="button" data-retirer-ajout="${i}" aria-label="Retirer ${echapper(x.nom)}">×</button></li>`)
      .join("")}</ul>`;
  }

  private reglagesModele(p: Projet, b: Boitier): string {
    const m = modeleForme(b)!;
    const info = MODELES_FORME.find((x) => x.id === m)!;
    const k = cotes(p);
    return `<div class="ligne modele-forme">
        ${m === "galet" ? `<label class="champ court"><span>Arrondi du dessus (mm)</span><input type="number" step="1" min="2" max="20" data-reglage="arrondi_dessus_mm" value="${k.dome?.rd ?? ""}" /></label>` : ""}
        ${m === "pupitre" ? `<label class="champ court"><span>Inclinaison</span><select data-r="pupitre-angle">${[10, 15, 20, 30].map((a) => `<option value="${a}" ${a === (b.pupitre_angle_deg ?? 15) ? "selected" : ""}>${a}°</option>`).join("")}</select></label>` : ""}
      </div>
      <p class="note">${echapper(info.nom)} : ${echapper(info.detail)}. Changer de forme recalcule la taille du boîtier et repropose les ouvertures.</p>`;
  }

  /** Une face vue de l'extérieur, en mm (y vers le haut), sur l'image exacte du boîtier. */
  private dessinFace(p: Projet, k: Cotes, b: Boitier, f: FaceBoitier): string {
    const nom = nomFace(b, f);
    const [U, V] = tailleFace(k, f);
    const m = 4;
    const Y = (v: number) => V - v;
    const el: string[] = [];
    const plat = f === "dessus" || f === "dessous";
    const poly = (d: number) => contourPlan(k, d).map(([x, y]) => `${(f === "dessous" ? U - x : x).toFixed(2)},${Y(y).toFixed(2)}`).join(" ");
    // forme réelle autour de la paroi : dessus bombé (galet), socle incliné (pupitre)
    const sil = silhouetteFace(k, f);
    const auDessous = sil.socle ? Math.max(...sil.socle.map(([, v]) => -v)) : 0;
    // au-dessus d'une paroi : l'épaisseur du couvercle, puis ce qui en dépasse
    const auDessus = plat ? 0 : k.zHaut - k.Hfond + ((b.ouvertures ?? []).some((o) => o.face === "dessus") && this.avecPieces ? 16 : 4);
    const zone = { u0: -m, u1: U + m, v0: -auDessous - m, v1: V + auDessus + m };
    el.push(`<image href="${imageFace(sceneEsquisse(p, this.avecPieces), repereFace(k, f), zone)}" x="${zone.u0}" y="${Y(zone.v1)}" width="${zone.u1 - zone.u0}" height="${zone.v1 - zone.v0}" class="photo-face"/>`);
    // grille de placement (une ligne tous les 5 mm, ou au pas choisi s'il est plus grand)
    const pasG = Math.max(5, this.pas);
    const lignes: string[] = [];
    for (let x = pasG; x < U; x += pasG) lignes.push(`<line x1="${x}" x2="${x}" y1="0" y2="${V}" class="${Math.round(x) % 10 === 0 ? "fort" : ""}"/>`);
    for (let y = pasG; y < V; y += pasG) lignes.push(`<line x1="0" x2="${U}" y1="${Y(y)}" y2="${Y(y)}" class="${Math.round(y) % 10 === 0 ? "fort" : ""}"/>`);
    el.push(`<g class="grille-esquisse" aria-hidden="true">${lignes.join("")}<line x1="${U / 2}" x2="${U / 2}" y1="0" y2="${V}" class="axe"/><line x1="0" x2="${U}" y1="${V / 2}" y2="${V / 2}" class="axe"/></g>`);
    if (plat) {
      if (f === "dessus" && k.dome) el.push(`<polygon points="${poly(k.dome.retrait)}" class="face-plateau"/>`);
      const [x0, y0] = versBoite(k, 0, 0);
      const xs = f === "dessous" ? U - x0 - k.L : x0;
      el.push(`<rect x="${xs}" y="${Y(y0 + k.W)}" width="${k.L}" height="${k.W}" class="face-carte"/>`);
      // pièces de la carte, vues par transparence : pour placer une ouverture juste au-dessus
      if (f === "dessus")
        for (const q of piecesCarte(p)) {
          const [px, py] = versBoite(k, q.boite.x0, q.boite.y1);
          el.push(`<rect x="${px.toFixed(2)}" y="${Y(py).toFixed(2)}" width="${(q.boite.x1 - q.boite.x0).toFixed(2)}" height="${(q.boite.y1 - q.boite.y0).toFixed(2)}" class="face-piece"><title>${echapper(q.c.ref)}</title></rect>`);
        }
    } else {
      el.push(`<rect x="0" y="0" width="${k.R + 1}" height="${V}" class="face-interdit"/><rect x="${U - k.R - 1}" y="0" width="${k.R + 1}" height="${V}" class="face-interdit"/>`);
      el.push(`<rect x="0" y="0" width="${U}" height="${2 + 1.5 + 2}" class="face-interdit"/>`);
      el.push(`<line x1="0" x2="${U}" y1="${Y(k.bz + k.e)}" y2="${Y(k.bz + k.e)}" class="face-carte"/>`);
    }
    // volumes ajoutés par Claude (visières, pied…) : contour en tirets, vus de face
    for (const a of b.ajouts ?? []) {
      if (a.face !== f) continue;
      const { contour, trous } = contourAjout(a);
      const pt = (c: P2[]) => c.map(([u, v]) => `${u.toFixed(2)},${Y(v).toFixed(2)}`).join(" ");
      el.push(`<g class="ajout-boitier${ajoutDansFace(k, a) ? "" : " refusee"}"><polygon points="${pt(contour)}"/>${trous.map((t) => `<polygon points="${pt(t)}" class="trou"/>`).join("")}<title>${echapper(a.nom)} (dépasse de ${n1(a.saillie_mm)} mm)</title></g>`);
    }
    const coupees = new Set(ouverturesDecoupees(p, f, k));
    const aVerifier = new Set(ouverturesAVerifier(p).map((x) => x.index));
    (b.ouvertures ?? []).forEach((o, i) => {
      if (o.face !== f) return;
      const formes = contoursOuverture(o).map((c) => `<polygon points="${c.map(([u, v]) => `${u.toFixed(2)},${Y(v).toFixed(2)}`).join(" ")}"/>`).join("");
      const [l, h] = encombrement(o);
      el.push(`<g class="ouverture-boitier ${coupees.has(o) ? "" : "refusee"} ${this.selection.includes(i) ? "choisie" : ""} ${aVerifier.has(i) ? "a-verifier" : ""}" data-glisser="${i}" tabindex="0" role="button" aria-label="${echapper(o.nom)}">
        <title>${echapper(o.nom)}</title>
        <rect x="${o.x_mm - l / 2 - 1}" y="${Y(o.y_mm) - h / 2 - 1}" width="${l + 2}" height="${h + 2}" class="poignee"/>
        ${o.fixations ? `<rect x="${o.x_mm - l / 2}" y="${Y(o.y_mm) - h / 2}" width="${l}" height="${h}" class="module"/>` : ""}
        ${formes}
        <text x="${o.x_mm}" y="${Y(o.y_mm) - h / 2 - 2}" text-anchor="middle">${echapper(o.ref ?? String(i + 1))}</text>
      </g>`);
    });
    // côté d'un pupitre : dessiné posé sur la table (dessous du socle horizontal), le boîtier apparaît incliné
    let vb = `${-m} ${-m - auDessus} ${U + 2 * m} ${V + 2 * m + auDessus + auDessous}`;
    let tourne = "";
    if (sil.socle && (f === "gauche" || f === "droite")) {
      const [, , [, vb1], [, va1]] = sil.socle;
      const a = (Math.atan2(-vb1 - -va1, U) * 180) / Math.PI;
      tourne = `rotate(${(-a).toFixed(3)} 0 ${Y(0).toFixed(2)})`;
      const r = (-a * Math.PI) / 180;
      const pivot = Y(0);
      const coins: P2[] = [[0, Y(V) - auDessus], [U, Y(V) - auDessus], ...sil.socle.map(([u, v]) => [u, Y(v)] as P2)];
      const tr = coins.map(([x, y]) => [x * Math.cos(r) - (y - pivot) * Math.sin(r), pivot + x * Math.sin(r) + (y - pivot) * Math.cos(r)] as P2);
      const xs = tr.map((q) => q[0]);
      const ys = tr.map((q) => q[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs) - m, Math.max(...xs) + m, Math.min(...ys) - m, Math.max(...ys) + m];
      vb = `${x0.toFixed(2)} ${y0.toFixed(2)} ${(x1 - x0).toFixed(2)} ${(y1 - y0).toFixed(2)}`;
    }
    const forme =
      f === "dessus" && k.socle ? `, incliné à ${k.socle.angle}° vers toi`
      : f === "dessus" && k.dome ? ", bombé (le plateau du milieu est plat)"
      : sil.socle && tourne ? " · posé sur la table, sur son socle incliné (vert)"
      : sil.socle ? " · sur le socle incliné (vert)"
      : sil.dessus ? " · sous le dessus bombé"
      : "";
    return `<figure class="face-boitier" data-face="${f}"><figcaption>${echapper(nom)} · ${n1(U)} × ${n1(V)} mm${forme}</figcaption>
      <svg viewBox="${vb}" data-face-svg="${f}" data-hauteur="${V}" data-largeur="${U}" role="img" aria-label="${echapper(nom)}"><g class="vue-face"${tourne ? ` transform="${tourne}"` : ""}>${el.join("")}</g></svg></figure>`;
  }

  private partieApercu(p: Projet, b: Boitier): string {
    const mesure = !!b.mesures?.confirme;
    const [pl, pw] = taillePlateau(p);
    const fils = vueComposants(p).fils;
    const bloque = mesure ? "" : "disabled";
    return `
      <div class="panneau" id="boitier-apercu">
        <h3>6. Fichier à imprimer</h3>
        ${mesure ? "" : `<p class="message avertissement">Mesure d'abord ta carte montée et coche la case « J'ai mesuré » (<a href="#boitier-mesures">partie 2</a>) : imprimé sur des cotes estimées, le boîtier risque de ne pas aller.</p>`}
        <div class="ligne"><button class="btn" type="button" data-r="telecharger" ${bloque}>Télécharger le fichier 3MF (fond et couvercle)</button><button class="btn discret" type="button" data-r="voir-plateau">Voir ce qui sera imprimé</button></div>
        <p class="note">Place sur le plateau : ${pl} × ${pw} mm si tout est imprimé en une fois (sinon, sépare le fond et le couvercle dans le logiciel de tranchage).</p>
        <div class="ligne"><button class="btn discret" type="button" data-r="modifiable" ${bloque}>Télécharger le boîtier modifiable (STEP pour Fusion 360, STL pour Tinkercad)</button></div>
        <p class="note">Une archive .zip : fond et couvercle en STEP (Fusion 360, FreeCAD, Onshape) et en STL (Tinkercad), avec un mode d'emploi.</p>
        <p class="note" data-r="etat-3mf" aria-live="polite">${dansArtefact() ? "Ici, le fichier arrive dans une archive .zip : ouvre-la, le fichier .3mf est dedans." : ""}</p>
        <h4>À prévoir</h4>
        <ul class="liste-simple">${materielBoitier(p).map((x) => `<li>${echapper(x)}</li>`).join("")}</ul>
        ${fils.length ? `<h4>Fils à préparer</h4><ul class="liste-simple">${fils.map((f) => `<li>${echapper(f.de)} → ${echapper(f.a)} : environ ${f.longueur_cm} cm (trajet et mou compris)</li>`).join("")}</ul>` : ""}
        <h4>Impression (à confirmer selon l'imprimante)</h4>
        <ul class="liste-simple">
          <li>${echapper(b.materiau ?? "PLA")}, couche de 0,2 mm, 3 périmètres, remplissage 20 %.</li>
          <li>Le fond s'imprime debout, le couvercle à l'envers (face extérieure sur le plateau) : sans support, sauf grandes ouvertures dans les parois.</li>
          ${
            cotes(p).fermeture === "clips"
              ? `<li>Clips : imprime d'abord un clip et sa fenêtre seuls pour vérifier le jeu ; les languettes plient vers l'intérieur, les crochets s'enclenchent dans les fenêtres des parois.</li>
          <li>Montage : patins sous le fond, ${cotes(p).trous.length ? "carte vissée sur ses 4 colonnes" : "carte posée sur ses 4 appuis"}, pièces de façade vissées au couvercle, couvercle clipsé. Pour démonter, pousse chaque crochet par sa fenêtre avec un petit tournevis : le couvercle se soulève et la carte sort.</li>`
              : `<li>Inserts laiton : pose-les au fer à souder, pointe dédiée, sans forcer ; laisse refroidir avant de visser.</li>
          <li>Montage : patins sous le fond, ${cotes(p).trous.length ? "carte vissée sur ses 4 colonnes" : "carte posée sur ses 4 appuis"}, pièces de façade vissées au couvercle, couvercle vissé. Pour démonter, on dévisse le couvercle et la carte sort.</li>`
          }
        </ul>
      </div>`;
  }

  private brancher(p: Projet): void {
    const q = <T extends Element>(s: string) => this.racine.querySelector<T>(s);
    const tous = <T extends Element>(s: string) => [...this.racine.querySelectorAll<T>(s)];
    tous<HTMLInputElement>("[data-coche]").forEach((i) =>
      i.addEventListener("change", () => {
        cocherBoitier(p, i.dataset.coche!, i.checked);
        this.modifie();
      }),
    );
    tous<HTMLInputElement>('input[name="boitier-choix"]').forEach((i) =>
      i.addEventListener("change", () => {
        p.boitier ??= {};
        p.boitier.choix = i.value as "imprime" | "commerce";
        this.modifie();
      }),
    );
    const mesures = () => {
      p.boitier ??= {};
      p.boitier.mesures ??= mesuresParDefaut(p);
      return p.boitier.mesures;
    };
    tous<HTMLInputElement>("[data-mesure]").forEach((i) =>
      i.addEventListener("change", () => {
        const v = Number(i.value.replace(",", "."));
        if (!Number.isFinite(v) || v < 0) return;
        (mesures() as Record<string, number | boolean>)[i.dataset.mesure!] = v;
        // tant que rien n'a été déplacé à la main, les ouvertures suivent la nouvelle taille
        if (p.boitier?.ouvertures && !this.placeesALaMain && !estCoche(p, ESQUISSE_OK, ETAPE)) reproposerOuvertures(p);
        this.modifie();
      }),
    );
    q<HTMLInputElement>('[data-r="mesures-ok"]')?.addEventListener("change", (e) => {
      const ok = (e.target as HTMLInputElement).checked;
      mesures().confirme = ok;
      cocherBoitier(p, MESURES_OK, ok);
      if (ok) initialiserBoitier(p);
      this.modifie();
    });
    tous<HTMLInputElement>("[data-commerce]").forEach((i) =>
      i.addEventListener("change", () => {
        const b = initialiserBoitier(p);
        const v = i.value.trim();
        b.commerce ??= {};
        const cle = i.dataset.commerce as "reference" | "lien";
        if (!v || (cle === "lien" && !/^https?:\/\//.test(v))) delete b.commerce[cle];
        else b.commerce[cle] = v;
        this.modifie();
      }),
    );
    tous<HTMLInputElement>('input[name="boitier-forme"]').forEach((i) =>
      i.addEventListener("change", () => {
        const b = initialiserBoitier(p);
        const f = i.value as FormeCarte;
        if (f === "simple") {
          b.forme = "simple";
          delete b.modele_forme;
        } else {
          b.forme = "particuliere";
          b.modele_forme = f;
        }
        if (f !== "libre") {
          // volumes, orientation et taille venaient d'une forme générée par Claude
          delete b.ajouts;
          delete b.orientation;
          delete b.interieur;
        }
        this.msgForme = "";
        this.placeesALaMain = false;
        reproposerOuvertures(p);
        this.modifie();
      }),
    );
    // description de la forme : appliquée en quittant le champ, ou par « Actualiser ma demande » (Florian, 13.12.2026)
    const zoneForme = q<HTMLTextAreaElement>('[data-r="forme-demandee"]');
    const boutonForme = q<HTMLButtonElement>('[data-r="actualiser-forme"]');
    const appliquerForme = (expres: boolean) => {
      const v = zoneForme!.value.trim();
      const b = initialiserBoitier(p);
      const avant = modeleForme(b);
      const texteAvant = b.forme_demandee ?? "";
      if (!expres && v === texteAvant) return;
      if (v) b.forme_demandee = v;
      else delete b.forme_demandee;
      delete b.modele_forme;
      const apres = modeleForme(b)!;
      if (apres !== avant) reproposerOuvertures(p);
      else appliquerConsignes(p);
      if (!expres) {
        this.msgForme = "";
        this.modifie();
        return;
      }
      // message honnête (Florian, 19.12.2026) : dire ce que la page a fait seule, et ce qu'elle laisse à Claude
      const n = consignesBoitier(p).length;
      const manque = consignesNonTenues(p);
      const direct = this.lien.etatIA().voie !== "copier-coller";
      const page =
        apres === "libre"
          ? "La page ne sait pas dessiner seule cette forme : pour l'instant c'est une boîte simple."
          : `La page dessine déjà une forme « ${MODELES_FORME.find((x) => x.id === apres)!.nom} ».`;
      const cons = n ? ` ${n - manque.length} consigne${n - manque.length > 1 ? "s" : ""} de placement sur ${n} appliquée${n - manque.length > 1 ? "s" : ""}${manque.length ? ` (pas tenue${manque.length > 1 ? "s" : ""} : ${manque.join(" ; ")})` : ""}.` : "";
      const suite = v ? (direct ? " Claude génère maintenant la forme d'après ta description (ci-dessous)." : " Pour générer la forme décrite, copie l'invite « Générer la forme avec Claude » ci-dessous vers claude.ai, puis colle sa réponse.") : "";
      this.typeMsgForme = apres === "libre" || manque.length ? "avertissement" : "succes";
      this.msgForme = `${page}${cons}${suite}`;
      this.modifie();
      this.rendre();
      if (v) this.dialogueForme?.lancer("Ta description est dans l'invite : copie-la vers claude.ai, puis colle la réponse ici.");
    };
    zoneForme?.addEventListener("focusout", (e) => {
      if ((e as FocusEvent).relatedTarget === boutonForme) return; // le bouton s'en charge (sinon le clic serait perdu)
      appliquerForme(false);
    });
    boutonForme?.addEventListener("click", () => appliquerForme(true));
    // où va chaque pièce
    const replacer = () => {
      this.placeesALaMain = false;
      reproposerOuvertures(p);
      this.modifie();
    };
    tous<HTMLSelectElement>("[data-lieu]").forEach((i) =>
      i.addEventListener("change", () => {
        const b = initialiserBoitier(p);
        const ref = i.dataset.lieu!;
        b.lieux ??= {};
        if (i.value === i.dataset.auto) delete b.lieux[ref];
        else b.lieux[ref] = i.value as "dedans" | "sous_couvercle" | "dehors";
        if (!Object.keys(b.lieux).length) delete b.lieux;
        replacer();
      }),
    );
    tous<HTMLInputElement>("[data-dim]").forEach((i) =>
      i.addEventListener("change", () => {
        const v = Number(i.value.replace(",", "."));
        if (!Number.isFinite(v) || v <= 0) return;
        const b = initialiserBoitier(p);
        b.a_loger ??= [];
        const cle = i.dataset.dim as "longueur_mm" | "largeur_mm" | "hauteur_mm";
        const ref = i.dataset.taille;
        let x = ref ? b.a_loger.find((q) => q.ref === ref) : b.a_loger[Number(i.dataset.loger)];
        if (!x && ref) {
          const t = piecesParFils(p).find((q) => q.c.ref === ref)?.taille;
          if (!t) return;
          x = { nom: ref, ref, longueur_mm: t.l, largeur_mm: t.p, hauteur_mm: t.h };
          b.a_loger.push(x);
        }
        if (!x) return;
        x[cle] = v;
        replacer();
      }),
    );
    tous<HTMLInputElement>("[data-loger-nom]").forEach((i) =>
      i.addEventListener("change", () => {
        const x = p.boitier?.a_loger?.[Number(i.dataset.logerNom)];
        if (!x || !i.value.trim()) return;
        x.nom = i.value.trim().slice(0, 120);
        this.modifie();
      }),
    );
    tous<HTMLButtonElement>("[data-loger-retirer]").forEach((x) =>
      x.addEventListener("click", () => {
        p.boitier?.a_loger?.splice(Number(x.dataset.logerRetirer), 1);
        if (p.boitier?.a_loger && !p.boitier.a_loger.length) delete p.boitier.a_loger;
        replacer();
      }),
    );
    q('[data-r="loger"]')?.addEventListener("click", () => {
      const b = initialiserBoitier(p);
      b.a_loger = [...(b.a_loger ?? []), { nom: "Module à loger", longueur_mm: 30, largeur_mm: 20, hauteur_mm: 10 }];
      replacer();
    });
    q<HTMLSelectElement>('[data-r="fermeture-choix"]')?.addEventListener("change", (e) => {
      const b = initialiserBoitier(p);
      const v = (e.target as HTMLSelectElement).value as "auto" | "vis" | "clips";
      if (v === "auto") delete b.fermeture;
      else b.fermeture = v;
      // la taille du boîtier change (colonnes des vis) : les ouvertures sont reproposées
      reproposerOuvertures(p);
      this.modifie();
    });
    q<HTMLSelectElement>('[data-r="pupitre-angle"]')?.addEventListener("change", (e) => {
      initialiserBoitier(p).pupitre_angle_deg = Number((e.target as HTMLSelectElement).value);
      this.modifie();
    });
    tous<HTMLInputElement>("[data-reglage]").forEach((i) =>
      i.addEventListener("change", () => {
        const b = initialiserBoitier(p) as Record<string, unknown>;
        const v = Number(i.value.replace(",", "."));
        if (i.value.trim() === "" || !Number.isFinite(v) || v <= 0) delete b[i.dataset.reglage!];
        else b[i.dataset.reglage!] = v;
        this.modifie();
      }),
    );
    q<HTMLSelectElement>('[data-r="vis"]')?.addEventListener("change", (e) => {
      const b = initialiserBoitier(p);
      b.insert = { vis: (e.target as HTMLSelectElement).value as "M2" | "M2.5" | "M3" };
      this.modifie();
    });
    q<HTMLInputElement>('[data-insert="trou_mm"]')?.addEventListener("change", (e) => {
      const b = initialiserBoitier(p);
      const v = Number((e.target as HTMLInputElement).value.replace(",", "."));
      b.insert = { vis: b.insert?.vis ?? "M3", ...(b.insert ?? {}), ...(Number.isFinite(v) && v > 0 ? { trou_mm: v } : {}) };
      this.modifie();
    });
    q<HTMLSelectElement>('[data-r="materiau"]')?.addEventListener("change", (e) => {
      initialiserBoitier(p).materiau = (e.target as HTMLSelectElement).value;
      this.modifie();
    });
    q<HTMLSelectElement>('[data-r="pieds"]')?.addEventListener("change", (e) => {
      initialiserBoitier(p).pieds = (e.target as HTMLSelectElement).value as "patins" | "aucun";
      this.modifie();
    });
    // tableau des ouvertures
    tous<HTMLInputElement | HTMLSelectElement>("[data-ouv]").forEach((i) =>
      i.addEventListener("change", () => {
        const o = p.boitier?.ouvertures?.[Number(i.dataset.ouv)];
        if (!o) return;
        this.placeesALaMain = true;
        const cle = i.dataset.cle!;
        if (cle === "nom") o.nom = i.value.trim().slice(0, 120) || o.nom;
        else if (cle === "face") o.face = i.value as FaceBoitier;
        else if (cle === "forme") {
          o.forme = i.value as Ouverture["forme"];
          delete o.sortie;
        } else if (cle === "sortie") {
          if (i.value) {
            o.sortie = i.value as Sortie;
            o.cable_mm ??= CABLE_DEFAUT;
          } else {
            delete o.sortie;
            delete o.cable_mm;
          }
        } else {
          const v = Number(i.value.replace(",", "."));
          if (!Number.isFinite(v)) return;
          if ((cle === "largeur_mm" || cle === "hauteur_mm") && v <= 0) return;
          (o as unknown as Record<string, number>)[cle] = Math.round(v * 10) / 10;
          if (o.forme === "rond" && cle === "largeur_mm") o.hauteur_mm = o.largeur_mm;
          if ((cle === "largeur_mm" || cle === "hauteur_mm") && o.sortie) delete o.sortie;
        }
        if (o.sortie === "encoche" && cle === "face" && o.face === "dessus") o.sortie = "presse_etoupe";
        appliquerSortie(o, cotes(p));
        this.choisie = Number(i.dataset.ouv);
        this.modifie();
      }),
    );
    tous<HTMLButtonElement>("[data-retirer-ajout]").forEach((x) =>
      x.addEventListener("click", () => {
        p.boitier?.ajouts?.splice(Number(x.dataset.retirerAjout), 1);
        if (p.boitier?.ajouts && !p.boitier.ajouts.length) delete p.boitier.ajouts;
        this.modifie();
      }),
    );
    tous<HTMLButtonElement>("[data-supprimer]").forEach((x) =>
      x.addEventListener("click", () => {
        p.boitier?.ouvertures?.splice(Number(x.dataset.supprimer), 1);
        this.choisie = null;
        this.modifie();
      }),
    );
    this.brancherOutils(p);
    tous<HTMLElement>("tr[data-ligne]").forEach((tr) =>
      tr.addEventListener("focusin", () => {
        const i = Number(tr.dataset.ligne);
        if (this.selection[0] === i) return;
        this.selection = [i];
        this.racine.querySelectorAll("tr[data-ligne].choisie, .ouverture-boitier.choisie").forEach((x) => x.classList.remove("choisie"));
        tr.classList.add("choisie");
        const face = p.boitier?.ouvertures?.[i]?.face;
        if (face && face !== this.face) this.montrerFace(p, face);
        this.racine.querySelector(`[data-glisser="${i}"]`)?.classList.add("choisie");
        const outils = this.racine.querySelector(".outils-esquisse");
        if (outils) outils.outerHTML = this.outilsEsquisse(p.boitier?.ouvertures ?? []);
        this.brancherOutils(p);
      }),
    );
    q('[data-r="ajouter-ouverture"]')?.addEventListener("click", () => {
      const b = initialiserBoitier(p);
      const k = cotes(p);
      const o: Ouverture = { nom: "Sortie de câble", face: "arriere", forme: "rond", largeur_mm: 12.5, hauteur_mm: 12.5, x_mm: Math.round(k.Lo / 4), y_mm: Math.round(k.Hfond / 2), sortie: "presse_etoupe", cable_mm: CABLE_DEFAUT };
      if (k.Hfond - k.tf - 6 < 12.5) o.sortie = "encoche";
      appliquerSortie(o, k);
      b.ouvertures!.push(o);
      this.choisie = b.ouvertures!.length - 1;
      this.face = o.face;
      this.placeesALaMain = true;
      this.modifie();
    });
    q('[data-r="reproposer"]')?.addEventListener("click", () => {
      reproposerOuvertures(p);
      this.placeesALaMain = false;
      this.choisie = null;
      this.modifie();
    });
    this.brancherGlisser(p);
    // aperçu
    tous<HTMLButtonElement>("button[data-face]").forEach((x) => x.addEventListener("click", () => this.montrerFace(p, x.dataset.face as FaceBoitier)));
    const changerVue = (v: VueBoitier) => {
      this.vue = v;
      this.scene = null;
      this.majVue(p);
    };
    tous<HTMLButtonElement>("[data-vue]").forEach((x) => x.addEventListener("click", () => changerVue(x.dataset.vue as VueBoitier)));
    q('[data-r="voir-plateau"]')?.addEventListener("click", () => {
      changerVue("plateau");
      q("#boitier-vue")?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
    tous<HTMLButtonElement>("[data-tourner]").forEach((x) =>
      x.addEventListener("click", () => {
        const [az, el] = x.dataset.tourner!.split(",").map(Number) as [number, number];
        this.azimut += az;
        // 28 → 58 → 88 puis 90 (dessus) ; vers le bas jusqu'à −90 (dessous)
        this.elevation = Math.max(-90, Math.min(90, this.elevation + el));
        this.majVue(p);
      }),
    );
    q<HTMLInputElement>('[data-r="avec-pieces"]')?.addEventListener("change", (e) => {
      this.avecPieces = (e.target as HTMLInputElement).checked;
      this.scene = null;
      this.majVue(p);
      if (p.boitier) this.montrerFace(p, this.face, false);
    });
    q<HTMLInputElement>('[data-r="avec-reperes"]')?.addEventListener("change", (e) => {
      this.avecReperes = (e.target as HTMLInputElement).checked;
      this.scene = null;
      this.majVue(p);
    });
    this.brancherRotation(p);
    if (q("[data-vignette]")) this.dessinerVignettes(p);
    q('[data-r="reagencer"]')?.addEventListener("click", () => {
      this.confirmerReagencer = true;
      this.bilanReagencement = "";
      this.rendre();
    });
    q('[data-r="reagencer-non"]')?.addEventListener("click", () => {
      this.confirmerReagencer = false;
      this.rendre();
    });
    q<HTMLButtonElement>('[data-r="reagencer-ok"]')?.addEventListener("click", (e) => {
      const bouton = e.currentTarget as HTMLButtonElement;
      bouton.disabled = true;
      bouton.textContent = "Placement et routage en cours…";
      void calculerCarte(p, { action: "reagencer" }, null).then((r) => {
        if (this.lien.projet() !== p) return;
        const deplaces = r.deplaces ?? [];
        const horsCarte = r.horsCarte ?? [];
        this.confirmerReagencer = false;
        this.bilanReagencement =
          `Carte réagencée : ${deplaces.length} pièce${deplaces.length > 1 ? "s" : ""} déplacée${deplaces.length > 1 ? "s" : ""}, ${r.pistes} pistes, ${r.ponts} pont${r.ponts > 1 ? "s" : ""}.` +
          (r.tailleChangee ? ` La carte a changé de taille (${n1(p.carte.largeur_mm ?? 0)} × ${n1(p.carte.hauteur_mm ?? 0)} mm) : mesure-la de nouveau une fois montée.` : "") +
          (horsCarte.length ? ` Sans place : ${horsCarte.join(", ")}.` : "") +
          " Vérifie l'orientation des prises sur le dessin de la carte (étape 4), puis refais la gravure (étape 5) et le montage (étape 6).";
        this.modifie();
      }).catch((x) => {
        bouton.disabled = false;
        bouton.textContent = `${x instanceof Error ? x.message : String(x)} Réessayer`;
      });
    });
    q('[data-r="modifiable"]')?.addEventListener("click", async () => {
      const etat = q<HTMLElement>('[data-r="etat-3mf"]');
      const err = await enregistrerFichier(`${nomFichierBoitier(p)}-modifiable.zip`, fichiersModifiables(p), "application/zip");
      if (etat && err) etat.textContent = err;
    });
    q('[data-r="telecharger"]')?.addEventListener("click", async () => {
      const etat = q<HTMLElement>('[data-r="etat-3mf"]');
      const f = fichierBoitier(p);
      const nom = nomFichierBoitier(p);
      let err: string | null;
      if (dansArtefact()) {
        const lisez = new TextEncoder().encode(
          `${nom}.3mf : fond et couvercle du boîtier, à ouvrir dans le logiciel de tranchage (PrusaSlicer, Bambu Studio, Cura...).\r\nLe couvercle est déjà retourné pour l'impression.\r\nFablab-Riviera EAO, licence CC BY-SA 4.0.\r\n`,
        );
        err = await enregistrerFichier(`${nom}.zip`, zip([{ nom: `${nom}.3mf`, donnees: f }, { nom: "LISEZMOI.txt", donnees: lisez }]), "application/zip");
      } else err = await enregistrerFichier(`${nom}.3mf`, f, "model/3mf");
      if (etat && err) etat.textContent = err;
    });
  }

  /** Tourner la vue 3D en glissant l'image : image légère pendant le geste, nette à la fin. */
  private brancherRotation(p: Projet): void {
    const zone = this.racine.querySelector<HTMLElement>("#boitier-vue .apercu-3d");
    if (!zone) return;
    let depart: { x: number; y: number; az: number; el: number } | null = null;
    let prevu = 0;
    zone.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      zone.setPointerCapture(e.pointerId);
      depart = { x: e.clientX, y: e.clientY, az: this.azimut, el: this.elevation };
    });
    zone.addEventListener("pointermove", (e) => {
      if (!depart) return;
      this.azimut = depart.az + (e.clientX - depart.x) * 0.5;
      this.elevation = Math.max(-90, Math.min(90, depart.el + (e.clientY - depart.y) * 0.4));
      if (!prevu)
        prevu = requestAnimationFrame(() => {
          prevu = 0;
          if (depart) this.majVue(p, 0.75);
        });
    });
    const fin = () => {
      if (!depart) return;
      depart = null;
      this.majVue(p);
    };
    zone.addEventListener("pointerup", fin);
    zone.addEventListener("pointercancel", fin);
  }

  /** Glisser une ouverture sur sa face (souris, doigt, ou flèches du clavier). */
  private brancherGlisser(p: Projet): void {
    for (const g of this.racine.querySelectorAll<SVGGElement>("[data-glisser]")) {
      const i = Number(g.dataset.glisser);
      const svg = g.closest("svg")!;
      // repère de la face (le côté d'un pupitre est dessiné posé sur la table, donc tourné)
      const cadre = g.closest<SVGGElement>("g.vue-face") ?? svg;
      const o = p.boitier?.ouvertures?.[i];
      if (!o) continue;
      const k = cotes(p);
      const V = Number(svg.dataset.hauteur);
      const U = Number(svg.dataset.largeur);
      let depart: { x: number; y: number; u: number; v: number; bouge: boolean } | null = null;
      const enMm = (e: PointerEvent) => {
        const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(cadre.getScreenCTM()!.inverse());
        return { x: pt.x, y: pt.y };
      };
      const montrerGuides = (guides: Guide[]) => {
        svg.querySelectorAll(".guide").forEach((x) => x.remove());
        for (const gd of guides) {
          const l = document.createElementNS("http://www.w3.org/2000/svg", "line");
          l.setAttribute("class", "guide");
          if (gd.u !== undefined) [l.x1.baseVal.value, l.x2.baseVal.value, l.y1.baseVal.value, l.y2.baseVal.value] = [gd.u, gd.u, 0, V];
          else [l.x1.baseVal.value, l.x2.baseVal.value, l.y1.baseVal.value, l.y2.baseVal.value] = [0, U, V - gd.v!, V - gd.v!];
          cadre.appendChild(l);
        }
      };
      g.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        g.setPointerCapture(e.pointerId);
        const m = enMm(e);
        depart = { x: m.x, y: m.y, u: o.x_mm, v: o.y_mm, bouge: false };
        if (e.shiftKey || e.ctrlKey || e.metaKey) this.basculerSelection(i);
        else if (!this.selection.includes(i)) this.selection = [i];
      });
      g.addEventListener("pointermove", (e) => {
        if (!depart) return;
        const m = enMm(e);
        if (!depart.bouge && Math.hypot(m.x - depart.x, m.y - depart.y) < 0.6) return;
        depart.bouge = true;
        const r = magnetiser(p, k, i, depart.u + (m.x - depart.x), depart.v - (m.y - depart.y), this.pas, this.aimant);
        g.setAttribute("transform", `translate(${r.u - depart.u} ${-(r.v - depart.v)})`);
        g.dataset.u = String(r.u);
        g.dataset.v = String(r.v);
        montrerGuides(r.guides);
      });
      const fin = () => {
        if (!depart) return;
        const bouge = depart.bouge;
        depart = null;
        if (bouge && g.dataset.u) {
          o.x_mm = Number(g.dataset.u);
          o.y_mm = Number(g.dataset.v);
          this.placeesALaMain = true;
        }
        this.modifie();
      };
      g.addEventListener("pointerup", fin);
      g.addEventListener("pointercancel", fin);
      g.addEventListener("keydown", (e) => {
        const d = e.shiftKey ? 5 * this.pas : this.pas;
        const pas: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] };
        const s = pas[e.key];
        if (!s) return;
        e.preventDefault();
        const r = magnetiser(p, k, i, o.x_mm + s[0], o.y_mm + s[1], this.pas, false);
        [o.x_mm, o.y_mm] = [r.u, r.v];
        this.selection = [i];
        this.modifie();
        this.racine.querySelector<SVGGElement>(`[data-glisser="${i}"]`)?.focus();
      });
    }
  }

  /** Grille, magnétisme et boutons d'alignement de l'esquisse. */
  private brancherOutils(p: Projet): void {
    const outils = this.racine.querySelector(".outils-esquisse");
    if (!outils) return;
    outils.querySelector<HTMLSelectElement>('[data-r="pas"]')?.addEventListener("change", (e) => {
      this.pas = Number((e.target as HTMLSelectElement).value) || 1;
      this.rendre();
    });
    outils.querySelector<HTMLInputElement>('[data-r="aimant"]')?.addEventListener("change", (e) => {
      this.aimant = (e.target as HTMLInputElement).checked;
    });
    outils.querySelectorAll<HTMLButtonElement>("[data-aligner]").forEach((x) =>
      x.addEventListener("click", () => {
        aligner(p, this.selection, x.dataset.aligner as Alignement);
        this.modifie();
      }),
    );
  }

  private basculerSelection(i: number): void {
    this.selection = this.selection.includes(i) ? this.selection.filter((x) => x !== i) : [...this.selection, i];
  }
}
