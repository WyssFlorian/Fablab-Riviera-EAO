// Projets sur le secteur 230 V : proposition de séparer en deux (carte basse tension, partie 230 V)
// et de raccorder les appareils à bornes à vis en fil souple plutôt que par une carte.
// Règle de Florian (6.12.2026) : liaison simple ou double → fil souple ; triple ou plus → bornier.
// Une liaison relie des points ; « simple » = 1 fil (2 points), « double » = 2 fils (3 points, deux fils
// sous une même borne à vis), « triple » = 3 fils ou plus (4 points et plus). Confirmé par Florian le 7.12.2026 :
// au plus 2 fils par borne à vis.
import type { Composant, Projet } from "./projet.ts";
import { netsSecteur } from "./carte.ts";
import { concerneSecteur } from "./pre-etude.ts";
import { composantsSchema, estSupport } from "./schema.ts";

/** Appareil 230 V à bornes à vis ou monté en façade : raccordé par des fils, pas soudé sur une carte. */
const A_BORNES = /relais statique|\bSSR\b|contacteur|\bprise\b|\bfiche\b|interrupteur (à bascule|rond|de panneau|à levier secteur|lumineux)|porte-fusible de panneau|bornier de terre|\bwago\b|\blampe\b|\bampoule\b|\bplaque\b|r[ée]sistance chauffante|\bmoteur\b|ventilateur 230|transformateur (de|sur) (rail|panneau)|bo[iî]tier rail|disjoncteur|embase (secteur|IEC|C1[34])/i;

export function aBornesAVis(c: Composant): boolean {
  return A_BORNES.test(c.designation) && !/pour circuit imprim[ée]|\bCI\b|\bPCB\b/i.test(c.designation);
}

export interface Liaison230 {
  net: string;
  points: string[];
  fils: number;
  mode: "fil souple" | "bornier";
}

export interface Plan230 {
  /** Pièces de la carte basse tension. */
  basseTension: string[];
  /** Pièces soudées sur la carte 230 V (porte-fusible pour CI, transformateur pour CI, varistance…). */
  carte230: string[];
  /** Appareils 230 V à bornes à vis : hors carte, câblés en fil souple. */
  horsCarte: string[];
  /** Pièces à cheval sur les deux parties (relais, relais statique, transformateur) : le point de séparation. */
  passerelles: string[];
  liaisons: Liaison230[];
}

/** Proposition pour un projet secteur, ou rien si le projet ne touche pas au 230 V ou n'a pas encore de schéma. */
export function plan230(p: Projet): Plan230 | undefined {
  if (!concerneSecteur(p) || !p.netlist.nets.length) return undefined;
  const secteur = netsSecteur(p);
  if (!secteur.size) return undefined;
  const nets = new Map<string, Set<string>>();
  for (const n of p.netlist.nets) for (const x of n.connexions) nets.set(x.ref, (nets.get(x.ref) ?? new Set()).add(n.nom));
  const plan: Plan230 = { basseTension: [], carte230: [], horsCarte: [], passerelles: [], liaisons: [] };
  for (const c of composantsSchema(p)) {
    if (estSupport(c)) continue;
    const ns = [...(nets.get(c.ref) ?? [])];
    if (!ns.length) continue;
    const haut = ns.filter((n) => secteur.has(n)).length;
    if (!haut) plan.basseTension.push(c.ref);
    else if (haut < ns.length) plan.passerelles.push(c.ref);
    else if (aBornesAVis(c)) plan.horsCarte.push(c.ref);
    else plan.carte230.push(c.ref);
  }
  const hors = new Set([...plan.horsCarte, ...plan.passerelles.filter((r) => aBornesAVis(p.composants.find((c) => c.ref === r)!))]);
  for (const n of p.netlist.nets) {
    if (!secteur.has(n.nom)) continue;
    const points = n.connexions.map((x) => `${x.ref}.${x.broche}`);
    // une liaison entre appareils à bornes à vis seulement n'a pas besoin de carte
    if (!n.connexions.every((x) => hors.has(x.ref))) continue;
    const fils = Math.max(points.length - 1, 0);
    plan.liaisons.push({ net: n.nom, points, fils, mode: fils <= 2 ? "fil souple" : "bornier" });
  }
  return plan;
}

const listeEt = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} et ${l[l.length - 1]}`);

/** Texte de la proposition, pour l'affichage et pour l'invite. */
export function textePlan230(p: Projet, plan: Plan230): string[] {
  const nom = (r: string) => {
    const c = p.composants.find((x) => x.ref === r);
    return c ? `${r} (${c.designation})` : r;
  };
  const l: string[] = [];
  if (plan.basseTension.length) l.push(`Carte basse tension : ${plan.basseTension.map(nom).join(", ")}.`);
  if (plan.carte230.length) l.push(`Carte 230 V, séparée : ${plan.carte230.map(nom).join(", ")}.`);
  if (plan.passerelles.length) l.push(`À cheval sur les deux (la séparation passe par leur isolement) : ${plan.passerelles.map(nom).join(", ")}.`);
  if (plan.horsCarte.length) l.push(`Appareils à bornes à vis, hors carte : ${plan.horsCarte.map(nom).join(", ")}.`);
  for (const x of plan.liaisons)
    l.push(
      x.mode === "fil souple"
        ? `${x.net} : fil souple direct entre ${listeEt(x.points)} (${x.fils} fil${x.fils > 1 ? "s" : ""}, pas de carte, au plus 2 fils par borne).`
        : `${x.net} : ${x.points.length} raccords, ajoute un bornier à vis au pas de 5 mm (ou une borne de connexion type Wago) au lieu d'une carte.`,
    );
  return l;
}

const echap = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Bloc HTML « Proposition 230 V » pour les étapes 3 et 4 (vide si le projet ne touche pas au secteur). */
export function blocPlan230(p: Projet): string {
  const plan = plan230(p);
  if (!plan) return "";
  return `<div class="plan230" data-r="plan230">
    <h4>Proposition 230 V : deux parties séparées</h4>
    <p class="note">La partie secteur reste à part de la basse tension. Les appareils à bornes à vis (relais statique, prise, interrupteur de panneau…) se raccordent en fil souple quand une liaison ne relie que 2 ou 3 bornes ; dès 4 bornes, un bornier au pas de 5 mm (jamais plus de 2 fils sous une borne à vis). Sur la carte 230 V, les pistes restent à 3 mm ou plus les unes des autres partout où c'est possible, et l'étape 5 propose un fraisage d'isolement : la fraise enlève le cuivre sur 3 mm autour des pistes du secteur, contre les courts-circuits. Proposition calculée par la page, à confirmer avec un·e animateur·ice.</p>
    <ul class="liste">${textePlan230(p, plan).map((l) => `<li>${echap(l)}</li>`).join("")}</ul>
  </div>`;
}
