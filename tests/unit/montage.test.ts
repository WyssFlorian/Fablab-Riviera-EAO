import { test } from "node:test";
import assert from "node:assert/strict";
import { fuitesInventaire } from "../../src/lib/inventaire-public.ts";
import { ajouterDepuisInventaire, lireMontage, reduireInventaire } from "../../src/lib/pieces.ts";
import { choisirEmpreinte, empreinteDepuisMontage } from "../../src/lib/empreintes.ts";
import { creerProjet, validerProjet } from "../../src/lib/projet.ts";

const to220 = {
  broches: [
    { nom: "1", fonction: "IN", x: 0, y: 0, percage: 1.1 },
    { nom: "2", fonction: "GND", x: 2.54, y: 0, percage: 1.1 },
    { nom: "3", fonction: "OUT", x: 5.08, y: 0, percage: 1.1 },
  ],
  pas_mm: 2.54,
};
const dims = { longueur_mm: 10.2, largeur_mm: 4.6, hauteur_mm: 15.6 };

test("points de montage : publiés tels quels, sans note ni source ; incertains : pas publiés", () => {
  const source = {
    composants: [
      { id: "r1", nom: "Régulateur 7805", famille: "Régulateurs & références", tiroir: "T1", montage: { ...to220, note: "lu sur la fiche", source: "x" }, montage_note: "privé", dimensions: dims },
      { id: "r2", nom: "Module", famille: "Modules & capteurs", tiroir: "T1", montage: { broches: [{ nom: "1", fonction: "https://exemple.org", x: 0, y: 0 }], fixations: [{ x: 1, y: 2, diametre: 3 }, { x: 1 }] } },
      { id: "r3", nom: "Inconnu", famille: "Modules & capteurs", tiroir: "T1", montage: { broches: [] } },
      { id: "r4", nom: "Transistor", famille: "Semi-conducteurs", tiroir: "T1", montage: to220, montage_a_verifier: true },
    ],
  };
  const inv = reduireInventaire(source, "2026-12-05");
  const [a, b, c, d] = inv.composants;
  assert.deepEqual(a!.montage, to220);
  assert.deepEqual(a!.dimensions, dims);
  assert.equal((a as unknown as Record<string, unknown>).montage_note, undefined);
  assert.deepEqual(b!.montage, { broches: [{ nom: "1", x: 0, y: 0 }], fixations: [{ x: 1, y: 2, diametre: 3 }] });
  assert.equal(c!.montage, undefined);
  assert.equal(d!.montage, undefined);
  assert.deepEqual(fuitesInventaire(inv), []);
});

test("le garde-fou refuse des points de montage hors format", () => {
  const base = { date: "2026-12-05", source: "test" };
  const f = fuitesInventaire({ ...base, composants: [{ id: "x", nom: "X", montage: { ...to220, note: "acheté sur un site" } }] });
  assert.ok(f.some((m) => m.includes("x : points de montage")));
  assert.deepEqual(fuitesInventaire({ ...base, composants: [{ id: "y", nom: "Y", montage: to220 }] }), []);
  assert.equal(lireMontage({ broches: [{ nom: "1", x: 0, y: 0 }, { nom: "1", x: 1, y: 0 }] }), undefined);
});

test("l'empreinte de la carte suit les points de montage et le corps des dimensions", () => {
  const e = empreinteDepuisMontage(to220, "7805", dims)!;
  assert.deepEqual(e.pastilles.map((p) => [p.n, p.x, p.y, p.percage]), [[1, 0, 0, 1.1], [2, 2.54, 0, 1.1], [3, 5.08, 0, 1.1]]);
  assert.ok(e.pastilles.every((p) => p.diametre <= 2.54 - 0.5 + 1e-9));
  assert.equal(e.approx, false);
  assert.deepEqual(e.corps, { x0: 2.54 - 5.1, y0: -2.3, x1: 2.54 + 5.1, y1: 2.3 });
});

test("une pièce prise dans l'inventaire garde ses points de montage et le projet reste valide", () => {
  const p = creerProjet("Test montage");
  const inv = reduireInventaire({ composants: [{ id: "r1", nom: "Régulateur 7805", famille: "Régulateurs & références", tiroir: "T1", montage: to220, dimensions: dims }] }, "2026-12-05");
  const c = ajouterDepuisInventaire(p, inv.composants[0]!);
  assert.deepEqual(c.montage, to220);
  assert.match(choisirEmpreinte(c).nom, /points de montage/);
  const v = validerProjet(p);
  assert.ok(v.valide, JSON.stringify(v.erreurs));
});
