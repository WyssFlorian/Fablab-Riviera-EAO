// Calcul de la carte en tâche de fond : le résultat est reporté dans le projet ouvert, sauf s'il a changé entre-temps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Projet } from "../../src/lib/projet.ts";
import { empreinteProjet, executerCalcul, inchange, reporterCalcul } from "../../src/lib/calcul-carte.ts";

const led = (): Projet => JSON.parse(readFileSync(new URL("../../exemples/exemple-1-temoin-led.json", import.meta.url), "utf8"));

test("résultat reporté : même carte qu'un calcul direct, historique complété, objet du projet gardé", () => {
  const p = led();
  const direct = led();
  const demande = { action: "faces", faces: 2 } as const;
  const n = p.historique.length;
  const copie = structuredClone(p);
  const bilan = executerCalcul(copie, demande);
  p.historique.push({ date: "2026-12-23T10:00:00.000Z", etape: "carte", action: "Noté pendant le calcul", par: "membre" });
  reporterCalcul(p, copie, n);
  executerCalcul(direct, demande);
  assert.deepEqual(p.carte, direct.carte);
  assert.equal(bilan.pistes, p.carte.pistes.length);
  assert.equal(p.historique.length, n + 2);
  assert.equal(p.historique[n]!.action, "Noté pendant le calcul");
});

test("un changement pendant le calcul est vu ; l'historique et le mode d'affichage ne comptent pas", () => {
  const p = led();
  const avant = empreinteProjet(p);
  p.meta.mode = "confirme";
  p.historique.push({ date: "2026-12-23T10:00:00.000Z", etape: "carte", action: "x", par: "membre" });
  assert.equal(inchange(p, avant), true);
  p.composants[0]!.designation += " bis";
  assert.equal(inchange(p, avant), false);
});
