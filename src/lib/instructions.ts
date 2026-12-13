// Instructions supplémentaires pour régénérer une étape avec Claude (Florian, 13.12.2026) :
// à la fin des étapes 2, 3, 4, 7 et 8, le membre écrit ce qu'il veut changer (choix, déplacer, remplacer,
// ajouter, retirer) ; l'invite de l'étape repart du résultat actuel et applique ces instructions.
import type { Projet } from "./projet.ts";

export type EtapeInstructions = "pieces" | "schema" | "carte" | "programmation" | "boitier";

export const EXEMPLES_INSTRUCTIONS: Record<EtapeInstructions, string> = {
  pieces: "Ex. : remplace l'Arduino Nano par un ESP32 ; ajoute un buzzer ; retire R5 ; prends des LED de 3 mm.",
  schema: "Ex. : mets le bouton sur D3 au lieu de D2 ; ajoute une LED témoin d'alimentation ; retire le condensateur C4.",
  carte: "Ex. : mets J1 au bord gauche ; écarte U1 et U2 ; garde la carte à 60 × 40 mm au plus.",
  programmation: "Ex. : la LED clignote deux fois plus vite ; ajoute un réglage du seuil par le potentiomètre ; affiche la température en °C.",
  boitier: "Ex. : forme galet ; déplace le bouton au centre du dessus ; mets la sortie du câble à l'arrière ; retire la grille du buzzer.",
};

/** Résultat actuel de l'étape, à reprendre comme point de départ (rien pour la carte : l'invite le donne déjà). */
function resultatActuel(p: Projet, etape: EtapeInstructions): string {
  if (etape === "pieces")
    return p.composants.length
      ? p.composants.map((c) => `- ${c.ref} : ${c.designation}${c.valeur ? ` ${c.valeur}` : ""} × ${c.quantite}`).join("\n")
      : "";
  if (etape === "schema")
    return (p.netlist?.nets ?? [])
      .map((n) => `- ${n.nom} : ${n.connexions.map((x) => `${x.ref}.${x.broche}`).join(", ")}`)
      .join("\n")
      .slice(0, 6000);
  if (etape === "programmation") return p.programme ? `\`\`\`cpp\n${p.programme.code.slice(0, 12000)}\n\`\`\`` : "";
  return "";
}

/** Texte à ajouter à la fin de l'invite d'une étape ; vide si le membre n'a rien écrit. */
export function sectionInstructions(p: Projet, etape: EtapeInstructions): string {
  const t = p.instructions?.[etape]?.trim();
  if (!t) return "";
  const actuel = resultatActuel(p, etape);
  return [
    "",
    "## Instructions supplémentaires du membre",
    "Pars du résultat actuel et ne change que ce que le membre demande ci-dessous (choix, déplacements, remplacements, ajouts, retraits). Garde le même format de réponse.",
    "Les règles restent prioritaires : stock du Fablab d'abord, règles du 230 V, sécurité. Si une instruction est impossible ou dangereuse, ne l'applique pas et explique pourquoi.",
    ...(actuel ? ["", "Résultat actuel :", actuel] : []),
    "",
    "Instructions du membre :",
    t,
  ].join("\n");
}

/** Ajoute les instructions du membre à l'invite. */
export function avecInstructions(invite: string, p: Projet, etape: EtapeInstructions): string {
  return invite + sectionInstructions(p, etape);
}

/** Enregistre (ou efface) les instructions d'une étape. */
export function noterInstructions(p: Projet, etape: EtapeInstructions, texte: string): void {
  const t = texte.trim().slice(0, 4000);
  if (t) (p.instructions ??= {})[etape] = t;
  else if (p.instructions) {
    delete p.instructions[etape];
    if (!Object.keys(p.instructions).length) delete p.instructions;
  }
}
