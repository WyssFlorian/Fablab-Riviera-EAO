// Ledo, la mascotte du guide : un circuit intégré (boîtier DIP) avec une LED comme tête
// et des résistances comme bras et jambes. Dessin SVG intégré, sans fichier ni bibliothèque.

export interface Pose {
  /** Angle du bras gauche en degrés (positif = levé). */
  gauche: number;
  /** Angle du bras droit en degrés (positif = levé). */
  droit: number;
  /** Couleur de la LED (tête). */
  led: string;
  /** Texte gravé sur le boîtier. */
  marque?: string;
  /** Clin d'œil (œil droit fermé). */
  clin?: boolean;
}

export const POSES = {
  salut: { gauche: -25, droit: 55, led: "#e5484d" },
  explique: { gauche: -30, droit: 10, led: "#f5a524" },
  pointe: { gauche: -30, droit: 0, led: "#30a46c" },
  bravo: { gauche: 55, droit: 55, led: "#30a46c", clin: true },
  reflechit: { gauche: -30, droit: 70, led: "#3e63dd" },
  prudent: { gauche: 20, droit: 20, led: "#f5a524" },
} satisfies Record<string, Pose>;

let compteur = 0;

/** Un bras : fil, corps de résistance à bagues (marron, noir, rouge, or = 1 kΩ), fil, main en goutte de soudure. */
function bras(angle: number): string {
  return `
    <g transform="rotate(${angle} 56 122)">
      <line x1="56" y1="122" x2="44" y2="122" class="fil" />
      <rect x="16" y="115" width="28" height="14" rx="7" class="resistance" />
      <rect x="21" y="115" width="3" height="14" fill="#7a4a24" />
      <rect x="27" y="115" width="3" height="14" fill="#1b1b1b" />
      <rect x="32" y="115" width="3" height="14" fill="#d23c2f" />
      <rect x="38" y="115" width="2.5" height="14" fill="#c9a227" />
      <line x1="16" y1="122" x2="6" y2="122" class="fil" />
      <circle cx="5" cy="122" r="4.5" class="soudure" />
    </g>`;
}

/** Une jambe : résistance verticale et pied en pastille de soudure. */
function jambe(x: number): string {
  return `
    <line x1="${x}" y1="170" x2="${x}" y2="182" class="fil" />
    <rect x="${x - 7}" y="182" width="14" height="28" rx="7" class="resistance" />
    <rect x="${x - 7}" y="187" width="14" height="3" fill="#7a4a24" />
    <rect x="${x - 7}" y="193" width="14" height="3" fill="#7c3aed" />
    <rect x="${x - 7}" y="198" width="14" height="3" fill="#d23c2f" />
    <rect x="${x - 7}" y="204" width="14" height="2.5" fill="#c9a227" />
    <line x1="${x}" y1="210" x2="${x}" y2="224" class="fil" />
    <ellipse cx="${x + (x < 100 ? -4 : 4)}" cy="227" rx="11" ry="5" class="soudure" />`;
}

/** SVG complet de Ledo. `etiquette` sert de texte alternatif ; vide = décoratif. */
export function mascotte(pose: Pose, etiquette = ""): string {
  const id = `ledo-${++compteur}`;
  const broches = [112, 127, 142, 157]
    .map((y) => `<rect x="51" y="${y - 3}" width="10" height="6" rx="1" class="broche" /><rect x="139" y="${y - 3}" width="10" height="6" rx="1" class="broche" />`)
    .join("");
  const oeilDroit = pose.clin
    ? `<path d="M107 55 q5 -4 10 0" class="trait" />`
    : `<ellipse cx="112" cy="54" rx="5" ry="6" fill="#fff" /><circle cx="113" cy="55" r="2.6" fill="#18212b" />`;
  const role = etiquette ? `role="img" aria-label="${etiquette.replace(/"/g, "&quot;")}"` : `aria-hidden="true"`;
  return `
  <svg class="mascotte" viewBox="-6 -6 212 246" ${role} focusable="false">
    <defs>
      <radialGradient id="${id}-halo">
        <stop offset="0" stop-color="${pose.led}" stop-opacity=".55" />
        <stop offset="1" stop-color="${pose.led}" stop-opacity="0" />
      </radialGradient>
    </defs>
    <style>
      .mascotte .fil { stroke: #9aa4ae; stroke-width: 3; stroke-linecap: round; }
      .mascotte .resistance { fill: #e2c48f; stroke: #6b5531; stroke-width: 1.5; }
      .mascotte .soudure { fill: #c3ccd5; stroke: #6b7480; stroke-width: 1.5; }
      .mascotte .broche { fill: #c3ccd5; stroke: #6b7480; stroke-width: 1; }
      .mascotte .trait { fill: none; stroke: #18212b; stroke-width: 2.4; stroke-linecap: round; }
    </style>
    <circle cx="100" cy="52" r="52" fill="url(#${id}-halo)" />
    ${jambe(82)}${jambe(118)}
    ${bras(pose.gauche)}
    <g transform="translate(200 0) scale(-1 1)">${bras(pose.droit)}</g>
    <line x1="91" y1="86" x2="91" y2="102" class="fil" />
    <line x1="109" y1="86" x2="109" y2="102" class="fil" />
    <rect x="60" y="100" width="80" height="72" rx="7" fill="#2b2f36" stroke="#14171b" stroke-width="2" />
    ${broches}
    <path d="M92 100 a8 8 0 0 0 16 0" fill="#14171b" />
    <circle cx="70" cy="110" r="3" fill="#59616b" />
    <text x="100" y="142" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="15" font-weight="600" fill="#e4e9ee">${pose.marque ?? "EAO"}</text>
    <text x="100" y="160" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="8" fill="#9aa7b4">FABLAB-RIV</text>
    <path d="M70 80 v-30 a30 30 0 0 1 60 0 v30 z" fill="${pose.led}" stroke="#18212b" stroke-width="2.4" stroke-linejoin="round" />
    <path d="M78 52 a22 22 0 0 1 14 -20" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="5" stroke-linecap="round" />
    <rect x="64" y="78" width="72" height="9" rx="2" fill="${pose.led}" stroke="#18212b" stroke-width="2.4" />
    <ellipse cx="88" cy="54" rx="5" ry="6" fill="#fff" /><circle cx="89" cy="55" r="2.6" fill="#18212b" />
    ${oeilDroit}
    <path d="M89 66 q11 10 22 0" class="trait" />
    <circle cx="80" cy="64" r="3.5" fill="#fff" fill-opacity=".35" /><circle cx="120" cy="64" r="3.5" fill="#fff" fill-opacity=".35" />
  </svg>`;
}
