// Interface de l'étape 4 : placement, routage simple ou double face, contrôle DRC, aperçu et fichiers Gerber.
import { ouvertEnConfirme } from "./mode-ui.ts";
import { blocPlan230 } from "./lib/secteur.ts";
import { listeAVerifier } from "./a-verifier-ui.ts";
import { empreintesAVerifier } from "./lib/a-verifier.ts";
import { nomFichier, type Projet } from "./lib/projet.ts";
import type { EtatIA } from "./lib/ia.ts";
import { concerneSecteur } from "./lib/pre-etude.ts";
import { changerPose, composantsCarte, estDeporte, formatCarte, piecesAPoser, raccordsFils, regles, trousFixation, TROU_FIXATION, type Regles } from "./lib/carte.ts";
import { controlerDRC } from "./lib/drc.ts";
import { dessinerCarte, dessinerCarteEchelle1 } from "./lib/dessin-carte.ts";
import { fichiersFabrication } from "./lib/gerber.ts";
import { fabricationRobuste, geometrieCarte, type ReponseFabrication, moteurLocalDisponible } from "./lib/moteur.ts";
import { ecrireCodeMembre, lireCodeMembre } from "./lib/preferences.ts";
import { adresseRelais } from "./lib/relais.ts";
import { choisirFormat, controlerCarte, doubleFaceConseillee, SEUIL_PONTS_DOUBLE_FACE, type FormatDemande } from "./lib/etape-carte.ts";
import { construireInviteCarte, lireReponseCarte } from "./lib/conseil-carte.ts";
import { cocher } from "./lib/schema.ts";
import { enregistrerFichier } from "./lib/telechargement.ts";
import { panneauInstructions, brancherInstructions } from "./instructions-ui.ts";
import { avecInstructions } from "./lib/instructions.ts";
import { CalculArrete, calculerCarte } from "./calcul-ui.ts";
import type { DemandeCarte } from "./lib/calcul-carte.ts";
import { DialogueIA, echapper } from "./dialogue-ia.ts";

export interface LienCarte {
  projet(): Projet | null;
  etatIA(): EtatIA;
  modifie(): void;
}

const CHAMPS: { cle: keyof Regles; libelle: string }[] = [
  { cle: "piste_mm", libelle: "Piste signal (mm)" },
  { cle: "piste_alim_mm", libelle: "Piste alimentation (mm)" },
  { cle: "ecart_mm", libelle: "Écart entre cuivres (mm)" },
  { cle: "marge_bord_mm", libelle: "Marge au bord (mm)" },
];

/** Profils de gravure (mode confirmé) : valeurs de départ, à confirmer par un essai sur la CNC. */
const PROFILS: { id: string; libelle: string; r: Partial<Regles> }[] = [
  { id: "fin", libelle: "Fin (0,6 / 1,0 / 0,3)", r: { piste_mm: 0.6, piste_alim_mm: 1, ecart_mm: 0.3 } },
  { id: "standard", libelle: "Standard (0,8 / 1,2 / 0,4)", r: { piste_mm: 0.8, piste_alim_mm: 1.2, ecart_mm: 0.4 } },
  { id: "robuste", libelle: "Robuste (1,0 / 1,5 / 0,5)", r: { piste_mm: 1, piste_alim_mm: 1.5, ecart_mm: 0.5 } },
];
const profilDe = (r: Regles): string => PROFILS.find((x) => Object.entries(x.r).every(([k, v]) => r[k as keyof Regles] === v))?.id ?? "perso";

const f1 = (v: number) => v.toLocaleString("fr-CH", { maximumFractionDigits: 2 });

export class Carte {
  private dialogue: DialogueIA | null = null;
  private vue: "dessus" | "dessous" = "dessus";
  private cle = "";
  private lancerFaces: ((faces: 1 | 2) => void) | null = null;
  /** Dernier résultat du PC de l'atelier, pour ne pas recalculer la même carte à chaque affichage. */
  private robuste: { cle: string; r: ReponseFabrication } | null = null;

  constructor(
    private readonly racine: HTMLElement,
    private readonly lien: LienCarte,
  ) {}

  /** Étape 4 : chaque pièce sur la carte ou reliée par des fils (bornier ajouté par la page). */
  private panneauPose(p: Projet): string {
    const pieces = piecesAPoser(p);
    if (!pieces.length) return "";
    const r = raccordsFils(p);
    const groupes = r.groupes.map((g) => {
      const vers = [g.bornier ? `${g.bornier} (${echapper(r.borniers.find((b) => b.ref === g.bornier)!.designation.replace(/ \(fils vers.*$/, ""))}, ajouté par la page)` : "", ...g.connecteurs.map((k) => `${k} (déjà au schéma)`)].filter(Boolean);
      return `<li>${g.refs.join(", ")} : ${vers.length ? `fils jusqu'à ${vers.join(" et ")}` : "pas de liaison vers la carte"}.</li>`;
    });
    return `<div class="panneau" id="pose">
        <h3>Sur la carte ou reliée par des fils ?</h3>
        <p class="astuce"><b>Astuce :</b> coche « par fils » pour une pièce qui reste hors de la carte : piles, LED ou ruban déporté, bouton ou potentiomètre en façade du boîtier, moteur… La page met à sa place un bornier au bord de la carte, où arrivent ses fils. La carte devient plus petite. Les résistances de moins de 1 W, les diodes et les circuits à plus de 4 pattes restent toujours sur la carte.</p>
        <p class="debutant-seul">La page a déjà choisi pour toi : ${(() => {
          const d = pieces.filter((c) => estDeporte(c, p.composants)).map((c) => `<b>${echapper(c.ref)}</b>`);
          return d.length ? `${d.join(", ")} ${d.length > 1 ? "sont reliées" : "est reliée"} par fils, le reste est soudé sur la carte` : "toutes les pièces sont soudées sur la carte";
        })()}. Tu peux garder ce choix.</p>
        <details class="personnaliser"${ouvertEnConfirme()}>
          <summary>${pieces.length} pièce${pieces.length > 1 ? "s" : ""} : changer le choix</summary>
        <ul class="liste-pose">${pieces
          .map((c) => `<li><label><input type="checkbox" data-pose="${echapper(c.ref)}" ${estDeporte(c, p.composants) ? "checked" : ""}> par fils</label> <b>${echapper(c.ref)}</b> ${echapper(c.designation)}</li>`)
          .join("")}</ul>
        </details>
        ${groupes.length ? `<p class="note">Raccords :</p><ul class="liste">${groupes.join("")}</ul>` : ""}
        <div class="messages" data-r="msg-pose" aria-live="polite"></div>
      </div>`;
  }

  /** Format de la carte (auto ou taille fixe) et trous de fixation (Florian, 22.12.2026). */
  private choixFormat(p: Projet): string {
    const f = formatCarte(p);
    const c = p.besoins.contraintes;
    const mm = (cle: string, libelle: string, v: number | undefined, min: number, max: number, pas: number) =>
      `<label class="champ court"><span>${libelle}</span><input type="number" inputmode="decimal" step="${pas}" min="${min}" max="${max}" data-format="${cle}" value="${v ?? ""}" /></label>`;
    return `<fieldset class="format-carte">
        <legend>Format de la carte</legend>
        <label class="case"><input type="checkbox" data-format="auto" ${f.auto ? "checked" : ""} /> Format de carte auto : la plus petite carte possible autour des composants</label>
        <div class="ligne regles" data-r="format-auto" ${f.auto ? "" : "hidden"}>${mm("marge", "Distance entre le bord et les composants (mm)", f.marge, regles(p).marge_bord_mm, 50, 0.5)}</div>
        <div class="ligne regles" data-r="format-fixe" ${f.auto ? "hidden" : ""}>${mm("largeur", "Largeur (mm)", p.carte.largeur_mm ?? c.largeur_max_mm, 10, 300, 1)}${mm("hauteur", "Hauteur (mm)", p.carte.hauteur_mm ?? c.hauteur_max_mm, 10, 300, 1)}</div>
        <label class="case"><input type="checkbox" data-format="trous" ${p.carte.trous_fixation ? "checked" : ""} /> Trous de fixation : ${f1(TROU_FIXATION.diametre)} mm aux 4 coins, pour des vis M3 (en format auto, la carte s'agrandit si besoin)</label>
        <p class="note" data-r="format-note" hidden></p>
      </fieldset>`;
  }

  rendre(): void {
    const p = this.lien.projet();
    if (!p) {
      this.racine.innerHTML = `<p class="vide">Crée ou ouvre un projet pour dessiner sa carte.</p>`;
      return;
    }
    const r = regles(p);
    const secteur = concerneSecteur(p);
    this.racine.innerHTML = `
      ${secteur ? `<div class="danger" role="alert"><b>Secteur 230 V.</b> Les pistes du secteur font au moins 1,5 mm et restent à ${f1(r.ecart_secteur_mm)} mm des autres cuivres (valeur à confirmer avec un·e animateur·ice). Un·e membre expérimenté·e vérifie l'isolement de la carte. À l'étape 5, un fraisage d'isolement enlève le cuivre autour des pistes du secteur.</div>${blocPlan230(p) ? `<div class="panneau">${blocPlan230(p)}</div>` : ""}` : ""}
      ${this.panneauPose(p)}
      <div class="panneau" id="routage">
        <h3>Placer et router</h3>
        <p class="astuce"><b>Astuce :</b> la page place les composants, puis trace les pistes côté cuivre. Une liaison qui ne passe pas devient un pont : un petit fil à souder côté composants. S'il y a trop de ponts, la page te propose la double face. Les valeurs de gravure sont un point de départ, à confirmer par un essai sur la CNC.</p>
        <details class="avance personnaliser" data-r="perso-gravure"${ouvertEnConfirme(profilDe(r) !== "standard")}>
          <summary>Personnaliser la gravure</summary>
          <div class="choix-perso">
            <label>Profil <select data-r="profil">${PROFILS.map((x) => `<option value="${x.id}"${profilDe(r) === x.id ? " selected" : ""}>${x.libelle}</option>`).join("")}<option value="perso"${profilDe(r) === "perso" ? " selected" : ""} disabled>Personnalisé</option></select></label>
          </div>
          <div class="ligne regles">
            ${CHAMPS.map((c) => `<label class="champ court"><span>${c.libelle}</span><input type="number" inputmode="decimal" step="0.05" min="0.1" max="5" data-regle="${c.cle}" value="${r[c.cle]}" /></label>`).join("")}
          </div>
          <p class="note">Piste / alimentation / écart en mm. Appliqué au prochain « Placer et router » ou « Router à nouveau ».</p>
        </details>
        ${this.choixFormat(p)}
        <div class="ligne">
          <button class="btn" type="button" data-r="placer">Placer et router</button>
          <button class="btn discret" type="button" data-r="ajuster" ${p.carte.placements.length ? "" : "disabled"}>Ajuster la carte sans déplacer les pièces</button>
          <button class="btn discret avance" type="button" data-r="router" ${p.carte.placements.length ? "" : "disabled"}>Router à nouveau</button>
        </div>
        <div class="messages" data-r="msg-routage" aria-live="polite"></div>
        <div data-r="faces"></div>
      </div>
      <div class="panneau" id="apercu-carte"></div>
      <div class="panneau" id="drc"></div>
      <div class="panneau" id="dialogue-carte"></div>
      <div class="panneau" id="controles-carte"></div>
      ${panneauInstructions(p, "carte")}`;

    this.racine.querySelectorAll<HTMLInputElement>("[data-pose]").forEach((i) =>
      i.addEventListener("change", () => {
        const avait = changerPose(p, i.dataset.pose!, i.checked);
        this.lien.modifie();
        this.rendre();
        const z = this.racine.querySelector('[data-r="msg-pose"]');
        if (z) z.innerHTML = `<div class="message">${avait ? "Choix changé : le placement est effacé, relance « Placer et router »." : "Choix enregistré."}</div>`;
      }),
    );
    const profil = this.racine.querySelector<HTMLSelectElement>('[data-r="profil"]');
    profil?.addEventListener("change", () => {
      const x = PROFILS.find((y) => y.id === profil.value);
      if (!x) return;
      for (const [k, v] of Object.entries(x.r)) {
        const i = this.racine.querySelector<HTMLInputElement>(`[data-regle="${k}"]`);
        if (i) i.value = String(v);
      }
    });
    this.racine.querySelectorAll<HTMLInputElement>("[data-regle]").forEach((i) =>
      i.addEventListener("input", () => {
        if (profil) profil.value = "perso";
      }),
    );
    const lireRegles = (): Partial<Regles> => {
      const res: Partial<Regles> = {};
      this.racine.querySelectorAll<HTMLInputElement>("[data-regle]").forEach((i) => {
        const v = Number(i.value.replace(",", "."));
        if (Number.isFinite(v) && v >= 0.1 && v <= 5) res[i.dataset.regle as keyof Regles] = v;
      });
      return res;
    };
    const lireFormat = (): FormatDemande => {
      const champ = (cle: string) => this.racine.querySelector<HTMLInputElement>(`[data-format="${cle}"]`)!;
      const nombre = (cle: string, min: number, max: number) => {
        const v = Number(champ(cle).value.replace(",", "."));
        return champ(cle).value.trim() && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : undefined;
      };
      const auto = champ("auto").checked;
      const marge_mm = nombre("marge", 0, 50);
      const largeur_mm = nombre("largeur", 10, 300);
      const hauteur_mm = nombre("hauteur", 10, 300);
      return { auto, trous_fixation: champ("trous").checked, ...(marge_mm !== undefined ? { marge_mm } : {}), ...(!auto && largeur_mm && hauteur_mm ? { largeur_mm, hauteur_mm } : {}) };
    };
    const tailleManque = (f: FormatDemande) => (!f.auto && !(f.largeur_mm && f.hauteur_mm) ? "Taille fixe : indique la largeur et la hauteur de la carte en mm." : null);
    this.racine.querySelectorAll<HTMLInputElement>("[data-format]").forEach((i) =>
      i.addEventListener("change", () => {
        const f = lireFormat();
        this.racine.querySelector<HTMLElement>('[data-r="format-auto"]')!.hidden = !f.auto;
        this.racine.querySelector<HTMLElement>('[data-r="format-fixe"]')!.hidden = f.auto;
        const note = this.racine.querySelector<HTMLElement>('[data-r="format-note"]')!;
        note.hidden = false;
        if (p.carte.placements.length) {
          // une carte déjà faite (peut-être gravée) ne change que sur demande
          note.innerHTML = `Pour appliquer ce choix : « Ajuster la carte » garde la place des pièces, « Placer et router » cherche une carte encore plus petite.`;
        } else {
          choisirFormat(p, f);
          this.lien.modifie();
          note.textContent = "Choix enregistré : il s'applique à « Placer et router ».";
        }
      }),
    );
    const lancer = async (demande: DemandeCarte) => {
      const msg = this.racine.querySelector('[data-r="msg-routage"]')!;
      const boutons = [...this.racine.querySelectorAll<HTMLButtonElement>("#routage button:not([disabled])")];
      for (const b of boutons) b.disabled = true;
      try {
        const b = await calculerCarte(p, demande, msg);
        if (this.lien.projet() !== p) return; // un autre projet a été ouvert entre-temps
        this.lien.modifie();
        this.rendre();
        const hors = b.horsCarte?.length ? ` ${b.horsCarte.join(", ")} ne tient pas dans la carte : passe en format auto, agrandis la taille fixe, ou coche « par fils » pour les pièces qui restent hors de la carte.` : "";
        const large = b.ecartLarge === undefined ? "" : b.ecartLarge ? ` Toutes les pistes sont à ${f1(regles(p).ecart_secteur_mm)} mm ou plus les unes des autres.` : ` Les pistes du secteur sont à ${f1(regles(p).ecart_secteur_mm)} mm ou plus ; la basse tension garde l'écart normal, sinon il faudrait plus de ponts.`;
        const dessus = p.carte.faces === 2 ? ` dont ${b.dessus} côté composants (double face)` : "";
        this.racine.querySelector('[data-r="msg-routage"]')!.innerHTML = `<div class="message ${b.ponts || hors ? "avertissement" : "succes"}">Carte ${f1(p.carte.largeur_mm!)} × ${f1(p.carte.hauteur_mm!)} mm : ${b.pistes} pistes${dessus}, ${b.ponts} pont${b.ponts > 1 ? "s" : ""}, calculée en ${f1(b.ms / 1000)} s.${b.actuelleGardee ? " Aucun autre placement n'est meilleur : la place des pièces est gardée." : ""}${large}${echapper(hors)}</div>`;
      } catch (e) {
        for (const b of boutons) b.disabled = false;
        // arrêté parce qu'un autre calcul a pris sa place : son message ne doit pas couvrir le nouveau
        const zone = e instanceof CalculArrete ? msg : (this.racine.querySelector('[data-r="msg-routage"]') ?? msg);
        zone.innerHTML = `<div class="message ${e instanceof CalculArrete ? "" : "erreur"}">${echapper(e instanceof Error ? e.message : String(e))}</div>`;
      }
    };
    const avant = () => {
      if (!composantsCarte(p).length) return "Il faut d'abord un schéma avec les broches des composants (étape 3).";
      return null;
    };
    this.racine.querySelector('[data-r="placer"]')!.addEventListener("click", () => {
      const e = avant();
      if (e) {
        this.racine.querySelector('[data-r="msg-routage"]')!.innerHTML = `<div class="message avertissement">${echapper(e)}</div>`;
        return;
      }
      const f = lireFormat();
      const manque = tailleManque(f);
      if (manque) {
        this.racine.querySelector('[data-r="msg-routage"]')!.innerHTML = `<div class="message avertissement">${echapper(manque)}</div>`;
        return;
      }
      void lancer({ action: "placer", format: f, regles: lireRegles() });
    });
    this.racine.querySelector('[data-r="ajuster"]')!.addEventListener("click", () => {
      const f = lireFormat();
      const manque = tailleManque(f);
      if (manque) this.racine.querySelector('[data-r="msg-routage"]')!.innerHTML = `<div class="message avertissement">${echapper(manque)}</div>`;
      else void lancer({ action: "ajuster", format: f });
    });
    this.racine.querySelector('[data-r="router"]')!.addEventListener("click", () => void lancer({ action: "router", regles: lireRegles() }));
    this.lancerFaces = (faces) => void lancer({ action: "faces", faces });

    this.dialogue = new DialogueIA(this.racine.querySelector("#dialogue-carte")!, this.lien.etatIA, {
      tache: "carte",
      titre: "Demander à Claude un meilleur placement",
      intro: "Claude voit les composants, les liaisons et les problèmes de la carte, et propose un placement. La page re-route et recontrôle : Claude ne trace jamais les pistes lui-même.",
      invite: () => avecInstructions(construireInviteCarte(this.lien.projet()!), this.lien.projet()!, "carte"),
      avant: () => (this.lien.projet()?.carte.placements.length ? null : "Lance d'abord « Placer et router »."),
      traiter: async (texte) => {
        const projet = this.lien.projet()!;
        const r = lireReponseCarte(texte, projet);
        if (!r.ok || !r.proposition) throw new Error(r.erreurs.join(" "));
        const b = await calculerCarte(projet, { action: "proposition", proposition: r.proposition }, this.racine.querySelector('[data-r="msg-routage"]'));
        this.racine.querySelector('[data-r="msg-routage"]')!.innerHTML = "";
        this.lien.modifie();
        this.rendreResultat();
        const erreurs = controlerDRC(projet).filter((d) => d.niveau === "erreur").length;
        return {
          explication: r.explication,
          message: `Placement de Claude appliqué : ${b.pistes} pistes, ${b.ponts} pont${b.ponts > 1 ? "s" : ""}, ${erreurs} erreur${erreurs > 1 ? "s" : ""} DRC. Compare avec le placement automatique et garde le meilleur.`,
        };
      },
    });
    this.dialogue.rendre();
    brancherInstructions(this.racine, p, "carte", { modifie: () => { this.lien.modifie(); this.dialogue?.majInvite(); }, lancer: () => this.dialogue?.lancer(), avant: () => (p.carte.placements.length ? null : "Lance d'abord « Placer et router ».") });
    this.rendreResultat();
  }

  rafraichir(): void {
    const p = this.lien.projet();
    // le calcul (DRC, aperçu, Gerber) ne se refait que si la carte ou le schéma ont changé
    const cle = p ? JSON.stringify([p.carte, p.netlist, p.composants, p.verifications, p.besoins.contraintes, this.vue]) : "";
    if (cle === this.cle) return;
    this.cle = cle;
    this.dialogue?.majInvite();
    this.rendreResultat();
  }

  /** Choix simple / double face, proposé quand le routage simple face laisse trop de ponts. */
  private rendreFaces(p: Projet, routee: boolean): void {
    const z = this.racine.querySelector<HTMLElement>('[data-r="faces"]');
    if (!z) return;
    const ponts = p.carte.ponts?.length ?? 0;
    const dessus = p.carte.pistes.filter((t) => t.face === "dessus").length;
    if (!routee || !p.carte.pistes.length) {
      z.innerHTML = "";
      return;
    }
    if (p.carte.faces === 2) {
      z.innerHTML = `<div class="message">
        <b>Double face.</b> ${dessus ? `${dessus} piste${dessus > 1 ? "s" : ""} passe${dessus > 1 ? "nt" : ""} côté composants (en bleu dans l'aperçu).` : "Toutes les pistes passent finalement côté cuivre : la simple face suffit."}
        Les trous ne sont pas métallisés : chaque pastille reliée par une piste du dessus se soude <b>des deux côtés</b>. Un support de circuit intégré ou un composant collé à la carte ne le permet pas toujours : soude alors la pièce directement (à confirmer avec un·e animateur·ice). La gravure demande un retournement aligné de la plaque.
        <div class="ligne avance"><button class="btn discret" type="button" data-faces="1">Revenir en simple face</button></div></div>`;
    } else if (ponts) {
      const beaucoup = doubleFaceConseillee(p);
      z.innerHTML = `<div class="message ${beaucoup ? "avertissement" : ""}">
        ${beaucoup ? `<b>${ponts} ponts à souder à la main</b>, c'est beaucoup (plus de ${SEUIL_PONTS_DOUBLE_FACE}). Essaie de déplacer des composants avec Claude, ou passe en double face : les liaisons qui ne passent pas dessous sont tracées côté composants.` : `${ponts} pont${ponts > 1 ? "s" : ""} à souder. Tu peux aussi essayer la double face : les liaisons qui ne passent pas dessous sont tracées côté composants.`}
        <div class="ligne"><button class="btn ${beaucoup ? "" : "discret"}" type="button" data-faces="2">Passer en double face</button></div></div>`;
    } else z.innerHTML = "";
    z.querySelectorAll<HTMLButtonElement>("[data-faces]").forEach((b) => b.addEventListener("click", () => this.lancerFaces?.(b.dataset.faces === "2" ? 2 : 1)));
  }

  private rendreResultat(): void {
    const p = this.lien.projet();
    const zApercu = this.racine.querySelector("#apercu-carte");
    const zDrc = this.racine.querySelector("#drc");
    const zCtrl = this.racine.querySelector("#controles-carte");
    if (!p || !zApercu || !zDrc || !zCtrl) return;
    const routee = !!(p.carte.placements.length && p.carte.largeur_mm && p.carte.hauteur_mm);
    const drc = routee ? controlerDRC(p) : [];
    this.rendreFaces(p, routee);

    if (!routee) {
      zApercu.innerHTML = `<h3>Aperçu de la carte</h3><p class="note">L'aperçu apparaîtra ici après « Placer et router ».</p>`;
    } else {
      const base = nomFichier(p).replace(/\.json$/, "");
      const fichiers = fichiersFabrication(p, base);
      zApercu.innerHTML = `
        <h3>Aperçu de la carte</h3>
        <div class="ligne" role="group" aria-label="Vue">
          <button class="btn ${this.vue === "dessus" ? "" : "discret"}" type="button" data-vue="dessus" aria-pressed="${this.vue === "dessus"}">Côté composants</button>
          <button class="btn ${this.vue === "dessous" ? "" : "discret"}" type="button" data-vue="dessous" aria-pressed="${this.vue === "dessous"}">Côté cuivre (miroir)</button>
        </div>
        <div class="carte-svg" tabindex="0" aria-label="Aperçu de la carte (fais défiler si besoin)">${dessinerCarte(p, { vue: this.vue, drc })}</div>
        ${listeAVerifier(empreintesAVerifier(p))}
        <p class="note">${p.carte.faces === 2 ? "Cuivre orange : pistes du dessous ; bleu : pistes du dessus (côté composants). " : ""}${p.carte.ponts?.length ? "Trait rouge pointillé : pont à souder côté composants. " : ""}Cercle rouge : erreur du contrôle DRC. Contour pointillé : empreinte supposée, à vérifier.</p>
        <h4>Fichiers pour la fabrication</h4>
        <ul class="fichiers">
          ${fichiers.map((f, i) => `<li><button class="btn discret" type="button" data-fichier="${i}">${echapper(f.nom)}</button> <span class="note">${echapper(f.description)}</span></li>`).join("")}
          <li><button class="btn discret" type="button" data-r="echelle1">${echapper(base)}-echelle-1.svg</button> <span class="note">Aperçu à l'échelle 1, à imprimer sans mise à l'échelle</span></li>
        </ul>
        <div class="messages" data-r="msg-fichiers" aria-live="polite"></div>
        ${
          adresseRelais()
            ? `<details class="robuste avance" data-r="robuste"${p.meta.pc_atelier ? " open" : ""}>
          <summary>Mode robuste : G-code Wegstr calculé sur le PC de l'atelier</summary>
          <p class="note explication">Le PC de l'atelier refait le contrôle avec Shapely (netlist du schéma comparée au cuivre) et produit le G-code pour la CNC Wegstr : isolation, un fichier par foret, détourage avec attaches. S'il est éteint, les fichiers ci-dessus restent valables.</p>
          <p class="note explication">Sur le PC de l'atelier lui-même, aucun code n'est demandé : la page parle directement au moteur (le navigateur peut te demander l'autorisation d'accéder aux applications de l'appareil).</p>
          <div class="ligne"><label>Code membre <input type="password" data-r="code-robuste" autocomplete="off" size="10" value="${echapper(lireCodeMembre())}"></label>
          <button class="btn" type="button" data-r="lancer-robuste">Calculer sur le PC de l'atelier</button></div>
          <div data-r="resultat-robuste" aria-live="polite"></div>
        </details>`
            : ""
        }`;
      const msg = (m: string | null) => {
        const z = zApercu.querySelector('[data-r="msg-fichiers"]');
        if (z) z.innerHTML = m ? `<div class="message erreur">${echapper(m)}</div>` : "";
      };
      zApercu.querySelectorAll<HTMLButtonElement>("[data-vue]").forEach((b) =>
        b.addEventListener("click", () => {
          this.vue = b.dataset.vue === "dessous" ? "dessous" : "dessus";
          this.rendreResultat();
        }),
      );
      zApercu.querySelectorAll<HTMLButtonElement>("[data-fichier]").forEach((b) =>
        b.addEventListener("click", async () => {
          const f = fichiers[Number(b.dataset.fichier)]!;
          msg(await enregistrerFichier(f.nom, f.contenu, f.type === "gerber" ? "application/vnd.gerber" : "text/plain"));
        }),
      );
      const zRobuste = zApercu.querySelector<HTMLElement>('[data-r="resultat-robuste"]');
      const afficherRobuste = (r: ReponseFabrication) => {
        if (!zRobuste) return;
        const pbWegstr = Object.entries(r.controle_wegstr).filter(([, l]) => l.length);
        zRobuste.innerHTML =
          (r.erreurs_drc.length
            ? `<div class="message erreur">Le contrôle du PC trouve ${r.erreurs_drc.length} erreur${r.erreurs_drc.length > 1 ? "s" : ""} :<ul>${r.erreurs_drc.map((x) => `<li>${echapper(x.message)}</li>`).join("")}</ul>Corrige-les avant de graver.</div>`
            : `<p class="message succes">Contrôle du PC : aucune erreur (netlist du schéma et cuivre concordent).</p>`) +
          (trousFixation(p).length && r.trous_fixation === undefined ? `<div class="message avertissement">Le moteur du PC de l'atelier n'est pas à jour : ses fichiers n'ont pas les trous de fixation. Prends les fichiers de l'étape 5, calculés par la page.</div>` : "") +
          (pbWegstr.length ? `<div class="message erreur">G-code refusé par le logiciel Wegstr : ${echapper(pbWegstr.map(([n, l]) => `${n} : ${l.join(", ")}`).join(" ; "))}</div>` : "") +
          `<ul class="fichiers">${r.fichiers.map((f, i) => `<li><button class="btn discret" type="button" data-robuste="${i}">${echapper(f.nom)}</button>${f.outil ? ` <span class="note">${echapper(f.outil)}</span>` : ""}</li>`).join("")}</ul>` +
          `<p class="note">Origine X0 Y0 : coin bas gauche de la carte posée cuivre en haut ; Z0 : surface du cuivre (palpeur). Ordre : isolation, perçages du plus petit au plus grand, détourage. Réglages éprouvés sur la Wegstr de l'atelier.</p>`;
        zRobuste.querySelectorAll<HTMLButtonElement>("[data-robuste]").forEach((b) =>
          b.addEventListener("click", async () => {
            const f = r.fichiers[Number(b.dataset.robuste)]!;
            msg(await enregistrerFichier(f.nom, f.contenu, "text/plain"));
          }),
        );
      };
      // auto : lancé tout seul quand le projet demande le PC de l'atelier (case cochée au début du projet)
      const lancerRobuste = async (auto: boolean) => {
        const code = zApercu.querySelector<HTMLInputElement>('[data-r="code-robuste"]')?.value.trim() ?? "";
        if (!zRobuste) return;
        const cle = JSON.stringify(geometrieCarte(p)) + JSON.stringify(p.netlist);
        if (auto && this.robuste?.cle === cle) {
          afficherRobuste(this.robuste.r);
          return;
        }
        zRobuste.innerHTML = `<p class="note">Recherche du moteur…</p>`;
        const local = await moteurLocalDisponible();
        if (!local && !code) {
          zRobuste.innerHTML = auto
            ? `<p class="note">Le PC de l'atelier n'est pas joignable directement : saisis ton code membre puis clique « Calculer sur le PC de l'atelier ». Les fichiers ci-dessus restent valables.</p>`
            : `<div class="message erreur">Saisis ton code membre.</div>`;
          return;
        }
        zRobuste.innerHTML = `<p class="note">${local ? "Calcul en cours sur ce PC (moteur local)…" : "Calcul en cours sur le PC de l'atelier…"}</p>`;
        try {
          const r = await fabricationRobuste(p, local ? null : code);
          if (!local) ecrireCodeMembre(code);
          this.robuste = { cle, r };
          afficherRobuste(r);
        } catch (e) {
          zRobuste.innerHTML = `<div class="message erreur">${echapper(e instanceof Error ? e.message : String(e))} Les fichiers calculés par la page restent valables.</div>`;
        }
      };
      zApercu.querySelector('[data-r="lancer-robuste"]')?.addEventListener("click", () => void lancerRobuste(false));
      if (p.meta.pc_atelier) void lancerRobuste(true);
      zApercu.querySelector('[data-r="echelle1"]')?.addEventListener("click", async () => msg(await enregistrerFichier(`${base}-echelle-1.svg`, dessinerCarteEchelle1(p), "image/svg+xml")));
    }

    const erreurs = drc.filter((d) => d.niveau === "erreur");
    const avert = drc.filter((d) => d.niveau === "avertissement");
    zDrc.innerHTML = `
      <h3>Contrôle DRC</h3>
      <p class="astuce"><b>Astuce :</b> le contrôle mesure les écarts entre cuivres, la largeur des pistes, la marge au bord et vérifie que chaque liaison est bien tracée.</p>
      ${
        !routee
          ? `<p class="note">Pas encore de carte à contrôler.</p>`
          : drc.length
            ? `<ul class="liste erc">${[...erreurs, ...avert].map((x) => `<li><span class="puce ${x.niveau === "erreur" ? "bad" : "warn"}">${x.niveau === "erreur" ? "Erreur" : "À vérifier"}</span> ${echapper(x.message)}</li>`).join("")}</ul>`
            : `<p class="message succes">Aucune erreur ni avertissement. Imprime la carte à l'échelle 1 pour vérifier les empreintes.</p>`
      }`;

    const points = p.verifications.filter((v) => v.etape === "carte" && v.statut === "a_verifier");
    zCtrl.innerHTML = `
      ${points.length ? `<div><h4>Conseils de Claude, à vérifier</h4><ul class="liste a-verifier">${points.map((v) => `<li>${echapper(v.message)}</li>`).join("")}</ul></div>` : ""}
      <div><h4>Contrôles avant de passer au fraisage</h4><ul class="verifs">${controlerCarte(p, drc)
        .map((x) =>
          x.manuel
            ? `<li class="${x.ok ? "ok" : ""}"><label class="case"><input type="checkbox" data-cocher="${echapper(x.manuel)}" ${x.ok ? "checked" : ""} ${routee ? "" : "disabled"}/> ${echapper(x.libelle)}</label></li>`
            : `<li class="${x.ok ? "ok" : ""}"><span aria-hidden="true">${x.ok ? "✓" : "☐"}</span> ${echapper(x.libelle)}<span class="sr">${x.ok ? " : fait" : " : à faire"}</span></li>`,
        )
        .join("")}</ul></div>`;
    zCtrl.querySelectorAll<HTMLInputElement>("[data-cocher]").forEach((c) =>
      c.addEventListener("change", () => {
        cocher(p, c.dataset.cocher!, c.checked, "carte");
        this.lien.modifie();
        this.rendreResultat();
      }),
    );
  }
}
