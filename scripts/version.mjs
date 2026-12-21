// Numéro de version affiché en haut à droite, calculé à la construction à partir de l'historique git,
// donc mis à jour à chaque fusion sans rien éditer.
// Version 2 (audit UX, 13.12.2026) : « V.2.<n° de la dernière PR − n° de la PR de la version 2.0> ».
// La PR de la version 2.0 affiche donc V.2.0, les suivantes V.2.1, V.2.2… (un numéro de PR fermée sans fusion
// fait sauter un chiffre). Avant elle : « V.1.<n° de PR> ».
import { execFileSync } from "node:child_process";

export const MAJEURE = 2;
/** Numéro de la PR qui a introduit la version 2.0. */
export const PR_VERSION_2 = 83;

/**
 * Plus grand numéro de PR fusionnée dans des messages de commit.
 * Le plus grand, pas le plus récent : une PR ouverte plus tôt et fusionnée plus tard
 * ne doit pas faire reculer la version (PR #109 fusionnée après #113 : V.2.26 au lieu de V.2.30, 20.12.2026).
 */
export function numeroPR(messages) {
  let max;
  for (const m of messages) {
    const r = /^Merge pull request #(\d+)\b/m.exec(m) ?? /\(#(\d+)\)\s*$/m.exec(m.split("\n")[0]);
    if (r && (max === undefined || Number(r[1]) > max)) max = Number(r[1]);
  }
  return max;
}

export function versionDepuisMessages(messages) {
  const n = numeroPR(messages);
  if (n === undefined) return `V.${MAJEURE}.dev`;
  return n >= PR_VERSION_2 ? `V.2.${n - PR_VERSION_2}` : `V.1.${n}`;
}

/** Version de la construction en cours. EAO_VERSION permet de la forcer. */
export function versionEAO() {
  if (process.env.EAO_VERSION) return process.env.EAO_VERSION;
  try {
    const log = execFileSync("git", ["log", "-n", "200", "--format=%B%x00"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return versionDepuisMessages(log.split("\0").map((s) => s.trim()).filter(Boolean));
  } catch {
    return `V.${MAJEURE}.dev`;
  }
}
