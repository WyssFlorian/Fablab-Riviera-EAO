// Consignes de placement écrites par le membre dans la description de la forme du boîtier (Florian, 19.12.2026) :
// « U2 en haut au-dessus des LED », « SW1 en dessous du boîtier ». La page les lit pour placer les ouvertures,
// les donne à Claude comme règles à respecter, et signale celles qui ne sont pas tenues.
import type { Composant } from "./projet.ts";

export type FaceConsigne = "avant" | "arriere" | "gauche" | "droite" | "dessus" | "dessous";
/** Côté du boîtier tel que le membre le voit, l'appareil posé devant lui. */
export type Cote = "haut" | "bas" | "devant" | "derriere" | "gauche" | "droite";
export type Sens = "dessus" | "dessous" | "gauche" | "droite";

export interface Consigne {
  /** Phrase de la description d'où vient la consigne. */
  texte: string;
  ref: string;
  /** Côté du boîtier demandé (« en dessous du boîtier » = bas). */
  cote?: Cote;
  /** Position par rapport à d'autres pièces (« au-dessus des LED »), sur la même face qu'elles. */
  relation?: { sens: Sens; cibles: string[]; nom: string };
}

const sansAccents = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Face du boîtier qui correspond à un côté vu par le membre, selon que le boîtier est posé à plat ou debout. */
export function faceDuCote(c: Cote, orientation: "a_plat" | "debout" = "a_plat"): FaceConsigne {
  if (orientation === "debout") return ({ haut: "arriere", bas: "avant", devant: "dessus", derriere: "dessous", gauche: "gauche", droite: "droite" } as const)[c];
  return ({ haut: "dessus", bas: "dessous", devant: "avant", derriere: "arriere", gauche: "gauche", droite: "droite" } as const)[c];
}

const GROUPES: { mot: RegExp; nom: string; est: (c: Composant) => boolean }[] = [
  { mot: /\b(les |des |aux )?led\b|\bdel\b|voyants?|feux\b|lampes?/, nom: "les LED", est: (c) => /\bled\b/i.test(c.designation) && !/ruban|bande|strip|ws28|matrice/i.test(c.designation) },
  { mot: /\b(les |des )?boutons?\b|poussoirs?/, nom: "les boutons", est: (c) => /bouton|poussoir/i.test(c.designation) },
  { mot: /\b(l'|de l')?ecran\b|afficheur/, nom: "l'écran", est: (c) => /[ée]cran|lcd|oled|afficheur|tm1637|max7219/i.test(c.designation) },
];

const RELATIONS: { re: RegExp; sens: Sens }[] = [
  { re: /au[- ]?dessus|plus haut que|par[- ]dessus/, sens: "dessus" },
  { re: /au[- ]?dessous|en[- ]?dessous|plus bas que|sous (les?|la|l'|des?|du)\b/, sens: "dessous" },
  { re: /a gauche/, sens: "gauche" },
  { re: /a droite/, sens: "droite" },
];

const COTES: { re: RegExp; cote: Cote }[] = [
  { re: /(en[- ]?dessous|au[- ]?dessous|sous|en bas|au bas|a la base|sur la base) (du|de la|de l')? ?(boitier|boite|appareil|feu|objet)|\bdessous\b|\bsur la base\b|\bau sol\b/, cote: "bas" },
  { re: /(en haut|au sommet|sur le haut|sur le dessus|au[- ]?dessus) (du|de la|de l')? ?(boitier|boite|appareil|feu|objet)|\bau sommet\b|\bsur le dessus\b|\bsur le couvercle\b/, cote: "haut" },
  { re: /\b(devant|en facade|sur la facade|face avant|a l'avant)\b/, cote: "devant" },
  { re: /\b(derriere|a l'arriere|face arriere|au dos)\b/, cote: "derriere" },
  { re: /\b(cote gauche|flanc gauche|a gauche (du|de la) (boitier|boite|appareil))\b/, cote: "gauche" },
  { re: /\b(cote droit|flanc droit|a droite (du|de la) (boitier|boite|appareil))\b/, cote: "droite" },
];

/** Repère cité dans un bout de texte (U2, SW1, D4…), parmi ceux du projet. */
function refsDans(t: string, refs: string[]): { ref: string; i: number }[] {
  const res: { ref: string; i: number }[] = [];
  for (const r of refs) {
    const m = new RegExp(`(^|[^a-z0-9])${r.toLowerCase()}(?![a-z0-9])`).exec(t);
    if (m) res.push({ ref: r, i: m.index + m[1]!.length });
  }
  return res.sort((a, b) => a.i - b.i);
}

/**
 * Lit les consignes de placement : une phrase (ligne, point ou point-virgule) qui cite un repère du projet
 * et un côté du boîtier ou une position par rapport à d'autres pièces.
 */
export function lireConsignes(texte: string | undefined, composants: Composant[]): Consigne[] {
  if (!texte) return [];
  const refs = composants.map((c) => c.ref).sort((a, b) => b.length - a.length);
  const res: Consigne[] = [];
  for (const brut of texte.split(/[\n.;!?]+/)) {
    const phrase = brut.trim();
    const t = sansAccents(phrase);
    const cites = refsDans(t, refs);
    if (!cites.length) continue;
    const sujet = cites[0]!;
    const apres = t.slice(sujet.i + sujet.ref.length);
    const c: Consigne = { texte: phrase, ref: sujet.ref };
    // relation : « au-dessus des LED », « à gauche de SW1 »
    const rel = RELATIONS.map((r) => ({ r, m: r.re.exec(apres) })).filter((x) => x.m).sort((a, b) => a.m!.index - b.m!.index)[0];
    if (rel) {
      const suite = apres.slice(rel.m!.index + rel.m![0].length);
      const autres = refsDans(suite, refs).map((x) => x.ref).filter((r) => r !== sujet.ref);
      const groupe = !autres.length ? GROUPES.find((g) => g.mot.test(suite)) : undefined;
      const cibles = autres.length ? autres : groupe ? composants.filter((x) => groupe.est(x) && x.ref !== sujet.ref).map((x) => x.ref) : [];
      if (cibles.length) c.relation = { sens: rel.r.sens, cibles, nom: autres.length ? autres.join(", ") : groupe!.nom };
    }
    if (!c.relation) {
      const cote = COTES.find((x) => x.re.test(apres));
      if (cote) c.cote = cote.cote;
    }
    if (c.cote || c.relation) res.push(c);
  }
  return res;
}

/** Consigne en clair, pour l'invite et les messages. */
export function decrireConsigne(c: Consigne): string {
  if (c.relation) {
    const s = { dessus: "au-dessus de", dessous: "en dessous de", gauche: "à gauche de", droite: "à droite de" }[c.relation.sens];
    return `${c.ref} ${s} ${c.relation.nom} (${c.relation.cibles.join(", ")}), sur la même face`;
  }
  const s = { haut: "sur le haut du boîtier", bas: "sous le boîtier (en bas)", devant: "sur la façade (devant)", derriere: "à l'arrière", gauche: "sur le côté gauche", droite: "sur le côté droit" }[c.cote!];
  return `${c.ref} ${s}`;
}
