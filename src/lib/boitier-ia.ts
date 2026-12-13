// Étape 8 régénérée par Claude d'après les instructions du membre (Florian, 13.12.2026) : Claude modifie
// la description du boîtier (forme, ouvertures, réglages) ; la page recalcule la géométrie et recontrôle.
// Claude ne dessine jamais le 3MF lui-même.
import type { Projet } from "./projet.ts";
import { validerProjet } from "./projet.ts";
import { extraireJSON } from "./pieces.ts";
import { FACES, MODELES_FORME, SORTIES, appliquerSortie, cotes, initialiserBoitier, tailleFace, zonePermise, alertesBoitier } from "./boitier.ts";
import { sectionInstructions } from "./instructions.ts";

type Boitier = NonNullable<Projet["boitier"]>;

/** Champs du boîtier que Claude peut changer. */
const CHAMPS = ["forme", "modele_forme", "forme_demandee", "rayon_mm", "arrondi_dessus_mm", "pupitre_angle_deg", "fermeture", "paroi_mm", "jeu_mm", "hauteur_interieure_mm", "pieds", "materiau", "ouvertures"] as const;

export function construireInviteBoitier(p: Projet): string {
  const b = initialiserBoitier(p);
  const k = cotes(p);
  const actuel: Record<string, unknown> = {};
  for (const c of CHAMPS) if (b[c] !== undefined) actuel[c] = b[c];
  const n1 = (x: number) => Math.round(x * 10) / 10;
  return [
    `Tu aides un membre du Fablab-Riviera à modifier le boîtier imprimé en 3D de son projet « ${p.meta.titre} ». Réponds en français, tutoie le membre.`,
    "La page calcule elle-même la géométrie et le fichier 3MF d'après la description ci-dessous : tu ne modifies que cette description.",
    "",
    "## Boîtier actuel",
    `Extérieur ${n1(k.Lo)} × ${n1(k.Wo)} mm, hauteur ${n1(k.zHaut)} mm (fond ${n1(k.Hfond)} mm). Parois de ${k.t} mm.`,
    `Faces (largeur × hauteur vues de l'extérieur, mm) : ${FACES.map((f) => `${f.id} ${tailleFace(k, f.id).map(n1).join(" × ")}`).join(" ; ")}.`,
    "Position d'une ouverture : x_mm, y_mm = centre, en mm, sur la face vue de l'extérieur, depuis son coin bas gauche. Dessus : x vers la droite, y vers l'arrière.",
    `Zone permise pour le centre de chaque ouverture actuelle : ${(b.ouvertures ?? []).map((o, i) => { const z = zonePermise(k, o); return `#${i} x ${n1(z.u0)} à ${n1(z.u1)}, y ${n1(z.v0)} à ${n1(z.v1)}`; }).join(" ; ") || "aucune ouverture"}.`,
    `Formes particulières que la page sait dessiner (forme = "particuliere", modele_forme) : ${MODELES_FORME.map((m) => `${m.id} (${m.nom} : ${m.detail})`).join(" ; ")}. Sinon forme = "simple".`,
    `Sorties de câble (champ sortie d'une ouverture, la page met la bonne découpe) : ${SORTIES.map((s) => `${s.id} (${s.nom})`).join(" ; ")}.`,
    "",
    "Pièces du projet (ref : désignation) :",
    ...p.composants.map((c) => `- ${c.ref} : ${c.designation}${c.valeur ? ` ${c.valeur}` : ""}`),
    "",
    "Description actuelle du boîtier :",
    "```json",
    JSON.stringify(actuel, null, 2),
    "```",
    "",
    "## Règles",
    "- Les LED ressortent toujours du boîtier (trou du support de LED).",
    "- Fermeture : \"auto\" (clips si les colonnes des vis agrandissent trop le boîtier), \"vis\" (inserts laiton) ou \"clips\".",
    "- Câble 230 V : presse-étoupe ou prise secteur (prise_male en entrée, avec ou sans porte-fusible, prise_femelle en sortie), jamais d'encoche.",
    "- Les ouvertures ne se chevauchent pas et restent dans leur zone permise.",
    "- Matière : PLA, sauf contrainte (extérieur : ASA ; chaleur, choc ou 230 V : PETG).",
    "",
    "## Format de la réponse",
    "Une ou deux phrases d'explication, puis un seul bloc ```json``` : { \"boitier\": { ...les champs à changer... } }.",
    "Pour changer les ouvertures, redonne la liste complète \"ouvertures\" (même format que ci-dessus). Champs permis : " + CHAMPS.join(", ") + ".",
    sectionInstructions(p, "boitier"),
  ].join("\n");
}

export interface LectureBoitier {
  ok: boolean;
  erreurs: string[];
  explication: string;
  boitier?: Boitier;
}

/** Lit la réponse de Claude et prépare le nouveau boîtier (pas encore appliqué). */
export function lireReponseBoitier(texte: string, p: Projet): LectureBoitier {
  const j = extraireJSON(texte);
  if (j.erreur || !j.valeur || typeof j.valeur !== "object") return { ok: false, erreurs: [j.erreur?.replace("liste de pièces", "description du boîtier") ?? "Réponse illisible."], explication: j.explication };
  const v = j.valeur as Record<string, unknown>;
  const src = (v.boitier && typeof v.boitier === "object" ? v.boitier : v) as Record<string, unknown>;
  const nouveau: Boitier = structuredClone(p.boitier ?? {});
  let n = 0;
  for (const c of CHAMPS)
    if (c in src) {
      (nouveau as Record<string, unknown>)[c] = src[c];
      n++;
    }
  if (!n) return { ok: false, erreurs: ["La réponse ne change aucun champ du boîtier."], explication: j.explication };
  const essai = { ...structuredClone(p), boitier: nouveau };
  const r = validerProjet(essai);
  if (!r.valide) return { ok: false, erreurs: r.erreurs.map((e) => `Boîtier proposé refusé : ${e}`), explication: j.explication };
  return { ok: true, erreurs: [], explication: j.explication, boitier: nouveau };
}

/** Applique le boîtier lu : sorties remises aux cotes de la page, puis alertes recalculées. */
export function appliquerReponseBoitier(p: Projet, b: Boitier): string[] {
  p.boitier = b;
  const k = cotes(p);
  for (const o of b.ouvertures ?? []) appliquerSortie(o, k);
  return alertesBoitier(p);
}
