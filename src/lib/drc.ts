// Contrôle des règles de conception (DRC), calculé exactement sur la géométrie de la carte.
import type { Projet } from "./projet.ts";
import { composantsCarte, composantsPlaces, largeurNet, pastillesPonts, netsSecteur, regles, TROU_FIXATION, trousFixation, type PastillePlacee } from "./carte.ts";

export interface PointDRC {
  niveau: "erreur" | "avertissement";
  message: string;
  /** Position à marquer sur l'aperçu (mm). */
  x?: number;
  y?: number;
}

type P = [number, number];

function distPointSegment(p: P, a: P, b: P): number {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const l = vx * vx + vy * vy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l)) : 0;
  return Math.hypot(a[0] + t * vx - p[0], a[1] + t * vy - p[1]);
}

function orient(a: P, b: P, c: P): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function seCroisent(a: P, b: P, c: P, d: P): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0));
}

/** Distance au centre de P du point de la piste le plus proche de la pastille q. */
function pointLePlusProche(s: { a: P; b: P }, q: { x: number; y: number }, Pc: { x: number; y: number }): number {
  const vx = s.b[0] - s.a[0];
  const vy = s.b[1] - s.a[1];
  const l = vx * vx + vy * vy;
  const t = l ? Math.max(0, Math.min(1, ((q.x - s.a[0]) * vx + (q.y - s.a[1]) * vy) / l)) : 0;
  return Math.hypot(s.a[0] + t * vx - Pc.x, s.a[1] + t * vy - Pc.y);
}

export function distSegments(a: P, b: P, c: P, d: P): number {
  if (seCroisent(a, b, c, d)) return 0;
  return Math.min(distPointSegment(a, c, d), distPointSegment(b, c, d), distPointSegment(c, a, b), distPointSegment(d, a, b));
}

/**
 * Morceaux d'une piste qui ne sont pas entièrement dans une pastille de son net (piste de demi-largeur w/2 contenue
 * dans le disque de la pastille). Vide si la piste est tout entière sous ses pastilles.
 */
export function horsPastilles(s: { net: string; w: number; a: P; b: P }, pads: readonly { net?: string; x: number; y: number; diametre: number }[]): [P, P][] {
  const vx = s.b[0] - s.a[0];
  const vy = s.b[1] - s.a[1];
  const l2 = vx * vx + vy * vy;
  const couverts: [number, number][] = [];
  for (const q of pads) {
    if (q.net !== s.net) continue;
    const rho = q.diametre / 2 - s.w / 2;
    if (rho <= 0) continue;
    const ox = s.a[0] - q.x;
    const oy = s.a[1] - q.y;
    if (!l2) {
      if (ox * ox + oy * oy <= rho * rho) return [];
      continue;
    }
    // |o + t v|² ≤ ρ²  →  l2 t² + 2 (o·v) t + |o|² − ρ² ≤ 0
    const bq = ox * vx + oy * vy;
    const disc = bq * bq - l2 * (ox * ox + oy * oy - rho * rho);
    if (disc <= 0) continue;
    const rac = Math.sqrt(disc);
    const t0 = Math.max(0, (-bq - rac) / l2);
    const t1 = Math.min(1, (-bq + rac) / l2);
    if (t1 > t0) couverts.push([t0, t1]);
  }
  couverts.sort((x, y) => x[0] - y[0]);
  const res: [P, P][] = [];
  const pt = (t: number): P => [s.a[0] + t * vx, s.a[1] + t * vy];
  let t = 0;
  for (const [t0, t1] of couverts) {
    if (t0 > t + 1e-9) res.push([pt(t), pt(t0)]);
    t = Math.max(t, t1);
  }
  if (t < 1 - 1e-9 || (!l2 && !couverts.length)) res.push([pt(t), s.b]);
  return res;
}

interface Segment {
  net: string;
  face: "dessus" | "dessous";
  w: number;
  a: P;
  b: P;
}

const f1 = (v: number) => v.toLocaleString("fr-CH", { maximumFractionDigits: 2 });

export function controlerDRC(p: Projet): PointDRC[] {
  const res: PointDRC[] = [];
  const r = regles(p);
  const W = p.carte.largeur_mm ?? 0;
  const H = p.carte.hauteur_mm ?? 0;
  const places = composantsPlaces(p);
  const pads = [...places.flatMap((c) => c.pastilles), ...pastillesPonts(p)];
  const secteur = netsSecteur(p);
  const ecart = (a?: string, b?: string) => (secteur.has(a ?? "") || secteur.has(b ?? "") ? r.ecart_secteur_mm : r.ecart_mm);
  const segs: Segment[] = p.carte.pistes.flatMap((t) => t.points.slice(1).map((pt, i) => ({ net: t.net, face: t.face ?? "dessous", w: t.largeur_mm, a: t.points[i] as P, b: pt as P })));
  const tol = 1e-3;

  const nonPlaces = composantsCarte(p).filter((c) => !places.some((q) => q.c.ref === c.ref));
  if (nonPlaces.length) res.push({ niveau: "erreur", message: `Composants pas encore placés : ${nonPlaces.map((c) => c.ref).join(", ")}.` });
  if (!W || !H) return [...res, { niveau: "erreur", message: "La carte n'a pas encore de dimensions." }];

  // composants dans la carte et sans chevauchement
  for (const q of places) {
    const b = q.boite;
    if (b.x0 < -tol || b.y0 < -tol || b.x1 > W + tol || b.y1 > H + tol) res.push({ niveau: "erreur", message: `${q.c.ref} dépasse du bord de la carte.`, x: q.x, y: q.y });
  }
  for (let i = 0; i < places.length; i++)
    for (let j = i + 1; j < places.length; j++) {
      const a = places[i]!.boite;
      const b = places[j]!.boite;
      if (a.x0 < b.x1 - tol && b.x0 < a.x1 - tol && a.y0 < b.y1 - tol && b.y0 < a.y1 - tol)
        res.push({ niveau: "avertissement", message: `${places[i]!.c.ref} et ${places[j]!.c.ref} se chevauchent.`, x: (Math.max(a.x0, b.x0) + Math.min(a.x1, b.x1)) / 2, y: (Math.max(a.y0, b.y0) + Math.min(a.y1, b.y1)) / 2 });
    }

  // marge au bord
  const bord = r.marge_bord_mm;
  for (const q of pads) {
    const m = Math.min(q.x, q.y, W - q.x, H - q.y) - q.diametre / 2;
    if (m < bord - tol) res.push({ niveau: "erreur", message: `${q.ref} : une pastille est à ${f1(Math.max(0, m))} mm du bord (minimum ${f1(bord)} mm).`, x: q.x, y: q.y });
  }
  for (const s of segs) {
    for (const pt of [s.a, s.b]) {
      const m = Math.min(pt[0], pt[1], W - pt[0], H - pt[1]) - s.w / 2;
      if (m < bord - tol) {
        res.push({ niveau: "erreur", message: `Piste ${s.net} trop près du bord de la carte.`, x: pt[0], y: pt[1] });
        break;
      }
    }
  }

  // trous de fixation : la tête de vis (métal) ne touche ni composant ni cuivre
  const tete = TROU_FIXATION.tete / 2;
  const trous = trousFixation(p);
  if (trous.length && Math.min(W, H) < 2 * (TROU_FIXATION.bord + tete)) res.push({ niveau: "erreur", message: `Carte trop petite pour 4 trous de fixation (minimum ${f1(2 * (TROU_FIXATION.bord + tete))} mm de côté).` });
  for (const t of trous) {
    const c: P = [t.x, t.y];
    for (const q of places) {
      const b = q.boite;
      if (Math.hypot(Math.max(b.x0 - t.x, 0, t.x - b.x1), Math.max(b.y0 - t.y, 0, t.y - b.y1)) < tete - tol) res.push({ niveau: "erreur", message: `${q.c.ref} gêne la vis d'un trou de fixation : ajuste la carte ou refais le placement.`, x: t.x, y: t.y });
    }
    for (const q of pads)
      if (Math.hypot(q.x - t.x, q.y - t.y) - q.diametre / 2 < tete + ecart(q.net) - tol) res.push({ niveau: "erreur", message: `Pastille ${q.ref}.${q.broche ?? q.n} trop près d'un trou de fixation (tête de vis Ø ${TROU_FIXATION.tete} mm).`, x: t.x, y: t.y });
    for (const net of new Set(segs.filter((s) => distPointSegment(c, s.a, s.b) - s.w / 2 < tete + ecart(s.net) - tol).map((s) => s.net))) res.push({ niveau: "erreur", message: `Piste ${net} trop près d'un trou de fixation (tête de vis Ø ${TROU_FIXATION.tete} mm).`, x: t.x, y: t.y });
  }

  const { largeur_max_mm: Wmax, hauteur_max_mm: Hmax } = p.besoins.contraintes;
  if ((Wmax && W > Wmax + tol) || (Hmax && H > Hmax + tol)) res.push({ niveau: "avertissement", message: `La carte (${f1(W)} × ${f1(H)} mm) dépasse la taille maximale du cahier des charges (${Wmax ? f1(Wmax) : "?"} × ${Hmax ? f1(Hmax) : "?"} mm).` });

  // largeurs
  const largeurs = new Map<string, number>();
  for (const t of p.carte.pistes) {
    const min = largeurs.get(t.net) ?? largeurNet(t.net, p, r, secteur);
    largeurs.set(t.net, min);
    if (t.largeur_mm < min - tol) res.push({ niveau: "avertissement", message: `Piste ${t.net} : ${f1(t.largeur_mm)} mm, moins que les ${f1(min)} mm prévus.`, x: t.points[0]![0], y: t.points[0]![1] });
  }

  // écarts entre cuivres de nets différents
  const deja = new Set<string>();
  const signaler = (cle: string, pt: PointDRC) => {
    if (deja.has(cle)) return;
    deja.add(cle);
    res.push(pt);
  };
  // Deux pastilles d'une même pièce : leur écart vient du pas de la pièce (2,54 mm, bornier 5 mm, relais…), pas du
  // routage. On ne le compte pas comme une erreur (Florian, 20.12.2026) : au secteur, l'écart entre les bornes d'une
  // pièce prévue pour le 230 V est celui du fabricant ; en basse tension, on signale seulement une pièce dont les
  // pastilles restent plus serrées que l'écart de gravure, pour contrôler l'isolement après la gravure.
  const serrees = new Map<string, number>();
  for (let i = 0; i < pads.length; i++)
    for (let j = i + 1; j < pads.length; j++) {
      const a = pads[i]!;
      const b = pads[j]!;
      if (a.net && a.net === b.net) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y) - a.diametre / 2 - b.diametre / 2;
      if (a.ref === b.ref) {
        if (d < r.ecart_mm - tol) serrees.set(a.ref, Math.min(serrees.get(a.ref) ?? Infinity, d));
        continue;
      }
      const e = ecart(a.net, b.net);
      if (d < e - tol)
        signaler(`pp${a.ref}${a.n}${b.ref}${b.n}`, { niveau: "erreur", message: `Pastilles ${a.ref}.${a.broche ?? a.n} et ${b.ref}.${b.broche ?? b.n} trop proches : ${f1(Math.max(0, d))} mm au lieu de ${f1(e)} mm.`, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
  for (const [ref, d] of serrees) {
    const q = places.find((c) => c.c.ref === ref);
    res.push({ niveau: "avertissement", message: `${ref} : pastilles écartées de ${f1(Math.max(0, d))} mm seulement (pas de la pièce), moins que les ${f1(r.ecart_mm)} mm de gravure. Contrôle l'isolement entre ses pattes après la gravure.`, x: q?.x, y: q?.y });
  }
  // La partie d'une piste couverte par une pastille de son net est du cuivre de la pastille : son écart est déjà
  // celui de la pastille (contrôlé ci-dessus). On ne mesure que la piste hors de ses pastilles.
  const ouvertes = segs.map((s) => horsPastilles(s, pads));
  // Piste qui arrive sur une patte d'une pièce, à côté d'une autre patte de la même pièce : près de sa pastille,
  // elle ne peut pas être plus loin de la voisine que sa pastille ne l'est (pas de la pièce). On accepte alors
  // l'écart entre les deux pastilles, seulement dans la zone d'arrivée (à moins de l'écart demandé de la pastille).
  const arriveeEntrePattes = (s: Segment, q: PastillePlacee, d: number, e: number) =>
    pads.some((P) => {
      if (P.ref !== q.ref || P.net !== s.net) return false;
      const ecartPattes = Math.hypot(P.x - q.x, P.y - q.y) - P.diametre / 2 - q.diametre / 2;
      return d >= Math.min(e, ecartPattes) - tol && distPointSegment([P.x, P.y], s.a, s.b) <= P.diametre / 2 + s.w / 2 + tol && pointLePlusProche(s, q, P) <= P.diametre / 2 + e + s.w / 2;
    });
  segs.forEach((s, k) => {
    if (!ouvertes[k]!.length) return;
    for (const q of pads) {
      if (q.net === s.net) continue;
      const e = ecart(s.net, q.net);
      const d = Math.min(...ouvertes[k]!.map(([a, b]) => distPointSegment([q.x, q.y], a, b))) - q.diametre / 2 - s.w / 2;
      if (d < e - tol && !arriveeEntrePattes(s, q, d, e)) signaler(`sp${s.net}${q.ref}${q.n}`, { niveau: "erreur", message: `Piste ${s.net} trop près de la pastille ${q.ref}.${q.broche ?? q.n} : ${f1(Math.max(0, d))} mm au lieu de ${f1(e)} mm.`, x: q.x, y: q.y });
    }
  });
  for (let i = 0; i < segs.length; i++)
    for (let j = i + 1; j < segs.length; j++) {
      const a = segs[i]!;
      const b = segs[j]!;
      if (a.net === b.net || a.face !== b.face) continue; // deux faces : isolées par l'époxy
      const e = ecart(a.net, b.net);
      const d = Math.min(Infinity, ...ouvertes[i]!.flatMap(([p1, p2]) => ouvertes[j]!.map(([p3, p4]) => distSegments(p1, p2, p3, p4)))) - a.w / 2 - b.w / 2;
      if (d < e - tol) {
        const [k1, k2] = [a.net, b.net].sort();
        signaler(`ss${k1}|${k2}`, { niveau: "erreur", message: `Pistes ${a.net} et ${b.net} trop proches : ${f1(Math.max(0, d))} mm au lieu de ${f1(e)} mm.`, x: (a.a[0] + b.a[0]) / 2, y: (a.a[1] + b.a[1]) / 2 });
      }
    }

  // chaque broche reliée a-t-elle sa pastille ? (empreinte trop petite pour la pièce)
  const avecPastille = new Set(pads.filter((x) => x.broche).map((x) => `${x.ref}:${x.broche}`));
  const posees = new Set(places.map((c) => c.c.ref));
  for (const n of p.netlist.nets)
    for (const x of n.connexions)
      if (posees.has(x.ref) && !avecPastille.has(`${x.ref}:${x.broche}`))
        res.push({ niveau: "erreur", message: `${x.ref}.${x.broche} (net ${n.nom}) n'a pas de pastille : l'empreinte ne correspond pas à la pièce.` });

  // chaque net est-il entièrement relié ? (pastilles, pistes et ponts ; les faces se rejoignent aux pastilles traversantes)
  for (const net of new Set(pads.filter((x) => x.net).map((x) => x.net!))) {
    const ps = pads.filter((x) => x.net === net);
    if (ps.length < 2) continue;
    const ss = segs.filter((s) => s.net === net);
    const n = ps.length + ss.length;
    const parent = Array.from({ length: n }, (_, i) => i);
    const racine = (i: number): number => (parent[i] === i ? i : (parent[i] = racine(parent[i]!)));
    const unir = (a: number, b: number) => (parent[racine(a)] = racine(b));
    ss.forEach((s, i) => {
      ps.forEach((q, k) => {
        if (distPointSegment([q.x, q.y], s.a, s.b) <= q.diametre / 2 + s.w / 2 + tol) unir(ps.length + i, k);
      });
      ss.forEach((t, k) => {
        if (k > i && s.face === t.face && distSegments(s.a, s.b, t.a, t.b) <= (s.w + t.w) / 2 + tol) unir(ps.length + i, ps.length + k);
      });
    });
    for (const pont of p.carte.ponts ?? []) {
      if (pont.net !== net) continue;
      const ia = ps.findIndex((q) => Math.hypot(q.x - pont.de[0], q.y - pont.de[1]) <= q.diametre / 2 + tol);
      const ib = ps.findIndex((q) => Math.hypot(q.x - pont.a[0], q.y - pont.a[1]) <= q.diametre / 2 + tol);
      if (ia >= 0 && ib >= 0) unir(ia, ib);
    }
    const groupes = new Set(ps.map((_, k) => racine(k)));
    if (groupes.size > 1) {
      const seul = ps.find((_, k) => racine(k) !== racine(0))!;
      res.push({ niveau: "erreur", message: `Le net ${net} n'est pas entièrement relié (${groupes.size} morceaux), par exemple ${seul.ref}.${seul.broche ?? seul.n}.`, x: seul.x, y: seul.y });
    }
  }

  if (p.carte.faces === 1 && segs.some((s) => s.face === "dessus"))
    res.push({ niveau: "erreur", message: "Carte simple face, mais des pistes sont côté composants : refais le routage." });

  for (const pont of p.carte.ponts ?? [])
    res.push({ niveau: "avertissement", message: `Pont à souder côté composants (fil isolé) pour ${pont.net}, longueur ${f1(Math.hypot(pont.a[0] - pont.de[0], pont.a[1] - pont.de[1]))} mm.`, x: (pont.de[0] + pont.a[0]) / 2, y: (pont.de[1] + pont.a[1]) / 2 });

  const approx = places.filter((q) => q.empreinte.approx);
  if (approx.length) res.push({ niveau: "avertissement", message: `Empreintes supposées, à vérifier avec la pièce en main : ${approx.map((q) => `${q.c.ref} (${q.empreinte.nom})`).join(", ")}.` });
  return res;
}
