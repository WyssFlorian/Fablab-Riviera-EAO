// Vue 3D des composants dans le boîtier (Florian, 13.12.2026) : une fois les prises et les ouvertures placées,
// on voit la carte et ses pièces, les pièces de façade sous le couvercle et dans les parois, et les fils entre
// borniers et pièces posées par fils, pour repérer les collisions et le passage des fils avant d'imprimer.
// Volumes en boîtes simples (encombrement estimé, à confirmer au pied à coulisse).
import type { Composant, Projet } from "./projet.ts";
import { orientationPiece, estDeporte, raccordsFils } from "./carte.ts";
import {
  ajoutDansFace,
  contourPlan,
  estRuban,
  piecesParFils,
  estDebout,
  ouverturesDecoupees,
  plateauImpression,
  repereFace,
  reperesAVerifier,
  affleurante,
  cotes,
  encombrement,
  geometrie,
  hauteurPiece,
  paroisDe,
  piecesCarte,
  presseurs,
  profondeurInterieure,
  surelevations,
  versBoite,
  type Cotes,
  type Ouverture,
} from "./boitier.ts";
import { cercle, extruder, pave, rectangle, type Maillage, type P2, type P3, type Repere } from "./maillage.ts";
import type { CoteApercu, Etiquette, GroupeApercu, OptionsApercu } from "./apercu3d.ts";
import { groupes, piecesEnFacade, pieceLogee, piecesSurCarte, supportLed, vis, type Couleur, type Volume } from "./pieces3d.ts";

/** Boîte alignée sur les axes du boîtier (mm). */
export interface Boite {
  ref: string;
  nom: string;
  min: P3;
  max: P3;
  /** Côté où regarde la pièce (prise USB d'une carte, entrée d'une embase), vu de dessus. */
  vers?: [number, number];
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

export function vueComposants(p: Projet, k = cotes(p)): VueComposants {
  const res: VueComposants = { carte: [], facade: [], fils: [], collisions: [], passages: [] };
  const ztop = k.bz + k.e;
  const releve = new Map(surelevations(p, k).map((s) => [s.ref, s.mm]));
  const places = piecesCarte(p);
  for (const q of places) {
    const [ax, ay] = versBoite(k, q.boite.x0, q.boite.y0);
    const [bx, by] = versBoite(k, q.boite.x1, q.boite.y1);
    const h = hauteurPiece(q.c) + (affleurante(q.c) ? (releve.get(q.c.ref) ?? 0) : 0);
    res.carte.push({ ...boite(q.c.ref, q.c.designation, [ax, ay, ztop], [bx, by, ztop + h]), vers: orientationPiece(q) });
  }
  const surCarte = new Set(places.filter((q) => !estDeporte(q.c, p.composants)).map((q) => q.c.ref));
  for (const o of p.boitier?.ouvertures ?? []) {
    if (o.ref && surCarte.has(o.ref)) continue; // pièce de la carte : déjà dessinée
    if (!o.ref && !o.profondeur_mm && !o.sortie && !o.fixations) continue; // simple découpe : rien derrière
    const [l, h] = encombrement(o);
    const nom = o.ref ?? o.nom;
    if (o.face === "dessus") {
      const prof = o.profondeur_mm ?? 6;
      res.facade.push(boite(nom, o.nom, [o.x_mm - l / 2, o.y_mm - h / 2, k.zDessous - prof], [o.x_mm + l / 2, o.y_mm + h / 2, k.zDessous]));
    } else if (o.face !== "dessous") {
      const prof = profondeurInterieure(o);
      if (prof <= 0) continue;
      res.facade.push(boite(nom, o.nom, surParoi(k, o.face, o.x_mm - l / 2, o.y_mm - h / 2, k.t), surParoi(k, o.face, o.x_mm + l / 2, o.y_mm + h / 2, k.t + prof)));
    }
  }
  const logees = k.piles.map(({ pile, x0, x1, y0, y1 }) => boite(pile.ref, pile.nom, [x0, y0, k.tf], [x1, y1, k.tf + pile.h]));
  // obstacles fixes du boîtier : colonnes d'angle, presseurs, logements de piles
  const fixes: Boite[] = [
    ...k.postes.map(([x, y], i) => boite(`colonne ${i + 1}`, "colonne d'angle", [x - k.dp / 2, y - k.dp / 2, k.tf], [x + k.dp / 2, y + k.dp / 2, k.Hfond])),
    ...presseurs(p, k).map(([x, y], i) => boite(`presseur ${i + 1}`, "presseur du couvercle", [x - 2.5, y - 2.5, ztop + 0.3], [x + 2.5, y + 2.5, k.zDessous])),
    ...logees,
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
    for (const x of fixes) if (touche(f, x)) signaler(f, x, `${f.ref} touche ${logees.includes(x) ? x.nom : `la ${x.nom}`} (${x.ref}) : déplace son ouverture.`);
  }
  for (const c of res.carte) {
    if (c.max[2] > k.zDessous + 0.01 && !(p.boitier?.ouvertures ?? []).some((o) => o.ref === c.ref && o.face === "dessus"))
      res.collisions.push(`${c.ref} dépasse sous le couvercle (${Math.round(c.max[2] - k.zDessous)} mm de trop) : augmente la hauteur intérieure ou corrige la mesure.`);
    for (const x of fixes) if (touche(c, x)) signaler(c, x, `${c.ref} touche la ${x.nom} : vérifie la mesure de la carte et la place des presseurs.`);
  }
  // fils : du bornier de la carte à chaque pièce posée par fils, en équerre sous le couvercle
  let raccords: ReturnType<typeof raccordsFils>["groupes"] = [];
  try {
    raccords = [...raccordsFils(p).groupes];
  } catch {
    /* schéma incomplet */
  }
  const parRef = new Map(res.carte.map((b) => [b.ref, b]));
  const facadeDe = new Map([...logees, ...res.facade].map((b) => [b.ref, b]));
  const zFils = k.zDessous - 1.5;
  // pièces de façade reliées à une prise de la carte sans passer par un groupe (ventilateur sur une barrette…)
  const groupees = new Set(raccords.flatMap((g) => g.refs));
  for (const f of res.facade) {
    if (groupees.has(f.ref) || !p.composants.some((c) => c.ref === f.ref)) continue;
    const voisins = new Set((p.netlist?.nets ?? []).filter((n) => n.connexions.some((x) => x.ref === f.ref)).flatMap((n) => n.connexions.map((x) => x.ref)));
    // sans liaison au schéma : la prise de la carte qui la nomme (« Barrette … (prise du ventilateur) »)
    const mot = (p.composants.find((c) => c.ref === f.ref)?.designation.split(/\s+/)[0] ?? "").toLowerCase();
    const nommee = mot.length > 3 ? res.carte.find((b) => /^(J|X)\d/.test(b.ref) && (/\(([^)]*)\)/.exec(b.nom)?.[1] ?? "").toLowerCase().includes(mot)) : undefined;
    const prise = res.carte.find((b) => voisins.has(b.ref) && /^(J|X)\d/.test(b.ref)) ?? res.carte.find((b) => voisins.has(b.ref)) ?? nommee;
    if (prise) raccords.push({ refs: [f.ref], connecteurs: [prise.ref], nets: [] });
  }
  for (const g of raccords) {
    const depart = parRef.get(g.bornier ?? "") ?? g.connecteurs.map((r) => parRef.get(r)).find((x) => !!x);
    if (!depart) continue;
    for (const r of g.refs) {
      const cible = facadeDe.get(r);
      if (!cible) continue;
      const o = (p.boitier?.ouvertures ?? []).find((x) => x.ref === r);
      const sx = (depart.min[0] + depart.max[0]) / 2;
      const sy = (depart.min[1] + depart.max[1]) / 2;
      const tx = (cible.min[0] + cible.max[0]) / 2;
      const ty = (cible.min[1] + cible.max[1]) / 2;
      const dessus = !o || o.face === "dessus"; // pièce logée au fond : le fil descend aussi sur elle
      const zc = dessus ? zFils : Math.max(depart.max[2] + 2, (cible.min[2] + cible.max[2]) / 2);
      const fin: P3 = dessus ? [tx, ty, o ? cible.min[2] : cible.max[2]] : [tx, ty, zc];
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

/** Repère d'une ouverture : centre sur la surface extérieure de sa face, w vers l'extérieur. */
function repereOuverture(k: Cotes, o: Ouverture): Repere {
  const f = repereFace(k, o.face);
  return { ...f, origine: [0, 1, 2].map((i) => f.origine[i]! + o.x_mm * f.u[i]! + o.y_mm * f.v[i]!) as P3 };
}

const ROUGE: Couleur = [222, 44, 36];

/** Ruban de LED collé en anneau contre les parois, sous le rebord du couvercle : une LED tous les 16,7 mm (60 par mètre). */
function ruban(c: Composant, k: Cotes): Volume[] {
  const z1 = k.Hfond - 5;
  const bord = contourPlan(k, k.t + 0.1);
  const res: Volume[] = [{ m: extruder("Ruban", bord, [contourPlan(k, k.t + 0.6)], z1 - 10, z1), c: [238, 238, 234] }];
  const pas = 1000 / 60;
  const max = Number(/(\d+)\s*LED\b/i.exec(c.designation)?.[1] ?? 999);
  const tours = bord.map((a, i) => [a, bord[(i + 1) % bord.length]!] as const);
  const total = tours.reduce((s, [a, b]) => s + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
  const n = Math.min(max, Math.floor(total / pas));
  // moins de LED que le tour : segments répartis autour
  const ecart = total / n;
  let reste = ecart / 2;
  for (const [a, b] of tours) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uy] = l ? [(b[0] - a[0]) / l, (b[1] - a[1]) / l] : [1, 0];
    for (; reste < l; reste += ecart) {
      const r: Repere = { origine: [a[0] + ux * reste, a[1] + uy * reste, z1 - 5], u: [ux, uy, 0], v: [0, 0, 1], w: [-uy, ux, 0] };
      res.push({ m: extruder("LED", rectangle(-2.5, -2.5, 2.5, 2.5), [], 0.5, 2.1, r), c: [250, 214, 120] });
    }
    reste -= l;
  }
  return res;
}

/** Pièces réelles dans le boîtier : sur la carte et dans le fond (fixes), ou portées par le couvercle. */
export function piecesReelles(p: Projet, v = vueComposants(p), k = cotes(p), avecVis = true): { fond: Volume[]; couvercle: Volume[] } {
  const parRef = new Map(p.composants.map((c) => [c.ref, c]));
  const enCollision = refsEnCollision(v);
  const marquer = (ref: string | undefined, vs: Volume[]): Volume[] => (ref && enCollision.has(ref) ? vs.map((x) => ({ ...x, c: ROUGE })) : vs);
  const fond: Volume[] = [{ m: extruder("Carte", rectangle(k.bx0, k.by0, k.bx0 + k.L, k.by0 + k.W), k.trous.map(([x, y]) => cercle(x, y, 1.55, 20)), k.bz, k.bz + k.e), c: [206, 192, 132] }];
  for (const [x, y] of k.trous) fond.push(...vis(x, y, k.bz + k.e, Number(k.insert.vis.slice(1))));
  const couvercle: Volume[] = [];
  for (const b of v.carte) {
    const c = parRef.get(b.ref) ?? { ref: b.ref, designation: b.nom, quantite: 1, source: "inventaire" as const };
    fond.push(...marquer(b.ref, piecesSurCarte(c, b.min, b.max, b.vers)));
  }
  for (const { pile, x0, x1, y0, y1 } of k.piles) fond.push(...marquer(pile.ref, pieceLogee([x0, y0, k.tf], [x1, y1 - 1, k.tf + pile.h], pile.nom, pile.cellules)));
  const soudees = new Set(v.carte.map((b) => b.ref));
  for (const f of ["dessus", "dessous", "avant", "arriere", "gauche", "droite"] as const)
    for (const o of ouverturesDecoupees(p, f, k)) {
      const c = o.ref ? parRef.get(o.ref) : undefined;
      if (o.ref && soudees.has(o.ref) && !(c && estDeporte(c, p.composants))) {
        // LED soudée sur la carte : seul son support est monté sur le couvercle
        if (c && affleurante(c) === "led") couvercle.push({ m: supportLed(repereOuverture(k, o), o.largeur_mm), c: [52, 54, 58] });
        if (!o.sortie) continue;
      }
      const fix = o.fixations;
      const module: [number, number] | undefined = fix ? [fix.entraxe_x_mm + 4, fix.entraxe_y_mm + 4] : undefined;
      const vs = piecesEnFacade(c, {
        r: repereOuverture(k, o),
        e: f === "dessus" ? k.tc : f === "dessous" ? k.tf : k.t,
        l: o.largeur_mm,
        h: o.hauteur_mm,
        prof: f === "dessus" || f === "dessous" ? (o.profondeur_mm ?? 6) : profondeurInterieure(o),
        forme: o.forme,
        nom: o.nom,
        ...(o.sortie ? { sortie: o.sortie } : {}),
        ...(o.cable_mm ? { cable: o.cable_mm } : {}),
        ...(module ? { module } : {}),
      });
      (f === "dessus" ? couvercle : fond).push(...marquer(o.ref, vs));
    }
  for (const { c, lieu } of piecesParFils(p)) if (lieu === "dedans" && estRuban(c)) fond.push(...ruban(c, k));
  // pièce tenue par un volume ajouté (transducteur au bout d'un bras) : dans son premier trou, tournée vers la face
  for (const a of p.boitier?.ajouts ?? []) {
    const c = a.type === "profil" && (a.pose ?? "a_plat") === "a_plat" ? parRef.get(a.ref ?? "") : undefined;
    const trou = a.trous?.[0];
    if (!c || !trou || !ajoutDansFace(k, a)) continue;
    const f = repereFace(k, a.face);
    const au = (i: number) => f.origine[i]! + (a.x_mm + trou.x_mm) * f.u[i]! + (a.y_mm + trou.y_mm) * f.v[i]! + (a.ecart_mm ?? 0) * f.w[i]!;
    const r: Repere = { origine: [au(0), au(1), au(2)], u: [-f.u[0], -f.u[1], -f.u[2]], v: f.v, w: [-f.w[0], -f.w[1], -f.w[2]] };
    (a.face === "dessus" ? couvercle : fond).push(...piecesEnFacade(c, { r, e: a.saillie_mm, l: trou.diametre_mm, h: trou.diametre_mm, prof: Math.max(1, 12 - a.saillie_mm), forme: "rond" }));
  }
  const d = Number(k.insert.vis.slice(1));
  if (avecVis) for (const [x, y] of k.postes) couvercle.push(...vis(x, y, k.zHaut, d));
  return { fond, couvercle };
}

function refsEnCollision(v: VueComposants): Set<string> {
  return new Set(v.collisions.flatMap((t) => [...v.carte, ...v.facade].filter((b) => t.startsWith(`${b.ref} `) || t.includes(` ${b.ref} `)).map((b) => b.ref)));
}

/** Vues du boîtier : fermé, couvercle soulevé, parois transparentes, ou pièces posées sur le plateau d'impression. */
export type VueBoitier = "ferme" | "ouvert" | "interieur" | "plateau";

export interface SceneBoitier {
  groupes: GroupeApercu[];
  options: OptionsApercu;
}

/** Scène 3D complète : les mêmes volumes que le fichier 3MF, avec les pièces réelles montées dedans si on le veut. */
export function sceneBoitier(p: Projet, vue: VueBoitier, choix: { pieces?: boolean; reperes?: boolean; orange?: boolean } = {}): SceneBoitier {
  const k = cotes(p);
  const CORPS: Couleur = [104, 164, 212];
  const COUVERCLE: Couleur = [214, 219, 225];
  if (vue === "plateau") {
    const pl = plateauImpression(p);
    const [x0, y0, x1, y1] = [pl.map((q) => q.volumes)].flat(2).reduce((b, m) => m.sommets.reduce((a, [x, y]) => [Math.min(a[0]!, x), Math.min(a[1]!, y), Math.max(a[2]!, x), Math.max(a[3]!, y)], b), [Infinity, Infinity, -Infinity, -Infinity]);
    return {
      groupes: [
        { volumes: [pave("Plateau", x0! - 8, y0! - 8, -1.5, x1! + 8, y1! + 8, -0.05)], couleur: [120, 124, 130] },
        ...pl.map((q, i) => ({ volumes: q.volumes, couleur: i === 0 ? CORPS : i === 1 ? COUVERCLE : ([140, 190, 150] as Couleur) })),
      ],
      options: {},
    };
  }
  const g = geometrie(p);
  const v = vueComposants(p, k);
  const verre = vue === "interieur";
  const dz = vue === "ouvert" ? Math.max(18, k.Hfond * 0.9 + 10) : 0;
  const res: GroupeApercu[] = [];
  const bas = (volumes: Maillage[], couleur: Couleur, opacite?: number) => res.push({ volumes, couleur, ...(opacite ? { opacite } : {}) });
  const haut = (volumes: Maillage[], couleur: Couleur, opacite?: number) => res.push({ volumes, couleur, dz, ...(opacite ? { opacite } : {}) });
  bas(g.fond, verre ? [150, 190, 225] : CORPS, verre ? 0.2 : undefined);
  haut(g.couvercle, verre ? [200, 214, 226] : COUVERCLE, verre ? 0.1 : undefined);
  bas(g.socle, [150, 178, 130]);
  haut(g.ajouts.filter((_, i) => p.boitier?.ajouts?.[i]?.face === "dessus"), [140, 190, 150], verre ? 0.3 : undefined);
  bas(g.ajouts.filter((_, i) => p.boitier?.ajouts?.[i]?.face !== "dessus"), [140, 190, 150], verre ? 0.3 : undefined);
  if (choix.pieces !== false) {
    const r = piecesReelles(p, v, k, !verre);
    res.push(...groupes(r.fond), ...groupes(r.couvercle, dz));
    if (verre) res.push(...groupesFils(v));
  }
  if (choix.orange && !verre) {
    const o = reperesAVerifier(p, k);
    bas(o.fond, [217, 115, 13]);
    haut(o.couvercle, [217, 115, 13]);
  }
  const options: OptionsApercu = {};
  if (choix.reperes) {
    options.etiquettes = (p.boitier?.ouvertures ?? []).filter((o) => o.ref).map((o): Etiquette => {
      const r = repereOuverture(k, o);
      const d = o.hauteur_mm / 2 + 5;
      const z = o.face === "dessus" ? dz : 0;
      return { texte: o.ref!, p: [r.origine[0] - r.v[0] * d, r.origine[1] - r.v[1] * d, r.origine[2] - r.v[2] * d + z], ...(verre ? {} : { normale: r.w }) };
    });
  }
  // boîtier debout (Florian, 19.12.2026) : montré tel qu'il sera posé, couvercle tourné vers toi
  if (!estDebout(p.boitier)) return { groupes: res, options };
  const pose = ([x, y, z]: P3): P3 => [x, k.zHaut - z, y];
  return {
    groupes: res.map((q) => ({ ...q, dz: 0, volumes: q.volumes.map((m) => ({ ...m, sommets: m.sommets.map(([x, y, z]) => pose([x, y, z + (q.dz ?? 0)])) })) })),
    options: { ...(options.etiquettes ? { etiquettes: options.etiquettes.map((e) => ({ ...e, p: pose(e.p), ...(e.normale ? { normale: [e.normale[0], -e.normale[2], e.normale[1]] as P3 } : {}) })) } : {}) },
  };
}

/**
 * Fond de l'esquisse : la même scène que l'aperçu 3D, regardée bien en face (à plat, même si le boîtier se tient debout,
 * car les cotes des ouvertures sont dans le repère du boîtier posé sur son fond).
 */
export function sceneEsquisse(p: Projet, pieces = true): GroupeApercu[] {
  const b = p.boitier;
  return sceneBoitier(b?.orientation === "debout" ? { ...p, boitier: { ...b, orientation: "a_plat" } } : p, "ferme", { pieces }).groupes;
}

/** Longueur, largeur et hauteur hors tout, cotées sur les arêtes du bas les plus proches de l'observateur. */
export function cotesExterieures(k: Cotes, azimut: number): CoteApercu[] {
  const mm = (x: number) => `${String(Math.round(x * 10) / 10).replace(".", ",")} mm`;
  const a = (azimut * Math.PI) / 180;
  const coins: P2[] = [[0, 0], [k.Lo, 0], [k.Lo, k.Wo], [0, k.Wo]];
  const loin = ([x, y]: P2) => x * Math.sin(a) + y * Math.cos(a);
  const gauche = ([x, y]: P2) => x * Math.cos(a) - y * Math.sin(a);
  const i = coins.reduce((m, c, j) => (loin(c) < loin(coins[m]!) - 1e-6 ? j : m), 0);
  const voisins = [coins[(i + 3) % 4]!, coins[(i + 1) % 4]!];
  const pt = ([x, y]: P2, z = 0): P3 => [x, y, z];
  const res = voisins.map((c): CoteApercu => ({ texte: mm(Math.hypot(c[0] - coins[i]![0], c[1] - coins[i]![1])), a: pt(coins[i]!), b: pt(c) }));
  const bord = [...coins].sort((c, d) => gauche(c) - gauche(d))[0]!;
  res.push({ texte: mm(k.zHaut), a: pt(bord), b: pt(bord, k.zHaut) });
  return res;
}

/** Fils entre les borniers de la carte et les pièces posées par fils. */
function groupesFils(v: VueComposants): GroupeApercu[] {
  return v.fils.map((f, i) => ({
    couleur: COULEURS_FILS[i % COULEURS_FILS.length]!,
    volumes: f.points.slice(1).map((q, j): Maillage => {
      const a = f.points[j]!;
      return pave(`fil ${f.de}-${f.a}`, Math.min(a[0], q[0]) - 0.5, Math.min(a[1], q[1]) - 0.5, Math.min(a[2], q[2]) - 0.5, Math.max(a[0], q[0]) + 0.5, Math.max(a[1], q[1]) + 0.5, Math.max(a[2], q[2]) + 0.5);
    }),
  }));
}
