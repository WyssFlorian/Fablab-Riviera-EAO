// Prépare la copie publique de l'inventaire du Fablab à partir du fichier source complet du projet « Inventaire ».
// Garde seulement : nom, valeur, famille, tiroir, case, quantité, statut, référence, fiche technique, prix estimatif,
// repère sur la photo du tiroir, dimensions, points de montage et cotes de façade (mm), vignette (image SVG de repère), et pour les tiroirs : libellé et photo (sauf tiroirs privés).
// Jamais de prix exact, de date d'achat, de lien d'achat ni de mention du fournisseur des achats.
// Usage : npm run inventaire -- <source-complete.json> [sortie.json] [date AAAA-MM-JJ] [dossier des photos de tiroirs]
// Formes de source acceptées : une liste de fiches, { composants: [...], tiroirs: [...] } (listes ou { id: fiche })
// ou { collections: { composants: ..., tiroirs: ... } } (export de la base de la page d'inventaire).
// Avec un dossier de photos, les photos des tiroirs publics sont copiées dans public/photos/ et celles qui ne sont
// plus publiées (tiroir devenu privé, photo renommée) en sont retirées.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FICHIER_PHOTO_TIROIR, reduireInventaire } from "../src/lib/pieces.ts";
import { fuitesInventaire } from "../src/lib/inventaire-public.ts";

const [entree, sortie = "inventaire/inventaire-fablab.json", date, dossierPhotos] = process.argv.slice(2);
const PHOTOS = "public/photos";
// Tiroirs utilisés en électronique : seuls ceux-là (et les commandes « NL ») vont dans la copie publique.
const CONFIG = "inventaire/tiroirs-eao.json";
const config = existsSync(CONFIG) ? JSON.parse(readFileSync(CONFIG, "utf8")) : {};
const tiroirsGardes = Array.isArray(config.tiroirs) ? new Set(config.tiroirs) : undefined;
const avertissementPrive = typeof config.avertissement_prive === "string" ? config.avertissement_prive : undefined;
if (!entree) {
  console.error("Usage : npm run inventaire -- <source-complete.json> [sortie.json] [AAAA-MM-JJ]");
  process.exit(1);
}
if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.error(`Date « ${date} » illisible : il faut AAAA-MM-JJ.`);
  process.exit(1);
}

let brut = JSON.parse(readFileSync(entree, "utf8"));
if (brut && !Array.isArray(brut) && brut.collections) brut = brut.collections;

const publiees = () => new Set(existsSync(PHOTOS) ? readdirSync(PHOTOS).filter((f) => FICHIER_PHOTO_TIROIR.test(f)) : []);
if (dossierPhotos) {
  // Première passe sans contrôle des fichiers : liste des photos que la copie publique doit montrer.
  const voulues = new Set((reduireInventaire(brut, date, undefined, { tiroirsGardes, avertissementPrive }).tiroirs ?? []).filter((t) => t.photo).map((t) => t.photo.replace(/^photos\//, "")));
  mkdirSync(PHOTOS, { recursive: true });
  for (const f of voulues) {
    if (existsSync(join(dossierPhotos, f))) copyFileSync(join(dossierPhotos, f), join(PHOTOS, f));
    else console.warn(`Photo ${f} absente de ${dossierPhotos} : tiroir publié sans photo.`);
  }
  for (const f of publiees()) if (!voulues.has(f)) rmSync(join(PHOTOS, f));
}

const inv = reduireInventaire(brut, date, undefined, { photosDisponibles: publiees(), tiroirsGardes, avertissementPrive });
if (!inv.composants.length) {
  console.error("Aucune fiche lue : le fichier source n'a pas la forme attendue (liste « composants »).");
  process.exit(1);
}
const fuites = fuitesInventaire(inv);
if (fuites.length) {
  console.error("Copie publique refusée, fuite détectée :\n- " + fuites.slice(0, 20).join("\n- "));
  process.exit(1);
}
writeFileSync(sortie, JSON.stringify(inv, null, 1) + "\n");
const avecPrix = inv.composants.filter((f) => f.prix_estimatif_chf !== undefined).length;
const avecRepere = inv.composants.filter((f) => f.repere).length;
const photos = (inv.tiroirs ?? []).filter((t) => t.photo).length;
console.log(
  `${sortie} : ${inv.composants.length} fiches (${inv.date}), dont ${avecPrix} avec prix estimatif et ${avecRepere} avec repère ; ${photos} photos de tiroirs.`,
);
