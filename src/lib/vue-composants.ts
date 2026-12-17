// Vue 3D des composants dans le boîtier (Florian, 13.12.2026) : une fois les prises et les ouvertures placées,
// on voit la carte et ses pièces, les pièces de façade sous le couvercle et dans les parois, et les fils entre
// borniers et pièces posées par fils, pour repérer les collisions et le passage des fils avant d'imprimer.
// Volumes en boîtes simples (encombrement estimé, à confirmer au pied à coulisse).
import type { Projet } from "./projet.ts";
import { estDeporte, raccordsFils } from "./carte.ts";
import {
  affleurante,
  cotes,
  encombrement,
  estPrise,
  geometrie,
  hauteurPiece,
  paroisDe,
  piecesCarte,
  presseurs,
  surelevations,
  versBoite,
  type Cotes,
  type Ouverture,
} from "./boitier.ts";
import { pave, type Maillage, type P3 } from "./maillage.ts";
import type { GroupeApercu } from "./apercu3d.ts";

/** Boîte alignée sur les axes du boîtier (mm). */
export interface Boite {
  ref: string;
  nom: string;
  min: P3;
  max: P3;
}

export interface Fil {
  /** Bornier ou connecteur de la carte. */
  de: string;
  /** Pièce posée par fils. */
  a: string;
  points: P3[];
  /** Longueur conseillée (trajet + 30 % de mou), arrondie au centimètre. */
  longueur_cm: number;
}

export interface VueComposants {
  carte: Boite[];
  facade: Boite[];
  fils: Fil[];
  collisions: string[];
  /** Fils qui passent sur une pièce de la carte : à faire courir à côté, avec du mou. */
  passages: string[];
}

const JEU = 0.3;

const boite = (ref: string, nom: string, a: P3, b: P3): Boite => ({
  ref,
  nom,
  min: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])],
  max: [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])],
});

function touche(a: Boite, b: Boite, jeu = JEU): boolean {
  return [0, 1, 2].every((i) => a.min[i]! < b.max[i]! - jeu && b.min[i]! < a.max[i]! - jeu);
}

/** Point d'une paroi (u, v vus de l'extérieur, w vers l'intérieur) dans le repère du boîtier. */
function surParoi(k: Cotes, face: Ouverture["face"], u: number, v: number, w: number): P3 {
  const r = paroisDe(k).find((x) => x.f === face)!.r;
  return [0, 1, 2].map((i) => r.origine[i]! + u * r.u[i]! + v * r.v[i]! + w * r.w[i]!) as P3;
}

/** Profondeur d'une pièce derrière une ouverture de paroi (embase, presse-étoupe…), à confirmer. */
export function profondeurInterieure(o: Ouverture): number {
  if (o.profondeur_mm) return o.profondeur_mm;
  if (estPrise(o.sortie)) return 22;
  if (o.sortie === "connecteur") return 15;
  if (o.sortie === "presse_etoupe") return 9;
  if (o.sortie === "encoche") return 0;
  return o.fixations?.traversantes ? 11 : 6;
}

export function vueComposants(p: Projet, k = cotes(p)): VueComposants {
  const res: VueComposants = { carte: [], facade: [], fils: [], collisions: [], passages: [] };
  const ztop = k.bz + k.e;
  const releve = new Map(surelevations(p, k).map((s) => [s.ref, s.mm]));
  const places = piecesCarte(p);
  for (const q of places) {
    const [ax, ay] = versBoite(k, q.boite.x0, q.boite.y1);
    const [bx, by] = versBoite(k, q.boite.x1, q.boite.y0);
    const h = hauteurPiece(q.c) + (affleurante(q.c) ? (releve.get(q.c.ref) ?? 0) : 0);
    res.carte.push(boite(q.c.ref, q.c.designation, [ax, ay, ztop], [bx, by, ztop + h]));
  }
  const surCarte = new Set(places.filter((q) => !estDeporte(q.c, p.composants)).map((q) => q.c.ref));
  for (const o of p.boitier?.ouvertures ?? []) {
    if (o.ref && surCarte.has(o.ref)) continue; // pièce de la carte : déjà dessinée
    const [l, h] = encombrement(o);
    const nom = o.ref ?? o.nom;
    if (o.face === "dessus") {
      const prof = o.profondeur_mm ?? 6;
      res.facade.push(boite(nom, o.nom, [o.x_mm - l / 2, o.y_mm - h / 2, k.Hfond - prof], [o.x_mm + l / 2, o.y_mm + h / 2, k.Hfond]));
    } else if (o.face !== "dessous") {
      const prof = profondeurInterieure(o);
      if (prof <= 0) continue;
      res.facade.push(boite(nom, o.nom, surParoi(k, o.face, o.x_mm - l / 2, o.y_mm - h / 2, k.t), surParoi(k, o.face, o.x_mm + l / 2, o.y_mm + h / 2, k.t + prof)));
    }
  }
  // obstacles fixes du boîtier : colonnes d'angle, presseurs, logements de piles
  const fixes: Boite[] = [
    ...k.postes.map(([x, y], i) => boite(`colonne ${i + 1}`, "colonne d'angle", [x - k.dp / 2, y - k.dp / 2, k.tf], [x + k.dp / 2, y + k.dp / 2, k.Hfond])),
    ...presseurs(p, k).map(([x, y], i) => boite(`presseur ${i + 1}`, "presseur du couvercle", [x - 2.5, y - 2.5, ztop + 0.3], [x + 2.5, y + 2.5, k.Hfond])),
    ...k.piles.map(({ pile, y0, y1 }) => boite(pile.ref, pile.nom, [k.Lo / 2 - pile.l / 2, y0, k.tf], [k.Lo / 2 + pile.l / 2, y1, k.tf + pile.h])),
  ];
  // collisions
  const dejaVu = new Set<string>();
  const signaler = (a: Boite, b: Boite, texte: string) => {
    const cle = [a.ref, b.ref].sort().join("|");
    if (dejaVu.has(cle)) return;
    dejaVu.add(cle);
    res.collisions.push(texte);
  };
  for (const f of res.facade) {
    for (const c of res.carte) if (touche(f, c)) signaler(f, c, `${f.ref} (sous le couvercle ou dans la paroi) touche ${c.ref} sur la carte : déplace l'ouverture de ${f.ref}, ou augmente la hauteur intérieure.`);
    for (const g of res.facade) if (g !== f && touche(f, g)) signaler(f, g, `${f.ref} et ${g.ref} se touchent à l'intérieur du boîtier : écarte leurs ouvertures.`);
    for (const x of fixes) if (touche(f, x)) signaler(f, x, `${f.ref} touche ${x.nom === x.ref ? x.ref : `la ${x.nom}`}${x.nom === x.ref ? "" : ` (${x.ref})`} : déplace son ouverture.`);
  }
  for (const c of res.carte) {
    if (c.max[2] > k.Hfond + 0.01 && !(p.boitier?.ouvertures ?? []).some((o) => o.ref === c.ref && o.face === "dessus"))
      res.collisions.push(`${c.ref} dépasse sous le couvercle (${Math.round(c.max[2] - k.Hfond)} mm de trop) : augmente la hauteur intérieure ou corrige la mesure.`);
    for (const x of fixes) if (touche(c, x)) signaler(c, x, `${c.ref} touche la ${x.nom} : vérifie la mesure de la carte et la place des presseurs.`);
  }
  // fils : du bornier de la carte à chaque pièce posée par fils, en équerre sous le couvercle
  let groupes: ReturnType<typeof raccordsFils>["groupes"] = [];
  try {
    groupes = [...raccordsFils(p).groupes];
  } catch {
    /* schéma incomplet */
  }
  const parRef = new Map(res.carte.map((b) => [b.ref, b]));
  const facadeDe = new Map(res.facade.map((b) => [b.ref, b]));
  const zFils = k.Hfond - 1.5;
  // pièces de façade reliées à une prise de la carte sans passer par un groupe (ventilateur sur une barrette…)
  const groupees = new Set(groupes.flatMap((g) => g.refs));
  for (const f of res.facade) {
    if (groupees.has(f.ref) || !p.composants.some((c) => c.ref === f.ref)) continue;
    const voisins = new Set((p.netlist?.nets ?? []).filter((n) => n.connexions.some((x) => x.ref === f.ref)).flatMap((n) => n.connexions.map((x) => x.ref)));
    // sans liaison au schéma : la prise de la carte qui la nomme (« Barrette … (prise du ventilateur) »)
    const mot = (p.composants.find((c) => c.ref === f.ref)?.designation.split(/\s+/)[0] ?? "").toLowerCase();
    const nommee = mot.length > 3 ? res.carte.find((b) => /^(J|X)\d/.test(b.ref) && (/\(([^)]*)\)/.exec(b.nom)?.[1] ?? "").toLowerCase().includes(mot)) : undefined;
    const prise = res.carte.find((b) => voisins.has(b.ref) && /^(J|X)\d/.test(b.ref)) ?? res.carte.find((b) => voisins.has(b.ref)) ?? nommee;
    if (prise) groupes.push({ refs: [f.ref], connecteurs: [prise.ref], nets: [] });
  }
  for (const g of groupes) {
    const depart = parRef.get(g.bornier ?? "") ?? g.connecteurs.map((r) => parRef.get(r)).find((x) => !!x);
    if (!depart) continue;
    for (const r of g.refs) {
      const cible = facadeDe.get(r);
      if (!cible) continue;
      const o = (p.boitier?.ouvertures ?? []).find((x) => x.ref === r)!;
      const sx = (depart.min[0] + depart.max[0]) / 2;
      const sy = (depart.min[1] + depart.max[1]) / 2;
      const tx = (cible.min[0] + cible.max[0]) / 2;
      const ty = (cible.min[1] + cible.max[1]) / 2;
      const dessus = o.face === "dessus";
      const zc = dessus ? zFils : Math.max(depart.max[2] + 2, (cible.min[2] + cible.max[2]) / 2);
      const fin: P3 = dessus ? [tx, ty, cible.min[2]] : [tx, ty, zc];
      const pts: P3[] = [[sx, sy, depart.max[2]], [sx, sy, zc], [tx, sy, zc], [tx, ty, zc], fin];
      const long = pts.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - pts[i]![0], q[1] - pts[i]![1], q[2] - pts[i]![2]), 0);
      res.fils.push({ de: depart.ref, a: r, points: pts, longueur_cm: Math.max(5, Math.ceil((long * 1.3 + 30) / 10)) });
      // passage du fil au-dessus des pièces de la carte (segments horizontaux)
      for (let i = 1; i < pts.length - 1; i++) {
        const [a, b] = [pts[i]!, pts[i + 1]!];
        if (a[2] !== b[2]) continue;
        const seg = boite("fil", "fil", [a[0] - 0.6, a[1] - 0.6, a[2] - 0.6], [b[0] + 0.6, b[1] + 0.6, b[2] + 0.6]);
        for (const c of res.carte) if (c.ref !== depart.ref && touche(seg, c, 0)) res.passages.push(`Le fil de ${depart.ref} vers ${r} passe sur ${c.ref} : fais-le courir à côté, plaqué contre la paroi, avec un peu de mou.`);
      }
    }
  }
  res.passages = [...new Set(res.passages)];
  return res;
}

const COULEURS_FILS: [number, number, number][] = [
  [200, 40, 40],
  [30, 30, 30],
  [230, 180, 20],
  [30, 110, 200],
  [40, 160, 80],
];

/** Groupes à dessiner : parois en transparence, carte, pièces, fils ; en rouge ce qui se touche. */
export function groupesVueComposants(p: Projet, v = vueComposants(p)): GroupeApercu[] {
  const k = cotes(p);
  const g = geometrie(p);
  const enCollision = new Set(v.collisions.flatMap((t) => [...v.carte, ...v.facade].filter((b) => t.startsWith(`${b.ref} `) || t.includes(` ${b.ref} `)).map((b) => b.ref)));
  const volumes = (liste: Boite[], rouge: boolean) => liste.filter((b) => enCollision.has(b.ref) === rouge).map((b) => pave(b.ref, b.min[0], b.min[1], b.min[2], b.max[0], b.max[1], b.max[2]));
  const fils: GroupeApercu[] = v.fils.map((f, i) => ({
    couleur: COULEURS_FILS[i % COULEURS_FILS.length]!,
    volumes: f.points.slice(1).map((q, j): Maillage => {
      const a = f.points[j]!;
      return pave(`fil ${f.de}-${f.a}`, Math.min(a[0], q[0]) - 0.5, Math.min(a[1], q[1]) - 0.5, Math.min(a[2], q[2]) - 0.5, Math.max(a[0], q[0]) + 0.5, Math.max(a[1], q[1]) + 0.5, Math.max(a[2], q[2]) + 0.5);
    }),
  }));
  return [
    { volumes: g.fond, couleur: [150, 190, 225], opacite: 0.22 },
    { volumes: [pave("Carte", k.bx0, k.by0, k.bz, k.bx0 + k.L, k.by0 + k.W, k.bz + k.e)], couleur: [40, 130, 80] },
    { volumes: volumes(v.carte, false), couleur: [215, 212, 200] },
    { volumes: volumes(v.facade, false), couleur: [140, 100, 210] },
    { volumes: [...volumes(v.carte, true), ...volumes(v.facade, true)], couleur: [215, 45, 35] },
    ...fils,
  ];
}
