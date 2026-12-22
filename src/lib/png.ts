// Écriture d'une image PNG sans bibliothèque (Florian, 22.12.2026 : rendu 3D fidèle) : filtre « Up » puis deflate à
// codes de Huffman fixes. Les aplats de couleur de l'aperçu 3D se répètent d'une ligne à l'autre : l'image reste légère.
import { crc32 } from "./maillage.ts";

/** Longueurs de répétition du format deflate : [longueur minimale, bits en plus] pour les codes 257 à 285. */
const LONGUEURS: [number, number][] = [
  [3, 0], [4, 0], [5, 0], [6, 0], [7, 0], [8, 0], [9, 0], [10, 0], [11, 1], [13, 1], [15, 1], [17, 1], [19, 2], [23, 2], [27, 2], [31, 2],
  [35, 3], [43, 3], [51, 3], [59, 3], [67, 4], [83, 4], [99, 4], [115, 4], [131, 5], [163, 5], [195, 5], [227, 5], [258, 0],
];

function inverser(code: number, n: number): number {
  let r = 0;
  for (let i = 0; i < n; i++) r |= ((code >> i) & 1) << (n - 1 - i);
  return r;
}

/** Compresse au format zlib ; répétitions cherchées aux distances 1 (aplat) et 3 (couleur RVB constante). */
export function compresser(d: Uint8Array): Uint8Array {
  const sortie = new Uint8Array(Math.ceil((d.length * 9) / 8) + 32);
  let o = 0;
  let tampon = 0;
  let nb = 0;
  const ecrire = (v: number, n: number) => {
    tampon |= v << nb;
    nb += n;
    while (nb >= 8) {
      sortie[o++] = tampon & 255;
      tampon >>>= 8;
      nb -= 8;
    }
  };
  // codes fixes (RFC 1951) préparés à l'envers, comme l'exige l'ordre des bits
  const codes = Array.from({ length: 288 }, (_, s): [number, number] =>
    s < 144 ? [inverser(0x30 + s, 8), 8] : s < 256 ? [inverser(0x190 + s - 144, 9), 9] : s < 280 ? [inverser(s - 256, 7), 7] : [inverser(0xc0 + s - 280, 8), 8],
  );
  const symbole = (s: number) => ecrire(codes[s]![0], codes[s]![1]);
  const codeLongueur = new Uint8Array(259);
  for (let l = 3, c = 0; l <= 258; l++) {
    while (c < 28 && LONGUEURS[c + 1]![0] <= l) c++;
    codeLongueur[l] = c;
  }
  sortie[o++] = 0x78;
  sortie[o++] = 0x01;
  ecrire(1, 1); // dernier bloc
  ecrire(1, 2); // codes fixes
  let i = 0;
  while (i < d.length) {
    let meilleure = 0;
    let distance = 0;
    for (const dist of [1, 3]) {
      if (i < dist) continue;
      let l = 0;
      while (l < 258 && i + l < d.length && d[i + l] === d[i + l - dist]) l++;
      if (l > meilleure) [meilleure, distance] = [l, dist];
    }
    if (meilleure < 3) {
      symbole(d[i++]!);
      continue;
    }
    const c = codeLongueur[meilleure]!;
    symbole(257 + c);
    ecrire(meilleure - LONGUEURS[c]![0], LONGUEURS[c]![1]);
    ecrire(inverser(distance - 1, 5), 5);
    i += meilleure;
  }
  symbole(256);
  if (nb) sortie[o++] = tampon & 255;
  // somme de contrôle Adler-32
  let a = 1;
  let b = 0;
  for (let j = 0; j < d.length; ) {
    const fin = Math.min(j + 3800, d.length);
    for (; j < fin; j++) {
      a += d[j]!;
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  for (const v of [b >> 8, b & 255, a >> 8, a & 255]) sortie[o++] = v;
  return sortie.slice(0, o);
}

/** Image PNG 24 bits à partir des pixels RVB. */
export function png(rvb: Uint8Array, largeur: number, hauteur: number): Uint8Array {
  const n = largeur * 3;
  const brut = new Uint8Array((n + 1) * hauteur);
  for (let y = 0; y < hauteur; y++) {
    const o = y * (n + 1);
    brut[o] = 2; // filtre « Up »
    for (let x = 0; x < n; x++) brut[o + 1 + x] = rvb[y * n + x]! - (y ? rvb[(y - 1) * n + x]! : 0);
  }
  const entete = new Uint8Array(13);
  const dv = new DataView(entete.buffer);
  dv.setUint32(0, largeur);
  dv.setUint32(4, hauteur);
  entete.set([8, 2, 0, 0, 0], 8);
  const blocs = [bloc("IHDR", entete), bloc("IDAT", compresser(brut)), bloc("IEND", new Uint8Array(0))];
  const res = new Uint8Array(8 + blocs.reduce((s, b) => s + b.length, 0));
  res.set([137, 80, 78, 71, 13, 10, 26, 10]);
  let o = 8;
  for (const b of blocs) {
    res.set(b, o);
    o += b.length;
  }
  return res;
}

function bloc(type: string, donnees: Uint8Array): Uint8Array {
  const b = new Uint8Array(12 + donnees.length);
  const dv = new DataView(b.buffer);
  dv.setUint32(0, donnees.length);
  for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
  b.set(donnees, 8);
  dv.setUint32(8 + donnees.length, crc32(b.subarray(4, 8 + donnees.length)));
  return b;
}

export function enBase64(d: Uint8Array): string {
  let s = "";
  for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode(...d.subarray(i, i + 0x8000));
  return btoa(s);
}
