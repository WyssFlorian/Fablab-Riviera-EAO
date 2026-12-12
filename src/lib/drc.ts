// Contrôle des règles de conception (DRC), calculé exactement sur la géométrie de la carte.
import type { Projet } from "./projet.ts";
import { composantsCarte, composantsPlaces, largeurNet, pastillesPonts, netsSecteur, regles } from "./carte.ts";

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

export function distSegments(a: P, b: P, c: P, d: P): number {
  if (seCroisent(a, b, c, d)) return 0;
  return Math.min(distPointSegment(a, c, d), distPointSegment(b, c, d), distPointSegment(c, a, b), distPointSegment(d, a, b));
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
  for (let i = 0; i < pads.length; i++)
    for (let j = i + 1; j < pads.length; j++) {
      const a = pads[i]!;
      const b = pads[j]!;
      if (a.net && a.net === b.net) continue;
      const e = ecart(a.net, b.net);
      const d = Math.hypot(a.x - b.x, a.y - b.y) - a.diametre / 2 - b.diametre / 2;
      if (d < e - tol)
        signaler(`pp${a.ref}${a.n}${b.ref}${b.n}`, { niveau: "erreur", message: `Pastilles ${a.ref}.${a.broche ?? a.n} et ${b.ref}.${b.broche ?? b.n} trop proches : ${f1(Math.max(0, d))} mm au lieu de ${f1(e)} mm.`, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
  for (const s of segs)
    for (const q of pads) {
      if (q.net === s.net) continue;
      const e = ecart(s.net, q.net);
      const d = distPointSegment([q.x, q.y], s.a, s.b) - q.diametre / 2 - s.w / 2;
      if (d < e - tol) signaler(`sp${s.net}${q.ref}${q.n}`, { niveau: "erreur", message: `Piste ${s.net} trop près de la pastille ${q.ref}.${q.broche ?? q.n} : ${f1(Math.max(0, d))} mm au lieu de ${f1(e)} mm.`, x: q.x, y: q.y });
    }
  for (let i = 0; i < segs.length; i++)
    for (let j = i + 1; j < segs.length; j++) {
      const a = segs[i]!;
      const b = segs[j]!;
      if (a.net === b.net || a.face !== b.face) continue; // deux faces : isolées par l'époxy
      const e = ecart(a.net, b.net);
      const d = distSegments(a.a, a.b, b.a, b.b) - a.w / 2 - b.w / 2;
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
