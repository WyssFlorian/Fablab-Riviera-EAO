// Relit la file privée des compléments de stock déposés par l'EAO (projet Inventaire).
// Usage : EAO_CODE_INVENTAIRE=<code> (ou EAO_CODE_MEMBRE=<code>) node scripts/lire-complements.mjs [fichier-sortie.json] [--retirer]
//   Sans --retirer, la file reste intacte. Avec --retirer, chaque dépôt lu est retiré de la file
//   (à faire seulement après l'avoir intégré à l'inventaire).
// Le code membre se pose dans l'environnement, jamais dans un fichier du dépôt.
// Deux façons : la variable ci-dessus, ou un « secret réseau » de l'environnement cloud (hôte du relais,
// en-tête x-code-membre) : le proxy ajoute alors l'en-tête lui-même et aucune variable n'est nécessaire.
import { writeFileSync } from "node:fs";

const relais = (process.env.EAO_RELAIS_URL ?? "https://eao-relais.champi-2026.workers.dev").replace(/\/+$/, "");
const code = (process.env.EAO_CODE_INVENTAIRE ?? process.env.EAO_CODE_MEMBRE)?.trim();
const args = process.argv.slice(2);
const retirer = args.includes("--retirer");
const sortie = args.find((a) => !a.startsWith("--")) ?? `complements-stock-${new Date().toISOString().slice(0, 10)}.json`;
// Sans variable, on essaie quand même : un secret réseau peut ajouter l'en-tête x-code-membre.
const entetes = { ...(code ? { "x-code-membre": code } : {}), origin: "https://eao.fablab-riviera.ch" };
const r = await fetch(`${relais}/complements`, { headers: entetes });
if (!r.ok) {
  console.error(`Le relais a répondu ${r.status} : ${await r.text()}`);
  if (r.status === 401 && !code) console.error("Aucun code : pose EAO_CODE_INVENTAIRE=… ou un secret réseau (en-tête x-code-membre) pour l'hôte du relais.");
  process.exit(1);
}
const { depots } = await r.json();
writeFileSync(sortie, JSON.stringify({ lu_le: new Date().toISOString(), depots }, null, 2));
const n = depots.reduce((s, d) => s + d.complements.length, 0);
console.log(`${depots.length} dépôt(s), ${n} complément(s) → ${sortie} (contient des liens de commande : fichier privé).`);
if (retirer) {
  for (const d of depots) await fetch(`${relais}/complements/${d.id}`, { method: "DELETE", headers: entetes });
  console.log("Dépôts retirés de la file.");
}
