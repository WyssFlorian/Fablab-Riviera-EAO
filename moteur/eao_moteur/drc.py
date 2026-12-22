"""Contrôle exact de la carte avec Shapely (méthode éprouvée sur la carte du canon, décembre 2026).

- Écarts entre cuivres de nets différents (0,4 mm, 3 mm pour le secteur).
- Distance au bord de la carte.
- Continuité : pour chaque net de la netlist **attendue** (celle du schéma, saisie indépendamment du
  routage), toutes ses pastilles doivent être dans le même îlot de cuivre (pistes et ponts compris).
  Une broche de la netlist sans pastille, ou une pastille dont le net diffère, est une erreur : c'est
  le piège de la masse de la Nano oubliée, invisible pour un contrôle qui ne regarde que les pastilles
  qui ont déjà un net.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

from .geometrie import TETE_VIS_MM, Carte, Pastille


@dataclass
class PointDRC:
    niveau: str  # "erreur" | "avertissement"
    message: str
    x: float | None = None
    y: float | None = None

    def json(self) -> dict[str, Any]:
        d: dict[str, Any] = {"niveau": self.niveau, "message": self.message}
        if self.x is not None:
            d["x"], d["y"] = round(self.x, 3), round(self.y or 0, 3)
        return d


def f2(v: float) -> str:
    return f"{v:.2f}".rstrip("0").rstrip(".").replace(".", ",")


def forme_pastille(q: Pastille):
    return Point(q.x, q.y).buffer(q.diametre / 2, 48)


def forme_piste(points, largeur: float):
    if len(points) == 1:
        return Point(points[0]).buffer(largeur / 2, 24)
    return LineString(points).buffer(largeur / 2, 24)


def netlist_attendue(projet: dict[str, Any]) -> dict[str, str]:
    """« R1.2 » → « LED_A », depuis la netlist du schéma."""
    res: dict[str, str] = {}
    for n in projet.get("netlist", {}).get("nets", []):
        for x in n.get("connexions", []):
            res[f"{x['ref']}.{x['broche']}"] = n["nom"]
    return res


def cuivre_par_net(carte: Carte, attendu: dict[str, str] | None = None, face: str | None = None) -> dict[str, list]:
    """Formes de cuivre d'une face (toutes si face est None) regroupées par net (le net attendu prime sur celui de la pastille).

    Les pastilles traversantes sont sur les deux faces."""
    groupes: dict[str, list] = {}
    for q in carte.pastilles:
        net = (attendu or {}).get(q.nom, q.net) or f"<libre {q.nom}>"
        groupes.setdefault(net, []).append(forme_pastille(q))
    for t in (carte.pistes if face is None else carte.pistes_face(face)):
        groupes.setdefault(t.net, []).append(forme_piste(t.points, t.largeur))
    return groupes


def controler(projet: dict[str, Any], carte: Carte) -> list[PointDRC]:
    res: list[PointDRC] = []
    r = carte.regles
    W, H = carte.largeur, carte.hauteur
    if W <= 0 or H <= 0:
        return [PointDRC("erreur", "La carte n'a pas encore de dimensions.")]
    attendu = netlist_attendue(projet)

    # 1. netlist attendue contre pastilles : rien d'oublié, rien de contradictoire
    par_nom = {q.nom: q for q in carte.pastilles}
    refs_carte = {q.ref for q in carte.pastilles}
    for nom, net in sorted(attendu.items()):
        ref = nom.split(".", 1)[0]
        if ref not in refs_carte:
            continue  # composant hors carte (câblé, ou pas encore placé : la page le signale)
        q = par_nom.get(nom)
        if q is None:
            res.append(PointDRC("erreur", f"{nom} (net {net}) n'a pas de pastille sur la carte : la liaison serait oubliée."))
        elif q.net and q.net != net:
            res.append(PointDRC("erreur", f"{nom} : la carte la relie à {q.net}, le schéma à {net}.", q.x, q.y))

    # 2. bord
    interieur = box(r.marge_bord_mm, r.marge_bord_mm, W - r.marge_bord_mm, H - r.marge_bord_mm)
    for q in carte.pastilles:
        if not interieur.contains(forme_pastille(q)):
            res.append(PointDRC("erreur", f"{q.nom} : pastille à moins de {f2(r.marge_bord_mm)} mm du bord.", q.x, q.y))
    for t in carte.pistes:
        if not interieur.contains(forme_piste(t.points, t.largeur)):
            res.append(PointDRC("erreur", f"Piste {t.net} trop près du bord de la carte.", *t.points[0]))

    # 2 bis. trous de fixation : la tête de vis (métal) reste à l'écart du cuivre
    for trou in carte.trous:
        vis = Point(trou.x, trou.y).buffer(TETE_VIS_MM / 2, 48)
        proches: set[str] = set()
        for nom, net, forme in [(f"pastille {q.nom}", q.net, forme_pastille(q)) for q in carte.pastilles] + [(f"piste {t.net}", t.net, forme_piste(t.points, t.largeur)) for t in carte.pistes]:
            e = r.ecart_secteur_mm if net in carte.nets_secteur else r.ecart_mm
            if nom not in proches and vis.distance(forme) < e - 1e-2:
                proches.add(nom)
                res.append(PointDRC("erreur", f"Trou de fixation : {nom} trop près de la tête de vis.", trou.x, trou.y))

    # 3. écarts entre nets différents, face par face (l'époxy isole les deux faces)
    faces = ["dessous", "dessus"] if any(t.face == "dessus" for t in carte.pistes) else ["dessous"]
    if carte.faces == 1 and len(faces) == 2:
        res.append(PointDRC("erreur", "Carte simple face, mais des pistes sont côté composants : refaire le routage."))
    deja: set[tuple[str, str]] = set()
    for face in faces:
        groupes = {net: unary_union(f) for net, f in cuivre_par_net(carte, attendu, face).items()}
        noms = sorted(groupes)
        for i, a in enumerate(noms):
            for b in noms[i + 1:]:
                if (a, b) in deja:
                    continue
                e = r.ecart_secteur_mm if (a in carte.nets_secteur or b in carte.nets_secteur) else r.ecart_mm
                d = groupes[a].distance(groupes[b])
                if d < e - 1e-3:
                    deja.add((a, b))
                    pt = groupes[a].buffer(e).intersection(groupes[b]).representative_point() if d > 0 else groupes[a].intersection(groupes[b]).representative_point()
                    quoi = "se touchent (court-circuit)" if d <= 1e-6 else f"sont à {f2(d)} mm au lieu de {f2(e)} mm"
                    cote = " (côté composants)" if face == "dessus" else ""
                    res.append(PointDRC("erreur", f"Les cuivres de {a} et {b}{cote} {quoi}.", pt.x, pt.y))

    # 4. continuité de chaque net attendu
    nets_attendus = sorted(set(attendu.values()))
    for net in nets_attendus:
        pads = [q for q in carte.pastilles if attendu.get(q.nom) == net]
        if len(pads) < 2:
            continue
        # îlots de chaque face, réunis par les pastilles traversantes (union-find sur les pastilles)
        parent = list(range(len(pads)))

        def racine(i: int) -> int:
            while parent[i] != i:
                parent[i] = parent[parent[i]]
                i = parent[i]
            return i

        for face in faces:
            formes = [forme_pastille(q) for q in pads] + [forme_piste(t.points, t.largeur) for t in carte.pistes_face(face) if t.net == net]
            if face == "dessous":
                formes += [LineString([p.de, p.a]).buffer(0.05) for p in carte.ponts if p.net == net]
            union = unary_union(formes)
            for ilot in (list(union.geoms) if hasattr(union, "geoms") else [union]):
                dedans = [k for k, q in enumerate(pads) if ilot.intersects(Point(q.x, q.y))]
                for k in dedans[1:]:
                    parent[racine(k)] = racine(dedans[0])
        morceaux = {racine(k) for k in range(len(pads))}
        if len(morceaux) > 1:
            principal = max(morceaux, key=lambda m: sum(1 for k in range(len(pads)) if racine(k) == m))
            hors = [q.nom for k, q in enumerate(pads) if racine(k) != principal]
            res.append(PointDRC("erreur", f"NET COUPÉ {net} : {len(morceaux)} îlots ; pastilles hors de l'îlot principal : {', '.join(hors)}.", pads[0].x, pads[0].y))

    for p in carte.ponts:
        res.append(PointDRC("avertissement", f"Pont à souder (fil isolé) pour {p.net}.", (p.de[0] + p.a[0]) / 2, (p.de[1] + p.a[1]) / 2))
    return res


def contour(carte: Carte) -> Polygon:
    return box(0, 0, carte.largeur, carte.hauteur)
