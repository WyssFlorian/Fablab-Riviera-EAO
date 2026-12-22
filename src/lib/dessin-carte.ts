// Aperçu de la carte en SVG (vue de dessus côté composants, ou vue de dessous côté cuivre, en miroir).
import type { Projet } from "./projet.ts";
import { composantsPlaces, pastillesPonts, TROU_FIXATION, trousFixation } from "./carte.ts";
import type { PointDRC } from "./drc.ts";
import { lienCompleter, ORANGE } from "./a-verifier.ts";

function esc(t: string): string {
  return t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const C = { fr4: "#e6dcc0", cuivre: "#c46a1f", cuivreDessus: "#2f6f9f", trou: "#ffffff", serigraphie: "#1d1d1b", pont: "#b3261e", drc: "#b3261e", bord: "#1d1d1b" };
const n = (v: number) => Number(v.toFixed(3));

/** Trou de fixation, avec la place de la tête de vis en pointillé. */
function trouFixation(x: number, y: number, d: number): string {
  return `<g class="trou-fixation"><circle cx="${x}" cy="${y}" r="${TROU_FIXATION.tete / 2}" fill="none" stroke="#8a8371" stroke-width="0.15" stroke-dasharray="0.6 0.4"/><circle cx="${x}" cy="${y}" r="${n(d / 2)}" fill="${C.trou}" stroke="${C.bord}" stroke-width="0.2"/><title>Trou de fixation Ø ${String(d).replace(".", ",")} mm (vis M3)</title></g>`;
}

export interface OptionsDessinCarte {
  vue?: "dessus" | "dessous";
  drc?: PointDRC[];
}

export function dessinerCarte(p: Projet, o: OptionsDessinCarte = {}): string {
  const W = p.carte.largeur_mm ?? 0;
  const H = p.carte.hauteur_mm ?? 0;
  if (!W || !H) return "";
  const dessous = o.vue === "dessous";
  const places = composantsPlaces(p);
  const m = 3; // marge autour de la carte, en mm
  // y vers le haut sur la carte, vers le bas en SVG ; vue de dessous = miroir horizontal
  const X = (x: number) => n(dessous ? W - x : x);
  const Y = (y: number) => n(H - y);
  const parts: string[] = [];
  parts.push(`<rect x="0" y="0" width="${n(W)}" height="${n(H)}" fill="${C.fr4}" stroke="${C.bord}" stroke-width="0.25"/>`);
  for (const t of trousFixation(p)) parts.push(trouFixation(X(t.x), Y(t.y), t.diametre));

  // la face regardée est opaque, l'autre transparente ; côté composants, pistes du dessus en cuivre plus clair
  const vueFace = dessous ? "dessous" : "dessus";
  const pistes = [...p.carte.pistes].sort((a, b) => Number((a.face ?? "dessous") === vueFace) - Number((b.face ?? "dessous") === vueFace));
  for (const t of pistes) {
    const face = t.face ?? "dessous";
    const opacite = face === vueFace ? 1 : p.carte.faces === 2 ? 0.3 : 0.55;
    const couleur = face === "dessus" ? C.cuivreDessus : C.cuivre;
    const d = t.points.map((pt, i) => `${i ? "L" : "M"}${X(pt[0])} ${Y(pt[1])}`).join("");
    parts.push(`<path class="piste" data-net="${esc(t.net)}" data-face="${face}" d="${d}" fill="none" stroke="${couleur}" stroke-opacity="${opacite}" stroke-width="${n(t.largeur_mm)}" stroke-linecap="round" stroke-linejoin="round"><title>${esc(t.net)}${face === "dessus" ? " (dessus)" : ""}</title></path>`);
  }
  for (const q of [...places, { c: { ref: "" }, pastilles: pastillesPonts(p) }])
    for (const pad of q.pastilles)
      parts.push(
        `<g class="pastille"><circle cx="${X(pad.x)}" cy="${Y(pad.y)}" r="${n(pad.diametre / 2)}" fill="${C.cuivre}" fill-opacity="${dessous ? 1 : 0.85}"/><circle cx="${X(pad.x)}" cy="${Y(pad.y)}" r="${n(pad.percage / 2)}" fill="${C.trou}"/><title>${esc(`${q.c.ref || pad.ref}.${pad.broche ?? pad.n}${pad.net ? ` · ${pad.net}` : ""}`)}</title></g>`,
      );

  if (!dessous) {
    for (const q of places) {
      const b = q.boite;
      parts.push(
        `${q.empreinte.approx ? `<a href="${lienCompleter(q.c.ref)}" class="a-verifier">` : ""}<g class="empreinte" data-ref="${esc(q.c.ref)}"><rect x="${X(b.x0)}" y="${Y(b.y1)}" width="${n(b.x1 - b.x0)}" height="${n(b.y1 - b.y0)}" rx="0.4" fill="none" stroke="${q.empreinte.approx ? ORANGE : C.serigraphie}" stroke-width="${q.empreinte.approx ? 0.3 : 0.15}" stroke-dasharray="${q.empreinte.approx ? "0.8 0.5" : "none"}"/>` +
          `<text x="${n((X(b.x0) + X(b.x1)) / 2)}" y="${n(Y(b.y1) - 0.6)}" font-size="1.6" text-anchor="middle" fill="${q.empreinte.approx ? ORANGE : C.serigraphie}" font-family="system-ui, sans-serif" font-weight="600">${esc(q.c.ref)}${q.empreinte.approx ? " ?" : ""}</text>${q.empreinte.approx ? `<title>${esc(q.c.ref)} : cotes à vérifier, compléter la fiche</title>` : ""}</g>${q.empreinte.approx ? "</a>" : ""}`,
      );
      const p1 = q.pastilles.find((x) => x.n === 1);
      if (p1 && q.pastilles.length > 2) parts.push(`<circle cx="${X(p1.x)}" cy="${Y(p1.y)}" r="${n(p1.diametre / 2 + 0.35)}" fill="none" stroke="${C.serigraphie}" stroke-width="0.15"/>`);
    }
    for (const pt of p.carte.ponts ?? [])
      parts.push(
        `<g class="pont" data-net="${esc(pt.net)}"><line x1="${X(pt.de[0])}" y1="${Y(pt.de[1])}" x2="${X(pt.a[0])}" y2="${Y(pt.a[1])}" stroke="${C.pont}" stroke-width="0.5" stroke-dasharray="1 0.6" stroke-linecap="round"/><title>Pont ${esc(pt.net)}</title></g>`,
      );
  }
  for (const d of o.drc ?? [])
    if (d.x !== undefined && d.y !== undefined && d.niveau === "erreur") parts.push(`<circle class="marque-drc" cx="${X(d.x)}" cy="${Y(d.y)}" r="1.8" fill="none" stroke="${C.drc}" stroke-width="0.4"><title>${esc(d.message)}</title></circle>`);

  const texte = `${W} × ${H} mm · ${dessous ? "côté cuivre (miroir)" : "côté composants"}`;
  const taille = n(Math.min(1.2, (W + 2 * m) / (texte.length * 0.6)));
  const legende = `<text x="${-m + 0.5}" y="${n(H + 2.4)}" font-size="${taille}" fill="#6b6b66" font-family="system-ui, sans-serif">${esc(texte)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-m} ${-m} ${n(W + 2 * m)} ${n(H + 2 * m + 1.5)}" width="${n((W + 2 * m) * 4)}mm" height="${n((H + 2 * m + 1.5) * 4)}mm" role="img" aria-label="Aperçu de la carte ${esc(p.meta.titre)}">` +
    `<rect x="${-m}" y="${-m}" width="${n(W + 2 * m)}" height="${n(H + 2 * m + 1.5)}" fill="#ffffff"/>${parts.join("")}${legende}</svg>`;
}

/** Même dessin à l'échelle 1 (pour imprimer la carte et poser les composants dessus). */
export function dessinerCarteEchelle1(p: Projet): string {
  return echelle1(dessinerCarte(p));
}

/** Ramène un dessin de carte (agrandi 4 fois à l'écran) à l'échelle 1 pour l'impression. */
export function echelle1(svg: string): string {
  return svg.replace(/width="[\d.]+mm" height="[\d.]+mm"/, (s) => s.replace(/([\d.]+)mm/g, (_, v) => `${Number((Number(v) / 4).toFixed(3))}mm`));
}

// ------------------------------------------------------------------ schéma d'implantation
// Florian (12.12.2026) : schéma d'implantation à l'étape 5 (gravure), puis de nouveau à l'étape 6 avec les
// composants numérotés dans l'ordre de montage.

export interface OptionsImplantation {
  /** Numéro (ou « 5/18 ») à afficher sur chaque pièce placée, par référence. */
  numeros?: Map<string, string>;
  /** Numéro de chaque pont, dans l'ordre de p.carte.ponts. */
  numerosPonts?: string[];
}

const POLARITE = /^(\+|-|−|A|K|ANODE|CATHODE|V\+|V-)$/i;

/** Vue côté composants pour poser les pièces : contour, corps, références et valeurs, repères de polarité, ponts. */
export function dessinerImplantation(p: Projet, o: OptionsImplantation = {}): string {
  const W = p.carte.largeur_mm ?? 0;
  const H = p.carte.hauteur_mm ?? 0;
  if (!W || !H) return "";
  const places = composantsPlaces(p);
  const m = 3;
  const X = (x: number) => n(x);
  const Y = (y: number) => n(H - y);
  const parts: string[] = [];
  parts.push(`<rect x="0" y="0" width="${n(W)}" height="${n(H)}" fill="#f4efe1" stroke="${C.bord}" stroke-width="0.3"/>`);
  for (const t of trousFixation(p)) parts.push(trouFixation(X(t.x), Y(t.y), t.diametre));
  // pistes en transparence (gravées dessous) : elles aident à se repérer sans charger le dessin
  for (const t of p.carte.pistes) {
    const d = t.points.map((pt, i) => `${i ? "L" : "M"}${X(pt[0])} ${Y(pt[1])}`).join("");
    parts.push(`<path d="${d}" fill="none" stroke="#c9b48a" stroke-opacity="0.5" stroke-width="${n(t.largeur_mm)}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }
  for (const pad of [...places.flatMap((q) => q.pastilles), ...pastillesPonts(p)]) parts.push(`<circle cx="${X(pad.x)}" cy="${Y(pad.y)}" r="${n(pad.diametre / 2)}" fill="#d9a066"/><circle cx="${X(pad.x)}" cy="${Y(pad.y)}" r="${n(pad.percage / 2)}" fill="#ffffff"/>`);
  const dessus: string[] = [];
  (p.carte.ponts ?? []).forEach((pt, i) => {
    const num = o.numerosPonts?.[i];
    const mx = n((X(pt.de[0]) + X(pt.a[0])) / 2);
    const my = n((Y(pt.de[1]) + Y(pt.a[1])) / 2);
    parts.push(
      `<g class="pont-impl"><line x1="${X(pt.de[0])}" y1="${Y(pt.de[1])}" x2="${X(pt.a[0])}" y2="${Y(pt.a[1])}" stroke="${C.pont}" stroke-width="0.6" stroke-linecap="round"/>` +
        `<title>Pont ${i + 1} · ${esc(pt.net)}</title></g>`,
    );
    // numéros des ponts par-dessus les pièces, pour rester lisibles
    if (num) dessus.push(`<g class="num-pont"><circle cx="${mx}" cy="${my}" r="1.3" fill="${C.pont}" stroke="#fff" stroke-width="0.2"/><text x="${mx}" y="${n(my + 0.5)}" font-size="1.4" text-anchor="middle" fill="#fff" font-family="system-ui, sans-serif" font-weight="700">${esc(num)}</text><title>Pont ${i + 1} · ${esc(pt.net)}</title></g>`);
  });
  for (const q of places) {
    const b = q.boite;
    const cx = n((X(b.x0) + X(b.x1)) / 2);
    const cy = n((Y(b.y0) + Y(b.y1)) / 2);
    const valeur = (q.c.valeur ?? "").trim();
    const lib = valeur && valeur.length <= 12 ? `${q.c.ref} ${valeur}` : q.c.ref;
    const num = o.numeros?.get(q.c.ref);
    const g: string[] = [];
    g.push(`<rect x="${X(b.x0)}" y="${Y(b.y1)}" width="${n(b.x1 - b.x0)}" height="${n(b.y1 - b.y0)}" rx="0.5" fill="#ffffff" fill-opacity="0.55" stroke="${q.empreinte.approx ? ORANGE : C.serigraphie}" stroke-width="${q.empreinte.approx ? 0.35 : 0.2}" stroke-dasharray="${q.empreinte.approx ? "0.8 0.5" : "none"}"/>`);
    // broche 1 des circuits et connecteurs ; + / − / A / K des pièces polarisées (noms du schéma)
    const p1 = q.pastilles.find((x) => x.n === 1);
    if (p1 && q.pastilles.length > 2) g.push(`<rect x="${n(X(p1.x) - p1.diametre / 2 - 0.3)}" y="${n(Y(p1.y) - p1.diametre / 2 - 0.3)}" width="${n(p1.diametre + 0.6)}" height="${n(p1.diametre + 0.6)}" fill="none" stroke="${C.serigraphie}" stroke-width="0.2"/>`);
    for (const pad of q.pastilles) {
      const nom = q.c.broches?.find((x) => x.numero === pad.broche)?.nom?.trim() ?? "";
      if (q.pastilles.length <= 3 && POLARITE.test(nom)) {
        const court = /^a(node)?$/i.test(nom) ? "A" : /^k|^cathode/i.test(nom) ? "K" : /-|−/.test(nom) ? "−" : "+";
        g.push(`<text x="${n(X(pad.x) + pad.diametre / 2 + 0.2)}" y="${n(Y(pad.y) - pad.diametre / 2 - 0.1)}" font-size="1.3" fill="${C.pont}" font-family="system-ui, sans-serif" font-weight="700">${court}</text>`);
      }
    }
    g.push(`<text x="${cx}" y="${n(Y(b.y1) - 0.5)}" font-size="1.4" text-anchor="middle" fill="${q.empreinte.approx ? ORANGE : C.serigraphie}" font-family="system-ui, sans-serif" font-weight="600">${esc(lib)}${q.empreinte.approx ? " ?" : ""}</text>`);
    if (num) g.push(`<circle cx="${cx}" cy="${cy}" r="${num.length > 2 ? 1.7 : 1.3}" fill="#1f4e8c"/><text x="${cx}" y="${n(cy + 0.5)}" font-size="${num.length > 2 ? 1.1 : 1.4}" text-anchor="middle" fill="#fff" font-family="system-ui, sans-serif" font-weight="700">${esc(num)}</text>`);
    const titre = `<title>${esc(`${q.c.ref} · ${q.c.designation}${num ? ` · n° ${num}` : ""}${q.empreinte.approx ? " · cotes à vérifier : compléter la fiche" : ""}`)}</title>`;
    const piece = `<g class="piece-impl${q.empreinte.approx ? " a-verifier" : ""}" data-ref="${esc(q.c.ref)}">${g.join("")}${titre}</g>`;
    parts.push(q.empreinte.approx ? `<a href="${lienCompleter(q.c.ref)}">${piece}</a>` : piece);
  }
  parts.push(...dessus);
  const texte = `Implantation · ${W} × ${H} mm · côté composants${o.numeros ? " · numéros = ordre de montage" : ""}${places.some((q) => q.empreinte.approx) ? " · en orange : cotes à vérifier" : ""}`;
  const taille = n(Math.min(1.2, (W + 2 * m) / (texte.length * 0.6)));
  const legende = `<text x="${-m + 0.5}" y="${n(H + 2.4)}" font-size="${taille}" fill="#6b6b66" font-family="system-ui, sans-serif">${esc(texte)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-m} ${-m} ${n(W + 2 * m)} ${n(H + 2 * m + 1.5)}" width="${n((W + 2 * m) * 4)}mm" height="${n((H + 2 * m + 1.5) * 4)}mm" role="img" aria-label="Schéma d'implantation de ${esc(p.meta.titre)}">` +
    `<rect x="${-m}" y="${-m}" width="${n(W + 2 * m)}" height="${n(H + 2 * m + 1.5)}" fill="#ffffff"/>${parts.join("")}${legende}</svg>`;
}
