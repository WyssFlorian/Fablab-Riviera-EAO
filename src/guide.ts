// Guide d'accueil : sept slides courts présentés par Ledo, la mascotte.
// Il s'ouvre tout seul à la première visite (mémorisé dans ce navigateur) et
// se rouvre par le bouton « Revoir le guide » en haut de la page.
import { mascotte, POSES, type Pose } from "./mascotte.ts";
import { lireGuideVu, ecrireGuideVu } from "./lib/preferences.ts";

interface Slide {
  titre: string;
  /** HTML court (texte de confiance, écrit ici). */
  texte: string;
  pose: Pose;
}

export const SLIDES: Slide[] = [
  {
    titre: "Salut, moi c'est Ledo !",
    texte: `<p>Je t'accompagne de ton idée jusqu'à la carte gravée, soudée, programmée et mise en boîtier.</p>
      <p>Tu décris ce que ta carte doit faire <b>avec tes mots</b> : le logiciel s'occupe du reste, étape par étape.</p>`,
    pose: POSES.salut,
  },
  {
    titre: "Débutant ou confirmé",
    texte: `<p><b>Débutant</b> : je t'explique chaque étape, avec des astuces et l'aide de l'étape en cours ouverte.</p>
      <p><b>Confirmé</b> : tu vas droit au but, avec la check-list de contrôle en tête de chaque étape.</p>
      <p>Tu peux changer quand tu veux, en haut de la page.</p>`,
    pose: POSES.explique,
  },
  {
    titre: "Ton projet tient dans un fichier",
    texte: `<p>Donne un nom à ta carte et clique sur <b>Nouveau projet</b>. Tout ton travail tient dans un seul fichier <code>.json</code>.</p>
      <p>Pense à <b>Enregistrer</b> : tu pourras le rouvrir plus tard ou le montrer à un·e animateur·ice. Les trois exemples te montrent un projet rempli jusqu'au boîtier (étape 8), prêt à imprimer.</p>`,
    pose: POSES.pointe,
  },
  {
    titre: "Huit étapes, une barre pour s'y retrouver",
    texte: `<ol class="guide-etapes"><li>Pré-étude : ton besoin en mots</li><li>Pièces : d'abord les tiroirs du Fablab</li><li>Schéma : Claude relie, la page contrôle</li><li>Carte : pistes et fichiers Gerber</li><li>Gravure : G-code pour la Wegstr</li><li>Montage et tests au multimètre</li><li>Programme, s'il y a un Arduino</li><li>Boîtier imprimé ou du commerce</li></ol>
      <p>La barre d'étapes en haut te montre ce qui est fait et t'emmène à l'étape en cours.</p>`,
    pose: POSES.reflechit,
  },
  {
    titre: "Claude t'aide, la page vérifie",
    texte: `<p>Claude propose le cahier des charges, les pièces, le schéma et le programme. La page <b>contrôle</b> chaque réponse et dessine le résultat.</p>
      <p>L'IA ne fabrique jamais le G-code : il est calculé avec les réglages éprouvés de l'atelier.</p>`,
    pose: POSES.explique,
  },
  {
    titre: "Sécurité et vérification",
    texte: `<p>Dans la page, les résultats sont fonctionnels mais <b>à vérifier</b> : une check-list t'accompagne. Le PC de l'atelier, quand il répond, fait un contrôle plus poussé.</p>
      <p>En <b>230 V</b>, un·e membre expérimenté·e contrôle ta carte avant la première mise sous tension.</p>`,
    pose: POSES.prudent,
  },
  {
    titre: "À toi de jouer !",
    texte: `<p>Ouvre l'exemple simple pour voir le chemin complet, ou commence tout de suite ton propre projet.</p>
      <div class="ligne guide-actions"><button class="btn discret" type="button" data-guide="exemple">Ouvrir l'exemple simple</button><button class="btn discret" type="button" data-guide="commencer">Commencer mon projet</button></div>
      <p>Tu peux revoir ce guide à tout moment avec le bouton <b>Revoir le guide</b>.</p>`,
    pose: POSES.bravo,
  },
];

export function ouvrirGuide(): void {
  if (document.querySelector(".fenetre-guide")) return;
  let i = 0;
  /** Action choisie sur le dernier slide, lancée une fois le guide fermé. */
  let suite: (() => void) | null = null;
  const fen = document.createElement("dialog");
  fen.className = "fenetre-inventaire fenetre-guide";
  fen.setAttribute("aria-labelledby", "titre-guide");
  fen.setAttribute("aria-roledescription", "diaporama");
  fen.innerHTML = `
    <div class="fenetre-tete">
      <p class="eyebrow" id="compte-guide" aria-live="polite"></p>
      <button class="btn discret" type="button" data-guide="fermer">Passer le guide</button>
    </div>
    <div class="guide-slide">
      <div class="guide-dessin"></div>
      <div class="guide-texte">
        <h3 id="titre-guide"></h3>
        <div class="guide-corps"></div>
      </div>
    </div>
    <div class="guide-pied">
      <button class="btn discret" type="button" data-guide="precedent">Précédent</button>
      <ol class="guide-points" aria-label="Aller à une page du guide">
        ${SLIDES.map((s, n) => `<li><button type="button" data-aller="${n}" aria-label="Page ${n + 1} : ${s.titre.replace(/"/g, "&quot;")}"></button></li>`).join("")}
      </ol>
      <button class="btn" type="button" data-guide="suivant">Suivant</button>
    </div>`;

  const montrer = (n: number): void => {
    i = Math.max(0, Math.min(SLIDES.length - 1, n));
    const s = SLIDES[i];
    fen.querySelector("#compte-guide")!.textContent = `Guide · ${i + 1} sur ${SLIDES.length}`;
    fen.querySelector(".guide-dessin")!.innerHTML = mascotte(s.pose);
    fen.querySelector("#titre-guide")!.textContent = s.titre;
    fen.querySelector(".guide-corps")!.innerHTML = s.texte;
    (fen.querySelector('[data-guide="precedent"]') as HTMLButtonElement).disabled = i === 0;
    fen.querySelector('[data-guide="suivant"]')!.textContent = i === SLIDES.length - 1 ? "C'est parti !" : "Suivant";
    fen.querySelectorAll<HTMLButtonElement>("[data-aller]").forEach((b, n) => {
      if (n === i) b.setAttribute("aria-current", "step");
      else b.removeAttribute("aria-current");
    });
  };

  fen.addEventListener("click", (ev) => {
    const cible = (ev.target as HTMLElement).closest<HTMLElement>("[data-guide], [data-aller]");
    if (!cible) return;
    if (cible.dataset.aller) return montrer(Number(cible.dataset.aller));
    const action = cible.dataset.guide;
    if (action === "fermer") fen.close();
    else if (action === "exemple") {
      suite = () => document.querySelector<HTMLButtonElement>("#exemple-1")?.click();
      fen.close();
    } else if (action === "commencer") {
      suite = () => {
        const champ = document.querySelector<HTMLInputElement>("#titre");
        champ?.scrollIntoView({ block: "center" });
        champ?.focus();
      };
      fen.close();
    }
    else if (action === "precedent") montrer(i - 1);
    else if (action === "suivant") {
      if (i === SLIDES.length - 1) fen.close();
      else montrer(i + 1);
    }
  });
  fen.addEventListener("keydown", (ev) => {
    if ((ev.target as HTMLElement).matches("input, textarea")) return;
    if (ev.key === "ArrowRight") montrer(i + 1);
    else if (ev.key === "ArrowLeft") montrer(i - 1);
  });
  fen.addEventListener("close", () => {
    ecrireGuideVu();
    fen.remove();
    if (suite) suite();
    else document.querySelector<HTMLElement>("#revoir-guide")?.focus();
  });

  montrer(0);
  document.body.append(fen);
  fen.showModal();
  fen.querySelector<HTMLElement>('[data-guide="suivant"]')!.focus();
}

/** Ouvre le guide à la première visite seulement. */
export function guidePremiereVisite(): void {
  if (!lireGuideVu()) ouvrirGuide();
}
