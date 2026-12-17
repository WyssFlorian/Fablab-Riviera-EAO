// Étape 6 « Montage et tests » (phase 3d, « go » de Florian le 11.12.2026).
// Ordre de soudure des pièces basses aux plus hautes, câblage des pièces par fils, contrôles au multimètre
// avant la première mise sous tension, validation obligatoire par un·e membre expérimenté·e pour le 230 V,
// première mise sous tension, tests des fonctions, sortie de stock confirmée (file privée → projet Inventaire).
import type { Composant, Projet } from "./projet.ts";
import { composantsCarte, composantsPlaces, estAlim, estDeporte, netsSecteur, raccordsFils, type PastillePlacee } from "./carte.ts";
import { concerneSecteur } from "./pre-etude.ts";
import { cocher, estCoche, estSupport, familleSymbole, supportsTenus } from "./schema.ts";
import type { FicheInventaire } from "./pieces.ts";
import type { ComplementStock } from "./complements.ts";

export interface PieceASouder {
  ref: string;
  designation: string;
  /** Sens de montage à respecter (pièce polarisée), ou rien. */
  sens?: string;
}

export interface EtapeSoudure {
  titre: string;
  conseil?: string;
  pieces: PieceASouder[];
}

const nomSans = (c: Composant) => c.designation.replace(/\([^)]*\)/g, " ");
const estLED = (c: Composant) => /\bLED\b/i.test(c.designation) && !/ruban|bande|matrice|module/i.test(c.designation);
const estChimique = (c: Composant) => /[ée]lectrolyt|chimique|polaris|tantale/i.test(`${c.designation} ${c.valeur ?? ""}`);

/** Conseil de sens pour une pièce polarisée (repères usuels, à vérifier sur la fiche technique). */
export function sensDeMontage(c: Composant): string | undefined {
  const f = familleSymbole(c);
  if (estLED(c)) return "patte longue = anode (+), méplat du boîtier = cathode (−)";
  if (f === "C" && estChimique(c)) return "la bande « − » du boîtier va du côté de la pastille −";
  if (f === "D") return "la bague du boîtier marque la cathode (K)";
  if (f === "BT") return "+ et − comme sur la carte ; rouge = +, noir = −";
  if (f === "Q") return "méplat du boîtier orienté comme sur l'aperçu côté composants";
  if (f === "U" || f === "IC" || f === "XS") return "encoche ou point du boîtier côté broche 1 (pastille carrée)";
  if (/r[ée]gulateur|TO-?220/i.test(c.designation)) return "face imprimée orientée comme sur l'aperçu côté composants";
  return undefined;
}

/** Rang de soudure : des pièces les plus basses aux plus hautes (on tient la pièce en retournant la carte). */
function rang(c: Composant): number {
  const f = familleSymbole(c);
  const t = nomSans(c);
  if (estSupport(c) && !/fusible/i.test(c.designation)) return 2;
  if (f === "R" || (f === "D" && !estLED(c)) || f === "L") return 1;
  if (f === "U" || f === "IC") return 2;
  if ((f === "C" && !estChimique(c)) || f === "Y" || f === "TH" || /thermistance|\bNTC\b|\bLDR\b|photor[ée]sistance/i.test(t)) return 3;
  if (f === "SW" && /poussoir|tactile/i.test(t)) return 3;
  if (estLED(c) || f === "Q") return 4;
  if (f === "C" || f === "RV" || f === "SW" || /r[ée]gulateur|TO-?220/i.test(t)) return 5;
  return 6; // connecteurs, borniers, relais, transformateur, porte-fusible, barrettes de module
}

const TITRES_RANG: Record<number, { titre: string; conseil?: string }> = {
  1: { titre: "Résistances et diodes (couchées contre la carte)", conseil: "Plie les pattes au pas des trous, soude, puis coupe les pattes au ras de la soudure." },
  2: { titre: "Supports de circuits intégrés et circuits sans support", conseil: "Soude deux coins opposés, vérifie que le support est bien à plat, puis le reste." },
  3: { titre: "Petits condensateurs, quartz, thermistances et boutons poussoirs" },
  4: { titre: "LED et transistors", conseil: "Laisse 2 à 3 mm de patte sous le boîtier pour ne pas le chauffer. Si la carte va dans un boîtier, les LED doivent ressortir du couvercle : regarde d'abord à l'étape 8 à quelle hauteur les souder (pattes longues, entretoise ou barrette en rallonge), ou pose-les par fils." },
  5: { titre: "Condensateurs chimiques, régulateurs, potentiomètres et interrupteurs" },
  6: { titre: "Connecteurs, borniers, relais et grosses pièces", conseil: "Les pièces les plus hautes en dernier. Un bornier se soude ouvertures vers le bord de la carte." },
};

/** Étapes de soudure de la carte, dans l'ordre. Les circuits tenus par un support vont à la fin (après le test de tension). */
export function ordreSoudure(p: Projet): EtapeSoudure[] {
  const res: EtapeSoudure[] = [];
  const ponts = p.carte.ponts ?? [];
  if (ponts.length)
    res.push({
      titre: "Ponts (fils à souder côté composants)",
      conseil: "Fil rigide isolé, bien tendu, avant toute autre pièce. Quand la page a trouvé la place, chaque bout du fil a son propre trou, à côté de la patte du composant : il se soude seul et ne gêne pas la pièce posée ensuite.",
      pieces: ponts.map((x, i) => ({ ref: `Pont ${i + 1}`, designation: `liaison ${x.net} : ${texteBoutDePont(p, x.de, !!x.trou_de, "de")} ${texteBoutDePont(p, x.a, !!x.trou_a, "à")}` })),
    });
  const tenus = supportsTenus(p);
  const surCarte = composantsCarte(p);
  // la carte garde le circuit tenu à la place de son support : on soude le support, on enfiche le circuit à la fin
  const aSouder: Composant[] = surCarte.map((c) => [...tenus].find(([, t]) => t.ref === c.ref)?.[0]).map((s, i) => (s ? p.composants.find((c) => c.ref === s) ?? surCarte[i]! : surCarte[i]!));
  const parRang = new Map<number, PieceASouder[]>();
  for (const c of aSouder) {
    const r = rang(c);
    const sens = sensDeMontage(c);
    parRang.set(r, [...(parRang.get(r) ?? []), { ref: c.ref, designation: c.designation, ...(sens ? { sens } : {}) }]);
  }
  for (const r of [...parRang.keys()].sort((a, b) => a - b)) {
    const pieces = parRang.get(r)!.sort((a, b) => a.ref.localeCompare(b.ref, "fr", { numeric: true }));
    res.push({ ...TITRES_RANG[r]!, pieces });
  }
  return res;
}

export interface NumeroMontage {
  n: number;
  ref: string;
  designation: string;
  sens?: string;
  /** Pièce placée sur la carte où elle se pose (le circuit tenu pour un support). */
  place?: string;
  /** Index du pont dans p.carte.ponts. */
  pont?: number;
  /** Enfichée après le premier test de tension (circuit sur support, fusible). */
  enfiche?: boolean;
}

/** Numéros dans l'ordre de montage : ponts, pièces des plus basses aux plus hautes, puis pièces à enficher. */
export function numerosMontage(p: Projet): NumeroMontage[] {
  const tenus = supportsTenus(p);
  const res: NumeroMontage[] = [];
  let pont = 0;
  for (const e of ordreSoudure(p))
    for (const x of e.pieces) {
      const base = { n: res.length + 1, ref: x.ref, designation: x.designation, ...(x.sens ? { sens: x.sens } : {}) };
      if (/^Pont \d+$/.test(x.ref)) res.push({ ...base, pont: pont++ });
      else res.push({ ...base, place: tenus.get(x.ref)?.ref ?? x.ref });
    }
  for (const x of piecesAEnficher(p)) res.push({ n: res.length + 1, ref: x.ref, designation: x.designation, ...(x.sens ? { sens: x.sens } : {}), place: x.ref, enfiche: true });
  return res;
}

/** Étiquettes du schéma d'implantation numéroté : « 5 » ou « 5/18 » (support soudé en 5, circuit enfiché en 18). */
export function etiquettesMontage(p: Projet): { numeros: Map<string, string>; numerosPonts: string[] } {
  const numeros = new Map<string, string>();
  const numerosPonts: string[] = [];
  for (const x of numerosMontage(p)) {
    if (x.pont !== undefined) numerosPonts[x.pont] = String(x.n);
    else if (x.place) numeros.set(x.place, numeros.has(x.place) ? `${numeros.get(x.place)}/${x.n}` : String(x.n));
  }
  return { numeros, numerosPonts };
}

/**
 * Patte de composant d'un bout de pont (Florian, 12.12.2026 : le composant et le numéro de borne plutôt que
 * la position X, Y). Pour un bout dans son propre trou : la patte au départ du petit bout de piste.
 */
export function patteDePont(p: Projet, pt: [number, number], trou: boolean): PastillePlacee | undefined {
  const pads = composantsPlaces(p).flatMap((q) => q.pastilles);
  const proche = (q: [number, number]) => pads.find((x) => Math.hypot(x.x - q[0], x.y - q[1]) < 1e-3);
  if (!trou) return proche(pt);
  for (const t of p.carte.pistes) {
    const a = t.points[0]!;
    const b = t.points[t.points.length - 1]!;
    if (Math.hypot(b[0] - pt[0], b[1] - pt[1]) < 1e-3 && proche(a)) return proche(a);
    if (Math.hypot(a[0] - pt[0], a[1] - pt[1]) < 1e-3 && proche(b)) return proche(b);
  }
  return undefined;
}

/** « de U2 broche 5 (SIG) », « au trou à côté de U2 broche 5 (SIG) » (bout soudé dans son propre trou). */
export function texteBoutDePont(p: Projet, pt: [number, number], trou: boolean, sens: "de" | "à"): string {
  const pad = patteDePont(p, pt, trou);
  const vers = sens === "de" ? { trou: "du trou", patte: "de" } : { trou: "au trou", patte: "à" };
  if (!pad) return `${trou ? vers.trou : `${vers.patte} la pastille`} indiqué${trou ? "" : "e"} sur le schéma d'implantation`;
  const c = p.composants.find((x) => x.ref === pad.ref);
  const numero = pad.broche ?? String(pad.n);
  const nom = c?.broches?.find((b) => b.numero === numero)?.nom?.trim();
  const patte = `${pad.ref} broche ${numero}${nom && nom !== numero ? ` (${nom})` : ""}`;
  return trou ? `${vers.trou} à côté de ${patte}` : `${vers.patte} ${patte}`;
}

/** Pièces à enficher après le premier test de tension (circuits sur support, fusibles). */
export function piecesAEnficher(p: Projet): PieceASouder[] {
  return [...supportsTenus(p)].map(([, t]) => ({ ref: t.ref, designation: t.designation, ...(sensDeMontage(t) ? { sens: sensDeMontage(t)! } : {}) }));
}

export interface Fil {
  de: string;
  a: string;
  net: string;
  secteur: boolean;
}

/** Fils des pièces déportées (étape 4 « par fils ») : bornier ou connecteur de la carte ↔ broche de la pièce. */
export function cablageFils(p: Projet): Fil[] {
  const r = raccordsFils(p);
  const secteur = netsSecteur(p);
  const res: Fil[] = [];
  const nomBroche = (ref: string, b: string) => {
    const c = p.composants.find((x) => x.ref === ref);
    const n = c?.broches?.find((x) => x.numero === b)?.nom;
    const mot = /^(X|J|P|XT|TB|CN)\d/.test(ref) ? "borne" : "broche";
    return n && n !== b ? `${ref} ${mot} ${b} (${n})` : `${ref} ${mot} ${b}`;
  };
  for (const g of r.groupes) {
    const dans = new Set(g.refs);
    for (const n of p.netlist.nets) {
      const pieces = n.connexions.filter((x) => dans.has(x.ref));
      if (!pieces.length) continue;
      // arrivée sur la carte : borne du bornier ajouté, sinon le connecteur du schéma qui porte ce net
      const borne = r.connexions.find((x) => x.ref === g.bornier && x.net === n.nom);
      const conn = n.connexions.find((x) => g.connecteurs.includes(x.ref));
      const arrivee = borne ? nomBroche(borne.ref, borne.broche) : conn ? nomBroche(conn.ref, conn.broche) : undefined;
      if (arrivee) for (const x of pieces) res.push({ de: arrivee, a: nomBroche(x.ref, x.broche), net: n.nom, secteur: secteur.has(n.nom) });
      else for (let i = 1; i < pieces.length; i++) res.push({ de: nomBroche(pieces[i - 1]!.ref, pieces[i - 1]!.broche), a: nomBroche(pieces[i]!.ref, pieces[i]!.broche), net: n.nom, secteur: secteur.has(n.nom) });
    }
  }
  return res;
}

/** Tension attendue d'un net d'alimentation, lue dans son nom (+5V, 3V3, 12V) ou dans le cahier des charges. */
export function tensionAttendue(p: Projet, net: string): number | undefined {
  const m = /(\d+)V(\d+)/i.exec(net) ?? /(\d+(?:[.,]\d+)?)\s*V\b/i.exec(net);
  if (m) return Number(m[2] !== undefined && /V\d/i.test(m[0]) ? `${m[1]}.${m[2]}` : m[1]!.replace(",", "."));
  if (/^(VIN|VBAT|VCC_IN|BAT\+?)$/i.test(net) && p.besoins.contraintes.tension_v && p.besoins.contraintes.tension_v <= 50) return p.besoins.contraintes.tension_v;
  return undefined;
}

export interface Mesure {
  net: string;
  attendu?: number;
}

/** Nets d'alimentation à mesurer par rapport à la masse (hors secteur). */
export function mesuresAlimentation(p: Projet): Mesure[] {
  const secteur = netsSecteur(p);
  const masse = (nom: string) => /^(GND|0V|MASSE|VSS)$/i.test(nom) || p.netlist.nets.find((n) => n.nom === nom)?.classe === "masse";
  return p.netlist.nets
    .filter((n) => !secteur.has(n.nom) && !masse(n.nom) && (estAlim(n) || /^\+|^V(CC|DD|IN|BAT)|\dV/i.test(n.nom)))
    .map((n) => {
      const t = tensionAttendue(p, n.nom);
      return t ? { net: n.nom, attendu: t } : { net: n.nom };
    });
}

export const nomMasse = (p: Projet) => p.netlist.nets.find((n) => n.classe === "masse")?.nom ?? p.netlist.nets.find((n) => /^GND$/i.test(n.nom))?.nom ?? "GND";

const f1 = (v: number) => v.toLocaleString("fr-CH", { maximumFractionDigits: 2 });

export interface Controle {
  libelle: string;
  detail?: string;
}

/** Contrôles avant la première mise sous tension (cases à cocher, étape « montage »). */
export function controlesAvantTension(p: Projet): Controle[] {
  const res: Controle[] = [
    { libelle: "Soudures contrôlées à la loupe : brillantes, sans pont d'étain entre pastilles voisines", detail: "Un pont d'étain se retire à la tresse à dessouder." },
  ];
  const polarises = composantsCarte(p).filter((c) => sensDeMontage(c)).map((c) => c.ref);
  if (polarises.length) res.push({ libelle: "Sens des pièces polarisées vérifié", detail: polarises.join(", ") });
  const gnd = nomMasse(p);
  for (const m of mesuresAlimentation(p))
    res.push({
      libelle: `Pas de court-circuit entre ${m.net} et ${gnd}`,
      detail: "Multimètre en ohmmètre, carte débranchée : pas de bip, et une valeur qui n'est pas proche de 0 Ω (elle peut monter lentement à cause des condensateurs).",
    });
  if (p.netlist.nets.some((n) => n.nom === gnd)) res.push({ libelle: `Continuité de la masse ${gnd} entre ses pastilles éloignées`, detail: "Bip du multimètre entre le connecteur d'alimentation et la masse du circuit le plus loin." });
  if (cablageFils(p).length) res.push({ libelle: "Fils des pièces déportées vérifiés un par un (bonne borne, bien serrés, gaine thermo sur les soudures)" });
  if (concerneSecteur(p)) {
    res.push(
      { libelle: "230 V : fusible en place, du bon calibre, sur la phase" },
      { libelle: "230 V : continuité de la terre (PE) jusqu'aux parties métalliques et au boîtier conducteur" },
      { libelle: "230 V : pas de continuité entre la phase ou le neutre et la basse tension (valeur infinie au multimètre)" },
      { libelle: "230 V : aucune partie sous tension accessible au doigt, boîtier fermé, serre-câble en place" },
    );
  }
  return res;
}

export const PREFIXE_VALIDATION = "Validation 230 V avant la première mise sous tension :";

/** Nom et date du ou de la membre expérimenté·e qui a contrôlé le 230 V, s'il y en a un. */
export function validation230(p: Projet): string | undefined {
  return p.verifications.find((v) => v.etape === "montage" && v.statut === "ok" && v.message.startsWith(PREFIXE_VALIDATION))?.message.slice(PREFIXE_VALIDATION.length).trim();
}

export function enregistrerValidation230(p: Projet, membre: string, date = new Date()): void {
  p.verifications = p.verifications.filter((v) => !(v.etape === "montage" && v.message.startsWith(PREFIXE_VALIDATION)));
  const nom = membre.trim().slice(0, 80);
  if (!nom) return;
  p.verifications.push({ etape: "montage", statut: "ok", message: `${PREFIXE_VALIDATION} ${nom}, le ${date.toLocaleDateString("fr-CH")}` });
  p.historique.push({ date: date.toISOString(), etape: "montage", action: `Contrôle 230 V validé par ${nom}`, par: "membre" });
}

/** Tous les contrôles cochés (et, pour le 230 V, validés par un·e membre expérimenté·e) : la mise sous tension peut commencer. */
export function pretPourTension(p: Projet): { pret: boolean; manque: string[] } {
  const manque = controlesAvantTension(p).filter((c) => !estCoche(p, c.libelle, "montage")).map((c) => c.libelle);
  if (concerneSecteur(p) && !validation230(p)) manque.push("Contrôle du 230 V par un·e membre expérimenté·e");
  return { pret: !manque.length, manque };
}

/** Étapes de la première mise sous tension, puis des tests (cases à cocher). */
export function etapesMiseSousTension(p: Projet): Controle[] {
  const gnd = nomMasse(p);
  const res: Controle[] = [];
  const enficher = piecesAEnficher(p);
  res.push({
    libelle: enficher.length ? "Première mise sous tension SANS les circuits sur support" : "Première mise sous tension",
    detail: concerneSecteur(p)
      ? "Sur une prise avec disjoncteur différentiel, en présence du membre qui a validé le 230 V. Main sur l'interrupteur, débranche à la moindre odeur ou chaleur."
      : "Alimentation de laboratoire limitée en courant si possible (par exemple 100 mA, à confirmer selon le matériel de l'atelier). Débranche à la moindre odeur ou chaleur.",
  });
  for (const m of mesuresAlimentation(p))
    res.push({ libelle: `Tension entre ${m.net} et ${gnd} mesurée${m.attendu ? ` : environ ${f1(m.attendu)} V` : ""}`, detail: m.attendu ? "Un écart de plus de 10 % est à comprendre avant d'aller plus loin." : "Note la valeur : elle doit correspondre à ton alimentation." });
  if (enficher.length) res.push({ libelle: "Carte débranchée, circuits enfichés dans leurs supports", detail: enficher.map((x) => `${x.ref}${x.sens ? ` (${x.sens})` : ""}`).join(" ; ") });
  res.push({ libelle: "Rien ne chauffe après une minute sous tension", detail: "Touche du doigt les régulateurs, transistors et circuits : tiède oui, brûlant non." });
  for (const f of p.besoins.fonctions.filter((x) => x.trim())) res.push({ libelle: `Fonction testée : ${f.trim()}` });
  return res;
}

// ------------------------------------------------------------------ retrait des pièces du stock
// Florian (5.12.2026) : l'étape montage inclut la confirmation de sortie de stock (pièces prélevées),
// envoyée à la file privée des compléments ; le projet Inventaire la reprend après validation.
// Florian (12.12.2026) : bouton « Confirmer le retrait des pièces du stock » après la recherche de pièces
// (étape 2) et après le montage et les tests (étape 6). Les retraits déjà confirmés sont gardés dans le
// projet (retraits_stock) : la seconde confirmation ne propose que ce qui n'a pas encore été retiré.

export interface LigneSortie {
  inventaire_id: string;
  nom: string;
  tiroir?: string;
  refs: string[];
  /** Pièces que le projet demande (pièces par fils et borniers ajoutés compris). */
  besoin: number;
  /** Déjà retiré du stock par une confirmation précédente. */
  deja: number;
  /** Proposé à retirer maintenant : ce qui manque encore (modifiable par le membre). */
  quantite: number;
}

const prive = (f: FicheInventaire) => /^P\d/.test(f.tiroir ?? "");

/** Fiche du stock pour un bornier ajouté par l'étape 4 (jamais un tiroir privé). */
export function ficheBornier(designation: string, fiches: FicheInventaire[]): FicheInventaire | undefined {
  const grand = /pas 5 mm/.test(designation);
  return fiches.find((x) => !prive(x) && (grand ? /borniers? à vis.*grands/i : /borniers? à vis pour circuit imprim/i).test(x.nom));
}

/** Quantités déjà retirées du stock pour ce projet, par fiche d'inventaire. */
export function dejaRetire(p: Projet): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of p.retraits_stock ?? []) for (const l of r.lignes) m.set(l.inventaire_id, (m.get(l.inventaire_id) ?? 0) + l.quantite);
  return m;
}

/** Pièces prises dans le stock pour ce projet, regroupées par fiche, avec ce qui reste à retirer. */
export function sortieDeStock(p: Projet, fiches: FicheInventaire[]): LigneSortie[] {
  const parId = new Map(fiches.map((f) => [f.id, f]));
  const deja = dejaRetire(p);
  const lignes = new Map<string, LigneSortie>();
  const ajouter = (f: FicheInventaire, ref: string, q: number) => {
    const d = deja.get(f.id) ?? 0;
    const l = lignes.get(f.id) ?? { inventaire_id: f.id, nom: f.nom, ...(f.tiroir ? { tiroir: f.tiroir } : {}), refs: [], besoin: 0, deja: d, quantite: 0 };
    l.refs.push(ref);
    l.besoin += q;
    l.quantite = Math.max(0, l.besoin - l.deja);
    lignes.set(f.id, l);
  };
  for (const c of p.composants) {
    if (c.source !== "inventaire" || !c.inventaire_id || c.commande) continue;
    const f = parId.get(c.inventaire_id);
    if (f) ajouter(f, c.ref, Math.max(1, c.quantite));
  }
  for (const b of raccordsFils(p).borniers) {
    const f = ficheBornier(b.designation, fiches);
    if (f) ajouter(f, b.ref, 1);
  }
  return [...lignes.values()];
}

export const MESSAGE_SORTIE = "Retrait des pièces du stock confirmé";
// Florian (13.12.2026) : ouvrir un exemple ne retire jamais de pièces du stock.
export const MESSAGE_EXEMPLE = "Exemple : aucune pièce retirée du stock";
/** Projet d'exemple livré avec la page (identifiant « exemple-… ») : pas de retrait du stock. */
export const estExemple = (p: Projet): boolean => p.meta.id.startsWith("exemple-");
/** Montage fini : retrait du stock confirmé (même sans pièce du stock), ou exemple monté sans retrait. */
export const montageTermine = (p: Projet): boolean =>
  (p.retraits_stock ?? []).some((r) => r.etape === "montage") ||
  p.verifications.some((v) => v.etape === "montage" && v.statut === "ok" && (v.message === MESSAGE_SORTIE || v.message === MESSAGE_EXEMPLE));
export type EtapeRetrait = "pieces" | "montage";

/** Compléments à envoyer à la file privée : une ligne par fiche, avec la quantité retirée. */
export function complementsSortie(p: Projet, lignes: LigneSortie[], maintenant = new Date()): ComplementStock[] {
  return lignes
    .filter((l) => l.quantite > 0)
    .map((l) => ({
      inventaire_id: l.inventaire_id,
      nom: l.nom,
      ...(l.tiroir ? { tiroir: l.tiroir } : {}),
      sortie: Math.min(10000, Math.round(l.quantite)),
      remarque: `Prélevé pour ${l.refs.join(", ")}`.slice(0, 300),
      projet: p.meta.titre,
      saisi_le: maintenant.toISOString().slice(0, 10),
    }));
}

/** Garde le retrait dans le projet (pour ne pas le compter deux fois), coche l'étape et l'écrit à l'historique. */
export function enregistrerSortie(p: Projet, lignes: LigneSortie[], etape: EtapeRetrait = "montage", date = new Date()): void {
  const pris = lignes.filter((l) => l.quantite > 0).map((l) => ({ inventaire_id: l.inventaire_id, quantite: Math.min(10000, Math.round(l.quantite)) }));
  const total = pris.reduce((t, l) => t + l.quantite, 0);
  if (pris.length) (p.retraits_stock ??= []).push({ date: date.toISOString(), etape, lignes: pris });
  cocher(p, MESSAGE_SORTIE, true, etape);
  p.historique.push({ date: date.toISOString(), etape, action: `${MESSAGE_SORTIE} : ${total} pièce${total > 1 ? "s" : ""} sur ${pris.length} fiche${pris.length > 1 ? "s" : ""}`, par: "membre" });
}

// ------------------------------------------------------------------ aide au dépannage

/** Invite pour Claude quand un test échoue : la personne décrit ce qu'elle observe. */
export function construireInviteDepannage(p: Projet, symptome: string): string {
  const faits = [...controlesAvantTension(p), ...etapesMiseSousTension(p)].map((c) => `- [${estCoche(p, c.libelle, "montage") ? "x" : " "}] ${c.libelle}`);
  return [
    "Tu aides un·e membre du Fablab-Riviera (Suisse romande) à dépanner une carte électronique qu'il ou elle vient de souder (composants traversants, carte gravée à la CNC).",
    "Réponds en français de Suisse romande, au tutoiement, en écriture inclusive avec le point médian. Sois concret : une liste courte de vérifications à faire au multimètre ou à l'œil, de la plus probable à la moins probable, avec les points de mesure (repère.broche).",
    "Ne propose jamais de travailler sous tension sur une partie 230 V : carte débranchée, et contrôle par un·e membre expérimenté·e. Si une pièce a chauffé ou senti le brûlé, dis d'abord de tout débrancher.",
    "Marque « à confirmer » ce dont tu n'es pas sûr·e. Pas de bloc JSON : du texte simple.",
    "",
    `Projet : ${p.meta.titre}`,
    `Description : ${p.besoins.description}`,
    `Fonctions attendues : ${p.besoins.fonctions.join(" ; ") || "non précisées"}`,
    "",
    "Pièces (repère, désignation, valeur) :",
    ...p.composants.filter((c) => c.broches?.length).map((c) => `- ${c.ref} : ${c.designation}${c.valeur ? ` ${c.valeur}` : ""}${estDeporte(c, p.composants) ? " (reliée par fils)" : ""}`),
    "",
    "Liaisons (nets) :",
    ...p.netlist.nets.map((n) => `${n.nom} : ${n.connexions.map((x) => `${x.ref}.${x.broche}`).join(" ")}`),
    "",
    "Contrôles déjà faits ([x]) ou pas encore ([ ]) :",
    ...faits,
    "",
    "Ce que la personne observe :",
    symptome.trim().slice(0, 3000) || "(rien de décrit)",
  ].join("\n");
}
