// Guide d'accueil : une dizaine de slides courts présentés par Ledo, la mascotte.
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
    texte: `<p>Je suis un circuit intégré avec une LED en guise de tête. Je t'accompagne de ton idée jusqu'à la carte gravée, soudée et programmée.</p>
      <p>Tu décris ce que ta carte doit faire <b>avec tes mots</b> : le logiciel s'occupe du reste, étape par étape.</p>`,
    pose: POSES.salut,
  },
  {
    titre: "Débutant ou confirmé",
    texte: `<p><b>Débutant</b> : je t'explique chaque étape avec des astuces.</p>
      <p><b>Confirmé</b> : tu vas droit au but avec des check-lists.</p>
      <p>Tu peux changer quand tu veux, en haut de la page. Chaque étape a aussi un encadré « Comment ça marche ? ».</p>`,
    pose: POSES.explique,
  },
  {
    titre: "Ton projet tient dans un fichier",
    texte: `<p>Donne un nom à ta carte et clique sur <b>Nouveau projet</b>. Tout ton travail tient dans un seul fichier <code>.json</code>.</p>
      <p>Pense à <b>Enregistrer</b> : tu pourras le rouvrir plus tard ou le montrer à un·e animateur·ice. Les deux exemples te montrent un projet complet.</p>`,
    pose: POSES.pointe,
  },
  {
    titre: "1 · Pré-étude",
    texte: `<p>Réponds à une dizaine de questions : ce que la carte fait, comment elle est alimentée, sa taille…</p>
      <p>Claude relit tes réponses, te pose les questions qui manquent et en tire le <b>cahier des charges</b>.</p>`,
    pose: POSES.reflechit,
  },
  {
    titre: "2 · Pièces",
    texte: `<p>On cherche d'abord dans les <b>tiroirs du Fablab</b> : chaque pièce garde son tiroir et sa photo pour que tu la trouves.</p>
      <p>Ce qui manque part dans la liste à commander. <b>Remplacer</b> et <b>Compléter</b> t'aident à ajuster.</p>`,
    pose: POSES.pointe,
  },
  {
    titre: "3 · Schéma",
    texte: `<p>Claude relie les pièces entre elles. La page <b>contrôle</b> chaque liaison et dessine le schéma.</p>
      <p>Relis-le avant de continuer : rien n'est gravé sans schéma relu.</p>`,
    pose: POSES.explique,
  },
  {
    titre: "4 · Carte",
    texte: `<p>La page place les composants et trace les pistes côté cuivre. S'il faut plus de 3 ponts (fils à souder), elle te propose la <b>double face</b>.</p>
      <p>Imprime la carte à l'échelle 1 et pose tes composants dessus avant de graver.</p>`,
    pose: POSES.pointe,
  },
  {
    titre: "5 · Gravure sur la Wegstr",
    texte: `<p>La page calcule le <b>G-code</b> avec les réglages éprouvés à l'atelier : isolation, perçages, détourage.</p>
      <p>Tu es guidé·e fichier par fichier. Refais le zéro Z au palpeur après chaque changement d'outil.</p>`,
    pose: POSES.prudent,
  },
  {
    titre: "6 à 8 · Souder, programmer, emballer",
    texte: `<p><b>Montage et tests</b> : ordre de soudure et contrôles au multimètre avant la première mise sous tension.</p>
      <p><b>Programmation</b> : le code de départ adapté à tes broches. <b>Boîtier</b> : imprimé en 3D ou du commerce.</p>
      <p>Ces étapes arrivent bientôt.</p>`,
    pose: POSES.reflechit,
  },
  {
    titre: "Sécurité et vérification",
    texte: `<p>Dans la page, les résultats sont fonctionnels mais <b>à vérifier</b> : une check-list t'accompagne. Le PC de l'atelier, quand il répond, fait un contrôle plus poussé.</p>
      <p>L'IA ne fabrique jamais le G-code. En <b>230 V</b>, un membre expérimenté contrôle ta carte avant la première mise sous tension.</p>`,
    pose: POSES.prudent,
  },
  {
    titre: "À toi de jouer !",
    texte: `<p>Commence par donner un nom à ta carte, ou ouvre un exemple pour voir le chemin complet.</p>
      <p>Tu peux revoir ce guide à tout moment avec le bouton <b>Revoir le guide</b>.</p>`,
    pose: POSES.bravo,
  },
];

export function ouvrirGuide(): void {
  if (document.querySelector(".fenetre-guide")) return;
  let i = 0;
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
    document.querySelector<HTMLElement>("#revoir-guide")?.focus();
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
