import "./styles.css";
import { refDuLien } from "./lib/a-verifier.ts";
import { MODULES } from "./modules.ts";
import { creerProjet, ecrireProjet, lireProjet, nomFichier, reinitialiserDepuis, type EtapeReinitialisable, type Mode, type Projet } from "./lib/projet.ts";
import { lireEtatMoteur } from "./lib/relais.ts";
import { enregistrerFichier } from "./lib/telechargement.ts";
import { PreEtude, echapper } from "./pre-etude-ui.ts";
import { Pieces } from "./pieces-ui.ts";
import { Schema } from "./schema-ui.ts";
import { Carte } from "./carte-ui.ts";
import { CNC } from "./cnc-ui.ts";
import { Montage } from "./montage-ui.ts";
import { Programmation } from "./programmation-ui.ts";
import { BoitierUI } from "./boitier-ui.ts";
import { ouvrirGuide, guidePremiereVisite } from "./guide.ts";
import { mascotte, POSES } from "./mascotte.ts";
import { appliquerSecuriteSecteur } from "./lib/pre-etude.ts";
import inventaireFablab from "../inventaire/inventaire-fablab.json";
import type { Inventaire } from "./lib/pieces.ts";
import { ecrireBrouillon, ecrireMode, ecrirePcAtelier, lireBrouillon, lireMode, lirePcAtelier } from "./lib/preferences.ts";
import exemple1 from "../exemples/exemple-1-temoin-led.json?raw";
import exemple2 from "../exemples/exemple-2-thermostat-ventilateur.json?raw";
import exemple3 from "../exemples/exemple-3-reveil-lever-de-soleil.json?raw";

const VERSION = __VERSION_EAO__;
const DISPONIBLES = new Set(["pre-etude", "pieces", "schema", "carte", "cnc", "montage", "programmation", "boitier"]);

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

function $(selecteur: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(selecteur);
  if (!el) throw new Error(`Élément manquant : ${selecteur}`);
  return el;
}

/** Encadré « Comment ça marche ? » d'une étape, replié par défaut. */
/** Bouton « Réinitialiser » d'une étape (deux clics : le second confirme). */
function boutonReinit(id: EtapeReinitialisable, n: number): string {
  return `<div class="reinit"><button class="btn discret" type="button" data-reinit="${id}" data-n="${n}">Réinitialiser l'étape ${n} et les suivantes</button></div>`;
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
      afficherProjet();
      preEtude?.rendre();
      pieces?.rendre();
      schema?.rendre();
      carte?.rendre();
      cnc?.rendre();
  montage?.rendre();
  programmation?.rendre();
      boitier?.rendre();
      afficherMessages([], [], `Étape ${n} et suivantes réinitialisées : tout ce qu'elles avaient produit est effacé du projet. Les étapes précédentes sont gardées.`);
      document.getElementById(`titre-${b.dataset.reinit}`)?.scrollIntoView({ block: "start" });
    });
  }
}

function aide(id: string): string {
  const m = MODULES.find((x) => x.id === id);
  if (!m) return "";
  return `
    <details class="aide" data-aide="${m.id}">
      <summary>Comment ça marche ?</summary>
      <ol>${m.aide.map((a) => `<li>${echapper(a)}</li>`).join("")}</ol>
    </details>`;
}

function gabarit(): string {
  const etapes = MODULES.map(
    (m) => `
      <li class="etape" data-etape="${m.id}">
        <header>
          <div class="titre"><span class="num" aria-hidden="true">${m.numero}</span><h3>${echapper(m.titre)}</h3></div>
          ${DISPONIBLES.has(m.id) ? `<a class="puce ok" href="#titre-${m.id}">Disponible</a>` : `<span class="puce none" title="Livré par la ${echapper(m.phase)} du plan">À venir</span>`}
        </header>
        <p>${echapper(m.resume)}</p>
        <div class="astuce"><b>Astuce :</b> ${echapper(m.astuce)}</div>
        <ul class="controles" aria-label="Contrôles avant de passer à la suite">
          ${m.controles.map((c) => `<li>${echapper(c)}</li>`).join("")}
        </ul>
        ${DISPONIBLES.has(m.id) ? "" : aide(m.id)}
      </li>`,
  ).join("");

  return `
  <div class="wrap">
    <header class="hero">
      <div class="hero-haut">
        <p class="eyebrow">Fablab-Riviera · Électronique assistée par ordinateur</p>
        <span class="version" title="Version du logiciel (numéro de la dernière mise à jour)">${VERSION}</span>
      </div>
      <h1>Créer une carte électronique</h1>
      <div class="hero-guide">
        <p class="lead">Décris ce que ta carte doit faire avec tes mots. Le logiciel t'accompagne jusqu'au schéma, à la gravure sur la CNC du Fablab, à la soudure et au programme.</p>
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
      <div><b>Mode navigateur.</b> Tout fonctionne dans cette page. Les résultats sont fonctionnels mais <b>à vérifier</b> : une check-list t'accompagne à chaque étape.</div>
    </div>

    <section class="bloc" aria-labelledby="titre-projet">
      <h2 id="titre-projet">Ton projet</h2>
      <p class="intro">Ton projet tient dans un seul fichier <code>.json</code>. Enregistre-le sur ton ordinateur pour le reprendre plus tard ou le montrer à un·e animateur·ice.</p>
      <div class="panneau">
        <form class="ligne" id="form-nouveau">
          <label class="champ"><span>Nom de la carte</span><input type="text" id="titre" name="titre" maxlength="120" placeholder="Par exemple : veilleuse qui s'allume la nuit" autocomplete="off" /></label>
          <button class="btn" type="submit">Nouveau projet</button>
        </form>
        <label class="case"><input type="checkbox" id="pc-atelier" /> <span>Calculer sur le PC de l'atelier quand il répond (mode robuste : contrôle exact, G-code Wegstr). Sinon, tout se fait dans cette page.</span></label>
        <div class="ligne">
          <span class="fichier"><span class="btn discret" aria-hidden="true">Ouvrir un fichier</span><input type="file" id="ouvrir" accept="application/json,.json" aria-label="Ouvrir un fichier de projet" /></span>
          <button class="btn discret" type="button" id="exemple-1" title="Pile 9 V, résistance, LED : rempli jusqu'à l'étape 6 Montage et tests">Exemple simple : témoin LED</button>
          <button class="btn discret" type="button" id="exemple-2" title="NTC, barres de LED, seuil réglable, ventilateur 5 V : rempli jusqu'à l'étape 6 Montage et tests">Exemple intermédiaire : thermostat</button>
          <button class="btn discret" type="button" id="exemple-3" title="Arduino Nano, horloge DS3231, afficheur 4 chiffres, ruban LED WS2812B, boutons et buzzer : rempli jusqu'à l'étape 6, à programmer à l'étape 7">Exemple Arduino : réveil lever de soleil</button>
          <button class="btn discret" type="button" id="enregistrer" disabled>Enregistrer</button>
        </div>
        <div class="messages" id="messages" aria-live="polite"></div>
        <div id="resume"></div>
      </div>
    </section>

    <section class="bloc" aria-labelledby="titre-pre-etude">
      <h2 id="titre-pre-etude">Étape 1 · Pré-étude</h2>
      ${boutonReinit("pre-etude", 1)}
      <p class="intro">Réponds aux questions avec tes mots. Tes réponses forment déjà le cahier des charges ; Claude peut ensuite le relire, te poser les questions qui manquent et le compléter.</p>
      ${aide("pre-etude")}
      <div id="pre-etude"></div>
    </section>

    <section class="bloc" aria-labelledby="titre-pieces">
      <h2 id="titre-pieces">Étape 2 · Recherche de pièces</h2>
      ${boutonReinit("pieces", 2)}
      <p class="intro">D'abord ce qu'on a dans les tiroirs du Fablab, ensuite ce qu'il faut commander. Chaque pièce garde son tiroir pour que tu la retrouves.</p>
      ${aide("pieces")}
      <div id="pieces"></div>
    </section>

    <section class="bloc" aria-labelledby="titre-schema">
      <h2 id="titre-schema">Étape 3 · Schéma électronique</h2>
      ${boutonReinit("schema", 3)}
      <p class="intro">Claude relie les pièces entre elles ; la page contrôle les liaisons et dessine le schéma. Rien n'est gravé tant que le schéma n'a pas été relu.</p>
      ${aide("schema")}
      <div id="schema"></div>
    </section>

    <section class="bloc" aria-labelledby="titre-carte">
      <h2 id="titre-carte">Étape 4 · Carte et Gerber</h2>
      ${boutonReinit("carte", 4)}
      <p class="intro">La page place les composants, trace les pistes côté cuivre (en double face si besoin) et prépare les fichiers Gerber. Imprime la carte à l'échelle 1 avant de graver.</p>
      ${aide("carte")}
      <div id="carte"></div>
    </section>

    <section class="bloc" aria-labelledby="titre-cnc">
      <h2 id="titre-cnc">Étape 5 · G-code pour la Wegstr</h2>
      ${boutonReinit("cnc", 5)}
      <p class="intro">La page calcule le G-code de la fraiseuse avec les réglages déjà éprouvés à l'atelier : isolation, perçages (un fichier par foret), détourage. L'IA n'écrit jamais le G-code. Tu es guidé·e fichier par fichier.</p>
      ${aide("cnc")}
      <div id="cnc"></div>
    </section>

    <section class="bloc" aria-labelledby="titre-montage">
      <h2 id="titre-montage">Étape 6 · Montage et tests</h2>
      ${boutonReinit("montage", 6)}
      <p class="intro">La page te donne l'ordre de soudure, les fils à câbler, les contrôles au multimètre avant de brancher, puis les tests de ta carte. Pour le 230 V, un membre expérimenté valide le contrôle avant la première mise sous tension.</p>
      ${aide("montage")}
      <div id="montage"></div>
    </section>

    <section class="bloc" aria-labelledby="titre-programmation">
      <h2 id="titre-programmation">Étape 7 · Programmation</h2>
      ${boutonReinit("programmation", 7)}
      <p class="intro">La page lit les broches de ta carte sur le schéma et te donne un premier programme de test. Claude écrit ensuite le programme complet à partir de ta pré-étude ; tu le téléverses avec l'IDE Arduino et tu testes les fonctions une par une.</p>
      ${aide("programmation")}
      <div id="programmation"></div>
    </section>

    <section class="bloc" aria-labelledby="titre-boitier">
      <h2 id="titre-boitier">Étape 8 · Boîtier</h2>
      ${boutonReinit("boitier", 8)}
      <p class="intro">Tu choisis : imprimer un boîtier en 3D ou en acheter un. Pour l'impression, tu mesures d'abord ta carte montée ; la page dessine ensuite un boîtier simple aux angles arrondis, tu places écran, boutons et prises sur l'esquisse, et la page calcule le fichier 3MF (fond et couvercle vissé sur inserts laiton).</p>
      ${aide("boitier")}
      <div id="boitier"></div>
    </section>

    <section class="bloc" aria-labelledby="titre-etapes">
      <h2 id="titre-etapes">Les étapes</h2>
      <p class="intro">Chaque étape s'ouvrira au fil du développement. En mode confirmé, tu vois directement la check-list de contrôle.</p>
      <ol class="etapes">${etapes}</ol>
    </section>

    <footer class="pied">
      <span>Fablab-Riviera · EAO ${VERSION}</span>
      <span>Contenu sous licence <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.fr" rel="license">CC BY-SA 4.0</a> · code sous licence MIT</span>
      <span><a href="https://github.com/WyssFlorian/Fablab-Riviera-EAO">Code source</a></span>
    </footer>
  </div>`;
}

function appliquerMode(m: Mode): void {
  mode = m;
  document.body.dataset.mode = m;
  ecrireMode(m);
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="mode"]')) r.checked = r.value === m;
  if (projet) projet.meta.mode = m;
  preEtude?.rendre();
  pieces?.rendre();
  schema?.rendre();
  carte?.rendre();
  cnc?.rendre();
  montage?.rendre();
  programmation?.rendre();
  boitier?.rendre();
}

function afficherMessages(erreurs: string[], avertissements: string[], succes?: string): void {
  const zone = $("#messages");
  const blocs: string[] = [];
  if (succes) blocs.push(`<div class="message succes">${echapper(succes)}</div>`);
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

function afficherProjet(): void {
  const zone = $("#resume");
  const bouton = $("#enregistrer") as HTMLButtonElement;
  bouton.disabled = !projet;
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
  ecrireBrouillon(ecrireProjet(p));
  pieces?.rafraichir();
  schema?.rafraichir();
  carte?.rafraichir();
  cnc?.rafraichir();
  montage?.rafraichir();
  programmation?.rafraichir();
  boitier?.rafraichir();
}

function ouvrirTexte(texte: string, origine: string): void {
  const r = lireProjet(texte);
  if (!r.valide || !r.projet) {
    afficherMessages(r.erreurs, []);
    return;
  }
  projet = r.projet;
  // les exigences secteur suivent la détection actuelle (un ancien fichier peut en garder à tort)
  appliquerSecuriteSecteur(projet);
  appliquerMode(mode);
  afficherMessages([], r.avertissements, `${origine} : « ${projet.meta.titre} » est ouvert.`);
  afficherProjet();
  preEtude?.rendre();
}

async function telecharger(): Promise<void> {
  if (!projet) return;
  const r = await enregistrerFichier(nomFichier(projet), ecrireProjet(projet), "application/json");
  if (r) afficherMessages([r], []);
}

async function verifierServices(): Promise<void> {
  const puceMoteur = $("#etat-moteur");
  const bandeau = $("#bandeau-moteur");

  const moteur = await lireEtatMoteur();
  if (moteur.disponible) {
    puceMoteur.className = "puce ok";
    puceMoteur.textContent = "Moteur robuste : disponible";
    bandeau.className = "bandeau robuste";
    bandeau.innerHTML =
      "<div><b>Mode robuste.</b> Le PC de l'atelier est connecté : contrôle exact de la carte, G-code Wegstr et netlist KiCad (SKiDL) y sont calculés.</div>";
  } else {
    puceMoteur.className = "puce info";
    puceMoteur.textContent = "Moteur : navigateur";
    puceMoteur.title = moteur.detail;
  }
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
    projet = creerProjet(champ.value, mode);
    if (($("#pc-atelier") as HTMLInputElement).checked) projet.meta.pc_atelier = true;
    champ.value = "";
    afficherMessages([], [], `Projet « ${projet.meta.titre} » créé. Réponds maintenant aux questions de la pré-étude.`);
    afficherProjet();
    preEtude?.rendre();
    pieces?.rendre();
    schema?.rendre();
    carte?.rendre();
    cnc?.rendre();
  montage?.rendre();
  programmation?.rendre();
  boitier?.rendre();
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
    afficherProjet();
    carte?.rendre();
    cnc?.rendre();
  montage?.rendre();
  programmation?.rendre();
  boitier?.rendre();
  });

  $("#exemple-1").addEventListener("click", () => ouvrirTexte(exemple1, "Exemple"));
  $("#exemple-2").addEventListener("click", () => ouvrirTexte(exemple2, "Exemple"));
  $("#exemple-3").addEventListener("click", () => ouvrirTexte(exemple3, "Exemple"));
  $("#enregistrer").addEventListener("click", () => void telecharger());
  // liens « Compléter la fiche » des cotes à vérifier (dessins d'implantation, boîtier) : fenêtre de l'étape 2
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[href^='#completer-']");
    const ref = a && refDuLien(a.getAttribute("href") ?? "");
    if (!ref) return;
    e.preventDefault();
    pieces?.ouvrirComplement(ref);
  });

  const brouillon = lireBrouillon();
  if (brouillon) {
    const r = lireProjet(brouillon);
    if (r.valide && r.projet) {
      projet = r.projet;
      afficherProjet();
    }
  }

  preEtude = new PreEtude($("#pre-etude"), { projet: () => projet, mode: () => mode, modifie: afficherProjet });
  pieces = new Pieces($("#pieces"), inventaireFablab as Inventaire, { projet: () => projet, etatIA: () => preEtude!.voieIA(), modifie: afficherProjet });
  schema = new Schema($("#schema"), { projet: () => projet, etatIA: () => preEtude!.voieIA(), modifie: afficherProjet });
  carte = new Carte($("#carte"), { projet: () => projet, etatIA: () => preEtude!.voieIA(), modifie: afficherProjet });
  cnc = new CNC($("#cnc"), { projet: () => projet, modifie: afficherProjet });
  montage = new Montage($("#montage"), (inventaireFablab as Inventaire).composants, { projet: () => projet, etatIA: () => preEtude!.voieIA(), modifie: afficherProjet });
  programmation = new Programmation($("#programmation"), { projet: () => projet, etatIA: () => preEtude!.voieIA(), modifie: afficherProjet });
  boitier = new BoitierUI($("#boitier"), { projet: () => projet, etatIA: () => preEtude!.voieIA(), modifie: afficherProjet });
  void preEtude.demarrer().then(() => {
    pieces?.rendre();
    schema?.rendre();
    carte?.rendre();
    cnc?.rendre();
  montage?.rendre();
  programmation?.rendre();
  boitier?.rendre();
  });
  pieces.rendre();
  schema.rendre();
  carte.rendre();
  cnc.rendre();
  montage.rendre();
  programmation.rendre();
  boitier.rendre();
  void verifierServices();
  $("#revoir-guide").addEventListener("click", () => ouvrirGuide());
  brancherReinit();
  guidePremiereVisite();
}

demarrer();
