// Interface de l'étape 5 : G-code pour la CNC Wegstr, calculé par la page avec les réglages éprouvés.
import { ouvertEnConfirme } from "./mode-ui.ts";
import { nomFichier, type Projet } from "./lib/projet.ts";
import { listeAVerifier } from "./a-verifier-ui.ts";
import { empreintesAVerifier } from "./lib/a-verifier.ts";
import { composantsCarte } from "./lib/carte.ts";
import { controlerDRC } from "./lib/drc.ts";
import { CONTROLES_CNC, AVANCE_MAX, dureeMinutes, libelleFichierCnc, fichiersCNC, defautsIsolation, LIMITES_CNC, REGLAGES_CNC, reglagesCNC, reglagesEcartes, reperes, verifierWegstr, type FichierCNC, type ReglagesCNC } from "./lib/gcode.ts";
import { cocher, estCoche } from "./lib/schema.ts";
import { enregistrerFichier } from "./lib/telechargement.ts";
import { echapper } from "./dialogue-ia.ts";
import { dessinerImplantation, echelle1 } from "./lib/dessin-carte.ts";

export interface LienCNC {
  projet(): Projet | null;
  modifie(): void;
}

const CHAMPS: { cle: keyof ReglagesCNC; libelle: string; pas: number }[] = [
  { cle: "v_largeur", libelle: "Largeur de la fraise V au fond (mm)", pas: 0.01 },
  { cle: "iso_z", libelle: "Profondeur d'isolation (mm)", pas: 0.01 },
  { cle: "iso_passes", libelle: "Passes d'isolation", pas: 1 },
  { cle: "avance_xy", libelle: "Avance (mm/min, 170 au plus)", pas: 5 },
  { cle: "percage_z", libelle: "Profondeur de perçage (mm)", pas: 0.1 },
  { cle: "detourage_z", libelle: "Profondeur de détourage (mm)", pas: 0.1 },
];

export { CONTROLES_CNC };

const f1 = (v: number) => v.toLocaleString("fr-CH", { maximumFractionDigits: 2 });
const COULEURS = ["#b3261e", "#1f6f43", "#2f6f9f", "#7a4b00", "#6b3fa0", "#1d1d1b"];

/** Aperçu des trajets d'un fichier, vu du dessus de la machine (X à droite, Y vers l'arrière). */
export function dessinerTrajets(p: Projet, f: FichierCNC, couleur = "#b3261e"): string {
  const W = p.carte.largeur_mm ?? 0;
  const H = p.carte.hauteur_mm ?? 0;
  const m = 8;
  const Y = (y: number) => (H - y).toFixed(3);
  const coupes: string[] = [];
  const trous: string[] = [];
  let x = 0;
  let y = 0;
  let z = 2;
  let trace = "";
  const fermer = () => {
    if (trace) coupes.push(trace);
    trace = "";
  };
  for (const l of f.contenu.split("\n")) {
    const g = /^G([01])\b/.exec(l);
    if (!g) continue;
    const nx = /X(-?[\d.]+)/.exec(l);
    const ny = /Y(-?[\d.]+)/.exec(l);
    const nz = /Z(-?[\d.]+)/.exec(l);
    const X = nx ? Number(nx[1]) : x;
    const Yy = ny ? Number(ny[1]) : y;
    const Z = nz ? Number(nz[1]) : z;
    if (Z < 0 && z >= 0 && X === x && Yy === y) trous.push(`<circle cx="${X.toFixed(3)}" cy="${Y(Yy)}" r="0.35"/>`);
    if (Z < 0 && (X !== x || Yy !== y)) {
      if (!trace) trace = `M${x.toFixed(3)} ${Y(y)}`;
      trace += `L${X.toFixed(3)} ${Y(Yy)}`;
    } else if (Z >= 0) fermer();
    x = X;
    y = Yy;
    z = Z;
  }
  fermer();
  const reps = p.carte.faces === 2 ? reperes(p, reglagesCNC(p)) : [];
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-m} ${-m} ${W + 2 * m} ${H + 2 * m}" role="img" aria-label="Trajets de ${echapper(f.nom)}">` +
    `<rect x="${-m}" y="${-m}" width="${W + 2 * m}" height="${H + 2 * m}" fill="#ffffff"/>` +
    `<rect x="0" y="0" width="${W}" height="${H}" fill="#e6dcc0" stroke="#1d1d1b" stroke-width="0.2"/>` +
    reps.map(([rx, ry]) => `<circle cx="${rx}" cy="${Y(ry)}" r="0.8" fill="none" stroke="#6b6b66" stroke-width="0.2" stroke-dasharray="0.4 0.3"/>`).join("") +
    `<path d="${coupes.join("")}" fill="none" stroke="${couleur}" stroke-width="0.18" stroke-linejoin="round"/>` +
    `<g fill="${couleur}">${trous.join("")}</g>` +
    `<circle cx="0" cy="${Y(0)}" r="0.9" fill="#1d1d1b"/><text x="1.2" y="${(H + 3.2).toFixed(2)}" font-size="2.4" fill="#1d1d1b" font-family="system-ui, sans-serif">X0 Y0</text>` +
    `</svg>`
  );
}

export class CNC {
  private choisi = 0;
  private cle = "";
  private cache: { cle: string; fichiers: FichierCNC[] } | null = null;

  constructor(
    private readonly racine: HTMLElement,
    private readonly lien: LienCNC,
  ) {}

  private fichiers(p: Projet): FichierCNC[] {
    const cle = JSON.stringify([p.carte, p.fabrication.reglages_cnc, p.meta.titre]);
    if (this.cache?.cle !== cle) this.cache = { cle, fichiers: fichiersCNC(p, nomFichier(p).replace(/\.json$/, "")) };
    return this.cache.fichiers;
  }

  /** Trajet de la fraise d'isolation (premier fichier), pour le résumé de l'étape 4 repliée ; vide si la carte n'est pas routée. */
  apercuIsolation(p: Projet): string {
    if (!(p.carte.placements.length && p.carte.largeur_mm && p.carte.hauteur_mm && p.carte.pistes.length && composantsCarte(p).length)) return "";
    const f = this.fichiers(p).find((x) => /isolation/.test(x.nom)) ?? this.fichiers(p)[0];
    return f ? dessinerTrajets(p, f, COULEURS[0]) : "";
  }

  rafraichir(): void {
    const p = this.lien.projet();
    const cle = p ? JSON.stringify([p.carte, p.fabrication.reglages_cnc, p.verifications, p.netlist]) : "";
    if (cle === this.cle) return;
    this.rendre();
  }

  rendre(): void {
    const p = this.lien.projet();
    this.cle = p ? JSON.stringify([p.carte, p.fabrication.reglages_cnc, p.verifications, p.netlist]) : "";
    if (!p) {
      this.racine.innerHTML = `<p class="vide">Crée ou ouvre un projet pour préparer la gravure.</p>`;
      return;
    }
    const routee = !!(p.carte.placements.length && p.carte.largeur_mm && p.carte.hauteur_mm && p.carte.pistes.length && composantsCarte(p).length);
    if (!routee) {
      this.racine.innerHTML = `<p class="note">Le G-code apparaîtra ici quand la carte sera placée et routée (étape 4).</p>`;
      return;
    }
    const erreurs = controlerDRC(p).filter((d) => d.niveau === "erreur");
    const r = reglagesCNC(p);
    const fichiers = this.fichiers(p);
    if (this.choisi >= fichiers.length) this.choisi = 0;
    const double = p.carte.faces === 2 && p.carte.pistes.some((t) => t.face === "dessus");
    const total = fichiers.reduce((s, f) => s + dureeMinutes(f.contenu), 0);
    const problemes = fichiers.flatMap((f) => verifierWegstr(f.contenu, r).map((x) => `${f.nom} : ${x}`));
    const colles = defautsIsolation(p, r);
    const ecartes = reglagesEcartes(p);
    const controles = [CONTROLES_CNC.plaque, CONTROLES_CNC.air, CONTROLES_CNC.surface, ...(double ? [CONTROLES_CNC.goupilles] : []), CONTROLES_CNC.multimetre];
    const f = fichiers[this.choisi]!;

    this.racine.innerHTML = `
      ${erreurs.length ? `<div class="danger" role="alert"><b>${erreurs.length} erreur${erreurs.length > 1 ? "s" : ""} au contrôle DRC.</b> Corrige-les à l'étape 4 avant de graver : le G-code reproduirait l'erreur sur la carte.</div>` : ""}
      ${colles.length ? `<div class="danger" role="alert" id="defauts-isolation"><b>Des pistes resteraient reliées entre elles.</b> La fraise V réglée à ${f1(r.v_largeur)} mm ne passe pas entre : ${echapper(colles.slice(0, 5).map((d) => `${d.a} et ${d.b} (${f1(d.ecart)} mm${double ? `, ${d.face}` : ""})`).join(" ; "))}${colles.length > 5 ? ` ; et ${colles.length - 5} autres` : ""}. Règle une fraise plus fine ou moins profonde, ou augmente l'écart à l'étape 4. Ne grave pas la carte ainsi.</div>` : ""}
      ${ecartes.length ? `<div class="message avertissement" id="reglages-ecartes"><b>Réglages d'usinage hors limites, non utilisés :</b> ${echapper(ecartes.join(" ; "))}.</div>` : ""}
      ${problemes.length ? `<div class="message erreur">Ne lance pas ces fichiers : ${echapper(problemes.slice(0, 5).join(" ; "))}</div>` : ""}
      <details class="panneau avance personnaliser" id="reglages-cnc"${ouvertEnConfirme(!!p.fabrication.reglages_cnc)}>
        <summary><h3>Réglages d'usinage</h3></summary>
        <p class="astuce"><b>Astuce :</b> ces valeurs sont celles qui ont déjà gravé une carte sur la Wegstr de l'atelier (fraise V pour l'isolation, fraise de 1 mm pour le détourage à 120 mm/min, passes de 0,35 mm). Ne les change qu'après un essai sur une chute.</p>
        <div class="ligne regles">
          ${CHAMPS.map((c) => `<label class="champ court"><span>${c.libelle}</span><input type="number" inputmode="decimal" step="${c.pas}" min="${LIMITES_CNC[c.cle].min}" max="${LIMITES_CNC[c.cle].max}" data-cnc="${c.cle}" value="${r[c.cle]}" /></label>`).join("")}
        </div>
        <div class="ligne">
          <button class="btn discret" type="button" data-r="eprouvees" ${p.fabrication.reglages_cnc ? "" : "disabled"}>Revenir aux valeurs éprouvées</button>
        </div>
        <div class="messages" data-r="msg-reglages" aria-live="polite"></div>
      </details>
      <div class="panneau" id="fichiers-cnc">
        <h3>Fichiers à lancer, dans l'ordre</h3>
        <p class="note">${fichiers.length} fichiers, environ ${Math.ceil(total)} min d'usinage en tout. Origine X0 Y0 : coin avant gauche de la carte ; Z0 : surface du cuivre, au palpeur après chaque changement d'outil. Avance jamais au-delà de ${AVANCE_MAX} mm/min.</p>
        ${double ? `<p class="message"><b>Double face.</b> Les deux trous de repère (cercles pointillés) sont sur l'axe de retournement, ${f1(r.repere_marge)} mm devant et derrière la carte. Après les perçages, retourne la plaque de gauche à droite sur deux goupilles de ${f1(r.repere_diametre)} mm (une queue de foret fait l'affaire) : X0 Y0 ne bougent pas. Méthode à confirmer par un premier essai.</p>` : ""}
        <ol class="etapes-cnc">
          ${fichiers
            .map(
              (x, i) => `<li>
              <div class="ligne"><button class="btn discret btn-fichier-cnc" type="button" data-fichier-cnc="${i}">${echapper(libelleFichierCnc(x.nom))}<span class="nom-fichier-cnc">${echapper(x.nom)}</span></button>
              <button class="btn discret" type="button" data-voir="${i}" aria-pressed="${i === this.choisi}">${i === this.choisi ? "Affiché" : "Voir les trajets"}</button></div>
              <p class="note"><b>${echapper(x.outil)}</b> · environ ${Math.max(1, Math.round(dureeMinutes(x.contenu)))} min. ${echapper(x.consigne)}</p></li>`,
            )
            .join("")}
        </ol>
        <div class="messages" data-r="msg-cnc" aria-live="polite"></div>
      </div>
      <div class="panneau">
        <h3>Trajets : ${echapper(f.nom)}</h3>
        <div class="carte-svg" tabindex="0" aria-label="Trajets de la fraise (fais défiler si besoin)">${dessinerTrajets(p, f, COULEURS[this.choisi % COULEURS.length])}</div>
        <p class="note">Vue de dessus de la machine, telle que la plaque est posée : ${/dessus|detourage/.test(f.nom) && double ? "côté composants en haut" : "côté cuivre du dessous en haut, donc la carte apparaît en miroir"}. Point noir : X0 Y0.</p>
      </div>
      <div class="panneau" id="implantation-cnc">
        <h3>Schéma d'implantation</h3>
        <p class="astuce"><b>Astuce :</b> imprime-le à l'échelle 1 et garde-le à côté de la carte gravée : il montre où va chaque pièce, côté composants, avec les repères + / − et la broche 1 (carré).</p>
        <div class="carte-svg" tabindex="0" aria-label="Schéma d'implantation (fais défiler si besoin)">${dessinerImplantation(p)}</div>
        ${listeAVerifier(empreintesAVerifier(p))}
        <div class="ligne"><button class="btn discret" type="button" data-r="implantation-svg">Télécharger le schéma (échelle 1)</button></div>
        <p class="note explication">Les numéros dans l'ordre de montage sont à l'étape 6.</p>
      </div>
      <div class="panneau">
        <h3>Contrôles à la machine</h3>
        <ul class="verifs">${controles
          .map((c) => `<li class="${estCoche(p, c, "cnc") ? "ok" : ""}"><label class="case"><input type="checkbox" data-cocher-cnc="${echapper(c)}" ${estCoche(p, c, "cnc") ? "checked" : ""}/> ${echapper(c)}</label></li>`)
          .join("")}</ul>
      </div>`;

    this.racine.querySelector('[data-r="implantation-svg"]')?.addEventListener("click", async () => {
      msg(await enregistrerFichier(`${nomFichier(p).replace(/\.json$/, "")}-implantation.svg`, echelle1(dessinerImplantation(p)), "image/svg+xml"));
    });
    const msg = (m: string | null) => {
      const z = this.racine.querySelector('[data-r="msg-cnc"]');
      if (z) z.innerHTML = m ? `<div class="message erreur">${echapper(m)}</div>` : "";
    };
    this.racine.querySelectorAll<HTMLButtonElement>("[data-fichier-cnc]").forEach((b) =>
      b.addEventListener("click", async () => {
        const x = fichiers[Number(b.dataset.fichierCnc)]!;
        msg(await enregistrerFichier(x.nom, x.contenu, "text/plain"));
      }),
    );
    this.racine.querySelectorAll<HTMLButtonElement>("[data-voir]").forEach((b) =>
      b.addEventListener("click", () => {
        this.choisi = Number(b.dataset.voir);
        this.rendre();
      }),
    );
    this.racine.querySelectorAll<HTMLInputElement>("[data-cnc]").forEach((i) =>
      i.addEventListener("change", () => {
        const c = CHAMPS.find((x) => x.cle === i.dataset.cnc)!;
        const v = Number(i.value.replace(",", "."));
        const z = this.racine.querySelector('[data-r="msg-reglages"]')!;
        const { min, max } = LIMITES_CNC[c.cle];
        if (!i.value.trim() || !Number.isFinite(v) || v < min || v > max) {
          z.innerHTML = `<div class="message erreur">${echapper(c.libelle)} : entre ${f1(min)} et ${f1(max)}.</div>`;
          return;
        }
        const reglages = { ...(p.fabrication.reglages_cnc ?? {}) };
        if (v === REGLAGES_CNC[c.cle]) delete reglages[c.cle];
        else reglages[c.cle] = v;
        if (Object.keys(reglages).length) p.fabrication.reglages_cnc = reglages;
        else delete p.fabrication.reglages_cnc;
        this.lien.modifie();
        this.rendre();
      }),
    );
    this.racine.querySelector('[data-r="eprouvees"]')?.addEventListener("click", () => {
      delete p.fabrication.reglages_cnc;
      this.lien.modifie();
      this.rendre();
    });
    this.racine.querySelectorAll<HTMLInputElement>("[data-cocher-cnc]").forEach((c) =>
      c.addEventListener("change", () => {
        cocher(p, c.dataset.cocherCnc!, c.checked, "cnc");
        this.lien.modifie();
        this.rendre();
      }),
    );
  }
}

