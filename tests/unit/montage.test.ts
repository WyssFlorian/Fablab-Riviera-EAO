import { test } from "node:test";
import assert from "node:assert/strict";
import { fuitesInventaire } from "../../src/lib/inventaire-public.ts";
import { ajouterDepuisInventaire, lireMontage, reduireInventaire } from "../../src/lib/pieces.ts";
import { choisirEmpreinte, empreinteDepuisMontage } from "../../src/lib/empreintes.ts";
import { creerProjet, validerProjet, type Projet } from "../../src/lib/projet.ts";

const to220 = {
  type: "traversant",
  precision: "standard",
  pastilles: [
    { n: 1, nom: "IN", x: 0, y: 0, percage: 1.1 },
    { n: 2, nom: "GND", x: 2.54, y: 0, percage: 1.1 },
    { n: 3, nom: "OUT", x: 5.08, y: 0, percage: 1.1 },
  ],
  corps: { x0: -2.54, y0: -3.2, x1: 7.62, y1: 1.4 },
};

test("points de montage : publiés tels quels, sans note ni source", () => {
  const source = {
    composants: [
      { id: "r1", nom: "Régulateur 7805", famille: "Régulateurs & références", tiroir: "T1", montage: { ...to220, note: "lu sur la fiche", source: "x" }, montage_note: "privé" },
      { id: "r2", nom: "Module", famille: "Modules & capteurs", tiroir: "T1", montage: { type: "module", precision: "fiche", pastilles: [{ n: 1, nom: "https://exemple.org", x: 0, y: 0 }], fixations: [{ x: 1, y: 2, diametre: 3 }, { x: 1 }] } },
      { id: "r3", nom: "Inconnu", famille: "Modules & capteurs", tiroir: "T1", montage: { type: "magique", precision: "fiche", pastilles: [] } },
    ],
  };
  const inv = reduireInventaire(source, "2026-12-05");
  const [a, b, c] = inv.composants;
  assert.deepEqual(a!.montage, to220);
  assert.equal((a as unknown as Record<string, unknown>).montage_note, undefined);
  assert.deepEqual(b!.montage, { type: "module", precision: "fiche", pastilles: [{ n: 1, x: 0, y: 0 }], fixations: [{ x: 1, y: 2, diametre: 3 }] });
  assert.equal(c!.montage, undefined);
  assert.deepEqual(fuitesInventaire(inv), []);
});

test("le garde-fou refuse des points de montage hors format", () => {
  const base = { date: "2026-12-05", source: "test" };
  const f = fuitesInventaire({ ...base, composants: [{ id: "x", nom: "X", montage: { ...to220, note: "acheté sur un site" } }] });
  assert.ok(f.some((m) => m.includes("x : points de montage")));
  assert.ok(fuitesInventaire({ ...base, composants: [{ id: "y", nom: "Y", montage: to220 }] }).length === 0);
  assert.equal(lireMontage({ ...to220, pastilles: [{ n: 1 }, { n: 1 }] }), undefined);
});

test("l'empreinte de la carte suit les points de montage de l'inventaire", () => {
  const e = empreinteDepuisMontage(to220 as never, "7805")!;
  assert.deepEqual(e.pastilles.map((p) => [p.n, p.x, p.y, p.percage]), [[1, 0, 0, 1.1], [2, 2.54, 0, 1.1], [3, 5.08, 0, 1.1]]);
  assert.ok(e.pastilles.every((p) => p.diametre <= 2.54 - 0.5 + 1e-9));
  assert.equal(e.approx, false);
  assert.deepEqual(e.corps, to220.corps);
  assert.equal(empreinteDepuisMontage({ type: "fils", precision: "fiche", pastilles: [{ n: 1, nom: "VCC" }] }), undefined);
  assert.equal(empreinteDepuisMontage({ ...to220, pastilles: [{ n: 1, x: 0, y: 0 }, { n: 2 }] } as never), undefined);
});

test("une pièce prise dans l'inventaire garde ses points de montage et le projet reste valide", () => {
  const p: Projet = creerProjet("Test montage");
  const inv = reduireInventaire({ composants: [{ id: "r1", nom: "Régulateur 7805", famille: "Régulateurs & références", tiroir: "T1", montage: to220 }] }, "2026-12-05");
  const c = ajouterDepuisInventaire(p, inv.composants[0]!);
  assert.deepEqual(c.montage, to220);
  assert.match(choisirEmpreinte(c).nom, /points de montage/);
  const v = validerProjet(p);
  assert.ok(v.valide, JSON.stringify(v.erreurs));
});
