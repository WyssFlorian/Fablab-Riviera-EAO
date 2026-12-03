import "./styles.css";
import { MODULES } from "./modules.ts";
import { creerProjet, ecrireProjet, lireProjet, nomFichier, type Mode, type Projet } from "./lib/projet.ts";
import { lireEtatMoteur, lireEtatRelais } from "./lib/relais.ts";
import { ecrireBrouillon, ecrireMode, lireBrouillon, lireMode } from "./lib/preferences.ts";
import exemple from "../exemples/projet-exemple.json?raw";

const VERSION = "0.1.0";

let projet: Projet | null = null;
let mode: Mode = lireMode();

function echapper(texte: string): string {
  return texte.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function $(selecteur: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(selecteur);
  if (!el) throw new Error(`Élément manquant : ${selecteur}`);
  return el;
}

function gabarit(): string {
  const etapes = MODULES.map(
    (m) => `
      <li class="etape" data-etape="${m.id}">
        <header>
          <div class="titre"><span class="num" aria-hidden="true">${m.numero}</span><h3>${echapper(m.titre)}</h3></div>
          <span class="puce none" title="Livré par la ${echapper(m.phase)} du plan">À venir</span>
        </header>
        <p>${echapper(m.resume)}</p>
        <div class="astuce"><b>Astuce :</b> ${echapper(m.astuce)}</div>
        <ul class="controles" aria-label="Contrôles avant de passer à la suite">
          ${m.controles.map((c) => `<li>${echapper(c)}</li>`).join("")}
        </ul>
      </li>`,
  ).join("");

  return `
  <div class="wrap">
    <header class="hero">
      <p class="eyebrow">Fablab-Riviera · Électronique assistée par ordinateur</p>
      <h1>Créer une carte électronique</h1>
      <p class="lead">Décris ce que ta carte doit faire avec tes mots. Le logiciel t'accompagne jusqu'au schéma, à la gravure sur la CNC du Fablab, à la soudure et au programme.</p>
    </header>

    <div class="barre">
      <fieldset class="choix-mode" aria-label="Niveau d'accompagnement" style="border:0;padding:0;margin:0">
        <label><input type="radio" name="mode" value="debutant" /><span>Débutant</span></label>
        <label><input type="radio" name="mode" value="confirme" /><span>Confirmé</span></label>
      </fieldset>
      <div class="etats" aria-live="polite">
        <span class="puce none" id="etat-relais">Relais IA : vérification…</span>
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
        <div class="ligne">
          <span class="fichier"><span class="btn discret" aria-hidden="true">Ouvrir un fichier</span><input type="file" id="ouvrir" accept="application/json,.json" aria-label="Ouvrir un fichier de projet" /></span>
          <button class="btn discret" type="button" id="exemple">Charger l'exemple</button>
          <button class="btn discret" type="button" id="enregistrer" disabled>Enregistrer</button>
        </div>
        <div class="messages" id="messages" aria-live="polite"></div>
        <div id="resume"></div>
      </div>
    </section>

    <section class="bloc" aria-labelledby="titre-etapes">
      <h2 id="titre-etapes">Les étapes</h2>
      <p class="intro">Chaque étape s'ouvrira au fil du développement. En mode confirmé, tu vois directement la check-list de contrôle.</p>
      <ol class="etapes">${etapes}</ol>
    </section>

    <footer class="pied">
      <span>Fablab-Riviera · EAO version ${VERSION}</span>
      <span>Contenu sous licence <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.fr" rel="license">CC BY-SA 4.0</a></span>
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
  const date = new Date(p.meta.modifie_le).toLocaleDateString("fr-CH", { day: "numeric", month: "long", year: "numeric" });
  zone.innerHTML = `
    <dl class="resume" id="resume-projet">
      <div><dt>Carte</dt><dd>${echapper(p.meta.titre)}</dd></div>
      <div><dt>Modifié le</dt><dd>${echapper(date)}</dd></div>
      <div><dt>Composants</dt><dd>${p.composants.length}</dd></div>
      <div><dt>Connexions</dt><dd>${p.netlist.nets.length}</dd></div>
      <div><dt>Faces</dt><dd>${p.carte.faces === 1 ? "Simple face" : "Double face"}</dd></div>
    </dl>`;
  ecrireBrouillon(ecrireProjet(p));
}

function ouvrirTexte(texte: string, origine: string): void {
  const r = lireProjet(texte);
  if (!r.valide || !r.projet) {
    afficherMessages(r.erreurs, []);
    return;
  }
  projet = r.projet;
  appliquerMode(mode);
  afficherMessages([], r.avertissements, `${origine} : « ${projet.meta.titre} » est ouvert.`);
  afficherProjet();
}

function telecharger(): void {
  if (!projet) return;
  const blob = new Blob([ecrireProjet(projet)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nomFichier(projet);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function verifierServices(): Promise<void> {
  const puceRelais = $("#etat-relais");
  const puceMoteur = $("#etat-moteur");
  const bandeau = $("#bandeau-moteur");

  const relais = await lireEtatRelais();
  if (relais.etat === "non_configure") {
    puceRelais.className = "puce none";
    puceRelais.textContent = "Relais IA : pas encore configuré";
  } else if (relais.etat === "hors_ligne") {
    puceRelais.className = "puce bad";
    puceRelais.textContent = "Relais IA : hors ligne";
    puceRelais.title = relais.detail;
  } else {
    puceRelais.className = relais.iaConfiguree ? "puce ok" : "puce warn";
    puceRelais.textContent = relais.iaConfiguree ? "Relais IA : prêt" : "Relais IA : clé manquante";
  }

  const moteur = await lireEtatMoteur();
  if (moteur.disponible) {
    puceMoteur.className = "puce ok";
    puceMoteur.textContent = "Moteur robuste : disponible";
    bandeau.className = "bandeau robuste";
    bandeau.innerHTML =
      "<div><b>Mode robuste.</b> Le PC du moteur KiCad est connecté : schéma, routage et contrôles passent par KiCad et Freerouting.</div>";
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
    champ.value = "";
    afficherMessages([], [], `Projet « ${projet.meta.titre} » créé. Enregistre-le pour le garder.`);
    afficherProjet();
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

  $("#exemple").addEventListener("click", () => ouvrirTexte(exemple, "Exemple"));
  $("#enregistrer").addEventListener("click", telecharger);

  const brouillon = lireBrouillon();
  if (brouillon) {
    const r = lireProjet(brouillon);
    if (r.valide && r.projet) {
      projet = r.projet;
      afficherProjet();
    }
  }

  void verifierServices();
}

demarrer();
