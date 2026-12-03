// Numéro de version affiché en haut à droite : « V.1.<numéro de la dernière PR fusionnée> ».
// Calculé à la construction à partir de l'historique git, donc mis à jour à chaque fusion sans rien éditer.
import { execFileSync } from "node:child_process";

export const MAJEURE = 1;

/** Cherche le numéro de PR le plus récent dans des messages de commit (du plus récent au plus ancien). */
export function numeroPR(messages) {
  for (const m of messages) {
    const r = /^Merge pull request #(\d+)\b/m.exec(m) ?? /\(#(\d+)\)\s*$/m.exec(m.split("\n")[0]);
    if (r) return Number(r[1]);
  }
  return undefined;
}

export function versionDepuisMessages(messages) {
  const n = numeroPR(messages);
  return n === undefined ? `V.${MAJEURE}.dev` : `V.${MAJEURE}.${n}`;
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
