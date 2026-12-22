"""Gerber RS-274X, Excellon et G-code pour la CNC Wegstr (méthode de la carte du canon, gravée avec succès).

Réglages d'usinage par défaut = valeurs éprouvées sur la Wegstr de l'atelier (canon, rév. 3).

Repère machine : la carte est usinée **cuivre vers le haut**, donc retournée : miroir gauche-droite
x_machine = largeur - x ; y inchangé (y vers le haut dans le projet comme sur la machine).
Origine X0 Y0 = coin bas gauche de la carte posée cuivre en haut ; Z0 = surface du cuivre (palpeur).
Ordre : isolation, perçages du plus petit au plus grand (un fichier par foret), détourage.

Contraintes du logiciel « Wegstr CNC » : seulement G0 G1 G2 G3 G4 G73 G81–G83 M0 M2 M3 M5 M6 M30 ;
pas de commentaires, ni G21, ni G90, ni G17 (le chargement échoue) ; mm et absolu sont implicites.
Chaque fichier commence par « G0 Z2.00 » / « M3 » et finit par « G0 Z2.00 » / « M5 » / « G0 X0 Y0 » / « M30 ».
"""

from __future__ import annotations

import math
import re
from collections.abc import Callable
from dataclasses import asdict, dataclass

from shapely.geometry import LineString, Point, box
from shapely.ops import unary_union

from . import VERSION
from .drc import forme_pastille, forme_piste
from .geometrie import Carte


@dataclass
class Reglages:
    v_largeur: float = 0.20  # largeur de coupe de la fraise V à la profondeur choisie (mm)
    iso_z: float = -0.08  # profondeur d'isolation
    iso_passes: int = 2  # passes d'isolation, recouvrement 20 %
    avance_xy: float = 120  # mm/min (la Wegstr plafonne à 170)
    avance_z: float = 40
    z_securite: float = 2.0
    percage_z: float = -1.8  # époxy 1,5 mm + marge
    fraise_detourage: float = 1.0
    detourage_z: float = -1.7
    detourage_passe: float = 0.35
    attache_largeur: float = 1.5  # 4 attaches au milieu des côtés
    attache_z: float = -1.2
    broche_tr_min: int = 11000  # réglée sur la machine (information pour la page)
    repere_marge: float = 5.0  # double face : trous de repère à 5 mm devant et derrière la carte (à confirmer)
    repere_diametre: float = 1.0
    repere_z: float = -2.5  # traversent la plaque et entrent dans la martyre


INSTRUCTIONS_WEGSTR = {"G0", "G1", "G2", "G3", "G4", "G73", "G81", "G82", "G83", "M0", "M2", "M3", "M5", "M6", "M30"}


def n3(v: float) -> str:
    s = f"{v:.3f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


# ---------------------------------------------------------------- Gerber et Excellon (vus de dessus)

def _gerber_entete(fonction: str) -> list[str]:
    return [
        "G04 Fablab-Riviera EAO, moteur robuste : a verifier*",
        f"%TF.GenerationSoftware,Fablab-Riviera,EAO-moteur,{VERSION}*%",
        f"%TF.FileFunction,{fonction}*%",
        "%FSLAX46Y46*%",
        "%MOMM*%",
        "%LPD*%",
    ]


def _c(v: float) -> str:
    return str(round(v * 1e6))


def gerber_cuivre(carte: Carte, face: str = "dessous") -> str:
    ouvertures: dict[str, int] = {}

    def code(d: float) -> int:
        k = f"{d:.3f}"
        if k not in ouvertures:
            ouvertures[k] = 10 + len(ouvertures)
        return ouvertures[k]

    corps = ["G01*"]
    for t in carte.pistes_face(face):
        corps.append(f"D{code(t.largeur)}*")
        corps += [f"X{_c(x)}Y{_c(y)}{'D01' if i else 'D02'}*" for i, (x, y) in enumerate(t.points)]
    for q in carte.pastilles:
        corps += [f"D{code(q.diametre)}*", f"X{_c(q.x)}Y{_c(q.y)}D03*"]
    defs = [f"%ADD{n}C,{d}*%" for d, n in ouvertures.items()]
    couche = ("Copper,L1,Top" if face == "dessus" else "Copper,L2,Bot") if carte.faces == 2 else "Copper,L1,Bot"
    return "\n".join(_gerber_entete(couche) + ["%TF.FilePolarity,Positive*%"] + defs + corps + ["M02*", ""])


def gerber_contour(carte: Carte) -> str:
    W, H = carte.largeur, carte.hauteur
    pts = [(0, 0), (W, 0), (W, H), (0, H), (0, 0)]
    corps = ["%ADD10C,0.100*%", "D10*", "G01*"] + [f"X{_c(x)}Y{_c(y)}{'D01' if i else 'D02'}*" for i, (x, y) in enumerate(pts)]
    return "\n".join(_gerber_entete("Profile,NP") + corps + ["M02*", ""])


def excellon_fixation(carte: Carte) -> str:
    """Trous de fixation, sans cuivre, dans leur propre fichier."""
    outils = sorted({round(t.diametre, 2) for t in carte.trous})
    l = ["M48", "METRIC,TZ"] + [f"T{i + 1}C{d:.2f}" for i, d in enumerate(outils)] + ["%", "G90", "G05"]
    for i, d in enumerate(outils):
        l.append(f"T{i + 1}")
        l += [f"X{t.x:.3f}Y{t.y:.3f}" for t in carte.trous if round(t.diametre, 2) == d]
    return "\n".join(l + ["M30", ""])


def excellon(carte: Carte) -> str:
    outils = sorted({round(q.percage, 2) for q in carte.pastilles})
    l = ["M48", "METRIC,TZ"] + [f"T{i + 1}C{d:.2f}" for i, d in enumerate(outils)] + ["%", "G90", "G05"]
    for i, d in enumerate(outils):
        l.append(f"T{i + 1}")
        l += [f"X{q.x:.3f}Y{q.y:.3f}" for q in carte.pastilles if round(q.percage, 2) == d]
    return "\n".join(l + ["M30", ""])


# ---------------------------------------------------------------- G-code Wegstr (cuivre vers le haut)

class GCode:
    def __init__(self, r: Reglages) -> None:
        self.r = r
        self.l = [f"G0 Z{r.z_securite:.2f}", "M3"]

    def rapide(self, x: float, y: float) -> None:
        self.l.append(f"G0 X{n3(x)} Y{n3(y)}")

    def descendre(self, z: float) -> None:
        self.l.append(f"G1 Z{n3(z)} F{n3(self.r.avance_z)}")

    def monter(self) -> None:
        self.l.append(f"G0 Z{self.r.z_securite:.2f}")

    def ligne(self, x: float, y: float, z: float | None = None) -> None:
        self.l.append(f"G1 X{n3(x)} Y{n3(y)}" + (f" Z{n3(z)}" if z is not None else "") + f" F{n3(self.r.avance_xy)}")

    def fin(self) -> str:
        self.l += [f"G0 Z{self.r.z_securite:.2f}", "M5", "G0 X0 Y0", "M30"]
        return "\n".join(self.l) + "\n"


def isolation(carte: Carte, r: Reglages, face: str = "dessous") -> str:
    """Fraise le contour du cuivre gonflé : tout ce qui n'est pas un signal reste en cuivre (rapide).

    Face du dessous vue en miroir (x_machine = largeur - x) ; face du dessus (double face) telle quelle."""
    W = carte.largeur
    cuivre = unary_union([forme_pastille(q) for q in carte.pastilles] + [forme_piste(t.points, t.largeur) for t in carte.pistes_face(face)])
    mx = (lambda x: W - x) if face == "dessous" else (lambda x: x)
    limite = box(0.05, 0.05, carte.largeur - 0.05, carte.hauteur - 0.05)
    g = GCode(r)
    for k in range(r.iso_passes):
        decalage = r.v_largeur / 2 + k * r.v_largeur * 0.8
        zone = cuivre.buffer(decalage, 48).intersection(limite)
        polys = list(zone.geoms) if hasattr(zone, "geoms") else [zone]
        for poly in polys:
            if poly.is_empty or poly.geom_type != "Polygon":
                continue
            for anneau in [poly.exterior, *poly.interiors]:
                pts = list(anneau.simplify(0.01).coords)
                x0, y0 = pts[0]
                g.rapide(mx(x0), y0)
                g.descendre(r.iso_z)
                for x, y in pts[1:]:
                    g.ligne(mx(x), y)
                g.monter()
    return g.fin()


def percages(carte: Carte, r: Reglages) -> dict[float, str]:
    """Un fichier par foret, trous en serpentin par rangées de 2,54 mm pour limiter les trajets."""
    W = carte.largeur
    res: dict[float, str] = {}
    for d in sorted({round(q.percage, 2) for q in carte.pastilles}):
        trous = [(W - q.x, q.y) for q in carte.pastilles if round(q.percage, 2) == d]
        rangs: dict[int, list[tuple[float, float]]] = {}
        for x, y in trous:
            rangs.setdefault(round(y / 2.54), []).append((x, y))
        g = GCode(r)
        for i, k in enumerate(sorted(rangs)):
            for x, y in sorted(rangs[k], reverse=bool(i % 2)):
                g.rapide(x, y)
                g.l.append(f"G1 Z{n3(r.percage_z)} F{n3(r.avance_z)}")
                g.monter()
        res[d] = g.fin()
    return res


def reperes(carte: Carte, r: Reglages) -> list[tuple[float, float]]:
    """Double face : deux trous de repère sur l'axe de retournement gauche-droite (x = largeur / 2), hors de la carte."""
    W, H = carte.largeur, carte.hauteur
    return [(W / 2, -r.repere_marge), (W / 2, H + r.repere_marge)]


def percage_reperes(carte: Carte, r: Reglages) -> str:
    g = GCode(r)
    for x, y in reperes(carte, r):
        g.rapide(x, y)
        z = -0.6
        while z > r.repere_z:
            g.descendre(z)
            g.monter()
            g.rapide(x, y)
            z -= 0.6
        g.descendre(r.repere_z)
        g.monter()
    return g.fin()


def fraiser_trous(g: GCode, carte: Carte, r: Reglages, mx: Callable[[float], float]) -> None:
    """Trous de fixation en cercles, à la fraise de détourage, avant le contour ; le centre est vidé d'abord (comme la page)."""
    f = r.fraise_detourage
    for t in carte.trous:
        rayons = [max(0.0, (t.diametre - f) / 2)]
        while rayons[0] > f / 2:
            rayons.insert(0, max(0.0, rayons[0] - 0.8 * f))
        g.rapide(mx(t.x + rayons[0]), t.y)
        z = 0.0
        while z > r.detourage_z + 1e-9:
            if z < 0 and len(rayons) > 1:
                g.ligne(mx(t.x + rayons[0]), t.y)
            z = max(r.detourage_z, z - r.detourage_passe)
            g.descendre(z)
            for ray in rayons:
                if not ray:
                    continue
                for i in range(37):
                    a = i * math.pi / 18
                    g.ligne(mx(t.x + ray * math.cos(a)), t.y + ray * math.sin(a))
        g.monter()


def detourage(carte: Carte, r: Reglages, miroir: bool = True) -> str:
    """Rectangle extérieur décalé du rayon de la fraise, descente par passes, 4 attaches au milieu des côtés."""
    W, H = carte.largeur, carte.hauteur
    m = r.fraise_detourage / 2
    coins = [(-m, -m), (W + m, -m), (W + m, H + m), (-m, H + m), (-m, -m)]
    pts: list[tuple[float, float]] = []
    for (x0, y0), (x1, y1) in zip(coins, coins[1:]):
        n = max(1, int(LineString([(x0, y0), (x1, y1)]).length / 0.5))
        pts += [(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n) for i in range(n)]
    pts.append(coins[-1])
    attaches = [Point(W / 2, -m), Point(W + m, H / 2), Point(W / 2, H + m), Point(-m, H / 2)]

    def dans_attache(x: float, y: float) -> bool:
        return any(a.distance(Point(x, y)) <= r.attache_largeur / 2 + m for a in attaches)

    def mx(x: float) -> float:
        return W - x if miroir else x

    g = GCode(r)
    fraiser_trous(g, carte, r, mx)
    g.rapide(mx(pts[0][0]), pts[0][1])
    z = 0.0
    while z > r.detourage_z + 1e-9:
        z = max(r.detourage_z, z - r.detourage_passe)
        g.descendre(z)
        for x, y in pts[1:]:
            zz = max(z, r.attache_z) if dans_attache(x, y) else z
            g.ligne(mx(x), y, zz)
    g.monter()
    return g.fin()


def verifier_wegstr(gcode: str) -> list[str]:
    """Problèmes qui feraient échouer le chargement dans le logiciel Wegstr."""
    pb: list[str] = []
    for i, ligne in enumerate(gcode.splitlines(), 1):
        if not ligne.strip():
            continue
        if any(c in ligne for c in "(;%"):
            pb.append(f"ligne {i} : commentaire interdit")
        for mot in re.findall(r"\b([GM]\d+)\b", ligne):
            code = mot[0] + str(int(mot[1:]))
            if code not in INSTRUCTIONS_WEGSTR:
                pb.append(f"ligne {i} : {mot} non accepté par le logiciel Wegstr")
    l = [x for x in gcode.splitlines() if x.strip()]
    if l[:2] != ["G0 Z2.00", "M3"] or l[-4:] != ["G0 Z2.00", "M5", "G0 X0 Y0", "M30"]:
        pb.append("en-tête ou fin différents de ceux attendus par la Wegstr")
    return pb


def fichiers(carte: Carte, base: str, r: Reglages | None = None) -> list[dict[str, str]]:
    """Gerber, Excellon puis les G-code dans l'ordre où on les lance (mêmes noms que la page, étape 5)."""
    r = r or Reglages()
    double = carte.faces == 2 and bool(carte.pistes_face("dessus"))
    fraise_v = f"fraise V {n3(r.v_largeur).replace('.', ',')} mm"
    res = ([{"nom": f"{base}-F_Cu.gbr", "type": "gerber", "contenu": gerber_cuivre(carte, "dessus")}] if carte.faces == 2 else []) + [
        {"nom": f"{base}-B_Cu.gbr", "type": "gerber", "contenu": gerber_cuivre(carte)},
        {"nom": f"{base}-Edge_Cuts.gbr", "type": "gerber", "contenu": gerber_contour(carte)},
        {"nom": f"{base}.drl", "type": "excellon", "contenu": excellon(carte)},
    ]
    if carte.trous:
        res.append({"nom": f"{base}-NPTH.drl", "type": "excellon", "contenu": excellon_fixation(carte)})
    if double:
        res.append({"nom": f"{base}-0-reperes.nc", "type": "gcode", "outil": f"foret {n3(r.repere_diametre).replace('.', ',')} mm", "contenu": percage_reperes(carte, r)})
    res.append({"nom": f"{base}-1-isolation{'-dessous' if double else ''}.nc", "type": "gcode", "outil": fraise_v, "contenu": isolation(carte, r)})
    for d, g in percages(carte, r).items():
        res.append({"nom": f"{base}-2-percage-{d:.1f}mm.nc", "type": "gcode", "outil": f"foret {d:.1f} mm".replace(".", ","), "contenu": g})
    n = 3
    if double:
        res.append({"nom": f"{base}-3-isolation-dessus.nc", "type": "gcode", "outil": fraise_v, "contenu": isolation(carte, r, "dessus")})
        n = 4
    res.append({"nom": f"{base}-{n}-detourage.nc", "type": "gcode", "outil": f"fraise {n3(r.fraise_detourage).replace('.', ',')} mm", "contenu": detourage(carte, r, not double)})
    return res


def reglages_json(r: Reglages) -> dict:
    return asdict(r)
