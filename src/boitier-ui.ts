// Interface de l'étape 8 : boîtier imprimé en 3D (ou du commerce) pour la carte montée.
import type { Projet } from "./lib/projet.ts";
import { estCoche } from "./lib/schema.ts";
import {
  alertesBoitier,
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
  fichierBoitier,
  geometrie,
  initialiserBoitier,
  INSERTS,
  materielBoitier,
  MESURES_OK,
  mesuresParDefaut,
  nomFichierBoitier,
  ouverturesAVerifier,
  ouverturesDecoupees,
  reperesAVerifier,
  reproposerOuvertures,
  SORTIES,
  tailleFace,
  versBoite,
  zonePermise,
  type Boitier,
  type Cotes,
  type FaceBoitier,
  type Ouverture,
  type Sortie,
} from "./lib/boitier.ts";
import { apercuSvg } from "./lib/apercu3d.ts";
import { zip } from "./lib/maillage.ts";
import { dansArtefact } from "./lib/ia.ts";
import { enregistrerFichier } from "./lib/telechargement.ts";
import { echapper } from "./dialogue-ia.ts";
import { listeAVerifier } from "./a-verifier-ui.ts";
import { lienCompleter } from "./lib/a-verifier.ts";

export interface LienBoitier {
  projet(): Projet | null;
  modifie(): void;
}

const ETAPE = "boitier" as const;
const n1 = (x: number) => String(Math.round(x * 10) / 10).replace(".", ",");

export class BoitierUI {
  private azimut = -35;
  private eclate = true;
  private choisie: number | null = null;
  private garderAffichage = false;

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
        <p class="note">Un boîtier imprimé est fait sur mesure : la page le dessine d'après ta carte montée. Un boîtier du commerce est plus rapide si tu en trouves un à la bonne taille ; tu perces ensuite les ouvertures toi-même.</p>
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
    if (!m.confirme) {
      parties.push(`<p class="message avertissement">Mesure d'abord ta carte montée et coche la case : ${choix === "imprime" ? "la forme et l'esquisse du boîtier" : "les dimensions du boîtier à acheter"} apparaissent ensuite.</p>`);
      this.racine.innerHTML = parties.join("");
      this.brancher(p);
      return;
    }
    const bt = initialiserBoitier(p);
    if (choix === "commerce") parties.push(this.partieCommerce(p, bt));
    else parties.push(this.partieForme(bt), this.partieEsquisse(p, bt), this.partieApercu(p, bt));
    const ctrl = controlesBoitier(p).filter((c) => choix === "imprime" || !/imprim|insert|Aperçu|appuis/.test(c));
    parties.push(`
      <div class="panneau" id="boitier-controles">
        <h3>${choix === "imprime" ? "6" : "4"}. Contrôles</h3>
        <ul class="verifs montage">${ctrl.map((c) => this.caseCoche(p, c)).join("")}</ul>
      </div>`);
    this.racine.innerHTML = parties.join("");
    this.brancher(p);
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
        <p class="note">Ajoute la place des pièces de façade (écran, boutons) sous le couvercle si elles passent au-dessus de la carte. Pour fixer la carte : entretoises adhésives ou à visser (à confirmer selon le boîtier).</p>
        <div class="ligne">
          <label class="champ"><span>Référence du boîtier</span><input type="text" data-commerce="reference" value="${echapper(b.commerce?.reference ?? "")}" maxlength="120" /></label>
          <label class="champ"><span>Lien de l'article</span><input type="url" data-commerce="lien" value="${echapper(b.commerce?.lien ?? "")}" placeholder="https://" /></label>
        </div>
        ${ouv.length ? `<h4>Ouvertures à percer</h4><ul class="liste-simple">${ouv.map((o) => `<li>${echapper(o.nom)} : ${o.forme === "rond" ? `trou Ø ${n1(o.largeur_mm)} mm` : o.forme === "grille" ? `grille de trous Ø 2 mm sur ${n1(o.largeur_mm)} mm` : `découpe ${n1(o.largeur_mm)} × ${n1(o.hauteur_mm)} mm`}${o.sortie ? ` (${o.sortie === "presse_etoupe" ? "presse-étoupe" : o.sortie === "connecteur" ? "connecteur à visser" : "encoche en haut de la paroi"})` : ""}, ${FACES.find((f) => f.id === o.face)!.nom.toLowerCase()}</li>`).join("")}</ul><p class="note">Cotes courantes, à vérifier au pied à coulisse sur tes pièces avant de percer.</p>` : ""}
      </div>`;
  }

  private partieForme(b: Boitier): string {
    const ins = b.insert?.vis ?? "M3";
    return `
      <div class="panneau" id="boitier-forme">
        <h3>3. Forme du boîtier</h3>
        <div class="ligne">
          <label class="choix"><input type="radio" name="boitier-forme" value="simple" ${b.forme !== "particuliere" ? "checked" : ""}> Boîte simple aux angles arrondis (conseillé)</label>
          <label class="choix"><input type="radio" name="boitier-forme" value="particuliere" ${b.forme === "particuliere" ? "checked" : ""}> Forme particulière</label>
        </div>
        ${b.forme === "particuliere" ? `<label class="champ large"><span>Décris la forme voulue (pupitre incliné, galet, forme d'un objet…)</span><textarea rows="3" data-r="forme-demandee" maxlength="1000">${echapper(b.forme_demandee ?? "")}</textarea></label><p class="note">La page part d'une boîte simple : la forme voulue est à adapter ensuite avec un·e membre (à confirmer).</p>` : ""}
        <details class="reglages-boitier"><summary>Réglages (rayon, parois, inserts, pieds)</summary>
          <div class="ligne grille-cotes">
            <label class="champ court"><span>Rayon des angles (mm)</span><input type="number" step="0.5" min="0" max="20" data-reglage="rayon_mm" value="${b.rayon_mm ?? 4}" /></label>
            <label class="champ court"><span>Épaisseur des parois (mm)</span><input type="number" step="0.2" min="1.2" max="5" data-reglage="paroi_mm" value="${b.paroi_mm ?? 2}" /></label>
            <label class="champ court"><span>Jeu autour de la carte (mm)</span><input type="number" step="0.1" min="0.2" max="3" data-reglage="jeu_mm" value="${b.jeu_mm ?? 0.5}" /></label>
            <label class="champ court"><span>Hauteur intérieure minimale (mm)</span><input type="number" step="1" min="0" max="300" data-reglage="hauteur_interieure_mm" value="${b.hauteur_interieure_mm ?? ""}" placeholder="auto" /></label>
            <label class="champ court"><span>Vis et inserts</span><select data-r="vis">${(Object.keys(INSERTS) as (keyof typeof INSERTS)[]).map((v) => `<option value="${v}" ${v === ins ? "selected" : ""}>${v}</option>`).join("")}</select></label>
            <label class="champ court"><span>Trou de l'insert (mm)</span><input type="number" step="0.1" min="1" max="8" data-insert="trou_mm" value="${b.insert?.trou_mm ?? INSERTS[ins].trou_mm}" /></label>
            <label class="champ court"><span>Pieds</span><select data-r="pieds"><option value="patins" ${b.pieds !== "aucun" ? "selected" : ""}>Logements de patins Ø 10</option><option value="aucun" ${b.pieds === "aucun" ? "selected" : ""}>Aucun</option></select></label>
          </div>
          <p class="note">Insert laiton : trou conseillé par le fabricant de l'insert, à confirmer avec ceux du Fablab (un essai sur un coin imprimé seul évite de rater tout le boîtier).</p>
        </details>
      </div>`;
  }

  private partieEsquisse(p: Projet, b: Boitier): string {
    const k = cotes(p);
    const alertes = alertesBoitier(p);
    const ouv = b.ouvertures ?? [];
    const faces = FACES.filter((f) => f.id !== "dessous" || ouv.some((o) => o.face === "dessous"));
    const verifs = ouverturesAVerifier(p);
    const aVerifier = new Set(verifs.map((x) => x.index));
    return `
      <div class="panneau" id="boitier-esquisse">
        <h3>4. Esquisse : place les ouvertures</h3>
        <p>Boîtier de <b>${n1(k.Lo)} × ${n1(k.Wo)} × ${n1(k.Hfond + k.tc)} mm</b> (intérieur ${n1(k.Lo - 2 * k.t)} × ${n1(k.Wo - 2 * k.t)} × ${n1(k.Hi)} mm). Hauteur fixée par ${echapper(k.hauteurPar)}.</p>
        <p class="note">Fais glisser une ouverture avec la souris ou le doigt, ou change ses cotes dans le tableau (centre de l'ouverture, mm, face vue de l'extérieur depuis son coin bas gauche). Pointillés : la carte ; ronds gris : les vis du couvercle ; zone hachurée : interdite.</p>
        <div class="faces-boitier">${faces.map((f) => this.dessinFace(p, k, b, f.id, f.nom)).join("")}</div>
        <div class="defile-tableau"><table class="sortie ouvertures-boitier">
          <thead><tr><th>Ouverture</th><th>Face</th><th>Forme</th><th>Sortie de câble</th><th>Câble Ø</th><th>Largeur</th><th>Hauteur</th><th>X</th><th>Y</th><th></th></tr></thead>
          <tbody>${ouv.map((o, i) => this.ligneOuverture(o, i, aVerifier.has(i))).join("")}</tbody>
        </table></div>
        <div class="ligne">
          <button class="btn discret" type="button" data-r="ajouter-ouverture">Ajouter une ouverture</button>
          <button class="btn discret" type="button" data-r="reproposer">Reproposer les ouvertures</button>
        </div>
        ${listeAVerifier(verifs)}
        <div class="messages">${alertes.map((a) => `<div class="message avertissement">${echapper(a)}</div>`).join("")}</div>
        <ul class="verifs montage">${this.caseCoche(p, ESQUISSE_OK)}</ul>
      </div>`;
  }

  private ligneOuverture(o: Ouverture, i: number, aVerifier = false): string {
    const sel = (cle: string, options: [string, string][], v: string) => `<select data-ouv="${i}" data-cle="${cle}" aria-label="${cle}">${options.map(([id, nom]) => `<option value="${id}" ${id === v ? "selected" : ""}>${nom}</option>`).join("")}</select>`;
    const num = (cle: keyof Ouverture, v: number) => `<input type="number" inputmode="decimal" step="0.5" data-ouv="${i}" data-cle="${cle}" value="${v}" aria-label="${cle}" />`;
    return `<tr data-ligne="${i}" class="${this.choisie === i ? "choisie" : ""}${aVerifier ? " a-verifier" : ""}">
      <td><input type="text" data-ouv="${i}" data-cle="nom" value="${echapper(o.nom)}" maxlength="120" aria-label="Nom" />${aVerifier && o.ref ? `<a href="${lienCompleter(o.ref)}" class="lien-completer">cotes à vérifier : compléter la fiche de ${echapper(o.ref)}</a>` : ""}</td>
      <td>${sel("face", FACES.map((f) => [f.id, f.nom]), o.face)}</td>
      <td>${sel("forme", [["rond", "Rond"], ["rectangle", "Rectangle"], ["grille", "Grille"]], o.forme)}</td>
      <td>${sel("sortie", [["", "Aucune"], ...SORTIES.map((x): [string, string] => [x.id, x.nom])], o.sortie ?? "")}</td>
      <td>${o.sortie ? num("cable_mm", o.cable_mm ?? CABLE_DEFAUT) : ""}</td>
      <td>${num("largeur_mm", o.largeur_mm)}</td>
      <td>${num("hauteur_mm", o.hauteur_mm)}</td>
      <td>${num("x_mm", o.x_mm)}</td>
      <td>${num("y_mm", o.y_mm)}</td>
      <td><button class="btn discret" type="button" data-supprimer="${i}" aria-label="Supprimer ${echapper(o.nom)}">×</button></td>
    </tr>`;
  }

  /** Une face vue de l'extérieur, en mm (y vers le haut). */
  private dessinFace(p: Projet, k: Cotes, b: Boitier, f: FaceBoitier, nom: string): string {
    const [U, V] = tailleFace(k, f);
    const m = 4;
    const Y = (v: number) => V - v;
    const el: string[] = [];
    const plat = f === "dessus" || f === "dessous";
    el.push(`<rect x="0" y="0" width="${U}" height="${V}" rx="${plat ? k.R : 0}" class="face-fond"/>`);
    if (plat) {
      el.push(`<rect x="${k.t}" y="${k.t}" width="${U - 2 * k.t}" height="${V - 2 * k.t}" rx="${Math.max(0, k.R - k.t)}" class="face-paroi"/>`);
      const [x0, y0] = versBoite(k, 0, k.W);
      const xs = f === "dessous" ? U - x0 - k.L : x0;
      el.push(`<rect x="${xs}" y="${Y(y0 + k.W)}" width="${k.L}" height="${k.W}" class="face-carte"/>`);
      if (f === "dessus") for (const [x, y] of k.postes) el.push(`<circle cx="${x}" cy="${Y(y)}" r="${k.dp / 2}" class="face-vis"/>`);
    } else {
      el.push(`<rect x="0" y="0" width="${k.R + 1}" height="${V}" class="face-interdit"/><rect x="${U - k.R - 1}" y="0" width="${k.R + 1}" height="${V}" class="face-interdit"/>`);
      el.push(`<rect x="0" y="0" width="${U}" height="${2 + 1.5 + 2}" class="face-interdit"/>`);
      el.push(`<line x1="0" x2="${U}" y1="${Y(k.bz + k.e)}" y2="${Y(k.bz + k.e)}" class="face-carte"/>`);
    }
    const coupees = new Set(ouverturesDecoupees(p, f, k));
    const aVerifier = new Set(ouverturesAVerifier(p).map((x) => x.index));
    (b.ouvertures ?? []).forEach((o, i) => {
      if (o.face !== f) return;
      const formes = contoursOuverture(o).map((c) => `<polygon points="${c.map(([u, v]) => `${u.toFixed(2)},${Y(v).toFixed(2)}`).join(" ")}"/>`).join("");
      const [l, h] = encombrement(o);
      el.push(`<g class="ouverture-boitier ${coupees.has(o) ? "" : "refusee"} ${this.choisie === i ? "choisie" : ""} ${aVerifier.has(i) ? "a-verifier" : ""}" data-glisser="${i}" tabindex="0" role="button" aria-label="${echapper(o.nom)}">
        <rect x="${o.x_mm - l / 2 - 1}" y="${Y(o.y_mm) - h / 2 - 1}" width="${l + 2}" height="${h + 2}" class="poignee"/>
        ${o.fixations ? `<rect x="${o.x_mm - l / 2}" y="${Y(o.y_mm) - h / 2}" width="${l}" height="${h}" class="module"/>` : ""}
        ${formes}
        <text x="${o.x_mm}" y="${Y(o.y_mm) - h / 2 - 2}" text-anchor="middle">${echapper(o.ref ?? String(i + 1))}</text>
      </g>`);
    });
    return `<figure class="face-boitier" data-face="${f}"><figcaption>${echapper(nom)} · ${n1(U)} × ${n1(V)} mm</figcaption>
      <svg viewBox="${-m} ${-m - 4} ${U + 2 * m} ${V + 2 * m + 4}" data-face-svg="${f}" data-hauteur="${V}" role="img" aria-label="${echapper(nom)}">${el.join("")}</svg></figure>`;
  }

  private partieApercu(p: Projet, b: Boitier): string {
    const g = geometrie(p);
    const reperes = reperesAVerifier(p, g.cotes);
    const dz = this.eclate ? g.cotes.Hfond * 0.9 + 10 : 0;
    const svg = apercuSvg(
      [
        { volumes: g.fond, couleur: [96, 160, 210] },
        { volumes: g.couvercle, couleur: [190, 200, 210], dz },
        { volumes: reperes.fond, couleur: [217, 115, 13] },
        { volumes: reperes.couvercle, couleur: [217, 115, 13], dz },
      ],
      this.azimut,
      28,
    );
    return `
      <div class="panneau" id="boitier-apercu">
        <h3>5. Aperçu 3D et fichier à imprimer</h3>
        <div class="apercu-3d">${svg}</div>
        ${listeAVerifier(ouverturesAVerifier(p))}
        <div class="ligne">
          <button class="btn discret" type="button" data-r="tourner-g" aria-label="Tourner à gauche">↺ Tourner</button>
          <button class="btn discret" type="button" data-r="tourner-d" aria-label="Tourner à droite">Tourner ↻</button>
          <button class="btn discret" type="button" data-r="eclate">${this.eclate ? "Fermer le couvercle" : "Ouvrir le couvercle"}</button>
        </div>
        <ul class="verifs montage">${this.caseCoche(p, APERCU_OK)}</ul>
        <div class="ligne"><button class="btn" type="button" data-r="telecharger">Télécharger le fichier 3MF (fond et couvercle)</button></div>
        <p class="note" data-r="etat-3mf" aria-live="polite">${dansArtefact() ? "Ici, le fichier arrive dans une archive .zip : ouvre-la, le fichier .3mf est dedans." : ""}</p>
        <h4>À prévoir</h4>
        <ul class="liste-simple">${materielBoitier(p).map((x) => `<li>${echapper(x)}</li>`).join("")}</ul>
        <h4>Impression (à confirmer selon l'imprimante)</h4>
        <ul class="liste-simple">
          <li>${echapper(b.materiau ?? "PETG")}, couche de 0,2 mm, 3 périmètres, remplissage 20 %.</li>
          <li>Le fond s'imprime debout, le couvercle à l'envers (face extérieure sur le plateau) : sans support, sauf grandes ouvertures dans les parois.</li>
          <li>Inserts laiton : pose-les au fer à souder, pointe dédiée, sans forcer ; laisse refroidir avant de visser.</li>
          <li>Montage : patins sous le fond, carte posée sur ses 4 appuis, pièces de façade vissées au couvercle, couvercle vissé. Pour démonter, on dévisse le couvercle et la carte sort.</li>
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
        initialiserBoitier(p).forme = i.value as "simple" | "particuliere";
        this.modifie();
      }),
    );
    q<HTMLTextAreaElement>('[data-r="forme-demandee"]')?.addEventListener("change", (e) => {
      const v = (e.target as HTMLTextAreaElement).value.trim();
      const b = initialiserBoitier(p);
      if (v) b.forme_demandee = v;
      else delete b.forme_demandee;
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
    q<HTMLSelectElement>('[data-r="pieds"]')?.addEventListener("change", (e) => {
      initialiserBoitier(p).pieds = (e.target as HTMLSelectElement).value as "patins" | "aucun";
      this.modifie();
    });
    // tableau des ouvertures
    tous<HTMLInputElement | HTMLSelectElement>("[data-ouv]").forEach((i) =>
      i.addEventListener("change", () => {
        const o = p.boitier?.ouvertures?.[Number(i.dataset.ouv)];
        if (!o) return;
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
    tous<HTMLButtonElement>("[data-supprimer]").forEach((x) =>
      x.addEventListener("click", () => {
        p.boitier?.ouvertures?.splice(Number(x.dataset.supprimer), 1);
        this.choisie = null;
        this.modifie();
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
      this.modifie();
    });
    q('[data-r="reproposer"]')?.addEventListener("click", () => {
      reproposerOuvertures(p);
      this.choisie = null;
      this.modifie();
    });
    this.brancherGlisser(p);
    // aperçu
    q('[data-r="tourner-g"]')?.addEventListener("click", () => {
      this.azimut -= 30;
      this.rendre();
    });
    q('[data-r="tourner-d"]')?.addEventListener("click", () => {
      this.azimut += 30;
      this.rendre();
    });
    q('[data-r="eclate"]')?.addEventListener("click", () => {
      this.eclate = !this.eclate;
      this.rendre();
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

  /** Glisser une ouverture sur sa face (souris, doigt, ou flèches du clavier). */
  private brancherGlisser(p: Projet): void {
    for (const g of this.racine.querySelectorAll<SVGGElement>("[data-glisser]")) {
      const i = Number(g.dataset.glisser);
      const svg = g.closest("svg")!;
      const o = p.boitier?.ouvertures?.[i];
      if (!o) continue;
      const k = cotes(p);
      const borner = (u: number, v: number): [number, number] => {
        const z = zonePermise(k, o);
        return [Math.round(Math.min(Math.max(u, Math.min(z.u0, z.u1)), Math.max(z.u0, z.u1)) * 2) / 2, Math.round(Math.min(Math.max(v, Math.min(z.v0, z.v1)), Math.max(z.v0, z.v1)) * 2) / 2];
      };
      let depart: { x: number; y: number; u: number; v: number } | null = null;
      const enMm = (e: PointerEvent) => {
        const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
        return { x: pt.x, y: pt.y };
      };
      g.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        g.setPointerCapture(e.pointerId);
        const m = enMm(e);
        depart = { x: m.x, y: m.y, u: o.x_mm, v: o.y_mm };
        this.choisie = i;
      });
      g.addEventListener("pointermove", (e) => {
        if (!depart) return;
        const m = enMm(e);
        const [u, v] = borner(depart.u + (m.x - depart.x), depart.v - (m.y - depart.y));
        g.setAttribute("transform", `translate(${u - depart.u} ${-(v - depart.v)})`);
        g.dataset.u = String(u);
        g.dataset.v = String(v);
      });
      const fin = () => {
        if (!depart) return;
        depart = null;
        if (g.dataset.u) {
          o.x_mm = Number(g.dataset.u);
          o.y_mm = Number(g.dataset.v);
        }
        this.modifie();
      };
      g.addEventListener("pointerup", fin);
      g.addEventListener("pointercancel", fin);
      g.addEventListener("keydown", (e) => {
        const d = e.shiftKey ? 5 : 1;
        const pas: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] };
        const s = pas[e.key];
        if (!s) return;
        e.preventDefault();
        [o.x_mm, o.y_mm] = borner(o.x_mm + s[0], o.y_mm + s[1]);
        this.choisie = i;
        this.modifie();
        this.racine.querySelector<SVGGElement>(`[data-glisser="${i}"]`)?.focus();
      });
    }
  }
}
