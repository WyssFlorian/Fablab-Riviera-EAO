// Enregistrement d'un fichier sur l'ordinateur de la personne.
// Dans claude.ai, la page est un artefact : le téléchargement passe par sa capacité « downloads ».
import { dansArtefact } from "./ia.ts";

/** Rend null si le fichier est parti, une chaîne vide si la personne a refusé, sinon un message d'erreur. */
export async function enregistrerFichier(nom: string, contenu: string | Uint8Array, type: string): Promise<string | null> {
  if (dansArtefact()) {
    const claude = (globalThis as { claude?: { use(n: string): Promise<unknown> } }).claude;
    const dl = (await claude?.use("downloads").catch(() => null)) as { save?: (r: { filename: string; data: string | Uint8Array }) => Promise<unknown> } | null;
    if (dl?.save) {
      try {
        await dl.save({ filename: nom, data: contenu });
      } catch (e) {
        const code = (e as { code?: string })?.code;
        return code === "declined" ? "" : `Enregistrement impossible (${code ?? "erreur"}).`;
      }
      return null;
    }
  }
  const url = URL.createObjectURL(new Blob([contenu as BlobPart], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nom;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return null;
}
