// Transmission des saisies de stock au projet Inventaire (Florian, 13.12.2026) : par la file privée du relais
// quand la page en a un (site eao.fablab-riviera.ch) ; sinon (artefact claude.ai, qui ne peut pas joindre le
// relais) par un fichier que la personne télécharge et transmet à un·e animateur·ice.
import { adresseRelais, deposerComplements } from "./relais.ts";
import { enregistrerFichier } from "./telechargement.ts";

/** Vrai si cette version de la page ne peut rien envoyer seule (pas de relais). */
export const sansRelais = (): boolean => !adresseRelais();

/** Note affichée à côté de chaque saisie de stock quand la page n'a pas de relais. */
export const NOTE_SANS_RELAIS =
  "Dans cette version de la page (claude.ai), rien ne part tout seul vers l'inventaire : enregistre le fichier et transmets-le à un·e animateur·ice (par e-mail, par exemple). Sans ce fichier, le stock du Fablab n'est pas mis à jour.";

/** Libellé du bouton d'envoi selon la version de la page. */
export const libelleEnvoi = (avecRelais: string, sansRelaisTexte = "Télécharger le fichier pour le stock"): string => (sansRelais() ? sansRelaisTexte : avecRelais);

export interface Transmission {
  /** null si c'est parti (file) ou enregistré (fichier), sinon le message d'erreur. */
  erreur: string | null;
  /** Vrai quand la saisie est partie dans un fichier à transmettre, pas dans la file. */
  fichier: boolean;
}

/** Envoie dans la file privée, ou à défaut fait télécharger le fichier `prefixe-AAAA-MM-JJ.json`. */
export async function transmettreComplements(complements: unknown[], prefixe: string): Promise<Transmission> {
  if (!sansRelais()) return { erreur: await deposerComplements(complements), fichier: false };
  const nom = `${prefixe}-${new Date().toISOString().slice(0, 10)}.json`;
  return { erreur: await enregistrerFichier(nom, JSON.stringify({ complements }, null, 2), "application/json"), fichier: true };
}

/** Message après une transmission réussie. */
export const merciTransmission = (t: Transmission, envoye: string): string =>
  t.fichier ? "Fichier enregistré : transmets-le maintenant à un·e animateur·ice, c'est lui qui met le stock à jour." : envoye;
