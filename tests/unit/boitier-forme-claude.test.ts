// Forme du boîtier générée par Claude et consignes de placement de la description (Florian, 19.12.2026) :
// « Forme de feu de signalisation routière. U2 en haut au-dessus des LED. SW1 en dessous du boîtier. »
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validerProjet, type Projet } from "../../src/lib/projet.ts";
import { lireConsignes } from "../../src/lib/consignes-boitier.ts";
import { alertesBoitier, cotes, fichierBoitier, fichiersModifiables, geometrie, nomFace, reproposerOuvertures } from "../../src/lib/boitier.ts";
import { estFerme, volume } from "../../src/lib/maillage.ts";
import { appliquerReponseBoitier, consignesNonTenues, construireInviteBoitier, lireReponseBoitier, resumeForme } from "../../src/lib/boitier-ia.ts";

const feu = (): Projet => JSON.parse(readFileSync(new URL("../donnees/projet-feu-signalisation.json", import.meta.url), "utf8")) as Projet;
const ouv = (p: Projet, ref: string) => p.boitier!.ouvertures!.find((o) => o.ref === ref)!;

test("consignes lues dans la description : U2 au-dessus des LED, SW1 sous le boîtier", () => {
  const p = feu();
  const c = lireConsignes(p.boitier!.forme_demandee, p.composants);
  assert.equal(c.length, 2);
  assert.deepEqual(c[0]!.relation, { sens: "dessus", cibles: ["D4", "D5", "D6"], nom: "les LED" });
  assert.equal(c[0]!.ref, "U2");
  assert.equal(c[1]!.ref, "SW1");
  assert.equal(c[1]!.cote, "bas");
  assert.deepEqual(lireConsignes("Boîte toute simple, sans rien de spécial", p.composants), []);
  assert.equal(lireConsignes("D4 à gauche de D5", p.composants)[0]!.relation!.sens, "gauche");
});

test("sans Claude, la page applique les consignes au lieu de les ignorer", () => {
  const p = feu();
  // avant : U2 en presse-étoupe à l'arrière, SW1 sur le couvercle (capture de Florian)
  assert.equal(ouv(p, "SW1").face, "dessus");
  reproposerOuvertures(p);
  const u2 = ouv(p, "U2");
  assert.equal(u2.face, "dessus", "détecteur PIR : lentille dans le couvercle, pas un presse-étoupe");
  assert.ok(!u2.sortie);
  assert.ok(u2.largeur_mm > 20);
  const leds = ["D4", "D5", "D6"].map((r) => ouv(p, r));
  assert.ok(leds.every((o) => u2.y_mm - u2.hauteur_mm / 2 >= o.y_mm + o.hauteur_mm / 2), "U2 au-dessus des LED");
  assert.equal(ouv(p, "SW1").face, "dessous", "SW1 sous le boîtier posé à plat");
  assert.deepEqual(consignesNonTenues(p), []);
  assert.ok(!alertesBoitier(p).some((a) => /Consigne de ta description/.test(a)));
  // une consigne cassée à la main est signalée clairement
  ouv(p, "SW1").face = "dessus";
  assert.ok(alertesBoitier(p).some((a) => /Consigne de ta description pas respectée : « SW1 en dessous du boîtier »/.test(a)));
  // et l'alerte « forme pas encore générée » remplace l'ancien « Demande actualisée »
  assert.ok(alertesBoitier(p).some((a) => /Forme décrite pas encore générée/.test(a)));
});

test("invite « forme » : description du membre, consignes, moyens (debout, visières)", () => {
  const p = feu();
  const t = construireInviteBoitier(p, "forme");
  assert.match(t, /> Forme de feu de signalisation routière/);
  assert.match(t, /U2 au-dessus de les LED \(D4, D5, D6\)/);
  assert.match(t, /SW1 sous le boîtier/);
  assert.match(t, /orientation/);
  assert.match(t, /"visiere"/);
  assert.match(t, /Si un détail ne peut pas être fait/);
});

test("réponse de Claude : feu debout, LED alignées verticalement, visières, U2 en haut, SW1 sous la base", () => {
  const p = feu();
  reproposerOuvertures(p);
  const ref = (r: string) => ({ ...ouv(p, r) });
  const x = 45;
  const reponse = {
    boitier: {
      forme: "particuliere",
      modele_forme: "libre",
      orientation: "debout",
      interieur: { largeur_mm: 70, profondeur_mm: 150 },
      ouvertures: [
        { ...ref("D6"), face: "dessus", x_mm: x, y_mm: 100 },
        { ...ref("D5"), face: "dessus", x_mm: x, y_mm: 72 },
        { ...ref("D4"), face: "dessus", x_mm: x, y_mm: 44 },
        { ...ref("U2"), face: "dessus", x_mm: x, y_mm: 133 },
        { ...ref("SW1"), face: "avant", x_mm: x, y_mm: 20 },
      ],
      ajouts: ["D6", "D5", "D4"].map((r, i) => ({ nom: `Visière de ${r}`, type: "visiere", face: "dessus", x_mm: x, y_mm: [100, 72, 44][i], largeur_mm: 20, saillie_mm: 15, tour_deg: 200, ref: r })),
    },
  };
  const lu = lireReponseBoitier(`Voici ton feu.\n\`\`\`json\n${JSON.stringify(reponse)}\n\`\`\``, p);
  assert.ok(lu.ok, lu.erreurs.join(" "));
  appliquerReponseBoitier(p, lu.boitier!);
  assert.ok(validerProjet(p).valide);
  const k = cotes(p);
  assert.ok(k.Wo >= 150 && k.Lo < 100, `feu plus haut que large : ${k.Lo} × ${k.Wo}`);
  assert.deepEqual(consignesNonTenues(p), [], "SW1 sur la base = sous le boîtier debout");
  assert.equal(nomFace(p.boitier, "avant"), "Base (posée sur la table)");
  const g = geometrie(p);
  assert.equal(g.ajouts.length, 3);
  for (const m of g.ajouts) {
    assert.ok(estFerme(m), m.nom);
    assert.ok(volume(m) > 0, m.nom);
    // collée sur le couvercle, elle dépasse vers l'extérieur
    assert.ok(Math.min(...m.sommets.map((s) => s[2])) >= k.zHaut - 0.01);
    assert.ok(Math.max(...m.sommets.map((s) => s[2])) <= k.zHaut + 15.01);
  }
  assert.ok(new TextDecoder().decode(fichierBoitier(p)).length > 0);
  assert.ok(fichiersModifiables(p).length > 0);
  assert.match(resumeForme(p), /debout/);
  assert.match(resumeForme(p), /Visière de D6/);
  // pas de patins dans le plancher (devenu le dos)
  const anneaux = (q: Projet) => geometrie(q).fond.find((m) => m.nom === "Plancher (patins)")!.sommets.length;
  const aPlat = structuredClone(p);
  aPlat.boitier!.orientation = "a_plat";
  assert.ok(anneaux(p) < anneaux(aPlat));
  assert.ok(alertesBoitier(p).some((a) => /imprimées? à part/.test(a)));
});

test("volume ajouté hors de sa face : refusé et signalé", () => {
  const p = feu();
  reproposerOuvertures(p);
  p.boitier!.ajouts = [{ nom: "Pied", type: "pave", face: "avant", x_mm: 500, y_mm: 5, largeur_mm: 30, hauteur_mm: 10, saillie_mm: 10 }];
  assert.equal(geometrie(p).ajouts.length, 0);
  assert.ok(alertesBoitier(p).some((a) => /« Pied » \(volume ajouté\) dépasse/.test(a)));
});
