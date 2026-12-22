// Résumé court d'une étape repliée (Florian, 20.12.2026) : cahier des charges, comptes de pièces,
// schéma, trajet de la fraise, implantation, avancement du montage, code et tests, vue 3D du boîtier.
import type { Etape, Projet } from "./lib/projet.ts";
import type { FicheInventaire } from "./lib/pieces.ts";
import { informationsManquantes } from "./lib/complements.ts";
import { dessinerSchema } from "./lib/dessin-schema.ts";
import { dessinerCarte, dessinerImplantation } from "./lib/dessin-carte.ts";
import { carteProgrammable, controlesProgrammation } from "./lib/programmation.ts";
import { estCoche } from "./lib/schema.ts";
import { apercuSvg } from "./lib/apercu3d.ts";
import { geometrie } from "./lib/boitier.ts";
import { echapper } from "./pre-etude-ui.ts";

export interface OutilsResume {
  fiches: FicheInventaire[];
  /** Trajet de la fraise d'isolation (SVG), vide si la carte n'est pas routée. */
  trajetIsolation: (p: Projet) => string;
  /** Cases cochées de l'étape 6, comptées dans la page (soudure, câblage, contrôles, tests). */
  casesMontage: () => { faites: number; total: number };
}

const pluriel = (n: number, mot: string, motPluriel = `${mot}s`) => `${n} ${n > 1 ? motPluriel : mot}`;
const ligne = (texte: string) => `<p class="resume-ligne">${texte}</p>`;
const vide = (texte: string) => `<p class="note">${echapper(texte)}</p>`;

function couper(t: string, max: number): string {
  const s = t.replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : s;
}

function preEtude(p: Projet): string {
  const b = p.besoins;
  if (!b.description.trim()) return vide("Cahier des charges pas encore rédigé.");
  const c = b.contraintes;
  const contraintes = [
    c.alimentation ?? (c.tension_v ? `${c.tension_v} V` : ""),
    c.largeur_max_mm && c.hauteur_max_mm ? `${c.largeur_max_mm} × ${c.hauteur_max_mm} mm au plus` : "",
    c.faces ? (c.faces === 1 ? "simple face" : "double face") : "",
    c.budget_chf ? `budget ${c.budget_chf} CHF` : "",
  ].filter(Boolean);
  const fonctions = b.fonctions.slice(0, 4);
  return `${ligne(`<b>Besoin :</b> ${echapper(couper(b.description, 220))}`)}
    ${fonctions.length ? `<ul class="resume-liste">${fonctions.map((f) => `<li>${echapper(couper(f, 90))}</li>`).join("")}${b.fonctions.length > 4 ? `<li class="note">et ${b.fonctions.length - 4} autre${b.fonctions.length - 4 > 1 ? "s" : ""} fonction${b.fonctions.length - 4 > 1 ? "s" : ""}</li>` : ""}</ul>` : ""}
    ${contraintes.length ? ligne(`<b>Contraintes :</b> ${echapper(contraintes.join(" · "))}`) : ""}`;
}

function pieces(p: Projet, fiches: FicheInventaire[]): string {
  const cs = p.composants;
  if (!cs.length) return vide("Pas encore de liste de pièces.");
  const parId = new Map(fiches.map((f) => [f.id, f]));
  const stock = cs.filter((c) => c.source === "inventaire").length;
  const commande = cs.filter((c) => c.commande).length;
  const aCommander = cs.filter((c) => c.source !== "inventaire" && !c.commande).length;
  const aCompleter = cs.filter((c) => informationsManquantes(c, c.inventaire_id ? parId.get(c.inventaire_id) : undefined).length).length;
  const chiffre = (n: number, libelle: string, classe = "") => `<li class="${classe}"><b>${n}</b> ${libelle}</li>`;
  return `<ul class="resume-chiffres">
      ${chiffre(cs.length, cs.length > 1 ? "composants utilisés" : "composant utilisé")}
      ${chiffre(stock, "du stock du Fablab")}
      ${chiffre(aCompleter, "à compléter", aCompleter ? "alerte" : "")}
      ${chiffre(commande, "en commande", commande ? "alerte" : "")}
      ${aCommander ? chiffre(aCommander, "à commander", "alerte") : ""}
    </ul>`;
}

function schema(p: Projet): string {
  if (!p.netlist.nets.length) return vide("Pas encore de schéma.");
  return `<div class="resume-dessin schema" aria-label="Schéma électronique (aperçu)">${dessinerSchema(p)}</div>`;
}

function carte(p: Projet, o: OutilsResume): string {
  if (!p.carte.placements.length) return vide("Carte pas encore placée.");
  const trajet = o.trajetIsolation(p);
  if (!trajet)
    return `<div class="resume-dessin">${dessinerCarte(p)}</div>${vide("Carte placée, pas encore routée : le trajet de la fraise apparaîtra une fois les pistes tracées.")}`;
  const faces = p.carte.faces === 2 ? "double face" : "simple face";
  return `<div class="resume-dessin" aria-label="Trajet de la fraise d'isolation">${trajet}</div>
    ${ligne(`<span class="note">Trajet de la fraise d'isolation, vu côté cuivre (miroir) · ${p.carte.largeur_mm} × ${p.carte.hauteur_mm} mm, ${faces}${p.carte.ponts?.length ? `, ${pluriel(p.carte.ponts.length, "pont")} à souder` : ""}.</span>`)}`;
}

function cnc(p: Projet): string {
  if (!p.carte.pistes.length) return vide("Le schéma d'implantation apparaîtra quand la carte sera routée.");
  return `<div class="resume-dessin" aria-label="Schéma d'implantation">${dessinerImplantation(p)}</div>`;
}

function montage(p: Projet, o: OutilsResume): string {
  if (!p.carte.pistes.length) return vide("Le montage commence quand la carte est gravée.");
  const { faites, total } = o.casesMontage();
  const reste = total - faites;
  return `<ul class="resume-chiffres">
      <li><b>${faites} / ${total}</b> étapes de montage et de test faites</li>
      <li class="${reste ? "alerte" : ""}"><b>${reste}</b> à compléter</li>
    </ul>`;
}

function programmation(p: Projet): string {
  if (!carteProgrammable(p)) return vide("Pas de carte programmable : rien à programmer.");
  const tests = controlesProgrammation(p).slice(3);
  const faits = tests.filter((t) => estCoche(p, t, "programmation")).length;
  const code = p.programme?.code ?? "";
  return `${code ? `<textarea class="code resume-code" readonly rows="8" aria-label="Programme de la carte">${echapper(code)}</textarea>` : vide("Pas encore de programme.")}
    <ul class="resume-chiffres"><li class="${tests.length && faits < tests.length ? "alerte" : ""}"><b>${faits} / ${tests.length}</b> tests effectués</li></ul>`;
}

function boitier(p: Projet): string {
  const b = p.boitier;
  if (!b?.choix) return vide("Boîtier pas encore choisi.");
  if (b.choix === "commerce")
    return ligne(`<b>Boîtier du commerce</b>${b.commerce?.reference ? ` : ${echapper(b.commerce.reference)}` : ""}${b.commerce?.lien ? ` · <a href="${echapper(b.commerce.lien)}" target="_blank" rel="noopener">lien</a>` : ""}`);
  if (!b.mesures?.confirme) return vide("Boîtier imprimé : mesures de la carte montée pas encore confirmées.");
  const g = geometrie(p);
  const svg = apercuSvg(
    [
      { volumes: g.fond, couleur: [96, 160, 210] },
      { volumes: g.couvercle, couleur: [190, 200, 210] },
      { volumes: g.socle, couleur: [140, 170, 120] },
    ],
    -35,
    28,
    480,
    300,
    "Vue 3D du boîtier",
  );
  return `<div class="resume-dessin apercu-3d">${svg}</div>`;
}

/** Contenu du résumé d'une étape repliée (le bouton « Déplier l'étape » est ajouté par la page). */
export function resumeEtape(id: Etape, p: Projet | null, o: OutilsResume): string {
  if (!p) return vide("Étape repliée.");
  switch (id) {
    case "pre-etude":
      return preEtude(p);
    case "pieces":
      return pieces(p, o.fiches);
    case "schema":
      return schema(p);
    case "carte":
      return carte(p, o);
    case "cnc":
      return cnc(p);
    case "montage":
      return montage(p, o);
    case "programmation":
      return programmation(p);
    case "boitier":
      return boitier(p);
  }
}
