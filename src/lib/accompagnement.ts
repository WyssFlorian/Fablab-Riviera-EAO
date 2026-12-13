// Mode débutant plus accompagnant (Florian, 13.12.2026) : pour l'étape en cours, une seule chose à faire
// maintenant, avec un bouton qui y amène. Lu dans le projet, sans DOM.
import type { Etape, Projet } from "./projet.ts";
import { estCoche } from "./schema.ts";
import { controlerERC } from "./schema.ts";
import { controlerDRC } from "./drc.ts";
import { IMPRESSION } from "./etape-carte.ts";
import { carteProgrammable, PROGRAMME_TELEVERSE, TEST_DE_VIE } from "./programmation.ts";
import { MESSAGE_SORTIE } from "./assemblage.ts";

export interface Action {
  /** Ce que le membre fait maintenant, en une phrase. */
  texte: string;
  /** Élément de l'étape où aller (sélecteur CSS), s'il y en a un. */
  cible?: string;
  libelle?: string;
}

const verifs = (p: Projet, etape: Etape) => p.verifications.filter((v) => v.etape === etape && v.statut === "ok").length;

/** La prochaine action de l'étape, pour le mode débutant. */
export function prochaineAction(p: Projet | null, etape: Etape): Action | undefined {
  if (!p) return etape === "pre-etude" ? { texte: "Commence par « Nouveau projet » ou ouvre un exemple : Ledo t'accompagne ensuite étape par étape." } : undefined;
  switch (etape) {
    case "pre-etude":
      if (!p.besoins.description.trim()) return { texte: "Réponds aux questions une par une, avec tes mots : il n'y a pas de mauvaise réponse.", cible: "#questionnaire", libelle: "Aller aux questions" };
      return { texte: "Demande à Claude de relire ton projet : il pose les questions qui manquent et prépare le cahier des charges.", cible: "#dialogue-ia", libelle: "Demander à Claude" };
    case "pieces":
      if (!p.composants.length) return { texte: "Demande la liste de pièces à Claude : il cherche d'abord dans les tiroirs du Fablab.", cible: "#dialogue-pieces", libelle: "Demander les pièces" };
      return { texte: "Relis la liste : chaque pièce dit dans quel tiroir la trouver. Quand tout te va, passe au schéma.", cible: "#liste-pieces", libelle: "Voir la liste" };
    case "schema":
      if (!p.netlist.nets.length) return { texte: "Demande le schéma à Claude : il relie tes pièces, la page le contrôle et le dessine.", cible: "#dialogue-schema", libelle: "Demander le schéma" };
      if (controlerERC(p).some((e) => e.niveau === "erreur")) return { texte: "Le contrôle a trouvé une erreur : écris-la dans les instructions en bas de l'étape et redemande le schéma à Claude.", cible: "#erc", libelle: "Voir l'erreur" };
      return { texte: "Le schéma est contrôlé. Regarde le dessin, puis passe à la carte.", cible: "#dessin-schema", libelle: "Voir le schéma" };
    case "carte":
      if (!p.carte.placements.length) return { texte: "Clique sur « Placer et router » : la page place les pièces et trace les pistes toute seule.", cible: '[data-r="placer"]', libelle: "Placer et router" };
      if (controlerDRC(p).some((e) => e.niveau === "erreur")) return { texte: "Le contrôle DRC a trouvé une erreur : demande à Claude un meilleur placement.", cible: "#dialogue-carte", libelle: "Demander à Claude" };
      if (!estCoche(p, IMPRESSION, "carte")) return { texte: "Imprime la carte à l'échelle 1, pose tes pièces dessus pour vérifier, puis coche les contrôles.", cible: "#drc", libelle: "Aller aux contrôles" };
      return { texte: "La carte est prête : passe à la gravure.", cible: "#apercu-carte", libelle: "Voir la carte" };
    case "cnc":
      if (!verifs(p, "cnc")) return { texte: "Avec un·e animateur·ice : lance les fichiers dans l'ordre sur la Wegstr, puis coche les contrôles à la machine.", cible: "#fichiers-cnc", libelle: "Voir les fichiers" };
      return { texte: "Carte gravée : passe au montage.", cible: "#fichiers-cnc", libelle: "Voir les fichiers" };
    case "montage": {
      const soudees = p.verifications.some((v) => v.etape === "montage" && v.statut === "ok" && v.message.startsWith("Soudé :"));
      if (!soudees) return { texte: "Soude les pièces dans l'ordre des numéros, de la plus basse à la plus haute, et coche chacune.", cible: "#soudure", libelle: "Ordre de soudure" };
      if (!estCoche(p, MESSAGE_SORTIE, "montage")) return { texte: "Fais les contrôles avant de brancher, puis la mise sous tension pas à pas. À la fin, confirme le retrait des pièces du stock.", cible: "#controles-montage", libelle: "Contrôles avant tension" };
      return { texte: "Carte montée et testée : bravo !", cible: "#tension", libelle: "Voir les tests" };
    }
    case "programmation":
      if (!carteProgrammable(p)) return undefined;
      if (!estCoche(p, TEST_DE_VIE, "programmation")) return { texte: "Téléverse d'abord le test de vie : il vérifie la carte et les fils sans bibliothèque.", cible: "#prog-test", libelle: "Test de vie" };
      if (!p.programme) return { texte: "Demande le programme complet à Claude : il utilise les broches de ton schéma.", cible: "#prog-complet", libelle: "Demander le programme" };
      if (!estCoche(p, PROGRAMME_TELEVERSE, "programmation")) return { texte: "Télécharge le programme, ouvre-le dans l'IDE Arduino et téléverse-le.", cible: "#prog-complet", libelle: "Le programme" };
      return { texte: "Teste les fonctions une par une et coche-les.", cible: "#prog-tests", libelle: "Tests des fonctions" };
    case "boitier": {
      const b = p.boitier;
      if (!b?.choix) return { texte: "Choisis « Imprimer en 3D » (conseillé) : la page dessine le boîtier d'après ta carte.", cible: "#boitier-choix", libelle: "Choisir" };
      if (!b.mesures?.confirme) return { texte: "Mesure ta carte montée au pied à coulisse, entre les cotes et coche la case.", cible: "#boitier-mesures", libelle: "Mesurer" };
      if (b.choix === "commerce") return { texte: "Cherche un boîtier au moins aussi grand que les cotes données, puis note sa référence.", cible: "#boitier-commerce", libelle: "Cotes du boîtier" };
      if (!verifs(p, "boitier")) return { texte: "Fais glisser les ouvertures où tu les veux, puis vérifie l'aperçu 3D.", cible: "#boitier-esquisse", libelle: "Placer les ouvertures" };
      return { texte: "Télécharge le fichier 3MF et imprime-le avec un·e animateur·ice.", cible: "#boitier-apercu", libelle: "Fichier à imprimer" };
    }
  }
}
