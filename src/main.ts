import "./styles.css";
import { refDuLien } from "./lib/a-verifier.ts";
import { MODULES } from "./modules.ts";
import { creerProjet, ecrireProjet, lireProjet, nomFichier, reinitialiserDepuis, ORDRE_ETAPES, type Etape, type EtapeReinitialisable, type Mode, type Projet } from "./lib/projet.ts";
import { lireEtatMoteur } from "./lib/relais.ts";
import { enregistrerFichier } from "./lib/telechargement.ts";
import { PreEtude, echapper } from "./pre-etude-ui.ts";
import { Pieces } from "./pieces-ui.ts";
import { Schema } from "./schema-ui.ts";
import { Carte } from "./carte-ui.ts";
import { CNC } from "./cnc-ui.ts";
import { Montage } from "./montage-ui.ts";
import { Programmation } from "./programmation-ui.ts";
import { arreterCalcul } from "./calcul-ui.ts";
import { BoitierUI } from "./boitier-ui.ts";
import { ouvrirGuide, guidePremiereVisite } from "./guide.ts";
import { mascotte, POSES } from "./mascotte.ts";
import { appliquerSecuriteSecteur } from "./lib/pre-etude.ts";
import { etatsEtapes, etapeCourante, LIBELLES_ETAT, type EtatEtape } from "./lib/etapes.ts";
import { cocher, estCoche } from "./lib/schema.ts";
import { brancherAgrandir } from "./zoom-ui.ts";
import { prochaineAction } from "./lib/accompagnement.ts";
import { LEXIQUE } from "./lexique.ts";
import { resumeEtape } from "./resume-etape-ui.ts";
import inventaireFablab from "../inventaire/inventaire-fablab.json";
import type { Inventaire } from "./lib/pieces.ts";
import {
  affichageInterrompu,
  ecrireBrouillon,
  ecrireMode,
  ecrireNonEnregistre,
  ecrirePcAtelier,
  garderRecent,
  lireBrouillon,
  lireMode,
  lireNonEnregistre,
  lirePcAtelier,
  lireRecents,
  marquerAffichage,
  retirerRecent,
  viderRecents,
} from "./lib/preferences.ts";
import exemple1 from "../exemples/exemple-1-temoin-led.json?raw";
import exemple2 from "../exemples/exemple-2-thermostat-ventilateur.json?raw";
import exemple3 from "../exemples/exemple-3-reveil-lever-de-soleil.json?raw";

const VERSION = __VERSION_EAO__;

let projet: Projet | null = null;
let mode: Mode = lireMode();
let preEtude: PreEtude | null = null;
let pieces: Pieces | null = null;
let schema: Schema | null = null;
let carte: Carte | null = null;
let cnc: CNC | null = null;
let montage: Montage | null = null;
let programmation: Programmation | null = null;
let boitier: BoitierUI | null = null;
/** Étapes repliées en une ligne (décidé à l'ouverture d'un projet, puis par la personne seulement). */
const repliees = new Set<Etape>();
let etats: Record<Etape, EtatEtape> | null = null;
/** Changements qui ne sont pas encore dans un fichier enregistré. */
let nonEnregistre = lireNonEnregistre();

function $(selecteur: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(selecteur);
  if (!el) throw new Error(`Élément manquant : ${selecteur}`);
  return el;
}

/** Bouton « Réinitialiser » d'une étape, en bas et discret (deux clics : le second confirme). */
function boutonReinit(id: EtapeReinitialisable, n: number): string {
  return `<button class="btn lien reinit" type="button" data-reinit="${id}" data-n="${n}">Réinitialiser l'étape ${n} et les suivantes</button>`;
}

function brancherReinit(): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-reinit]")) {
    const libelle = b.textContent ?? "";
    let minuterie = 0;
    b.addEventListener("click", () => {
      if (!projet) return afficherMessages(["Crée ou ouvre d'abord un projet."], []);
      const n = b.dataset.n;
      if (b.dataset.confirmer !== "1") {
        // premier clic : le bouton demande confirmation, puis revient à son état après 8 s
        b.dataset.confirmer = "1";
        b.textContent = `Confirmer : effacer l'étape ${n} et les suivantes`;
        b.classList.add("danger-btn");
        minuterie = window.setTimeout(() => {
          delete b.dataset.confirmer;
          b.textContent = libelle;
          b.classList.remove("danger-btn");
        }, 8000);
        return;
      }
      window.clearTimeout(minuterie);
      delete b.dataset.confirmer;
      b.textContent = libelle;
      b.classList.remove("danger-btn");
      reinitialiserDepuis(projet, b.dataset.reinit as EtapeReinitialisable);
      preEtude?.oublier();
      projetModifie();
      rendrePreEtude();
      rendreEtapes();
      const id = b.dataset.reinit as Etape;
      for (const e of ORDRE_ETAPES.slice(ORDRE_ETAPES.indexOf(id as EtapeReinitialisable))) repliees.delete(e);
      appliquerRepli();
      afficherMessages([], [], `Étape ${n} et suivantes réinitialisées : tout ce qu'elles avaient produit est effacé du projet. Les étapes précédentes sont gardées.`);
      allerA(id);
    });
  }
}

function aide(id: string): string {
  const m = MODULES.find((x) => x.id === id);
  if (!m) return "";
  return `
    <details class="aide" data-aide="${m.id}">
      <summary><span class="ledo-mini" aria-hidden="true">${mascotte(POSES.explique)}</span>Comment ça marche ?</summary>
      <ol>${m.aide.map((a) => `<li>${echapper(a)}</li>`).join("")}</ol>
    </details>`;
}

/** Une étape : titre, état, intro, check-list (confirmé), aide (débutant), contenu, puis pied (suite, repli, réinitialisation). */
function sectionEtape(m: (typeof MODULES)[number]): string {
  const suivante = MODULES[m.numero];
  return `
    <section class="bloc etape-bloc" id="etape-${m.id}" data-etape="${m.id}" aria-labelledby="titre-${m.id}">
      <div class="tete-etape">
        <h2 id="titre-${m.id}">Étape ${m.numero} · ${echapper(m.titre)}</h2>
        <span class="puce none etat-etape" data-etat="${m.id}"></span>
      </div>
      <div class="resume-etape" data-resume="${m.id}" hidden>
        <div class="resume-contenu" data-resume-contenu="${m.id}"></div>
        <button class="btn discret" type="button" data-ouvrir="${m.id}">Déplier l'étape ${m.numero}</button>
      </div>
      <div class="corps-etape" data-corps="${m.id}">
        <p class="intro intro-etape">${echapper(m.intro)}</p>
        <div class="astuce astuce-etape"><b>Astuce :</b> ${echapper(m.astuce)}</div>
        <div class="panneau checklist-etape" data-checklist="${m.id}">
          <h3>Check-list de l'étape ${m.numero}</h3>
          <ul class="controles">${m.controles.map((c) => `<li><label><input type="checkbox" data-controle="${echapper(c)}" data-etape-controle="${m.id}" /> ${echapper(c)}</label></li>`).join("")}</ul>
        </div>
        ${aide(m.id)}
        <div class="guide-etape" data-guide="${m.id}" role="status" hidden></div>
        <div id="${m.id}"></div>
        <div class="pied-etape">
          ${suivante ? `<button class="btn" type="button" data-suivante="${suivante.id}">Étape suivante : ${echapper(suivante.titre)}</button>` : `<p class="note">C'est la dernière étape. Bravo pour ta carte !</p>`}
          <button class="btn lien" type="button" data-replier="${m.id}">Replier l'étape</button>
          ${boutonReinit(m.id, m.numero)}
        </div>
      </div>
    </section>`;
}

function gabarit(): string {
  const pastilles = MODULES.map(
    (m) => `<li><a href="#etape-${m.id}" data-aller="${m.id}" class="pastille" data-pastille="${m.id}"><span class="num" aria-hidden="true">${m.numero}</span><span class="court">${echapper(m.court)}</span><span class="sr" data-etat-sr="${m.id}"></span></a></li>`,
  ).join("");

  return `
  <a class="lien-evitement" href="#titre-projet" id="lien-evitement">Aller à l'étape en cours</a>
  <div class="wrap">
    <header class="hero">
      <div class="hero-haut">
        <p class="eyebrow">Fablab-Riviera · Électronique assistée par ordinateur</p>
        <span class="version" title="Version du logiciel (numéro de la dernière mise à jour)">${VERSION}</span>
      </div>
      <h1>Créer une carte électronique</h1>
      <div class="hero-guide">
        <p class="lead">Décris ce que ta carte doit faire avec tes mots. Le logiciel t'accompagne jusqu'au schéma, à la gravure sur la CNC du Fablab, à la soudure, au programme et au boîtier.</p>
        <button class="btn discret revoir-guide" type="button" id="revoir-guide">${mascotte(POSES.salut)}<span>Revoir le guide</span></button>
      </div>
    </header>

    <div class="barre">
      <fieldset class="choix-mode" aria-label="Niveau d'accompagnement" style="border:0;padding:0;margin:0">
        <label><input type="radio" name="mode" value="debutant" /><span>Débutant</span></label>
        <label><input type="radio" name="mode" value="confirme" /><span>Confirmé</span></label>
      </fieldset>
      <div class="etats" aria-live="polite">
        <span class="puce none" id="etat-ia">IA : vérification…</span>
        <span class="puce none" id="etat-moteur">Moteur : vérification…</span>
      </div>
    </div>

    <div class="bandeau" id="bandeau-moteur" role="status">
      <div id="bandeau-texte"><b>Mode navigateur.</b> Tout fonctionne dans cette page. Les résultats sont fonctionnels mais <b>à vérifier</b> : une check-list t'accompagne à chaque étape.</div>
      <label class="case"><input type="checkbox" id="pc-atelier" /> <span>Calculer sur le PC de l'atelier quand il répond (mode robuste : contrôle exact, G-code Wegstr).</span></label>
    </div>

    <nav class="barre-etapes" id="barre-etapes" aria-label="Étapes du projet">
      <div class="reperes">
        <p class="etape-actuelle"><span id="etape-lue"></span> <span id="etape-actuelle" aria-live="polite"></span></p>
        <button class="btn discret enregistrer-barre" type="button" id="enregistrer-barre" hidden><span id="etat-enregistre"></span></button>
      </div>
      <ol>${pastilles}</ol>
    </nav>

    <main id="contenu">
    <section class="bloc" id="section-projet" aria-labelledby="titre-projet">
      <h2 id="titre-projet">Ton projet</h2>
      <p class="intro">Ton projet tient dans un seul fichier <code>.json</code>. Enregistre-le sur ton ordinateur pour le reprendre plus tard ou le montrer à un·e animateur·ice.</p>
      <div class="panneau">
        <form class="ligne" id="form-nouveau">
          <label class="champ"><span>Nom de la carte</span><input type="text" id="titre" name="titre" maxlength="120" placeholder="Par exemple : veilleuse qui s'allume la nuit" autocomplete="off" /></label>
          <button class="btn" type="submit">Nouveau projet</button>
        </form>
        <div class="ligne">
          <span class="fichier"><span class="btn discret" aria-hidden="true">Ouvrir un fichier</span><input type="file" id="ouvrir" accept="application/json,.json" aria-label="Ouvrir un fichier de projet" /></span>
          <button class="btn discret" type="button" id="enregistrer" disabled>Enregistrer</button>
        </div>
        <div class="exemples">
          <p class="note">Ou ouvre un exemple rempli jusqu'à l'étape 8 (boîtier prêt à imprimer) :</p>
          <ul>
            <li><button class="btn discret" type="button" id="exemple-1">Exemple simple : témoin LED</button> <span class="note">pile 9 V, résistance, LED</span></li>
            <li><button class="btn discret" type="button" id="exemple-2">Exemple intermédiaire : thermostat</button> <span class="note">sonde NTC, barres de LED, seuil réglable, ventilateur 5 V hors du boîtier</span></li>
            <li><button class="btn discret" type="button" id="exemple-3">Exemple Arduino : réveil lever de soleil</button> <span class="note">Arduino Nano, horloge, afficheur, ruban LED ; à programmer à l'étape 7</span></li>
          </ul>
        </div>
        <div class="exemples" id="recents" hidden></div>
        <div class="message avertissement" id="alerte-stockage" role="status" hidden><b>Ton brouillon n'est plus gardé par ce navigateur</b> (mémoire pleine ou bloquée). Clique sur « Enregistrer » avant de fermer la page.</div>
        <div class="messages" id="messages" aria-live="polite"></div>
        <div id="resume"></div>
      </div>
    </section>

    ${MODULES.map(sectionEtape).join("")}

    <section class="bloc" aria-labelledby="titre-lexique">
      <h2 id="titre-lexique">Les mots du métier</h2>
      <p class="intro">Les termes techniques qu'on croise au fil des étapes, en une phrase.</p>
      <details class="panneau lexique">
        <summary>Ouvrir le lexique (${LEXIQUE.length} mots)</summary>
        <dl>${LEXIQUE.map((x) => `<div><dt>${echapper(x.mot)}</dt><dd>${echapper(x.definition)}</dd></div>`).join("")}</dl>
      </details>
    </section>

    </main>

    <footer class="pied">
      <span>Fablab-Riviera · EAO ${VERSION}</span>
      <span>Contenu sous licence <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.fr" rel="license">CC BY-SA 4.0</a> · code sous licence MIT</span>
      <span><a href="https://github.com/WyssFlorian/Fablab-Riviera-EAO">Code source</a></span>
    </footer>
  </div>`;
}

/** Une étape qui échoue le dit chez elle, sans arrêter les autres. */
function proteger(id: Etape, dessiner: () => void): void {
  try {
    dessiner();
  } catch (e) {
    console.error(`Étape ${id}`, e);
    const zone = document.getElementById(id);
    if (zone)
      zone.innerHTML = `<div class="message erreur" role="alert" data-echec="${id}"><b>Cette étape n'a pas pu s'afficher.</b> ${echapper(e instanceof Error ? e.message : String(e))} Ton projet est gardé et les autres étapes continuent. Corrige l'étape précédente, ou enregistre le fichier et montre-le à un·e animateur·ice.</div>`;
  }
}

/** Dessine toute la page. Un repère reste posé si le calcul fige le navigateur : le démarrage suivant le verra. */
function surveiller(dessiner: () => void): void {
  if (!projet) return dessiner();
  marquerAffichage(true);
  try {
    dessiner();
  } finally {
    marquerAffichage(false);
  }
}

type EtapeDessinee = Exclude<Etape, "pre-etude">;
const ETAPES_DESSINEES = ORDRE_ETAPES.filter((e): e is Exclude<EtapeReinitialisable, "pre-etude"> => e !== "pre-etude");
const vue = (id: EtapeDessinee): { rendre(): void; rafraichir(): void } | null => ({ pieces, schema, carte, cnc, montage, programmation, boitier })[id as "pieces"] ?? null;

/** Ce que chaque étape a dessiné la dernière fois : une étape dont rien n'a changé n'est pas redessinée. */
const clesDessinees = new Map<Etape, string>();
/** Étapes à redessiner dès que la page a un moment, une à la fois. */
const enFile = new Map<EtapeDessinee, "rendre" | "rafraichir">();
let minuterieFile = 0;

/** Données dont dépend l'affichage des étapes : tout le projet, sauf les cases cochées des autres étapes. */
function clesEtapes(): (id: Etape) => string {
  if (!projet) return () => "";
  const { verifications, historique: _h, meta, ...reste } = projet;
  const base = JSON.stringify([reste, { ...meta, modifie_le: "" }]);
  return (id) => base + JSON.stringify(verifications.filter((v) => v.etape === id));
}

function dessinerEtape(id: EtapeDessinee, comment: "rendre" | "rafraichir"): void {
  enFile.delete(id);
  // la clé d'abord : si le dessin échoue, il n'est pas recommencé en boucle
  clesDessinees.set(id, clesEtapes()(id));
  surveiller(() => proteger(id, () => vue(id)?.[comment]()));
  // un dessin peut compléter le projet (rappels, valeurs par défaut) : la clé suit
  clesDessinees.set(id, clesEtapes()(id));
}

function visible(id: Etape): boolean {
  const r = document.getElementById(`etape-${id}`)?.getBoundingClientRect();
  return !!r && !repliees.has(id) && r.bottom > 0 && r.top < innerHeight;
}

/** Redessine les étapes en file, celle que la personne regarde d'abord, en rendant la main au navigateur entre deux. */
function planifierFile(delai: number): void {
  if (minuterieFile || !enFile.size) return;
  minuterieFile = window.setTimeout(() => {
    minuterieFile = 0;
    const ids = ETAPES_DESSINEES.filter((e) => enFile.has(e));
    const id = ids.find(visible) ?? ids.find((e) => !repliees.has(e)) ?? ids[0];
    if (id) dessinerEtape(id, enFile.get(id)!);
    if (enFile.size) planifierFile(0);
    else rendreResumes();
  }, delai);
}

/** Dessine tout de suite ce qui restait en file pour une étape (avant d'y amener la personne). */
function finirEtape(id: Etape): void {
  if (id !== "pre-etude" && enFile.has(id)) dessinerEtape(id, enFile.get(id)!);
}

/** Redessine toutes les étapes (après un changement de projet ou de mode) : celle à l'écran tout de suite, les autres ensuite. */
function rendreEtapes(): void {
  for (const id of ETAPES_DESSINEES) enFile.set(id, "rendre");
  if (!projet) for (const id of ETAPES_DESSINEES) dessinerEtape(id, "rendre");
  else for (const id of ETAPES_DESSINEES.filter(visible)) dessinerEtape(id, "rendre");
  planifierFile(0);
}

const rendrePreEtude = () => proteger("pre-etude", () => preEtude?.rendre());

/** Met à jour la barre d'étapes, les puces d'état et les check-lists du mode confirmé. */
function rendreEtat(): void {
  etats = projet ? etatsEtapes(projet) : null;
  const courante = etats ? etapeCourante(etats) : "pre-etude";
  for (const m of MODULES) {
    const etat = etats?.[m.id] ?? "a_faire";
    const lien = document.querySelector<HTMLElement>(`[data-pastille="${m.id}"]`);
    if (lien) {
      lien.dataset.statut = etat;
      if (m.id === courante) lien.setAttribute("aria-current", "step");
      else lien.removeAttribute("aria-current");
    }
    const sr = document.querySelector(`[data-etat-sr="${m.id}"]`);
    if (sr) sr.textContent = ` : ${LIBELLES_ETAT[etat]}${m.id === courante ? ", étape en cours" : ""}`;
    const puce = document.querySelector<HTMLElement>(`[data-etat="${m.id}"]`);
    if (puce) {
      puce.hidden = !projet;
      puce.textContent = m.id === courante && etat !== "faite" ? "En cours" : LIBELLES_ETAT[etat].replace(/^./, (c) => c.toUpperCase());
      puce.className = `puce etat-etape ${etat === "faite" ? "ok" : etat === "sans_objet" ? "none" : m.id === courante ? "info" : "none"}`;
    }
    for (const c of document.querySelectorAll<HTMLInputElement>(`[data-etape-controle="${m.id}"]`)) {
      c.disabled = !projet;
      c.checked = Boolean(projet && estCoche(projet, `Check-list : ${c.dataset.controle}`, m.id));
    }
  }
  rendreGuide(courante);
  rendreReperes();
}

/** Étape que la personne lit : la dernière dont le titre est passé sous la barre ; rien au-dessus de l'étape 1. */
function etapeLue(): Etape | null {
  const limite = ($("#barre-etapes").getBoundingClientRect().bottom || 0) + 60;
  let lue: Etape | null = null;
  for (const m of MODULES) {
    const r = document.getElementById(`etape-${m.id}`)?.getBoundingClientRect();
    if (r && r.top <= limite) lue = m.id;
  }
  return lue;
}

let derniereLecture = "";
/** Barre : l'étape lue, la prochaine à faire si c'est une autre, et si le projet est enregistré. */
function rendreReperes(): void {
  const lue = etapeLue();
  const courante = etats ? etapeCourante(etats) : null;
  const cle = JSON.stringify([lue, courante, !!projet, nonEnregistre]);
  if (cle === derniereLecture) return;
  derniereLecture = cle;
  const nom = (id: Etape) => {
    const m = MODULES.find((x) => x.id === id)!;
    return `${m.numero} · ${m.court}`;
  };
  $("#etape-lue").textContent = !projet ? "" : lue ? `Tu lis : ${nom(lue)}` : "Tu lis : ton projet";
  $("#etape-actuelle").innerHTML = !projet
    ? "Crée ou ouvre un projet pour commencer"
    : !courante || courante === lue
      ? "C'est l'étape à faire"
      : `<a href="#etape-${courante}" data-aller="${courante}">À faire : ${echapper(nom(courante))}</a>`;
  for (const a of document.querySelectorAll<HTMLElement>("[data-pastille]")) a.classList.toggle("lue", a.dataset.pastille === lue);
  const bouton = $("#enregistrer-barre");
  bouton.hidden = !projet;
  bouton.classList.toggle("a-enregistrer", nonEnregistre);
  bouton.setAttribute("aria-label", nonEnregistre ? "Enregistrer le projet (changements pas encore dans un fichier)" : "Enregistrer le projet (rien de nouveau)");
  $("#etat-enregistre").textContent = nonEnregistre ? "Enregistrer" : "Enregistré";
}

/** Mode débutant : à l'étape en cours, une seule chose à faire maintenant, avec un bouton qui y amène. */
function rendreGuide(courante: Etape): void {
  for (const z of document.querySelectorAll<HTMLElement>("[data-guide]")) {
    const a = mode === "debutant" && z.dataset.guide === courante ? prochaineAction(projet, courante) : undefined;
    z.hidden = !a;
    z.innerHTML = a
      ? `<span class="ledo-guide" aria-hidden="true">${mascotte(POSES.explique)}</span><p><b>À toi :</b> ${echapper(a.texte)}</p>${a.cible ? `<button class="btn" type="button" data-guide-cible="${echapper(a.cible)}">${echapper(a.libelle ?? "Y aller")}</button>` : ""}`
      : "";
  }
}

/** Amène la page à l'élément visé par le guide et le met en évidence un instant. */
function allerCible(sel: string): void {
  for (const id of ETAPES_DESSINEES) if (visible(id) || id === (etats && etapeCourante(etats))) finirEtape(id);
  const el = document.querySelector<HTMLElement>(sel);
  if (!el) return;
  const d = el.closest("details");
  if (d) d.open = true;
  el.scrollIntoView({ block: "center" });
  el.classList.remove("cible-guide");
  void el.offsetWidth;
  el.classList.add("cible-guide");
  setTimeout(() => el.classList.remove("cible-guide"), 2200);
  const focusable = el.matches("button, input, textarea, select, summary") ? el : el.querySelector<HTMLElement>("button:not([disabled]), textarea, input, select, summary");
  focusable?.focus({ preventScroll: true });
}

/** Replie ou déplie chaque étape selon `repliees`. */
function appliquerRepli(): void {
  for (const m of MODULES) {
    const replie = repliees.has(m.id);
    const corps = document.querySelector<HTMLElement>(`[data-corps="${m.id}"]`);
    const resume = document.querySelector<HTMLElement>(`[data-resume="${m.id}"]`);
    if (corps) corps.hidden = replie;
    if (resume) resume.hidden = !replie;
    document.getElementById(`etape-${m.id}`)?.classList.toggle("repliee", replie);
  }
  rendreResumes();
}

/** Dernier résumé dessiné par étape, pour ne pas tout redessiner à chaque saisie. */
const clesResumes = new Map<Etape, string>();

/** Résumé court de chaque étape repliée (Florian, 20.12.2026). */
function rendreResumes(): void {
  const cles = clesEtapes();
  for (const id of repliees) {
    const zone = document.querySelector<HTMLElement>(`[data-resume-contenu="${id}"]`);
    // le résumé suit le dessin de son étape (il en compte les cases) : il attend qu'elle soit à jour
    if (!zone || (id !== "pre-etude" && enFile.has(id))) continue;
    const cle = cles(id);
    if (clesResumes.get(id) === cle) continue;
    clesResumes.set(id, cle);
    try {
      zone.innerHTML = resumeEtape(id, projet, {
        fiches: (inventaireFablab as Inventaire).composants,
        trajetIsolation: (p) => cnc?.apercuIsolation(p) ?? "",
        casesMontage: () => {
          const cases = [...document.querySelectorAll<HTMLInputElement>('#montage input[type="checkbox"][data-coche]')];
          return { faites: cases.filter((c) => c.checked).length, total: cases.length };
        },
      });
    } catch {
      zone.innerHTML = `<p class="note">Étape repliée : son travail est gardé dans le projet.</p>`;
    }
  }
}

/** À l'ouverture d'un projet : replie les étapes faites avant l'étape en cours, ouvre l'aide de l'étape en cours. */
function replierAOuverture(): Etape {
  repliees.clear();
  if (!projet) {
    appliquerRepli();
    return "pre-etude";
  }
  const e = etatsEtapes(projet);
  const courante = etapeCourante(e);
  for (const id of ORDRE_ETAPES) {
    if (id === courante) break;
    if (e[id] === "faite" || e[id] === "sans_objet") repliees.add(id);
  }
  appliquerRepli();
  for (const d of document.querySelectorAll<HTMLDetailsElement>("details.aide")) d.open = mode === "debutant" && d.dataset.aide === courante;
  return courante;
}

/** Ouvre une étape (si repliée) et y amène la page. */
function allerA(id: Etape): void {
  finirEtape(id);
  if (repliees.delete(id)) appliquerRepli();
  const titre = document.getElementById(`titre-${id}`);
  titre?.scrollIntoView({ block: "start" });
  titre?.setAttribute("tabindex", "-1");
  titre?.focus({ preventScroll: true });
}

/** Message de reprise : où en est le projet, avec un bouton pour y aller. */
function messageReprise(debut: string, courante: Etape): void {
  const m = MODULES.find((x) => x.id === courante)!;
  afficherMessages([], [], `${debut} Tu en es à l'étape ${m.numero} · ${m.titre}.`, { libelle: `Aller à l'étape ${m.numero}`, etape: courante });
}

function appliquerMode(m: Mode): void {
  mode = m;
  document.body.dataset.mode = m;
  ecrireMode(m);
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="mode"]')) r.checked = r.value === m;
  if (projet) projet.meta.mode = m;
  rendrePreEtude();
  rendreEtapes();
  rendreEtat();
}

function afficherMessages(erreurs: string[], avertissements: string[], succes?: string, action?: { libelle: string; etape: Etape }): void {
  const zone = $("#messages");
  const blocs: string[] = [];
  if (succes)
    blocs.push(
      `<div class="message succes">${echapper(succes)}${action ? ` <button class="btn" type="button" data-aller="${action.etape}">${echapper(action.libelle)}</button>` : ""}</div>`,
    );
  if (erreurs.length)
    blocs.push(
      `<div class="message erreur"><b>Ce fichier ne peut pas être ouvert :</b><ul>${erreurs.map((e) => `<li>${echapper(e)}</li>`).join("")}</ul></div>`,
    );
  if (avertissements.length)
    blocs.push(
      `<div class="message avertissement"><b>À vérifier :</b><ul>${avertissements.map((e) => `<li>${echapper(e)}</li>`).join("")}</ul></div>`,
    );
  zone.innerHTML = blocs.join("");
}

/** Met la page à jour. `origine` : l'étape qui vient de changer le projet, redessinée tout de suite. */
function afficherProjet(origine?: Etape): void {
  const zone = $("#resume");
  const bouton = $("#enregistrer") as HTMLButtonElement;
  bouton.disabled = !projet;
  rendreEtat();
  if (!projet) {
    zone.innerHTML = "";
    return;
  }
  const p = projet;
  ($("#pc-atelier") as HTMLInputElement).checked = Boolean(p.meta.pc_atelier);
  const date = new Date(p.meta.modifie_le).toLocaleDateString("fr-CH", { day: "numeric", month: "long", year: "numeric" });
  zone.innerHTML = `
    <dl class="resume" id="resume-projet">
      <div><dt>Carte</dt><dd>${echapper(p.meta.titre)}</dd></div>
      <div><dt>Modifié le</dt><dd>${echapper(date)}</dd></div>
      <div><dt>Composants</dt><dd>${p.composants.length}</dd></div>
      <div><dt>Connexions</dt><dd>${p.netlist.nets.length}</dd></div>
      <div><dt>Calcul</dt><dd>${p.meta.pc_atelier ? "PC de l'atelier quand il répond" : "dans la page"}</dd></div>
      <div><dt>Faces</dt><dd>${p.carte.faces === 1 ? "Simple face" : "Double face"}</dd></div>
    </dl>`;
  $("#alerte-stockage").hidden = ecrireBrouillon(ecrireProjet(p));
  const cle = clesEtapes();
  for (const id of ETAPES_DESSINEES) {
    if (id === origine) dessinerEtape(id, "rafraichir");
    else if (clesDessinees.get(id) !== cle(id) && !enFile.has(id)) enFile.set(id, "rafraichir");
  }
  // les autres étapes attendent une courte pause : une saisie n'est pas ralentie par le reste de la page
  if (enFile.size) {
    window.clearTimeout(minuterieFile);
    minuterieFile = 0;
    planifierFile(origine ? 200 : 0);
  }
  rendreResumes();
}

function noterEnregistre(oui: boolean): void {
  nonEnregistre = !oui;
  ecrireNonEnregistre(!oui);
  rendreReperes();
}

/** Le travail d'une étape a changé le projet. */
function projetModifie(origine?: Etape): void {
  noterEnregistre(false);
  afficherProjet(origine);
}

/** Un projet sans rien dedans n'a pas à être gardé ni défendu. */
const projetVide = (p: Projet) => !p.besoins.description.trim() && !p.composants.length && !p.netlist.nets.length;

/** Projets mis de côté dans ce navigateur, avec un bouton pour les rouvrir. */
function rendreRecents(): void {
  const l = lireRecents();
  const zone = $("#recents");
  zone.hidden = !l.length;
  zone.innerHTML = l.length
    ? `<p class="note">Projets récents, gardés dans ce navigateur seulement :</p><ul>${l
        .map((x) => `<li><button class="btn discret" type="button" data-recent="${echapper(x.id)}">${echapper(x.titre)}</button> <span class="note">mis de côté le ${echapper(new Date(x.date).toLocaleString("fr-CH", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }))}</span></li>`)
        .join("")}</ul><button class="btn lien" type="button" data-recents-vider>Vider la liste</button>`
    : "";
}

/**
 * Met le projet dans les récents. Un projet enregistré n'y figure qu'une fois ; des changements absents de tout
 * fichier gardent chacun leur version. Rend la clé de la version gardée, ou rien si le navigateur n'a plus de place.
 */
function mettreDeCote(p: Projet): string | undefined {
  const date = new Date().toISOString();
  const id = nonEnregistre ? `${p.meta.id}@${date}` : p.meta.id;
  return garderRecent({ id, titre: p.meta.titre, date, json: ecrireProjet(p) }) ? id : undefined;
}

/** Remplacement qui attend la réponse de la personne. */
let enAttente: { continuer: () => void; annuler: () => void } | null = null;

/**
 * Remplace le projet en cours. Il est mis de côté dans les projets récents ; s'il a des changements
 * qui ne sont dans aucun fichier, la personne confirme d'abord.
 */
function remplacerProjet(faire: () => void): void {
  const p = projet;
  const continuer = () => {
    enAttente = null;
    faire();
    rendreRecents();
  };
  if (!p || projetVide(p)) return continuer();
  if (!nonEnregistre) {
    // un exemple intact se rouvre d'un clic : inutile de le garder
    if (!p.meta.id.startsWith("exemple-")) mettreDeCote(p);
    return continuer();
  }
  const garde = mettreDeCote(p);
  enAttente = { continuer, annuler: () => garde && retirerRecent(garde) };
  const zone = $("#messages");
  zone.innerHTML = `
    <div class="message avertissement" id="confirmer-remplacement" role="alertdialog" aria-label="Remplacer le projet en cours">
      <b>« ${echapper(p.meta.titre)} » a des changements qui ne sont dans aucun fichier.</b>
      <p>${garde ? "Si tu continues, il reste dans « Projets récents » de ce navigateur. Pour le garder pour de bon, enregistre-le." : "Ce navigateur n'a plus de place pour le garder : enregistre-le, sinon il sera perdu."}</p>
      <div class="ligne">
        <button class="btn" type="button" data-remplacer="enregistrer">Enregistrer, puis continuer</button>
        <button class="btn discret" type="button" data-remplacer="oui">Continuer sans enregistrer</button>
        <button class="btn discret" type="button" data-remplacer="non">Annuler</button>
      </div>
    </div>`;
  zone.scrollIntoView({ block: "center" });
  zone.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
}

async function repondreRemplacement(choix: string): Promise<void> {
  const attente = enAttente;
  if (!attente) return;
  if (choix === "non") {
    enAttente = null;
    attente.annuler();
    $("#messages").innerHTML = "";
    return;
  }
  if (choix === "enregistrer" && !(await telecharger())) return;
  attente.continuer();
}

/** Ouvre un projet. `enFichier` : son contenu est déjà dans un fichier (ou un exemple), rien n'est à enregistrer. */
function ouvrirTexte(texte: string, origine: string, enFichier = true, ensuite?: () => void): void {
  const r = lireProjet(texte);
  if (!r.valide || !r.projet) {
    afficherMessages(r.erreurs, []);
    return;
  }
  const nouveau = r.projet;
  remplacerProjet(() => {
    arreterCalcul();
    projet = nouveau;
    noterEnregistre(enFichier);
    // les exigences secteur suivent la détection actuelle (un ancien fichier peut en garder à tort)
    appliquerSecuriteSecteur(projet);
    appliquerMode(mode);
    afficherProjet();
    rendrePreEtude();
    const courante = replierAOuverture();
    if (r.avertissements.length) afficherMessages([], r.avertissements, `${origine} : « ${projet.meta.titre} » est ouvert.`);
    else messageReprise(`${origine} : « ${projet.meta.titre} » est ouvert.`, courante);
    ensuite?.();
  });
}

/** Enregistre le projet dans un fichier. Rend faux si le fichier n'est pas parti (refus ou erreur). */
async function telecharger(): Promise<boolean> {
  if (!projet) return false;
  const p = projet;
  const contenu = ecrireProjet(p);
  const r = await enregistrerFichier(nomFichier(p), contenu, "application/json");
  if (r) $("#messages").innerHTML = `<div class="message erreur">${echapper(r)}</div>`;
  if (r === null && projet === p) noterEnregistre(true);
  return r === null;
}

async function verifierServices(): Promise<void> {
  const puceMoteur = $("#etat-moteur");
  const bandeau = $("#bandeau-moteur");

  const moteur = await lireEtatMoteur();
  if (moteur.disponible) {
    puceMoteur.className = "puce ok";
    puceMoteur.textContent = "Moteur robuste : disponible";
    bandeau.className = "bandeau robuste";
    $("#bandeau-texte").innerHTML =
      "<b>Mode robuste.</b> Le PC de l'atelier est connecté : contrôle exact de la carte, G-code Wegstr et netlist KiCad (SKiDL) y sont calculés.";
  } else {
    puceMoteur.className = "puce info";
    puceMoteur.textContent = "Moteur : navigateur";
    puceMoteur.title = moteur.detail;
  }
}

/** Barre d'étapes, « Étape suivante », repli, check-lists du mode confirmé. */
function brancherNavigation(): void {
  document.addEventListener("click", (e) => {
    const cible = (e.target as Element | null)?.closest?.<HTMLElement>("[data-aller], [data-suivante], [data-ouvrir], [data-replier], [data-guide-cible]");
    if (!cible) return;
    const d = cible.dataset;
    if (d.guideCible) allerCible(d.guideCible);
    else if (d.aller) {
      e.preventDefault();
      allerA(d.aller as Etape);
    } else if (d.suivante) allerA(d.suivante as Etape);
    else if (d.ouvrir) allerA(d.ouvrir as Etape);
    else if (d.replier) {
      repliees.add(d.replier as Etape);
      appliquerRepli();
      document.getElementById(`etape-${d.replier}`)?.scrollIntoView({ block: "start" });
      document.querySelector<HTMLElement>(`[data-ouvrir="${d.replier}"]`)?.focus({ preventScroll: true });
    }
  });
  document.addEventListener("change", (e) => {
    const c = e.target as HTMLInputElement;
    if (!c.dataset?.etapeControle || !projet) return;
    cocher(projet, `Check-list : ${c.dataset.controle}`, c.checked, c.dataset.etapeControle as Etape);
    projetModifie();
  });
}

/** Projet qui a figé la page (ou qui ne s'ouvre plus) : on ne le rouvre pas sans demander, et rien n'est effacé. */
let aSecourir = "";
let cleSecours = "";
function proposerSecours(json: string, raison: string): void {
  aSecourir = json;
  let titre = "Projet à récupérer";
  let id = "a-recuperer";
  try {
    const m = (JSON.parse(json) as { meta?: { titre?: unknown; id?: unknown } }).meta;
    if (typeof m?.titre === "string") titre = m.titre;
    if (typeof m?.id === "string") id = m.id;
  } catch {
    /* illisible : gardé tel quel */
  }
  cleSecours = `${id}@secours`;
  garderRecent({ id: cleSecours, titre, date: new Date().toISOString(), json });
  $("#messages").innerHTML = `
    <div class="message avertissement" id="secours" role="alert">
      <b>« ${echapper(titre)} » n'a pas été rouvert.</b>
      <p>${echapper(raison)} Rien n'est perdu : il est aussi dans « Projets récents ».</p>
      <div class="ligne">
        <button class="btn" type="button" data-secours="fichier">Télécharger ce projet</button>
        <button class="btn discret" type="button" data-secours="reessayer">Réessayer de l'ouvrir</button>
      </div>
    </div>`;
}

function secourir(choix: string): void {
  if (choix === "reessayer") ouvrirTexte(aSecourir, "Projet récupéré", false, () => retirerRecent(cleSecours));
  else void enregistrerFichier("Fablab-Riviera-EAO-projet-a-recuperer.json", aSecourir, "application/json");
}

function demarrer(): void {
  $("#app").innerHTML = gabarit();
  appliquerMode(mode);

  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="mode"]')) {
    r.addEventListener("change", () => appliquerMode(r.value === "confirme" ? "confirme" : "debutant"));
  }

  $("#form-nouveau").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const champ = $("#titre") as HTMLInputElement;
    remplacerProjet(() => {
      arreterCalcul();
      projet = creerProjet(champ.value, mode);
      if (($("#pc-atelier") as HTMLInputElement).checked) projet.meta.pc_atelier = true;
      champ.value = "";
      noterEnregistre(true);
      afficherProjet();
      rendrePreEtude();
      rendreEtapes();
      replierAOuverture();
      messageReprise(`Projet « ${projet.meta.titre} » créé.`, "pre-etude");
    });
  });

  $("#ouvrir").addEventListener("change", async (ev) => {
    const input = ev.target as HTMLInputElement;
    const fichier = input.files?.[0];
    if (!fichier) return;
    if (fichier.size > 20_000_000) {
      afficherMessages(["Ce fichier dépasse 20 Mo."], []);
    } else {
      ouvrirTexte(await fichier.text(), fichier.name);
    }
    input.value = "";
  });

  const casePc = $("#pc-atelier") as HTMLInputElement;
  casePc.checked = lirePcAtelier();
  casePc.addEventListener("change", () => {
    ecrirePcAtelier(casePc.checked);
    if (!projet) return;
    if (casePc.checked) projet.meta.pc_atelier = true;
    else delete projet.meta.pc_atelier;
    projetModifie();
    rendreEtapes();
  });

  $("#exemple-1").addEventListener("click", () => ouvrirTexte(exemple1, "Exemple"));
  $("#exemple-2").addEventListener("click", () => ouvrirTexte(exemple2, "Exemple"));
  $("#exemple-3").addEventListener("click", () => ouvrirTexte(exemple3, "Exemple"));
  $("#enregistrer").addEventListener("click", () => void telecharger());
  $("#enregistrer-barre").addEventListener("click", () => void telecharger());
  $("#lien-evitement").addEventListener("click", (e) => {
    if (!etats) return;
    e.preventDefault();
    allerA(etapeCourante(etats));
  });
  let attendu = false;
  const suivreLecture = () => {
    if (attendu) return;
    attendu = true;
    requestAnimationFrame(() => {
      attendu = false;
      rendreReperes();
    });
  };
  addEventListener("scroll", suivreLecture, { passive: true });
  addEventListener("resize", suivreLecture);
  $("#messages").addEventListener("click", (e) => {
    const b = (e.target as Element).closest<HTMLElement>("[data-remplacer], [data-secours]");
    if (b?.dataset.remplacer) void repondreRemplacement(b.dataset.remplacer);
    else if (b?.dataset.secours) secourir(b.dataset.secours);
  });
  $("#recents").addEventListener("click", (e) => {
    const b = (e.target as Element).closest<HTMLElement>("[data-recent], [data-recents-vider]");
    if (!b) return;
    const x = lireRecents().find((y) => y.id === b.dataset.recent);
    if (x) return ouvrirTexte(x.json, "Projet récent", !x.id.includes("@"), () => retirerRecent(x.id));
    // deux clics : la liste ne se récupère pas
    if (b.dataset.confirmer !== "1") {
      b.dataset.confirmer = "1";
      b.textContent = "Confirmer : effacer ces projets de ce navigateur";
      return;
    }
    viderRecents();
    rendreRecents();
  });
  // liens « Compléter la fiche » des cotes à vérifier (dessins d'implantation, boîtier) : fenêtre de l'étape 2
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[href^='#completer-']");
    const ref = a && refDuLien(a.getAttribute("href") ?? "");
    if (!ref) return;
    e.preventDefault();
    finirEtape("pieces");
    pieces?.ouvrirComplement(ref);
  });

  const brouillon = lireBrouillon();
  let secours: string | null = null;
  if (brouillon) {
    const r = lireProjet(brouillon);
    if (affichageInterrompu()) secours = "La dernière fois, la page s'est arrêtée en affichant ce projet.";
    else if (r.valide && r.projet) {
      projet = r.projet;
      afficherProjet();
    } else secours = `Le projet gardé dans ce navigateur ne s'ouvre plus : ${r.erreurs.slice(0, 2).join(" ")}`;
  }
  marquerAffichage(false);

  preEtude = new PreEtude($("#pre-etude"), { projet: () => projet, mode: () => mode, modifie: () => projetModifie("pre-etude") });
  pieces = new Pieces($("#pieces"), inventaireFablab as Inventaire, { projet: () => projet, etatIA: () => preEtude!.voieIA(), modifie: () => projetModifie("pieces") });
  schema = new Schema($("#schema"), { projet: () => projet, etatIA: () => preEtude!.voieIA(), modifie: () => projetModifie("schema") });
  carte = new Carte($("#carte"), { projet: () => projet, etatIA: () => preEtude!.voieIA(), modifie: () => projetModifie("carte") });
  cnc = new CNC($("#cnc"), { projet: () => projet, modifie: () => projetModifie("cnc") });
  montage = new Montage($("#montage"), (inventaireFablab as Inventaire).composants, { projet: () => projet, etatIA: () => preEtude!.voieIA(), modifie: () => projetModifie("montage") });
  programmation = new Programmation($("#programmation"), { projet: () => projet, etatIA: () => preEtude!.voieIA(), modifie: () => projetModifie("programmation") });
  boitier = new BoitierUI($("#boitier"), { projet: () => projet, etatIA: () => preEtude!.voieIA(), modifie: () => projetModifie("boitier") });
  void preEtude.demarrer().then(() => rendreEtapes()).catch((e) => proteger("pre-etude", () => { throw e; }));
  rendreEtapes();
  rendreEtat();
  if (projet) messageReprise(`Projet « ${projet.meta.titre} » repris là où tu l'avais laissé.`, replierAOuverture());
  else replierAOuverture();
  if (secours && brouillon) proposerSecours(brouillon, secours);
  rendreRecents();
  brancherNavigation();
  brancherAgrandir(document.body);
  void verifierServices();
  $("#revoir-guide").addEventListener("click", () => ouvrirGuide());
  brancherReinit();
  guidePremiereVisite();
}

demarrer();
