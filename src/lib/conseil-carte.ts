// Claude conseille le placement : il voit la carte (composants, liaisons, problèmes) et propose
// une position pour chaque composant. La page re-route ensuite et recontrôle : Claude ne trace jamais les pistes.
import type { Projet } from "./projet.ts";
import { composantsCarte, composantsPlaces, indexNets, netsCarte, netsSecteur, raccordsFils, placerComposant, regles, arrondi, formatCarte, trousFixation, TROU_FIXATION } from "./carte.ts";
import { choisirEmpreinte } from "./empreintes.ts";
import { controlerDRC } from "./drc.ts";
import { extraireJSON } from "./pieces.ts";

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Pièces déportées par fils : à dire à Claude pour qu'il ne les place pas sur la carte. */
function texteFils(p: Projet): string[] {
  const r = raccordsFils(p);
  if (!r.groupes.length) return [];
  return [
    "",
    "Pièces reliées par des fils, HORS de la carte (choix de la personne) : ne les place pas. Leurs fils arrivent sur un bornier au bord de la carte :",
    ...r.groupes.map((g) => `- ${g.refs.join(", ")} → ${[g.bornier, ...g.connecteurs].filter(Boolean).join(", ") || "aucune liaison vers la carte"}`),
  ];
}

export function construireInviteCarte(p: Projet): string {
  const r = regles(p);
  const places = new Map(composantsPlaces(p).map((q) => [q.c.ref, q]));
  const composants = composantsCarte(p).map((c) => {
    const e = choisirEmpreinte(c);
    const b = placerComposant(c, 0, 0, 0, new Map(), e).boite;
    const q = places.get(c.ref);
    return {
      ref: c.ref,
      designation: [c.designation, c.valeur].filter(Boolean).join(" "),
      empreinte: e.nom,
      taille_mm: [r1(b.x1 - b.x0), r1(b.y1 - b.y0)],
      position_actuelle: q ? { x: r1((q.boite.x0 + q.boite.x1) / 2), y: r1((q.boite.y0 + q.boite.y1) / 2), rotation: q.rotation } : undefined,
    };
  });
  const problemes = controlerDRC(p).map((d) => d.message);
  const secteur = [...netsSecteur(p)];
  return [
    "Tu aides un·e membre du Fablab-Riviera (Suisse romande) à placer les composants d'une carte simple face gravée à la fraiseuse CNC. Les composants sont traversants, côté dessus ; les pistes sont toutes côté dessous, sans via.",
    "Réponds en français de Suisse romande, au tutoiement, en écriture inclusive avec le point médian.",
    "",
    "But : un placement qui permet de router toutes les liaisons en simple face, avec des pistes courtes et le moins de ponts (fils à souder) possible.",
    "Règles :",
    `- Coordonnées en mm, origine en bas à gauche de la carte, y vers le haut. Tu donnes le CENTRE de chaque composant et sa rotation (0, 90, 180 ou 270, sens trigonométrique).`,
    `- Les composants ne se touchent pas : laisse au moins 2,5 mm entre leurs encombrements, et ${r.marge_bord_mm + 1} mm jusqu'au bord.`,
    "- Connecteurs, borniers et fusible au bord de la carte. Condensateur de découplage tout près des broches d'alimentation du circuit intégré.",
    "- Pense au routage simple face : deux liaisons ne peuvent pas se croiser. Aligne les composants dans le sens de leurs liaisons.",
    secteur.length
      ? `- Secteur 230 V (nets ${secteur.join(", ")}) : regroupe la partie secteur d'un côté de la carte, au moins ${r.ecart_secteur_mm} mm de toute autre piste ; sur une carte 230 V, garde ${r.ecart_secteur_mm} mm entre toutes les pistes partout où c'est possible ; borniers au pas de 5 mm. Explique-le.`
      : "",
    formatCarte(p).auto
      ? `- Format de carte automatique : la page découpe la carte à ${formatCarte(p).marge} mm des composants. Vise un placement compact, sans surface vide.`
      : "- La taille de la carte est fixée par la personne : ne la change pas.",
    p.carte.trous_fixation
      ? `- Trous de fixation de 3,1 mm aux 4 coins (centre à ${TROU_FIXATION.bord} mm des bords) : garde libres les coins de l'ensemble des composants, la place d'une tête de vis de ${TROU_FIXATION.tete} mm.${trousFixation(p).length ? ` Positions actuelles : ${trousFixation(p).map((t) => `(${r1(t.x)}, ${r1(t.y)})`).join(", ")}.` : ""}`
      : "",
    "",
    `Carte actuelle : ${p.carte.largeur_mm ?? "?"} × ${p.carte.hauteur_mm ?? "?"} mm. Contraintes du cahier des charges : ${JSON.stringify(p.besoins.contraintes)}`,
    "",
    "Composants (taille à rotation 0, largeur × hauteur) :",
    JSON.stringify(composants),
    "",
    "Liaisons (nets) :",
    netsCarte(p).filter((n) => n.connexions.length).map((n) => `${n.nom} (${n.classe ?? "signal"}) : ${n.connexions.map((x) => `${x.ref}.${x.broche}`).join(" ")}`).join("\n"),
    ...texteFils(p),
    "",
    problemes.length ? `Problèmes du placement actuel :\n- ${problemes.slice(0, 20).join("\n- ")}` : "Le placement actuel n'a pas de problème signalé.",
    "",
    "Ta réponse : quelques phrases d'explication, puis un seul bloc ```json exactement dans cette forme :",
    "```json",
    JSON.stringify({ largeur_mm: 40, hauteur_mm: 30, placements: [{ ref: "U1", x: 20, y: 15, rotation: 0 }], conseils: ["Conseil pour la personne"] }, null, 2),
    "```",
  ]
    .filter((l) => l !== "")
    .join("\n");
}

export interface PropositionCarte {
  largeur?: number;
  hauteur?: number;
  placements: Projet["carte"]["placements"];
  conseils: string[];
}

export function lireReponseCarte(texte: string, p: Projet): { ok: boolean; proposition?: PropositionCarte; explication: string; erreurs: string[] } {
  const r = extraireJSON(texte);
  if (r.erreur) return { ok: false, explication: r.explication, erreurs: [r.erreur.replace("liste de pièces", "proposition de placement")] };
  const o = (r.valeur ?? {}) as Record<string, unknown>;
  const comps = new Map(composantsCarte(p).map((c) => [c.ref, c]));
  const netDe = indexNets(p);
  const nombre = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined);
  const placements: PropositionCarte["placements"] = [];
  const vus = new Set<string>();
  for (const x of Array.isArray(o.placements) ? o.placements : []) {
    const q = (x ?? {}) as Record<string, unknown>;
    const ref = String(q.ref ?? "").toUpperCase();
    const c = comps.get(ref);
    const cx = nombre(q.x);
    const cy = nombre(q.y);
    if (!c || cx === undefined || cy === undefined || vus.has(ref)) continue;
    vus.add(ref);
    const rot = ((Math.round((nombre(q.rotation) ?? 0) / 90) * 90) % 360 + 360) % 360;
    // Claude donne le centre : on calcule la position de la pastille 1.
    const b = placerComposant(c, 0, 0, rot, netDe).boite;
    placements.push({ ref, x: arrondi(cx - (b.x0 + b.x1) / 2, 0.001), y: arrondi(cy - (b.y0 + b.y1) / 2, 0.001), rotation: rot });
  }
  const manquants = [...comps.keys()].filter((k) => !vus.has(k));
  if (!placements.length) return { ok: false, explication: r.explication, erreurs: ["La proposition ne place aucun composant connu."] };
  if (manquants.length) return { ok: false, explication: r.explication, erreurs: [`La proposition oublie ${manquants.join(", ")}. Redemande à Claude de placer tous les composants.`] };
  const dim = (v: unknown) => {
    const n = nombre(v);
    return n !== undefined && n >= 10 && n <= 300 ? n : undefined;
  };
  const conseils = (Array.isArray(o.conseils) ? o.conseils : []).filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, 10).map((x) => x.trim().slice(0, 500));
  const proposition: PropositionCarte = { placements, conseils };
  const l = dim(o.largeur_mm);
  const h = dim(o.hauteur_mm);
  if (l) proposition.largeur = l;
  if (h) proposition.hauteur = h;
  return { ok: true, proposition, explication: r.explication, erreurs: [] };
}
