import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { creerProjet, validerProjet, type Composant, type Projet } from "../../src/lib/projet.ts";
import {
  CONTROLE_SECTEUR,
  RELECTURE,
  cocher,
  construireInviteSchema,
  controlerERC,
  controlerSchema,
  integrerSchema,
  lireReponseSchema,
} from "../../src/lib/schema.ts";
import { dessinerSchema, netlistTexte } from "../../src/lib/dessin-schema.ts";

const exemple = (): Projet => JSON.parse(readFileSync(new URL("../../exemples/projet-exemple.json", import.meta.url), "utf8"));

const passif = (ref: string, designation: string, a = "1", b = "2"): Composant => ({
  ref,
  designation,
  quantite: 1,
  source: "inventaire",
  broches: [
    { numero: a, nom: a, type: "passive" },
    { numero: b, nom: b, type: "passive" },
  ],
});

const erreurs = (p: Projet) => controlerERC(p).filter((x) => x.niveau === "erreur").map((x) => x.message);

test("l'exemple (pile, résistance, LED) passe le contrôle électrique", () => {
  const p = exemple();
  assert.deepEqual(erreurs(p), []);
  assert.deepEqual(controlerERC(p), []);
});

test("LED branchée sans résistance : erreur", () => {
  const p = exemple();
  p.netlist.nets = [
    { nom: "VBAT", classe: "alimentation", connexions: [{ ref: "J1", broche: "1" }, { ref: "D1", broche: "A" }] },
    { nom: "GND", classe: "masse", connexions: [{ ref: "J1", broche: "2" }, { ref: "D1", broche: "K" }] },
  ];
  p.composants = p.composants.filter((c) => c.ref !== "R1");
  assert.ok(erreurs(p).some((m) => m.includes("D1") && m.includes("résistance en série")));
});

test("masse oubliée, sorties reliées, masse sur un signal, broche en double", () => {
  const p = creerProjet("Test");
  p.composants = [
    { ref: "U1", designation: "Porte logique", quantite: 1, source: "web", broches: [
      { numero: "1", nom: "A", type: "sortie" },
      { numero: "2", nom: "GND", type: "masse" },
      { numero: "3", nom: "VCC", type: "alimentation" },
      { numero: "4", nom: "B", type: "sortie" },
    ] },
    passif("R1", "Résistance"),
  ];
  p.netlist.nets = [
    { nom: "OUT", classe: "signal", connexions: [{ ref: "U1", broche: "1" }, { ref: "U1", broche: "4" }, { ref: "R1", broche: "1" }] },
    { nom: "X", classe: "signal", connexions: [{ ref: "R1", broche: "2" }, { ref: "U1", broche: "2" }] },
    { nom: "Y", classe: "signal", connexions: [{ ref: "R1", broche: "2" }] },
  ];
  const e = erreurs(p);
  assert.ok(e.some((m) => m.includes("plusieurs sorties")));
  assert.ok(e.some((m) => m.includes("GND") && m.includes("masse")));
  assert.ok(e.some((m) => m.includes("VCC") && m.includes("reliée à rien")));
  assert.ok(e.some((m) => m.includes("court-circuit") && m.includes("R1")));
  assert.ok(e.some((m) => m.includes("Aucun net de masse")));
});

test("circuit intégré sans découplage : avertissement, puis plus rien avec le condensateur", () => {
  const p = creerProjet("CI");
  p.composants = [
    { ref: "U1", designation: "NE555", quantite: 1, source: "inventaire", broches: [
      { numero: "1", nom: "GND", type: "masse" },
      { numero: "2", nom: "TRIG", type: "entree" },
      { numero: "3", nom: "OUT", type: "sortie" },
      { numero: "8", nom: "VCC", type: "alimentation" },
    ] },
    { ref: "J1", designation: "Bornier", quantite: 1, source: "inventaire", broches: [
      { numero: "1", nom: "+", type: "alimentation" },
      { numero: "2", nom: "-", type: "masse" },
    ] },
  ];
  p.netlist.nets = [
    { nom: "VCC", classe: "alimentation", connexions: [{ ref: "U1", broche: "8" }, { ref: "J1", broche: "1" }] },
    { nom: "GND", classe: "masse", connexions: [{ ref: "U1", broche: "1" }, { ref: "J1", broche: "2" }] },
    { nom: "SORTIE", connexions: [{ ref: "U1", broche: "3" }, { ref: "U1", broche: "2" }] },
  ];
  assert.ok(controlerERC(p).some((x) => x.message.includes("découplage")));
  p.composants.push(passif("C1", "Condensateur céramique"));
  p.netlist.nets[0]!.connexions.push({ ref: "C1", broche: "1" });
  p.netlist.nets[1]!.connexions.push({ ref: "C1", broche: "2" });
  assert.ok(!controlerERC(p).some((x) => x.message.includes("découplage")));
});

test("secteur 230 V : fusible et terre exigés, puis contrôle par un·e membre expérimenté·e dans la check-list", () => {
  const p = exemple();
  p.besoins.contraintes.tension_v = 230;
  const e = erreurs(p);
  assert.ok(e.some((m) => m.includes("aucun fusible")));
  assert.ok(e.some((m) => m.includes("terre")));
  p.composants.push(passif("F1", "Fusible 5x20 mm"), { ref: "J2", designation: "Bornier terre", quantite: 1, source: "inventaire", broches: [{ numero: "1", nom: "PE", type: "passive" }] }, { ref: "J3", designation: "Équerre métallique", quantite: 1, source: "inventaire", broches: [{ numero: "1", nom: "PE", type: "passive" }] });
  p.netlist.nets[0]!.connexions = [{ ref: "J1", broche: "1" }, { ref: "F1", broche: "1" }];
  p.netlist.nets.push({ nom: "VF", classe: "alimentation", connexions: [{ ref: "F1", broche: "2" }, { ref: "R1", broche: "1" }] });
  p.netlist.nets.push({ nom: "PE", classe: "masse", connexions: [{ ref: "J2", broche: "1" }, { ref: "J3", broche: "1" }] });
  assert.deepEqual(erreurs(p), []);
  const c = controlerSchema(p);
  const secteur = c.find((x) => x.manuel === CONTROLE_SECTEUR);
  assert.ok(secteur && !secteur.ok);
  cocher(p, CONTROLE_SECTEUR, true);
  assert.ok(controlerSchema(p).find((x) => x.manuel === CONTROLE_SECTEUR)!.ok);
  assert.match(construireInviteSchema(p), /fusible/);
  assert.ok(validerProjet(p).valide);
});

const reponse = (o: unknown) => `Voici ton schéma : la pile alimente la LED à travers R1.\n\n\`\`\`json\n${JSON.stringify(o)}\n\`\`\``;

test("lecture d'une réponse de Claude et intégration dans le projet", () => {
  const p = exemple();
  for (const c of p.composants) delete c.broches;
  p.netlist.nets = [];
  cocher(p, RELECTURE, true);
  const r = lireReponseSchema(
    reponse({
      composants: [
        { ref: "J1", broches: [{ numero: 1, nom: "+", type: "alimentation" }, { numero: "2", nom: "-", type: "masse" }] },
        { ref: "R1", broches: [{ numero: "1", nom: "1", type: "passive" }, { numero: "2", nom: "2", type: "passive" }] },
        { ref: "D1", broches: [{ numero: "A", nom: "Anode", type: "passive" }, { numero: "K", nom: "Cathode", type: "passive" }] },
        { ref: "Z9", broches: [] },
      ],
      composants_ajoutes: [{ ref: "C1", designation: "Condensateur", valeur: "100 nF", broches: [{ numero: "1", nom: "1", type: "passive" }, { numero: "2", nom: "2", type: "passive" }] }],
      nets: [
        { nom: "vbat", connexions: [{ ref: "J1", broche: "1" }, { ref: "R1", broche: "1" }, { ref: "C1", broche: "1" }] },
        { nom: "LED A", classe: "signal", connexions: [{ ref: "R1", broche: "2" }, { ref: "D1", broche: "A" }] },
        { nom: "GND", connexions: [{ ref: "D1", broche: "K" }, { ref: "J1", broche: "2" }, { ref: "C1", broche: "2" }] },
      ],
      points_a_verifier: ["Sens de la LED"],
    }),
    p,
  );
  assert.ok(r.ok, r.erreurs.join(" "));
  assert.match(r.explication, /pile alimente/);
  const s = r.schema!;
  assert.equal(s.nets.find((n) => n.nom === "VBAT")?.classe, "alimentation");
  assert.equal(s.nets.find((n) => n.nom === "GND")?.classe, "masse");
  assert.ok(s.nets.some((n) => n.nom === "LED_A"));
  assert.ok(s.points_a_verifier.some((m) => m.includes("Z9")));
  integrerSchema(p, s);
  assert.equal(p.composants.length, 4);
  assert.equal(p.composants.find((c) => c.ref === "C1")?.source, "a_definir");
  assert.ok(p.verifications.some((v) => v.etape === "schema" && v.message === "Sens de la LED"));
  assert.ok(!controlerSchema(p).find((x) => x.manuel === RELECTURE)!.ok, "la relecture de l'ancien schéma ne vaut plus");
  assert.deepEqual(erreurs(p), []);
  assert.ok(validerProjet(p).valide, validerProjet(p).erreurs.join(" "));
  assert.equal(p.historique.at(-1)?.par, "ia");
});

test("réponse refusée : net vers un composant inconnu, référence ajoutée déjà prise, rien de lisible", () => {
  const p = exemple();
  assert.ok(!lireReponseSchema(reponse({ nets: [{ nom: "A", connexions: [{ ref: "Q7", broche: "1" }] }] }), p).ok);
  // R1 relié par Claude ET « ajouté » comme une autre pièce : impossible de savoir quelle pièce les liaisons visent
  assert.ok(
    !lireReponseSchema(
      reponse({ composants: [{ ref: "R1", broches: [{ numero: "1", nom: "1" }] }], composants_ajoutes: [{ ref: "R1", designation: "Condensateur" }], nets: [{ nom: "A", connexions: [{ ref: "R1", broche: "1" }] }] }),
      p,
    ).ok,
  );
  // R1 « ajouté » alors qu'il est déjà dans la liste sous ce nom : réutilisé, pas une erreur
  assert.ok(lireReponseSchema(reponse({ composants_ajoutes: [{ ref: "R1", designation: "Résistance" }], nets: [{ nom: "A", connexions: [{ ref: "R1", broche: "1" }] }] }), p).ok);
  assert.ok(!lireReponseSchema("Pas de JSON ici.", p).ok);
  assert.ok(!lireReponseSchema(reponse({ nets: [] }), p).ok);
});

test("dessin SVG : symboles, étiquettes de nets et texte échappé", () => {
  const p = exemple();
  p.meta.titre = "Veilleuse <test>";
  const svg = dessinerSchema(p);
  assert.ok(svg.startsWith("<svg"));
  assert.ok(svg.includes('data-ref="R1"') && svg.includes('data-ref="D1"') && svg.includes('data-ref="J1"'));
  assert.ok(svg.includes('data-net="GND"') && svg.includes('data-net="LED_A"'));
  assert.ok(svg.includes("Veilleuse &lt;test&gt;") && !svg.includes("<test>"));
  assert.match(netlistTexte(p), /^GND \(masse\) : D1\.K, J1\.2$/m);
});

test("bornes complétées : brochages connus, dipôles sans numéro, broches citées par la netlist", async () => {
  const { bornesCompletes } = await import("../../src/lib/bornes.ts");
  const c = (ref: string, designation: string, broches?: { numero: string; nom: string }[]) => ({ ref, designation, quantite: 1, source: "web" as const, ...(broches ? { broches } : {}) });
  const ne = bornesCompletes(c("U1", "Minuterie NE555"));
  assert.deepEqual(ne.map((b) => b.nom), ["GND", "TRIG", "OUT", "RESET", "CTRL", "THR", "DIS", "VCC"]);
  assert.ok(ne.every((b) => b.ajoutee && b.afficherNumero));
  // broches données en partie : le boîtier est complété, les broches ajoutées sont non reliées
  const partiel = bornesCompletes(c("U1", "NE555", [{ numero: "3", nom: "OUT" }, { numero: "8", nom: "VCC" }]));
  assert.equal(partiel.length, 8);
  assert.equal(partiel.find((b) => b.numero === "2")!.type, "non_connectee");
  // dipôles : deux bornes sans numéro ; polarisés : + / − et A / K
  assert.deepEqual(bornesCompletes(c("R1", "Résistance")).map((b) => [b.numero, b.afficherNumero]), [["1", false], ["2", false]]);
  assert.deepEqual(bornesCompletes(c("F1", "Fusible", [{ numero: "1", nom: "1" }, { numero: "2", nom: "2" }])).map((b) => b.afficherNumero), [false, false]);
  assert.deepEqual(bornesCompletes(c("C1", "Condensateur électrolytique")).map((b) => b.numero), ["+", "-"]);
  assert.deepEqual(bornesCompletes(c("D1", "LED rouge")).map((b) => b.numero), ["A", "K"]);
  // une broche citée dans la netlist mais absente est ajoutée
  const p = exemple();
  p.netlist.nets.push({ nom: "X", connexions: [{ ref: "J1", broche: "3" }] });
  assert.ok(bornesCompletes(p.composants.find((x) => x.ref === "J1")!, p).some((b) => b.numero === "3" && b.ajoutee));
});

test("dessin SVG : cadre, cartouche et couleurs des fils EN 60204-1", async () => {
  const { genreFil } = await import("../../src/lib/dessin-schema.ts");
  const p = exemple();
  const svg = dessinerSchema(p);
  assert.ok(svg.includes('class="cadre"') && svg.includes('class="cartouche"') && svg.includes('class="legende"'));
  assert.ok(svg.includes("IEC 60617") && svg.includes("Fablab-Riviera") && svg.includes("CC BY-SA 4.0"));
  assert.match(svg, /data-net="GND" data-fil="zero"/);
  assert.ok(svg.includes('class="borne"'));
  const secteur = new Set(["L"]);
  assert.equal(genreFil({ nom: "PE", connexions: [] }, secteur), "terre");
  assert.equal(genreFil({ nom: "N", connexions: [] }, secteur), "neutre");
  assert.equal(genreFil({ nom: "L", connexions: [] }, secteur), "puissance");
  assert.equal(genreFil({ nom: "GND", classe: "masse", connexions: [] }, secteur), "zero");
  assert.equal(genreFil({ nom: "VCC", classe: "alimentation", connexions: [] }, secteur), "dc");
});

test("contrôle : la 2e masse d'un Arduino Nano oubliée dans la netlist est une erreur (piège du canon)", () => {
  const p = exemple();
  p.composants.push({ ref: "U1", designation: "Arduino Nano", quantite: 1, source: "web", broches: [{ numero: "4", nom: "GND", type: "masse" }, { numero: "30", nom: "VIN", type: "alimentation" }] });
  const gnd = p.netlist.nets.find((n) => n.nom === "GND")!;
  gnd.connexions.push({ ref: "U1", broche: "4" });
  p.netlist.nets.find((n) => n.classe === "alimentation")?.connexions.push({ ref: "U1", broche: "30" });
  const msgs = controlerERC(p).filter((x) => x.niveau === "erreur").map((x) => x.message).join("\n");
  assert.match(msgs, /U1 : la broche 29 \(GND\) n'est reliée à rien/);
  gnd.connexions.push({ ref: "U1", broche: "29" });
  p.composants.at(-1)!.broches!.push({ numero: "29", nom: "GND", type: "masse" });
  assert.doesNotMatch(controlerERC(p).map((x) => x.message).join("\n"), /broche 29/);
});

test("dessin SVG : fils continus, jonctions, connecteurs dessinés comme bornes, partie secteur à part", async () => {
  const { estConnecteur } = await import("../../src/lib/dessin-schema.ts");
  const { netsSecteur } = await import("../../src/lib/carte.ts");
  const p = exemple();
  const svg = dessinerSchema(p);
  // un seul tracé par net, sans étiquette de renvoi en boîte
  assert.equal((svg.match(/data-net="GND"/g) ?? []).length, 1);
  assert.match(svg, /<g class="connecteur" data-ref="J1">/);
  assert.ok(!svg.includes('class="composant" data-ref="J1"'));
  assert.ok(estConnecteur(p.composants.find((c) => c.ref === "J1")!));
  // jamais deux fils de nets différents superposés sur un même segment vertical
  const verticaux = new Map<string, string>();
  for (const m of svg.matchAll(/data-net="([^"]+)"[^>]*><path d="([^"]+)"/g))
    for (const s of m[2]!.matchAll(/M([\d.]+) ([\d.]+)V([\d.]+)/g)) {
      const cle = s[1]!;
      const [a, b] = [+s[2]!, +s[3]!].sort((x, y) => x - y);
      for (const [k, net] of verticaux) {
        const [x, y0, y1] = k.split("|").map(Number);
        if (String(x) === cle && net !== m[1] && Math.max(a, y0!) < Math.min(b, y1!)) assert.fail(`${net} et ${m[1]} superposés en x=${cle}`);
      }
      verticaux.set(`${cle}|${a}|${b}`, m[1]!);
    }
  // relais : ses contacts et le bornier de la charge sont du secteur
  p.besoins.contraintes.tension_v = 230;
  p.composants.push(
    { ref: "K1", designation: "Relais 5 V", quantite: 1, source: "web", broches: [{ numero: "1", nom: "A1" }, { numero: "2", nom: "A2" }, { numero: "3", nom: "COM" }, { numero: "4", nom: "NO" }] },
    { ref: "J3", designation: "Bornier à vis 2 pôles", quantite: 1, source: "web" },
  );
  p.netlist.nets.push({ nom: "L", connexions: [{ ref: "K1", broche: "3" }] }, { nom: "L_CH", connexions: [{ ref: "K1", broche: "4" }, { ref: "J3", broche: "1" }] }, { nom: "RETOUR", connexions: [{ ref: "J3", broche: "2" }] });
  const s = netsSecteur(p);
  assert.ok(s.has("L_CH") && s.has("RETOUR"));
  assert.match(dessinerSchema(p), /data-net="L_CH" data-fil="puissance"/);
});
