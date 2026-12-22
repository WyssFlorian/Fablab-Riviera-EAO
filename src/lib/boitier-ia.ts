// Étape 8 régénérée par Claude d'après les instructions du membre (Florian, 13.12.2026) : Claude modifie
// la description du boîtier (forme, ouvertures, réglages) ; la page recalcule la géométrie et recontrôle.
// Claude ne dessine jamais le 3MF lui-même.
import type { Projet } from "./projet.ts";
import { validerProjet } from "./projet.ts";
import { extraireJSON } from "./pieces.ts";
import { FACES, MODELES_FORME, SORTIES, appliquerSortie, consigneTenue, consignesBoitier, cotes, initialiserBoitier, nomFace, tailleFace, zonePermise, alertesBoitier } from "./boitier.ts";
import { decrireConsigne } from "./consignes-boitier.ts";
import { sectionInstructions } from "./instructions.ts";

type Boitier = NonNullable<Projet["boitier"]>;

/** Champs du boîtier que Claude peut changer. */
const CHAMPS = ["forme", "modele_forme", "forme_demandee", "orientation", "interieur", "rayon_mm", "arrondi_dessus_mm", "pupitre_angle_deg", "fermeture", "paroi_mm", "jeu_mm", "hauteur_interieure_mm", "pieds", "materiau", "lieux", "a_loger", "ouvertures", "ajouts"] as const;

/**
 * Invite du boîtier. « forme » (Florian, 19.12.2026) : Claude génère la forme décrite par le membre (« Forme de feu
 * de signalisation… ») et place chaque pièce selon ses consignes ; « instructions » : instructions supplémentaires.
 */
export function construireInviteBoitier(p: Projet, but: "forme" | "instructions" = "instructions"): string {
  const b = initialiserBoitier(p);
  const k = cotes(p);
  const actuel: Record<string, unknown> = {};
  for (const c of CHAMPS) if (b[c] !== undefined) actuel[c] = b[c];
  const n1 = (x: number) => Math.round(x * 10) / 10;
  const consignes = consignesBoitier(p);
  return [
    `Tu aides un membre du Fablab-Riviera à ${but === "forme" ? "donner à son boîtier imprimé en 3D la forme qu'il décrit" : "modifier le boîtier imprimé en 3D"} de son projet « ${p.meta.titre} ». Réponds en français, tutoie le membre.`,
    "La page calcule elle-même la géométrie et le fichier 3MF d'après la description ci-dessous : tu ne modifies que cette description.",
    ...(but === "forme"
      ? [
          "",
          "## Forme demandée par le membre",
          ...(b.forme_demandee ?? "").split("\n").map((l) => `> ${l}`),
          "",
          "Génère cette forme avec les moyens ci-dessous : orientation, taille intérieure, rayon des angles, ouvertures et volumes ajoutés. Reste aussi proche que possible de l'objet décrit (proportions, alignements, détails reconnaissables).",
          "Respecte chacune des consignes de placement du membre : face, au-dessus, en dessous, à gauche, à droite de telle pièce.",
          ...(consignes.length ? ["Consignes lues par la page (la page vérifie ta réponse) :", ...consignes.map((c) => `- ${decrireConsigne(c)} (« ${c.texte} »)`)] : []),
          "Si un détail ne peut pas être fait avec ces moyens, dis-le clairement dans ton explication, et propose la meilleure approche.",
        ]
      : []),
    "",
    "## Boîtier actuel",
    `Extérieur ${n1(k.Lo)} × ${n1(k.Wo)} mm, hauteur ${n1(k.zHaut)} mm (fond ${n1(k.Hfond)} mm). Parois de ${k.t} mm. La carte (${n1(k.L)} × ${n1(k.W)} mm) est posée à plat sur le fond ; le couvercle (dessus) se visse ou se clipse.`,
    `Faces (largeur × hauteur vues de l'extérieur, mm) : ${FACES.map((f) => `${f.id} ${tailleFace(k, f.id).map(n1).join(" × ")}`).join(" ; ")}.`,
    "Position d'une ouverture : x_mm, y_mm = centre, en mm, sur la face vue de l'extérieur, depuis son coin bas gauche. Dessus : x vers la droite, y vers l'arrière.",
    "",
    "## Moyens pour la forme",
    "- orientation : \"a_plat\" (couvercle en haut, défaut) ou \"debout\" : le boîtier tient debout sur sa face avant ; le couvercle (face dessus) devient la façade tournée vers le membre, y vers le haut ; la face arriere devient le haut, la face avant la base posée sur la table, la face dessous le dos. Pour un objet vertical (feu de signalisation, tour, colonne), choisis debout.",
    `- interieur : { \"largeur_mm\", \"profondeur_mm\" } = taille intérieure minimale en x et en y (la carte reste centrée), pour allonger le boîtier (actuel : intérieur ${n1(k.Lo - 2 * k.t)} × ${n1(k.Wo - 2 * k.t)} mm) ; hauteur_interieure_mm pour la profondeur en z.`,
    "- rayon_mm : rayon des angles vus de dessus (0 à 50).",
    "- ajouts : volumes collés à l'extérieur d'une face, imprimés à part : { nom, type, face, x_mm, y_mm, largeur_mm, hauteur_mm?, saillie_mm, tour_deg?, ref? }. type \"visiere\" = tube coupé autour d'une ouverture (largeur_mm = diamètre intérieur, tour_deg = part du tour couverte, centrée vers le haut de la face : 180 demi-tube, 360 anneau) ; \"cylindre\" (largeur_mm = diamètre) ; \"pave\" (largeur_mm × hauteur_mm sur la face). saillie_mm = ce qui dépasse de la face. Le centre reste sur la face ; un pied (pavé sur la base) peut déborder pour la stabilité.",
    "- type \"profil\" d'ajout : pièce plate de contour libre. contour = [[x, y], …] en mm autour de (x_mm, y_mm), trous = [{ x_mm, y_mm, diametre_mm }]. pose \"a_plat\" : posée sur la face, saillie_mm = épaisseur. pose \"debout_x\" ou \"debout_y\" : dressée sur la face, x le long de l'axe x (ou y) de la face, y = distance à la face (0 = sur la face), largeur_mm = épaisseur, saillie_mm = hauteur totale. ecart_mm : distance à la face. montage : \"colle\", \"visse\" ou \"libre\" (pièce mobile). Pour un bras, une poignée, une équerre, un levier, un support d'appareil.",
    "- lieux : { \"REF\": \"dedans\" | \"sous_couvercle\" | \"dehors\" } pour les pièces reliées par fils : dans le boîtier (la page fait leur logement), capteur tactile collé sous le couvercle, ou dehors par un câble.",
    "- a_loger : [{ nom, ref?, longueur_mm, largeur_mm, hauteur_mm }] : taille d'un module à loger dans le boîtier.",
    "Exemple (feu debout) : visière de demi-tube au-dessus de chaque LED, largeur_mm 20, saillie_mm 15, tour_deg 200, face \"dessus\", même x_mm, y_mm que l'ouverture de la LED, ref de la LED.",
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
    "- Les ouvertures ne se chevauchent pas et restent dans leur zone permise (recalcule-la si tu changes la taille : bord à au moins 6 mm du contour). Garde pour chaque pièce sa largeur et sa hauteur d'ouverture actuelles.",
    "- Une pièce par fils peut aller sur n'importe quelle face ; une LED soudée sur la carte doit rester au-dessus de la carte, sur le dessus.",
    "- Matière : PLA, sauf contrainte (extérieur : ASA ; chaleur, choc ou 230 V : PETG).",
    "",
    "## Format de la réponse",
    "Une ou deux phrases d'explication, puis un seul bloc ```json``` : { \"boitier\": { ...les champs à changer... } }.",
    "Pour changer les ouvertures ou les ajouts, redonne la liste complète (même format que ci-dessus). Champs permis : " + CHAMPS.join(", ") + ".",
    ...(but === "forme" ? ['Mets forme = "particuliere" et modele_forme = "libre", sauf si la forme est exactement un galet, un pupitre ou des pans coupés.'] : []),
    ...(but === "instructions" ? [sectionInstructions(p, "boitier")] : []),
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

/** Consignes de la description que la réponse de Claude ne tient pas (message clair pour le membre). */
export function consignesNonTenues(p: Projet): string[] {
  return consignesBoitier(p).flatMap((c) => {
    const t = consigneTenue(p, c);
    return t.ok ? [] : [`« ${c.texte} » : ${t.pourquoi}`];
  });
}

/** Résumé de la forme générée, en clair. */
export function resumeForme(p: Projet): string {
  const b = p.boitier ?? {};
  const k = cotes(p);
  const n1 = (x: number) => String(Math.round(x * 10) / 10).replace(".", ",");
  const taille = estDeboutB(b) ? `debout, ${n1(k.Lo)} mm de large, ${n1(k.Wo)} mm de haut, ${n1(k.zHaut)} mm de profondeur` : `${n1(k.Lo)} × ${n1(k.Wo)} × ${n1(k.zHaut)} mm`;
  const aj = b.ajouts?.length ? `, ${b.ajouts.length} volume${b.ajouts.length > 1 ? "s" : ""} ajouté${b.ajouts.length > 1 ? "s" : ""} (${b.ajouts.map((a) => a.nom).join(", ")})` : "";
  const faces = [...new Set((b.ouvertures ?? []).map((o) => o.face))].map((f) => `${nomFace(b, f).toLowerCase()} : ${(b.ouvertures ?? []).filter((o) => o.face === f).map((o) => o.ref ?? o.nom).join(", ")}`).join(" ; ");
  return `Boîtier ${taille}${aj}. ${faces ? `Pièces — ${faces}.` : ""}`;
}

const estDeboutB = (b: Projet["boitier"]) => b?.orientation === "debout";
