// Étape 3 : schéma électronique. Claude propose les broches et les liaisons (netlist) ;
// la page contrôle le résultat (ERC) et le dessine. L'IA ne décide jamais seule : tout reste « à vérifier ».
import { reinitialiserDepuis, type Broche, type Composant, type Etape, type Net, type Projet } from "./projet.ts";
import { concerneSecteur } from "./pre-etude.ts";
import { extraireJSON, normaliser, prefixeReference } from "./pieces.ts";
import { bornesCompletes } from "./bornes.ts";

/** Noms de broches de masse, même quand leur type n'est pas indiqué (une masse de module oubliée ne se voit pas). */
const BROCHE_MASSE = /^(GND\d?|VSS|0V)$/i;

const TYPES_BROCHE = ["entree", "sortie", "bidirectionnelle", "alimentation", "masse", "passive", "non_connectee"] as const;
type TypeBroche = (typeof TYPES_BROCHE)[number];
const REFERENCE = /^[A-Z]{1,4}[0-9]{1,4}$/;

// ---------------------------------------------------------------------------
// Invite pour Claude

/** Première référence libre pour les préfixes courants (pour les composants ajoutés par Claude). */
export function referencesLibres(p: Projet): string[] {
  const prises = new Set(p.composants.map((c) => c.ref));
  return ["R", "C", "D", "Q", "U", "J", "K", "F"].map((x) => {
    let n = 1;
    while (prises.has(`${x}${n}`)) n++;
    return `${x}${n}`;
  });
}

export function construireInviteSchema(p: Projet): string {
  const b = p.besoins;
  const secteur = concerneSecteur(p);
  const composants = composantsSchema(p, true).map((c) => ({
    ref: c.ref,
    designation: c.designation,
    valeur: c.valeur,
    quantite: c.quantite,
    fiche_technique: c.fiche_technique,
    broches_connues: c.broches?.map((x) => `${x.numero}:${x.nom}`),
  }));
  return [
    "Tu aides un·e membre du Fablab-Riviera (Suisse romande) à dessiner le schéma électronique d'une carte simple face, gravée sur la fraiseuse CNC du Fablab.",
    "Réponds en français de Suisse romande, au tutoiement, en écriture inclusive avec le point médian.",
    "",
    "Règles :",
    "- Pars des composants ci-dessous et garde leurs références (R1, D1…). Une pièce en quantité 2 ou plus est un seul composant dans la liste : si le schéma en utilise plusieurs, ajoute les suivants dans « composants_ajoutes » avec une nouvelle référence.",
    `- Un composant ajouté prend une référence qui n'est PAS dans la liste, par exemple : ${referencesLibres(p).join(", ")}.`,
    "- N'ajoute jamais un composant qui existe déjà dans la liste : réutilise sa référence. Les pièces mécaniques (boîtier, vis, entretoises, fil) ne sont pas dans le schéma.",
    "- Un porte-fusible ou un support de circuit intégré n'est pas un composant à relier : ne le mets dans aucun net, il sera dessiné en cadre autour du fusible ou du circuit qu'il tient.",
    "- Découplage : un seul condensateur de 100 nF entre l'alimentation et la masse, au plus près du circuit intégré qui consomme le plus. Un par circuit seulement pour un microcontrôleur ou un circuit logique rapide (74xx, CD40xx). Un module tout fait (Arduino, ESP, carte relais) a déjà le sien : n'en ajoute pas.",
    "- Ne combine jamais plusieurs condensateurs (en parallèle ou en série) pour obtenir une valeur : utilise une seule pièce de la bonne valeur. Si elle n'est pas dans la liste, ajoute-la dans « composants_ajoutes » (elle sera achetée ou cherchée à la main dans les tiroirs) et dis-le dans ton explication.",
    "- Un raccord est UN seul connecteur dans le schéma, même s'il est fait de deux pièces qui s'emboîtent (bornier de la carte et clip de la pile, embase et fiche) : garde la pièce montée sur la carte, l'autre n'apparaît dans aucun net. La source (pile, alimentation) est reliée à la carte à travers ce connecteur.",
    "- Pour chaque composant utilisé, donne TOUTES ses broches (numéro de broche du boîtier traversant, nom, type), y compris GND, VCC et les broches inutilisées (type « non_connectee »). Types possibles : " +
      TYPES_BROCHE.join(", ") +
      ".",
    "- Dans « composants », recopie la désignation de chaque référence telle qu'elle est dans la liste ci-dessous.",
    "- Chaque pièce électrique de la liste doit être dans le schéma avec ses broches. Si une pièce ne sert à rien dans ce schéma, ne l'invente pas : cite sa référence dans « points_a_verifier » pour qu'elle soit retirée de la liste.",
    "- Brochage : suis la fiche technique du boîtier traversant (DIP, TO-92, TO-220…). Si tu n'es pas sûr·e d'un brochage, dis-le dans « points_a_verifier ».",
    "- Chaque liaison est un net : nom court en majuscules (GND, VCC, +5V, LED_A…), classe « masse », « alimentation » ou « signal », et la liste des broches reliées. Une broche n'apparaît que dans un seul net.",
    "- La masse s'appelle GND. Chaque LED a sa résistance en série.",
    "- S'il manque une pièce indispensable (découplage, résistance, diode de roue libre pour un relais ou un moteur…), ajoute-la dans « composants_ajoutes » et dis-le dans ton explication.",
    secteur
      ? "- Ce projet touche au secteur 230 V : le schéma DOIT contenir un fusible (référence F…) en série sur la phase juste après le bornier d'entrée, des nets nommés L (phase, avant le fusible), L_F (phase après le fusible) et N (neutre) pour que les couleurs de fils normalisées s'appliquent, un net de terre nommé PE relié au bornier de terre et aux parties métalliques, et la partie secteur séparée de la basse tension. Propose deux cartes : une carte basse tension et, s'il reste des pièces 230 V à souder, une carte 230 V séparée. Les appareils 230 V à bornes à vis (relais statique, prise, interrupteur de panneau, porte-fusible de panneau) se raccordent en fil souple, sans passer par une carte, quand la liaison est simple ou double (2 ou 3 bornes reliées) ; à partir d'une liaison triple (4 bornes ou plus), prévois un bornier. Jamais plus de 2 fils sous une même borne à vis. Tout bornier de la partie 230 V est un bornier à vis au pas de 5 mm (écrit « pas 5 mm » dans sa désignation). Seuls les fils de commande et de basse tension (entrée du relais statique, secondaire du transformateur) arrivent sur la carte basse tension, par un bornier. Rappelle dans « points_a_verifier » que le circuit doit être contrôlé par un·e membre expérimenté·e avant la première mise sous tension."
      : "",
    "- N'invente pas une valeur que tu ne peux pas justifier : mets la question dans « points_a_verifier ».",
    "",
    "Cahier des charges (JSON) :",
    JSON.stringify({ titre: p.meta.titre, description: b.description, fonctions: b.fonctions, contraintes: b.contraintes, questions_reponses: b.questions_reponses }, null, 2),
    "",
    "Composants choisis (JSON) :",
    JSON.stringify(composants, null, 2),
    "",
    "Ta réponse : quelques phrases qui expliquent le fonctionnement du schéma à la personne, puis un seul bloc ```json exactement dans cette forme :",
    "```json",
    JSON.stringify(
      {
        composants: [{ ref: "R1", designation: "Résistance", broches: [{ numero: "1", nom: "1", type: "passive" }, { numero: "2", nom: "2", type: "passive" }] }],
        composants_ajoutes: [{ ref: "C1", designation: "Condensateur céramique", valeur: "100 nF", broches: [{ numero: "1", nom: "1", type: "passive" }, { numero: "2", nom: "2", type: "passive" }] }],
        nets: [{ nom: "GND", classe: "masse", connexions: [{ ref: "C1", broche: "2" }] }],
        points_a_verifier: ["Point à vérifier avec un·e animateur·ice"],
      },
      null,
      2,
    ),
    "```",
  ]
    .filter((l) => l !== "")
    .join("\n");
}

// ---------------------------------------------------------------------------
// Lecture de la réponse

export interface PropositionSchema {
  broches: Map<string, Broche[]>;
  ajoutes: Composant[];
  nets: Net[];
  points_a_verifier: string[];
}

export interface LectureSchema {
  ok: boolean;
  schema?: PropositionSchema;
  explication: string;
  erreurs: string[];
}

function texte(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : "";
}

function lireBroches(v: unknown): Broche[] {
  const res: Broche[] = [];
  const vus = new Set<string>();
  for (const x of Array.isArray(v) ? v.slice(0, 200) : []) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const numero = texte(o.numero, 10);
    if (!numero || vus.has(numero)) continue;
    vus.add(numero);
    const b: Broche = { numero, nom: texte(o.nom, 40) || numero };
    const type = texte(o.type, 20).toLowerCase().replace(/[ -]/g, "_") as TypeBroche;
    if ((TYPES_BROCHE as readonly string[]).includes(type)) b.type = type;
    res.push(b);
  }
  return res;
}

function classeNet(nom: string, v: unknown): Net["classe"] {
  const c = texte(v, 20).toLowerCase();
  if (c === "masse" || c === "alimentation" || c === "signal") return c;
  if (/^(gnd|masse|0v|vss)$/i.test(nom)) return "masse";
  if (/^(vcc|vdd|v\+|\+?\d+([.,]\d+)?v\d*|vbat|vin)$/i.test(nom)) return "alimentation";
  return "signal";
}

const motsSignificatifs = (t: string) =>
  new Set(
    normaliser(t)
      .split(/[^a-z0-9]+/)
      .filter((m) => m.length >= 3 && !/^(avec|pour|les|des|une|sur|sans|type|mm|boitier)$/.test(m)),
  );
/** La désignation recopiée par Claude parle-t-elle de la même pièce (au moins un mot significatif commun) ? */
export function memeDesignation(a: string, b: string): boolean {
  const ma = motsSignificatifs(a);
  const mb = motsSignificatifs(b);
  if (!ma.size || !mb.size) return true;
  return [...ma].some((m) => mb.has(m) || [...mb].some((n) => m.length >= 5 && n.length >= 5 && (m.startsWith(n.slice(0, 5)) || n.startsWith(m.slice(0, 5)))));
}

/** Efface le schéma (liaisons, broches, pièces ajoutées par le schéma) et ce qui en dépend, en gardant la liste de pièces. */
export function effacerSchema(p: Projet, maintenant = new Date()): void {
  reinitialiserDepuis(p, "schema", maintenant);
}

export function lireReponseSchema(texteBrut: string, p: Projet): LectureSchema {
  const r = extraireJSON(texteBrut);
  if (r.erreur) return { ok: false, explication: r.explication, erreurs: [r.erreur.replace("liste de pièces", "proposition de schéma")] };
  const o = (r.valeur ?? {}) as Record<string, unknown>;
  const erreurs: string[] = [];
  const avertissements: string[] = [];
  const existants = new Set(p.composants.map((c) => c.ref));

  const broches = new Map<string, Broche[]>();
  const discordances: string[] = [];
  for (const x of Array.isArray(o.composants) ? o.composants.slice(0, 120) : []) {
    const c = (x ?? {}) as Record<string, unknown>;
    const ref = texte(c.ref, 8).toUpperCase();
    if (!existants.has(ref)) {
      avertissements.push(`Claude parle de ${ref || "un composant sans référence"}, absent de ta liste : ignoré.`);
      continue;
    }
    const dit = texte(c.designation, 200);
    const ici = p.composants.find((k) => k.ref === ref)!;
    if (dit && !memeDesignation(dit, ici.designation)) discordances.push(`${ref} est « ${ici.designation} » dans ta liste, mais « ${dit} » dans la réponse`);
    const bs = lireBroches(c.broches);
    if (bs.length) broches.set(ref, bs);
  }
  // une seule différence peut être une reformulation de Claude : on la signale ; plusieurs, c'est une autre liste
  if (discordances.length === 1) avertissements.push(`À vérifier : ${discordances[0]}.`);
  if (discordances.length > 1)
    erreurs.push(
      `Cette réponse ne correspond pas à ta liste de pièces actuelle : ${discordances.slice(0, 4).join(" ; ")}${discordances.length > 4 ? ` (et ${discordances.length - 4} autres)` : ""}. Elle a sans doute été faite pour une ancienne liste. Copie la nouvelle demande ci-dessus et redemande le schéma.`,
    );

  const ajoutes: Composant[] = [];
  const cites = new Set(broches.keys());
  const renomme = new Map<string, string>();
  for (const x of Array.isArray(o.composants_ajoutes) ? o.composants_ajoutes.slice(0, 60) : []) {
    const c = (x ?? {}) as Record<string, unknown>;
    const designation = texte(c.designation, 200);
    const ref = texte(c.ref, 8).toUpperCase();
    if (!designation) continue;
    let refFinale = ref;
    if (!REFERENCE.test(ref) || existants.has(ref)) {
      const deja = p.composants.find((k) => k.ref === ref);
      // Claude « ajoute » une pièce qui est déjà dans la liste sous cette référence : on la réutilise
      if (deja && !cites.has(ref) && memeDesignation(designation, deja.designation)) {
        const bs = lireBroches(c.broches);
        if (bs.length) broches.set(ref, bs);
        continue;
      }
      // référence déjà prise par une autre pièce : nouvelle référence, si les liaisons ne peuvent viser que la pièce ajoutée
      if (cites.has(ref) || renomme.has(ref)) {
        erreurs.push(`Composant ajouté « ${designation} » : la référence « ${ref} » est déjà prise par une autre pièce que Claude relie aussi. Redemande le schéma.`);
        continue;
      }
      const prefixe = (/^[A-Z]+/.exec(ref)?.[0] ?? "") || prefixeReference(designation);
      let n = 1;
      while (existants.has(`${prefixe}${n}`)) n++;
      refFinale = `${prefixe}${n}`;
      renomme.set(ref, refFinale);
      avertissements.push(`Claude a donné à « ${designation} » la référence ${ref || "(vide)"}, ${ref && REFERENCE.test(ref) ? "déjà prise" : "invalide"} : elle devient ${refFinale}.`);
    }
    existants.add(refFinale);
    const comp: Composant = { ref: refFinale, designation, quantite: 1, source: "a_definir", origine: "schema" };
    const valeur = texte(c.valeur, 60);
    if (valeur) comp.valeur = valeur;
    const bs = lireBroches(c.broches);
    if (bs.length) comp.broches = bs;
    ajoutes.push(comp);
  }

  const nets: Net[] = [];
  const noms = new Set<string>();
  for (const x of Array.isArray(o.nets) ? o.nets.slice(0, 300) : []) {
    const n = (x ?? {}) as Record<string, unknown>;
    let nom = texte(n.nom, 40).toUpperCase().replace(/\s+/g, "_");
    if (!nom) continue;
    if (noms.has(nom)) {
      let i = 2;
      while (noms.has(`${nom}_${i}`)) i++;
      avertissements.push(`Le net ${nom} apparaît deux fois : le second devient ${nom}_${i}. À vérifier.`);
      nom = `${nom}_${i}`;
    }
    const connexions: Net["connexions"] = [];
    const vues = new Set<string>();
    for (const y of Array.isArray(n.connexions) ? n.connexions.slice(0, 200) : []) {
      const c = (y ?? {}) as Record<string, unknown>;
      const brute = texte(c.ref, 8).toUpperCase();
      const ref = renomme.get(brute) ?? brute;
      const broche = texte(c.broche, 10);
      if (!ref || !broche || vues.has(`${ref}:${broche}`)) continue;
      if (!existants.has(ref)) {
        erreurs.push(`Le net ${nom} relie ${ref}, qui n'existe pas. Redemande le schéma.`);
        continue;
      }
      vues.add(`${ref}:${broche}`);
      connexions.push({ ref, broche });
    }
    if (!connexions.length) continue;
    noms.add(nom);
    nets.push({ nom, classe: classeNet(nom, n.classe), connexions });
  }
  if (!nets.length) erreurs.push("La proposition ne contient aucune liaison (nets).");

  const points = (Array.isArray(o.points_a_verifier) ? o.points_a_verifier : [])
    .map((x) => texte(x, 1000))
    .filter(Boolean)
    .slice(0, 12);
  if (erreurs.length) return { ok: false, explication: r.explication, erreurs };
  return { ok: true, schema: { broches, ajoutes, nets, points_a_verifier: [...avertissements, ...points] }, explication: r.explication, erreurs: [] };
}

/** Applique la proposition au projet : broches, composants ajoutés, netlist et points à vérifier. */
export function integrerSchema(p: Projet, s: PropositionSchema, maintenant = new Date()): void {
  for (const c of p.composants) {
    const bs = s.broches.get(c.ref);
    if (bs) c.broches = bs;
  }
  p.composants.push(...s.ajoutes);
  p.netlist = { nets: s.nets };
  p.verifications = p.verifications.filter((v) => !(v.etape === "schema" && v.statut === "a_verifier"));
  for (const m of s.points_a_verifier) p.verifications.push({ etape: "schema", statut: "a_verifier", message: m });
  // Une relecture faite sur l'ancien schéma ne vaut plus.
  p.verifications = p.verifications.filter((v) => !(v.etape === "schema" && v.statut === "ok" && v.message === RELECTURE));
  p.historique.push({
    date: maintenant.toISOString(),
    etape: "schema",
    action: `Schéma proposé par l'IA (${s.nets.length} nets, ${s.ajoutes.length} composants ajoutés)`,
    par: "ia",
  });
}

// ---------------------------------------------------------------------------
// Contrôles électriques (ERC)

export interface PointERC {
  niveau: "erreur" | "avertissement";
  message: string;
  refs: string[];
}

const SOURCES: TypeBroche[] = ["sortie", "bidirectionnelle", "alimentation", "passive"];
/** Une LED (pas un circuit qui pilote des LED, ni une barre de LED à plusieurs broches). */
const estLED = (c: Composant) => /\bled\b/i.test(c.designation) && !/^(U|IC)\d/.test(c.ref) && (c.broches?.length ?? 2) <= 2;
/** Module tout fait (Arduino, ESP, carte relais…) : il a déjà son propre découplage. */
const MODULE = /arduino|\besp\s?(32|8266|-?\d)|\bnano\b|\buno\b|\bpico\b|wemos|\bmodule\b|\bcarte\b|\bshield\b/i;
const estCI = (c: Composant) => /^U\d/.test(c.ref) && (c.broches?.length ?? 0) > 3 && !MODULE.test(c.designation);

/** Nom de la classe effective d'un net : la classe déclarée, sinon déduite du nom. */
function classe(n: Net): NonNullable<Net["classe"]> {
  return n.classe ?? classeNet(n.nom, undefined) ?? "signal";
}

export function controlerERC(p: Projet): PointERC[] {
  const res: PointERC[] = [];
  const erreur = (message: string, ...refs: string[]) => res.push({ niveau: "erreur", message, refs });
  const avert = (message: string, ...refs: string[]) => res.push({ niveau: "avertissement", message, refs });
  const parRef = new Map(p.composants.map((c) => [c.ref, c]));
  const typeDe = (ref: string, numero: string): TypeBroche | undefined => parRef.get(ref)?.broches?.find((b) => b.numero === numero)?.type;
  const nomDe = (ref: string, numero: string) => parRef.get(ref)?.broches?.find((b) => b.numero === numero)?.nom ?? numero;
  const netDe = new Map<string, Net>();

  for (const n of p.netlist.nets) {
    for (const { ref, broche } of n.connexions) {
      const cle = `${ref}:${broche}`;
      const autre = netDe.get(cle);
      if (autre && autre.nom !== n.nom) erreur(`${ref} broche ${broche} est dans deux nets (${autre.nom} et ${n.nom}) : court-circuit.`, ref);
      netDe.set(cle, n);
      const c = parRef.get(ref);
      if (!c) erreur(`Le net ${n.nom} relie ${ref}, absent de la liste des composants.`, ref);
      else if (c.broches && !c.broches.some((b) => b.numero === broche)) erreur(`${ref} n'a pas de broche ${broche} (net ${n.nom}).`, ref);
    }
    const types = n.connexions.map((x) => typeDe(x.ref, x.broche));
    const cl = classe(n);
    if (n.connexions.length === 1) avert(`Le net ${n.nom} ne relie qu'une seule broche (${n.connexions[0]!.ref}).`, n.connexions[0]!.ref);
    const sorties = n.connexions.filter((_, i) => types[i] === "sortie");
    if (sorties.length > 1) erreur(`Le net ${n.nom} relie plusieurs sorties (${sorties.map((x) => x.ref).join(", ")}) : elles se court-circuitent.`, ...sorties.map((x) => x.ref));
    if (types.includes("entree") && !types.some((t) => t && SOURCES.includes(t)))
      avert(`Le net ${n.nom} n'a que des entrées : rien ne fixe sa tension (résistance de tirage ?).`, ...n.connexions.map((x) => x.ref));
    n.connexions.forEach((x, i) => {
      if (types[i] === "masse" && cl !== "masse") erreur(`${x.ref} : la broche ${nomDe(x.ref, x.broche)} est une masse, mais elle est reliée au net ${n.nom}.`, x.ref);
      if (types[i] === "alimentation" && cl === "masse") erreur(`${x.ref} : la broche d'alimentation ${nomDe(x.ref, x.broche)} est reliée à la masse ${n.nom} : court-circuit.`, x.ref);
      if (types[i] === "non_connectee") avert(`${x.ref} : la broche ${nomDe(x.ref, x.broche)} est marquée « non connectée », mais elle est dans le net ${n.nom}.`, x.ref);
    });
  }

  const sansBroches: Composant[] = [];
  const parDefaut: Composant[] = [];
  const relies = new Set(p.netlist.nets.flatMap((n) => n.connexions.map((x) => x.ref)));
  const dessines = composantsSchema(p);
  for (const c of dessines) {
    if (!c.broches?.length) {
      if (relies.has(c.ref)) continue; // bornes reprises de la netlist
      if (bornesCompletes(c).length) parDefaut.push(c);
      else sansBroches.push(c);
      continue;
    }
    // broches données par Claude, plus celles du boîtier connu qu'il aurait oubliées (ex. 2e GND d'un Arduino Nano)
    const oubliees = bornesCompletes(c).filter((b) => b.ajoutee && b.type === "masse" && !c.broches!.some((x) => x.numero === b.numero));
    for (const b of [...c.broches, ...oubliees]) {
      if (netDe.has(`${c.ref}:${b.numero}`) || b.type === "non_connectee") continue;
      if (b.type === "masse" || b.type === "alimentation" || BROCHE_MASSE.test(b.nom)) erreur(`${c.ref} : la broche ${b.numero} (${b.nom}) n'est reliée à rien. Une alimentation ou une masse oubliée empêche la carte de marcher.`, c.ref);
      else avert(`${c.ref} : la broche ${b.numero} (${b.nom}) n'est reliée à rien. Si c'est voulu, marque-la « non connectée ».`, c.ref);
    }
  }
  // Aucune pièce ne disparaît sans le dire : on nomme celles qui ne sont reliées à rien.
  const liste = (cs: Composant[]) => cs.map((c) => `${c.ref} (${c.designation})`).join(", ");
  const pluriel = (cs: Composant[], un: string, plusieurs: string) => (cs.length > 1 ? plusieurs : un);
  if (sansBroches.length)
    avert(
      `Sans broches, dessiné${pluriel(sansBroches, "", "s")} « bornes ? » et relié${pluriel(sansBroches, "", "s")} à rien : ${liste(sansBroches)}. Redemande le schéma à Claude (il doit donner les broches de chaque pièce), ou retire ${pluriel(sansBroches, "cette pièce", "ces pièces")} de la liste si ${pluriel(sansBroches, "elle ne sert", "elles ne servent")} pas.`,
      ...sansBroches.map((c) => c.ref),
    );
  if (parDefaut.length)
    avert(
      `Bornes par défaut (brochage courant, à confirmer), reliées à rien : ${liste(parDefaut)}. Redemande le schéma pour ${pluriel(parDefaut, "la", "les")} relier, ou retire ${pluriel(parDefaut, "cette pièce", "ces pièces")} de la liste.`,
      ...parDefaut.map((c) => c.ref),
    );
  if (p.netlist.nets.length) {
    const vus = new Set(dessines.map((c) => c.ref));
    const supports = supportsTenus(p);
    const caches = p.composants.filter((c) => !vus.has(c.ref) && !estMecanique(c) && !supports.has(c.ref));
    if (caches.length)
      avert(
        `Pas dessiné${pluriel(caches, "", "s")} sur le schéma, car relié${pluriel(caches, "", "s")} à rien : ${liste(caches)}. Si ${pluriel(caches, "cette pièce sert", "ces pièces servent")}, redemande le schéma.`,
        ...caches.map((c) => c.ref),
      );
  }

  if (p.netlist.nets.length && !p.netlist.nets.some((n) => classe(n) === "masse")) erreur("Aucun net de masse (GND) dans le schéma.");

  // LED sans résistance : ses deux broches sont directement sur l'alimentation et la masse.
  for (const c of p.composants.filter(estLED)) {
    const classes = (c.broches ?? []).map((b) => netDe.get(`${c.ref}:${b.numero}`)).map((n) => (n ? classe(n) : undefined));
    if (classes.includes("alimentation") && classes.includes("masse")) erreur(`${c.ref} : la LED est branchée directement entre l'alimentation et la masse. Il faut une résistance en série, sinon elle grille.`, c.ref);
  }

  // Découplage : chaque circuit intégré a un condensateur entre son alimentation et la masse.
  for (const c of p.composants.filter(estCI)) {
    const alim = c.broches!.filter((b) => b.type === "alimentation").map((b) => netDe.get(`${c.ref}:${b.numero}`)).filter((n): n is Net => !!n);
    if (!alim.length) continue;
    const decouple = alim.some((n) =>
      n.connexions.some((x) => {
        if (!/^C\d/.test(x.ref)) return false;
        const cond = parRef.get(x.ref);
        return (cond?.broches ?? []).some((b) => {
          const m = netDe.get(`${x.ref}:${b.numero}`);
          return m && classe(m) === "masse";
        });
      }),
    );
    if (!decouple) avert(`${c.ref} : pas de condensateur de découplage (100 nF) entre son alimentation et GND.`, c.ref);
  }

  // Condensateurs identiques en parallèle : souvent un découplage répété sans raison.
  const paralleles = new Map<string, string[]>();
  const voulue = (ref: string) => /combinaison voulue/.test(p.composants.find((c) => c.ref === ref)?.designation ?? "");
  for (const c of p.composants.filter((x) => /^C\d/.test(x.ref) && x.broches?.length === 2 && !voulue(x.ref))) {
    const nets = c.broches!.map((b) => netDe.get(`${c.ref}:${b.numero}`)?.nom);
    if (nets.some((n) => !n)) continue;
    const cle = `${[...nets].sort().join("|")}|${(c.valeur ?? "").replace(/\s+/g, "").toLowerCase()}`;
    paralleles.set(cle, [...(paralleles.get(cle) ?? []), c.ref]);
  }
  // un 100 nF par microcontrôleur ou circuit logique rapide reste normal ; pour les autres circuits, un seul suffit
  const RAPIDE = /\b(74[A-Z]*\d{2,}|CD ?40\d\d|HEF40\d\d|ATmega|ATtiny|PIC\d|STM32|ESP|RP2040|microcontr[ôo]leur)/i;
  const ciRapideSur = (net: string) =>
    p.composants.filter((c) => estCI(c) && RAPIDE.test(`${c.designation} ${c.valeur ?? ""}`) && c.broches!.some((x) => x.type === "alimentation" && netDe.get(`${c.ref}:${x.numero}`)?.nom === net)).length;
  for (const [cle, refs] of paralleles) {
    const [a, b] = cle.split("|");
    if (refs.length <= Math.max(1, ciRapideSur(a!) + ciRapideSur(b!))) continue;
    const valeur = p.composants.find((c) => c.ref === refs[0])!.valeur;
    avert(`${refs.join(", ")}${valeur ? ` (${valeur})` : ""} sont en parallèle entre ${a} et ${b} : un seul suffit. Ne combine pas des condensateurs pour obtenir une valeur : prends une seule pièce de la bonne valeur (achat ou recherche manuelle dans les tiroirs).`, ...refs);
  }

  // Condensateurs en série (un net qui ne relie que deux condensateurs) : une valeur obtenue par combinaison.
  for (const n of p.netlist.nets) {
    if (n.connexions.length !== 2 || !n.connexions.every((x) => /^C\d/.test(x.ref) && !voulue(x.ref)) || n.connexions[0]!.ref === n.connexions[1]!.ref) continue;
    const refs = n.connexions.map((x) => x.ref);
    avert(`${refs.join(" et ")} sont en série (net ${n.nom}) : ne combine pas des condensateurs pour obtenir une valeur, prends une seule pièce de la bonne valeur (achat ou recherche manuelle dans les tiroirs).`, ...refs);
  }

  if (concerneSecteur(p)) res.push(...controlerSecteur(p, netDe));
  return res;
}

const NET_PHASE = /^(L1?|PHASE|LIVE|AC_?L|L_?(IN|AC|230V?|SECTEUR|ENTREE|RESEAU)|PHASE_?(IN|230V?|SECTEUR|ENTREE)|(230V?|230VAC|SECTEUR|MAINS|AC)_(L|PHASE))$/i;
const NET_NEUTRE = /^(N|NEUTRE|NEUTRAL|AC_?N|N_?(IN|AC|230V?|SECTEUR|ENTREE|RESEAU)|(230V?|230VAC|SECTEUR|MAINS|AC)_(N|NEUTRE))$/i;
const BROCHE_PHASE = /^(L|PHASE|LIVE|AC_?L)$/i;
const BROCHE_NEUTRE = /^(N|NEUTRE|NEUTRAL|AC_?N)$/i;
const sansAccent = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const estRaccord = (c: Composant) => /^(J|X|P|CN)\d/.test(c.ref) || /\b(bornier|embase|connecteur|cordon|fiche|prise)\b/i.test(c.designation);
/** Coupe la phase sans la consommer : la phase continue de l'autre côté. */
const estCoupure = (c: Composant) => /^(S|SW)\d/.test(c.ref) || /interrupteur|commutateur|sectionneur|disjoncteur|arr[êe]t d'urgence/i.test(c.designation);

/**
 * Fusible du secteur : suivi depuis l'entrée de la phase. Il doit être en série, sur la phase (jamais sur le neutre),
 * et rien ne doit être alimenté avant lui. Un interrupteur entre l'entrée et le fusible est admis.
 */
function controlerFusible(p: Projet, netDe: Map<string, Net>): PointERC[] {
  const res: PointERC[] = [];
  const erreur = (message: string, ...refs: string[]) => res.push({ niveau: "erreur", message: `Secteur 230 V : ${message}`, refs });
  const avert = (message: string, ...refs: string[]) => res.push({ niveau: "avertissement", message: `Secteur 230 V : ${message}`, refs });
  const parRef = new Map(p.composants.map((c) => [c.ref, c]));
  const nomBroche = (ref: string, numero: string) => parRef.get(ref)?.broches?.find((b) => b.numero === numero)?.nom ?? numero;
  const cotes = (ref: string) => p.netlist.nets.flatMap((n) => n.connexions.filter((x) => x.ref === ref).map(() => n));
  const parleFusible = (c: Composant) => /^F\d/.test(c.ref) || /fusible/i.test(c.designation);
  // embase avec porte-fusible intégré : le fusible est dans la pièce, avant les bornes que l'on câble
  const integres = p.composants.filter((c) => !/^F\d/.test(c.ref) && !estSupport(c) && estRaccord(c) && /fusible/i.test(c.designation) && cotes(c.ref).length);
  // un porte-fusible n'est pas un fusible (dessiné en cadre autour de lui), sauf s'il est câblé à sa place
  const fusibles = p.composants.filter((c) => !estMecanique(c) && parleFusible(c) && !integres.includes(c) && (!estSupport(c) || cotes(c.ref).length >= 2));
  if (!fusibles.length && !integres.length) {
    erreur("aucun fusible dans le schéma. Il faut un fusible en série sur la phase, juste après l'entrée.");
    return res;
  }
  for (const c of integres) avert(`${c.ref} contient le fusible (${c.designation}). Vérifie sur la pièce qu'il coupe bien la phase (L) et qu'il est en place.`, c.ref);

  const brocheDe = (n: Net, motif: RegExp) => n.connexions.some((x) => estRaccord(parRef.get(x.ref) ?? ({ ref: x.ref, designation: "" } as Composant)) && motif.test(sansAccent(nomBroche(x.ref, x.broche))));
  const estNeutre = (n: Net) => NET_NEUTRE.test(sansAccent(n.nom)) || brocheDe(n, BROCHE_NEUTRE);
  const parNom = p.netlist.nets.filter((n) => NET_PHASE.test(sansAccent(n.nom)));
  const relieFusible = (n: Net) => n.connexions.some((x) => fusibles.some((f) => f.ref === x.ref));
  const parBroche = p.netlist.nets.filter((n) => brocheDe(n, BROCHE_PHASE));
  // sans net nommé L ou PHASE : la borne L d'un connecteur, de préférence celle qui touche le fusible (une prise de sortie a aussi une borne L)
  const entrees = parNom.length ? parNom : parBroche.some(relieFusible) ? parBroche.filter(relieFusible) : parBroche;

  for (const f of fusibles) {
    const nets = cotes(f.ref);
    if (nets.length < 2) erreur(`le fusible ${f.ref} n'est pas branché en série (ses deux broches doivent être reliées).`, f.ref);
    else if (new Set(nets).size < 2) erreur(`le fusible ${f.ref} est court-circuité : ses deux broches sont sur le même net ${nets[0]!.nom}. Il ne protège rien.`, f.ref);
    else if (nets.some(estNeutre)) erreur(`le fusible ${f.ref} est sur le neutre (${nets.find(estNeutre)!.nom}). S'il fond, l'appareil s'arrête mais reste sous tension : mets-le sur la phase (L).`, f.ref);
  }

  // la phase avant le fusible, à travers les interrupteurs
  const avant = new Set<Net>(entrees.filter((n) => !n.connexions.some((x) => integres.some((c) => c.ref === x.ref))));
  if (!entrees.length) {
    if (fusibles.length) avert("la phase d'entrée n'est pas reconnue (net « L » ou « PHASE »). Vérifie toi-même que le fusible est sur la phase, juste après l'entrée.");
    return res;
  }
  if (!avant.size) return res;
  for (const n of avant)
    for (const x of n.connexions) {
      const c = parRef.get(x.ref);
      if (c && estCoupure(c) && !fusibles.includes(c)) for (const b of c.broches ?? []) {
        const suite = netDe.get(`${c.ref}:${b.numero}`);
        if (suite && !estNeutre(suite) && !/^(PE|TERRE|EARTH)/i.test(suite.nom)) avant.add(suite);
      }
    }
  const surPhase = fusibles.filter((f) => new Set(cotes(f.ref)).size > 1 && !cotes(f.ref).some(estNeutre) && cotes(f.ref).some((n) => avant.has(n)));
  if (fusibles.length && !surPhase.length && !res.some((x) => x.niveau === "erreur")) erreur(`aucun fusible n'est relié à la phase d'entrée (${[...avant].map((n) => n.nom).join(", ")}).`, ...fusibles.map((f) => f.ref));
  for (const f of surPhase) if (cotes(f.ref).every((n) => avant.has(n))) erreur(`le fusible ${f.ref} est contourné : la phase passe à côté de lui par un interrupteur.`, f.ref);
  // la même pièce peut toucher la phase par plusieurs broches : on la cite une fois
  const exposes = [...new Set([...avant].flatMap((n) => n.connexions.map((x) => x.ref)))].map((ref) => parRef.get(ref)).filter((c): c is Composant => !!c && !fusibles.includes(c) && !estSupport(c) && !estCoupure(c));
  const charges = exposes.filter((c) => !estRaccord(c));
  if (charges.length) erreur(`${charges.map((c) => `${c.ref} (${c.designation})`).join(", ")} ${charges.length > 1 ? "sont branchés" : "est branché"} sur la phase avant le fusible, donc sans protection. Branche après le fusible.`, ...charges.map((c) => c.ref));
  const raccords = exposes.filter(estRaccord);
  if (raccords.length > 1) avert(`${raccords.map((c) => c.ref).join(" et ")} sont reliés à la phase avant le fusible. Seule l'entrée doit l'être : une sortie se branche après le fusible.`, ...raccords.map((c) => c.ref));
  return res;
}

function controlerSecteur(p: Projet, netDe: Map<string, Net>): PointERC[] {
  const res = controlerFusible(p, netDe);
  const terre = p.netlist.nets.find((n) => /^(PE|TERRE|EARTH)(_\d+)?$/i.test(n.nom));
  if (!terre) res.push({ niveau: "erreur", message: "Secteur 230 V : pas de net de terre (PE). Relie la terre du bornier d'entrée aux parties métalliques et au boîtier s'il est conducteur.", refs: [] });
  else if (terre.connexions.length < 2) res.push({ niveau: "avertissement", message: "Secteur 230 V : le net de terre PE ne relie qu'une broche. Vérifie qu'il atteint les parties métalliques.", refs: terre.connexions.map((x) => x.ref) });
  return res;
}

// ---------------------------------------------------------------------------
// Check-list de l'étape

export const RELECTURE = "Schéma relu avec un·e animateur·ice";
export const CONTROLE_SECTEUR = "Circuit secteur contrôlé par un·e membre expérimenté·e (avant la première mise sous tension)";

export interface ControleSchema {
  libelle: string;
  ok: boolean;
  /** Case que la personne coche elle-même. */
  manuel?: string;
}

export function controlerSchema(p: Projet, erc = controlerERC(p)): ControleSchema[] {
  const n = p.netlist.nets.length;
  const erreurs = erc.filter((x) => x.niveau === "erreur").length;
  const avert = erc.filter((x) => x.niveau === "avertissement").length;
  const coche = (m: string) => p.verifications.some((v) => v.etape === "schema" && v.statut === "ok" && v.message === m);
  const res: ControleSchema[] = [
    { libelle: "Toutes les broches déclarées, GND compris", ok: composantsSchema(p).length > 0 && composantsSchema(p).every((c) => c.broches?.length) },
    { libelle: erreurs ? `Erreurs du contrôle électrique (${erreurs})` : "Aucune erreur du contrôle électrique", ok: n > 0 && erreurs === 0 },
    { libelle: avert ? `Avertissements à lire (${avert})` : "Aucun avertissement", ok: n > 0 && avert === 0 },
    { libelle: RELECTURE, ok: coche(RELECTURE), manuel: RELECTURE },
  ];
  if (concerneSecteur(p)) res.push({ libelle: CONTROLE_SECTEUR, ok: coche(CONTROLE_SECTEUR), manuel: CONTROLE_SECTEUR });
  return res;
}

export function cocher(p: Projet, message: string, ok: boolean, etape: Etape = "schema"): void {
  p.verifications = p.verifications.filter((v) => !(v.etape === etape && v.statut === "ok" && v.message === message));
  if (ok) p.verifications.push({ etape, statut: "ok", message });
}

export function estCoche(p: Projet, message: string, etape: Etape): boolean {
  return p.verifications.some((v) => v.etape === etape && v.statut === "ok" && v.message === message);
}

/**
 * Pièce mécanique ou consommable (boîtier, vis, entretoise, fil, gaine…) : dans la liste de pièces,
 * jamais dans le schéma électrique ni sur la carte. Un composant à qui le schéma a donné des broches
 * reste électrique (un boîtier de piles, par exemple).
 */
const MECANIQUE = /\b(bo[iî]tiers?|vis|visserie|[ée]crous?|entretoises?|rondelles?|pieds?|couvercles?|fa[çc]ade|plaques?|colle|aimants?|charni[èe]res?|serre-c[âa]bles?|colliers?|gaines?|thermor[ée]tractable|fils?|c[âa]bles?|[ée]tain|soudure|filament|dissipateurs?|radiateurs?|p[âa]te|presse-[ée]toupes?|cosses?|capuchons?|bouton de potentiom[eè]tre|manchons?)\b/i;
const ELECTRIQUE = /\b(piles?|batteries?|accus?|connecteurs?|borniers?|interrupteurs?|fusibles?|leds?|r[ée]sistances?|condensateurs?)\b/i;
export function estMecanique(c: Composant): boolean {
  return !c.broches?.length && MECANIQUE.test(c.designation) && !ELECTRIQUE.test(c.designation);
}

/** Porte-fusible, support de circuit intégré : dessiné en cadre trait-point-trait autour de la pièce qu'il tient. */
const SUPPORT = /porte[- ]?fusible|\bsupport\b.*\b(ci|circuit|dip|ic|tulipe|module)\b|\bsupport (dip|tulipe)|\bsocket\b/i;
export function estSupport(c: Composant): boolean {
  return SUPPORT.test(c.designation) && !/\bembase\b/i.test(c.designation);
}

/**
 * Supports et pièce tenue : le porte-fusible tient un fusible, le support un circuit intégré.
 * Choix de la pièce qui partage le plus de nets avec le support, sinon la première libre.
 */
export function supportsTenus(p: Projet): Map<string, Composant> {
  const nets = new Map<string, Set<string>>();
  for (const n of p.netlist.nets) for (const x of n.connexions) nets.set(x.ref, (nets.get(x.ref) ?? new Set()).add(n.nom));
  const res = new Map<string, Composant>();
  const pris = new Set<string>();
  for (const s of p.composants.filter(estSupport)) {
    const fusible = /fusible/i.test(s.designation);
    const candidats = p.composants.filter(
      (c) => c !== s && !estSupport(c) && !pris.has(c.ref) && (fusible ? /^F\d/.test(c.ref) || /\bfusible\b/i.test(c.designation) : /^(U|IC)\d/.test(c.ref)),
    );
    const commun = (c: Composant) => [...(nets.get(c.ref) ?? [])].filter((n) => nets.get(s.ref)?.has(n)).length;
    // un support DIP-18 tient un circuit à 18 broches
    const n = Number(/(?:dip|tulipe)[- ]?(\d+)|(\d+)\s*broches/i.exec(s.designation)?.slice(1).find(Boolean) ?? 0);
    const taille = (c: Composant) => (n && c.broches?.length === n ? 1 : 0);
    const tenu = candidats.sort((a, b) => commun(b) - commun(a) || taille(b) - taille(a))[0];
    if (tenu) {
      res.set(s.ref, tenu);
      pris.add(tenu.ref);
    }
  }
  return res;
}

/**
 * Composants qui ont leur place dans le schéma électrique : pièces mécaniques exclues et, une fois le
 * schéma fait, la seconde moitié d'un raccord (clip de pile face au bornier de la carte), qui n'est
 * dans aucun net et n'a pas de broches. L'invite à Claude, elle, garde les deux moitiés pour qu'il choisisse.
 */
export function composantsSchema(p: Projet, pourInvite = false): Composant[] {
  const relies = new Set(p.netlist.nets.flatMap((n) => n.connexions.map((x) => x.ref)));
  const moitieRaccord = (c: Composant) => !pourInvite && relies.size > 0 && /^(J|X|P|CN)\d/.test(c.ref) && !relies.has(c.ref) && !c.broches?.length;
  const supports = pourInvite ? new Map<string, Composant>() : supportsTenus(p);
  return p.composants.filter((c) => !estMecanique(c) && !moitieRaccord(c) && !supports.has(c.ref));
}

/** Préfixe de référence d'un composant (utile pour le dessin). */
export function familleSymbole(c: Composant): string {
  const m = c.ref.match(/^[A-Z]+/);
  return m ? m[0] : prefixeReference(c.designation);
}
