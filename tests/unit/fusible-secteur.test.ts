// Fusible du secteur suivi sur la phase, et détection du 230 V dans les textes : projets volontairement faux.
import { test } from "node:test";
import assert from "node:assert/strict";
import { creerProjet, type Composant, type Projet } from "../../src/lib/projet.ts";
import { controlerERC } from "../../src/lib/schema.ts";
import { appliquerReponses, concerneSecteur, controlerPreEtude, indiceSecteur, reponsesDepuisProjet, texteSecteur } from "../../src/lib/pre-etude.ts";

const comp = (ref: string, designation: string, ...noms: string[]): Composant => ({
  ref, designation, quantite: 1, source: "inventaire", broches: noms.map((nom, i) => ({ numero: String(i + 1), nom, type: "passive" })),
});
const net = (nom: string, ...c: string[]) => ({ nom, classe: "signal" as const, connexions: c.map((x) => ({ ref: x.split(".")[0]!, broche: x.split(".")[1]! })) });

/** Lampe commandée par un relais : bornier d'entrée L N PE, fusible, relais, bornier de sortie. */
function lampe(nets: ReturnType<typeof net>[], plus: Composant[] = [], entree = "Bornier secteur 3 points"): Projet {
  const p = creerProjet("Lampe");
  p.besoins.contraintes.tension_v = 230;
  p.composants = [comp("J1", entree, "L", "N", "PE"), comp("F1", "Fusible 5x20 T1A", "1", "2"), comp("K1", "Relais 5 V", "COM", "NO"), comp("J2", "Bornier de la lampe", "L", "N", "PE"), ...plus];
  p.netlist = { nets: [...nets, net("PE", "J1.3", "J2.3")] };
  return p;
}
const juste = () => [net("L", "J1.1", "F1.1"), net("L_F", "F1.2", "K1.1"), net("L_CH", "K1.2", "J2.1"), net("N", "J1.2", "J2.2")];
const points = (p: Projet, niveau: "erreur" | "avertissement") => controlerERC(p).filter((x) => x.niveau === niveau && x.message.startsWith("Secteur 230 V")).map((x) => x.message);

test("fusible en série sur la phase : aucun message", () => {
  const p = lampe(juste());
  assert.deepEqual(points(p, "erreur"), []);
  assert.deepEqual(points(p, "avertissement"), []);
});

test("fusible sur le neutre, ponté, ou phase qui l'évite : erreur", () => {
  const neutre = lampe([net("L", "J1.1", "K1.1"), net("L_CH", "K1.2", "J2.1"), net("N", "J1.2", "F1.1"), net("N_F", "F1.2", "J2.2")]);
  assert.match(points(neutre, "erreur").join("\n"), /F1 est sur le neutre/);
  assert.match(points(neutre, "erreur").join("\n"), /K1 \(Relais 5 V\) est branché sur la phase avant le fusible/);
  const ponte = lampe([net("L", "J1.1", "F1.1", "F1.2", "K1.1"), net("L_CH", "K1.2", "J2.1"), net("N", "J1.2", "J2.2")]);
  assert.match(points(ponte, "erreur").join("\n"), /F1 est court-circuité/);
  // fusible sur la basse tension : la phase n'est pas protégée
  const ailleurs = lampe([net("L", "J1.1", "K1.1"), net("L_CH", "K1.2", "J2.1"), net("N", "J1.2", "J2.2"), net("+12V", "F1.1"), net("VOUT", "F1.2")]);
  assert.match(points(ailleurs, "erreur").join("\n"), /aucun fusible n'est relié à la phase/);
});

test("une pièce branchée avant le fusible est signalée, un interrupteur est admis", () => {
  const nets = juste();
  nets[0]!.connexions.push({ ref: "T1", broche: "1" });
  nets[3]!.connexions.push({ ref: "T1", broche: "2" });
  assert.match(points(lampe(nets, [comp("T1", "Transformateur 230 V / 9 V", "pri1", "pri2")]), "erreur").join("\n"), /T1 .*avant le fusible/);
  const inter = [net("L", "J1.1", "S1.1"), net("L_S", "S1.2", "F1.1"), ...juste().slice(1)];
  assert.deepEqual(points(lampe(inter, [comp("S1", "Interrupteur à bascule", "1", "2")]), "erreur"), []);
  // interrupteur en parallèle du fusible : contourné
  const pont = [net("L", "J1.1", "F1.1", "S1.1"), net("L_F", "F1.2", "K1.1", "S1.2"), ...juste().slice(2)];
  assert.match(points(lampe(pont, [comp("S1", "Interrupteur à bascule", "1", "2")]), "erreur").join("\n"), /F1 est contourné/);
});

test("sortie reliée avant le fusible : avertissement ; bornes sans nom de net L reconnues par le connecteur", () => {
  const nets = juste();
  nets[0]!.connexions.push({ ref: "J2", broche: "1" });
  nets[2]!.connexions = [{ ref: "K1", broche: "2" }];
  assert.match(points(lampe(nets), "avertissement").join("\n"), /J1 et J2 sont reliés à la phase avant le fusible/);
  const sansNom = juste();
  sansNom[0]!.nom = "ARRIVEE";
  assert.deepEqual(points(lampe(sansNom), "erreur"), []);
});

test("porte-fusible câblé à la place du fusible, ou fusible dans l'embase", () => {
  const porte = lampe(juste());
  porte.composants[1]!.designation = "Porte-fusible pour circuit imprimé 5×20";
  assert.deepEqual(points(porte, "erreur"), []);
  const embase = lampe([net("L", "J1.1", "K1.1"), ...juste().slice(2)], [], "Embase secteur IEC C14 avec porte-fusible");
  embase.composants = embase.composants.filter((c) => c.ref !== "F1");
  assert.deepEqual(points(embase, "erreur"), []);
  assert.match(points(embase, "avertissement").join("\n"), /J1 contient le fusible/);
});

test("secteur : formulations reconnues, valeurs de pièces et basse tension écartées", () => {
  for (const t of ["Alimenté en 240V", "moteur 380 V triphasé", "On va la brancher au mur", "appareil branché dans le mur du salon", "Prise électrique commandée", "230 VAC", "220 volts"]) assert.equal(texteSecteur(t), true, t);
  for (const t of ["un relais qui commande une lampe de salon", "une ampoule E27", "Piloter un chauffage d'appoint", "allumer la bouilloire"]) assert.equal(indiceSecteur(t), true, t);
  for (const t of ["Condensateur 400 V dans le tiroir", "pile 9 V", "ruban LED 12 V", "fixer le boîtier au mur", "bloc secteur 12 V", "3200 V de rien", "chargeur USB branché au téléphone", "Veilleuse sur USB, une lampe de chevet à LED", "un relais 5 V qui ouvre une gâche 12 V"])
    assert.equal(texteSecteur(t) || indiceSecteur(t), false, t);
});

test("question du secteur : « oui » suffit, « non » écarte un indice mais jamais un texte clair", () => {
  const p = creerProjet("Lampe de salon");
  const base = { description: "Un relais qui commande une lampe de salon", alimentation: "usb" };
  const item = () => controlerPreEtude(p).find((x) => /Question du secteur/.test(x.libelle))!.ok;
  appliquerReponses(p, base);
  assert.equal(concerneSecteur(p), true);
  assert.equal(item(), false);
  appliquerReponses(p, { ...base, secteur: "non" });
  assert.equal(concerneSecteur(p), false);
  assert.equal(item(), true);
  assert.equal(reponsesDepuisProjet(p).secteur, "non");
  appliquerReponses(p, { ...base, description: "Couper le 230 V d'une lampe", secteur: "non" });
  assert.equal(concerneSecteur(p), true);
  appliquerReponses(p, { description: "Une minuterie", alimentation: "usb", secteur: "oui" });
  assert.equal(concerneSecteur(p), true);
  appliquerReponses(p, { description: "Une minuterie", alimentation: "usb", secteur: "inconnu" });
  assert.equal(concerneSecteur(p), false);
  assert.equal(item(), false);
});
