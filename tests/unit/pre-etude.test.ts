import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { creerProjet, validerProjet } from "../../src/lib/projet.ts";
import {
  appliquerReponses,
  construireInvite,
  controlerPreEtude,
  integrerCahier,
  lireReponseIA,
  questionsOuvertes,
  repondreQuestion,
  reponsesDepuisProjet,
  QUESTION_REFORMULATION,
  PREFIXE_SECTEUR,
  concerneSecteur,
  texteSecteur,
} from "../../src/lib/pre-etude.ts";

const REPONSES = {
  description: "Une veilleuse qui s'allume quand il fait nuit",
  fonctions: "- Mesurer la lumière\n2. Allumer la LED\n\n",
  entrees: "Un capteur de lumière",
  sorties: "Une LED blanche",
  alimentation: "usb",
  secteur: "non",
  microcontroleur: "non",
  largeur: "50",
  hauteur: "30,5",
  faces: "1",
  budget: "10",
  remarques: "",
};

test("les réponses remplissent les besoins et le projet reste valide", () => {
  const p = creerProjet("Veilleuse");
  appliquerReponses(p, REPONSES);
  assert.equal(p.besoins.description, REPONSES.description);
  assert.deepEqual(p.besoins.fonctions, ["Mesurer la lumière", "Allumer la LED"]);
  assert.deepEqual(p.besoins.contraintes, { alimentation: "USB 5 V", tension_v: 5, largeur_max_mm: 50, hauteur_max_mm: 30.5, faces: 1, budget_chf: 10 });
  assert.equal(p.besoins.questions_reponses.length, 3);
  assert.equal(validerProjet(p).valide, true);
});

test("les réponses se relisent depuis le projet (aller-retour)", () => {
  const p = creerProjet("Veilleuse");
  appliquerReponses(p, REPONSES);
  const r = reponsesDepuisProjet(p);
  assert.equal(r.alimentation, "usb");
  assert.equal(r.microcontroleur, "non");
  assert.equal(r.hauteur, "30.5");
  assert.equal(r.fonctions, "Mesurer la lumière\nAllumer la LED");
});

test("effacer une réponse retire le champ correspondant", () => {
  const p = creerProjet("Veilleuse");
  appliquerReponses(p, REPONSES);
  appliquerReponses(p, { ...REPONSES, alimentation: "inconnu", entrees: "", largeur: "" });
  assert.equal(p.besoins.contraintes.alimentation, undefined);
  assert.equal(p.besoins.contraintes.tension_v, undefined);
  assert.equal(p.besoins.contraintes.largeur_max_mm, undefined);
  assert.equal(p.besoins.questions_reponses.length, 2);
});

test("la check-list suit le remplissage", () => {
  const p = creerProjet("Veilleuse");
  assert.equal(controlerPreEtude(p).filter((c) => c.ok).length, 1); // seulement « pas de question ouverte »
  appliquerReponses(p, REPONSES);
  assert.ok(controlerPreEtude(p).every((c) => c.ok));
});

test("l'invite contient le besoin, les règles du Fablab et le format attendu", () => {
  const p = creerProjet("Veilleuse");
  appliquerReponses(p, REPONSES);
  const invite = construireInvite(p);
  assert.match(invite, /Une veilleuse qui s'allume/);
  assert.match(invite, /230 V est autorisée/);
  assert.match(invite, /fusible/);
  assert.match(invite, /terre/);
  assert.match(invite, /membre expérimenté·e avant la première mise sous tension/);
  assert.match(invite, /```json/);
  assert.match(invite, /questions_ouvertes/);
  assert.match(invite, /tutoiement/);
});

const REPONSE_CLAUDE = `Super projet ! J'ai compris que tu veux une veilleuse.

\`\`\`json
{
  "resume": "Veilleuse USB qui allume une LED quand la lumière baisse.",
  "fonctions": ["Mesurer la lumière ambiante", "Allumer la LED sous un seuil", 42],
  "contraintes": { "alimentation": "USB 5 V", "tension_v": "5", "largeur_max_mm": 50, "faces": 3, "budget_chf": -2 },
  "questions_ouvertes": ["Le seuil doit-il être réglable ?"],
  "points_a_verifier": ["Courant de la LED avec la résistance choisie"]
}
\`\`\`

Bonne suite !`;

test("la réponse de Claude est lue, nettoyée et séparée de l'explication", () => {
  const r = lireReponseIA(REPONSE_CLAUDE);
  assert.equal(r.ok, true);
  assert.deepEqual(r.cahier!.fonctions, ["Mesurer la lumière ambiante", "Allumer la LED sous un seuil"]);
  assert.deepEqual(r.cahier!.contraintes, { alimentation: "USB 5 V", tension_v: 5, largeur_max_mm: 50 });
  assert.match(r.explication, /Super projet/);
  assert.match(r.explication, /Bonne suite/);
  assert.doesNotMatch(r.explication, /resume/);
});

test("une réponse sans JSON ou abîmée donne un message clair", () => {
  assert.equal(lireReponseIA("").ok, false);
  assert.match(lireReponseIA("Bonjour, je n'ai rien compris").erreurs[0]!, /bloc/);
  assert.match(lireReponseIA('```json\n{"resume": "x",\n```').erreurs[0]!, /incomplet/);
  // JSON sans clôture de bloc : lu entre la première et la dernière accolade.
  assert.equal(lireReponseIA('Voici : {"resume":"Veilleuse","fonctions":["A"]}').ok, true);
});

test("le cahier s'intègre au projet sans effacer les réponses, et le projet reste valide", () => {
  const p = creerProjet("Veilleuse");
  appliquerReponses(p, REPONSES);
  integrerCahier(p, lireReponseIA(REPONSE_CLAUDE).cahier!, new Date("2026-12-03T10:00:00Z"));
  assert.equal(p.besoins.description, REPONSES.description);
  assert.equal(p.besoins.fonctions.length, 2);
  assert.equal(p.besoins.contraintes.hauteur_max_mm, 30.5);
  assert.deepEqual(questionsOuvertes(p), ["Le seuil doit-il être réglable ?"]);
  assert.ok(p.besoins.questions_reponses.some((q) => q.question === QUESTION_REFORMULATION));
  assert.equal(p.verifications.filter((v) => v.etape === "pre-etude").length, 1);
  assert.equal(p.historique.at(-1)!.par, "ia");
  assert.equal(validerProjet(p).valide, true);

  repondreQuestion(p, "Le seuil doit-il être réglable ?", "Oui, avec un potentiomètre");
  assert.deepEqual(questionsOuvertes(p), []);

  // Deuxième passage : la question répondue reste, les points à vérifier sont remplacés.
  integrerCahier(p, { resume: "Nouveau résumé", fonctions: [], contraintes: {}, questions_ouvertes: [], points_a_verifier: ["Autre point"] });
  assert.equal(p.besoins.fonctions.length, 2);
  assert.ok(p.besoins.questions_reponses.some((q) => q.reponse === "Oui, avec un potentiomètre"));
  assert.equal(p.besoins.questions_reponses.find((q) => q.question === QUESTION_REFORMULATION)!.reponse, "Nouveau résumé");
  assert.deepEqual(p.verifications.map((v) => v.message), ["Autre point"]);
});

test("un projet sur le 230 V n'est pas bloqué mais reçoit les exigences de sécurité", () => {
  const p = creerProjet("Lampe de bureau");
  appliquerReponses(p, { ...REPONSES, alimentation: "secteur230" });
  assert.equal(p.besoins.contraintes.tension_v, 230);
  assert.equal(concerneSecteur(p), true);
  const secu = p.verifications.filter((v) => v.message.startsWith(PREFIXE_SECTEUR)).map((v) => v.message);
  assert.equal(secu.length, 5);
  assert.ok(secu.some((m) => /Fusible/.test(m)));
  assert.ok(secu.some((m) => /terre/.test(m)));
  assert.ok(secu.some((m) => /membre expérimenté·e avant la première mise sous tension/.test(m)));
  assert.equal(validerProjet(p).valide, true);
  assert.ok(controlerPreEtude(p).some((c) => /membre expérimenté·e/.test(c.libelle) && !c.ok));

  // Les exigences survivent au cahier des charges de l'IA, sans doublon.
  integrerCahier(p, { resume: "Lampe", fonctions: [], contraintes: {}, questions_ouvertes: [], points_a_verifier: ["Autre"] });
  assert.equal(p.verifications.filter((v) => v.message.startsWith(PREFIXE_SECTEUR)).length, 5);

  // Retour en USB : les exigences disparaissent.
  appliquerReponses(p, REPONSES);
  assert.equal(p.verifications.filter((v) => v.message.startsWith(PREFIXE_SECTEUR)).length, 0);
});

test("le secteur est aussi détecté dans la description, pas pour un bloc secteur 12 V", () => {
  const p = creerProjet("Variateur");
  appliquerReponses(p, { ...REPONSES, alimentation: "bloc12", description: "Un variateur pour une lampe branchée sur la prise murale" });
  assert.equal(concerneSecteur(p), true);
  appliquerReponses(p, { ...REPONSES, alimentation: "bloc12", description: "Un ruban LED" });
  assert.equal(concerneSecteur(p), false);
});

test("secteur : une mention niée ou un adaptateur basse tension ne déclenche pas l'avertissement", () => {
  for (const t of [
    "Une LED rouge alimentée par une pile 9 V, pas de secteur.",
    "Aucune partie n'est reliée au secteur 230 V.",
    "Fonctionne sans tension secteur, uniquement sur pile.",
    "Pile 9 V (pas de 230 V)",
    "Alimentation par bloc secteur 12 V.",
    "Un adaptateur secteur 5 V USB alimente la carte.",
    "Chargeur USB du téléphone.",
    "Il n'y a ni secteur ni batterie lithium.",
  ])
    assert.equal(texteSecteur(t), false, t);
  for (const t of [
    "Allumer une lampe 230 V sur le secteur avec un relais.",
    "La carte se branche sur une prise murale.",
    "Commander une ampoule 230 V.",
    "Pile 9 V pour la commande, mais le relais coupe le secteur.",
    "Pas d'écran. Le moteur est branché sur le secteur.",
  ])
    assert.equal(texteSecteur(t), true, t);
});

test("exemple reformulé par Claude (pile 9 V, sans secteur) : pas d'avertissement 230 V", () => {
  const p = JSON.parse(readFileSync(new URL("../../exemples/projet-exemple.json", import.meta.url), "utf8"));
  p.besoins.description = "Une petite carte simple face qui allume une LED rouge en continu dès qu'une pile 9 V est branchée. Il n'y a pas d'interrupteur : on débranche la pile pour éteindre.";
  p.besoins.contraintes.remarques = "Carte de test, aucune tension secteur.";
  p.besoins.questions_reponses.push({ question: "Reformulation du besoin (IA)", reponse: "Témoin LED sur pile 9 V, sans liaison au secteur 230 V." });
  assert.equal(concerneSecteur(p), false);
});
