"""Géométrie d'une carte simple ou double face, telle que la page l'envoie.

Repère du projet EAO : millimètres, vue de dessus côté composants, x vers la droite, y vers le haut,
origine au coin bas gauche de la carte. Le cuivre est dessous ; en double face, des pistes passent
aussi dessus (côté composants), reliées au dessous seulement par les pastilles traversantes.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class Pastille:
    ref: str
    n: int
    x: float
    y: float
    diametre: float
    percage: float
    broche: str | None = None
    net: str | None = None

    @property
    def nom(self) -> str:
        return f"{self.ref}.{self.broche if self.broche is not None else self.n}"


@dataclass
class Piste:
    net: str
    largeur: float
    points: list[tuple[float, float]]
    face: str = "dessous"


@dataclass
class Pont:
    """Fil isolé (strap) soudé côté composants entre deux points d'un même net."""

    net: str
    de: tuple[float, float]
    a: tuple[float, float]


@dataclass
class Trou:
    """Trou de fixation (vis M3) : sans cuivre, fraisé avec le détourage."""

    x: float
    y: float
    diametre: float


TETE_VIS_MM = 6.0  # la tête de vis reste libre de cuivre (même valeur que la page, carte.ts)


@dataclass
class Regles:
    piste_mm: float = 0.8
    piste_alim_mm: float = 1.2
    ecart_mm: float = 0.4
    ecart_secteur_mm: float = 3.0
    marge_bord_mm: float = 1.0


@dataclass
class Carte:
    largeur: float
    hauteur: float
    pastilles: list[Pastille]
    pistes: list[Piste]
    ponts: list[Pont] = field(default_factory=list)
    regles: Regles = field(default_factory=Regles)
    nets_secteur: set[str] = field(default_factory=set)
    titre: str = "carte"
    faces: int = 1
    trous: list[Trou] = field(default_factory=list)

    def pistes_face(self, face: str) -> list[Piste]:
        return [t for t in self.pistes if t.face == face]


def lire_carte(projet: dict[str, Any], geometrie: dict[str, Any]) -> Carte:
    """Assemble la carte depuis le projet (dimensions, pistes, ponts, règles) et les pastilles placées par la page."""
    c = projet.get("carte", {})
    r = Regles(**{k: float(v) for k, v in (c.get("regles") or {}).items() if k in Regles.__dataclass_fields__})
    pastilles = [
        Pastille(
            ref=str(q["ref"]), n=int(q.get("n", 0)), x=float(q["x"]), y=float(q["y"]),
            diametre=float(q["diametre"]), percage=float(q["percage"]),
            broche=None if q.get("broche") is None else str(q["broche"]), net=q.get("net") or None,
        )
        for q in geometrie.get("pastilles", [])
    ]
    pistes = [
        Piste(str(t["net"]), float(t["largeur_mm"]), [(float(x), float(y)) for x, y in t["points"]], "dessus" if t.get("face") == "dessus" else "dessous")
        for t in c.get("pistes", [])
    ]
    ponts = [Pont(str(b["net"]), tuple(b["de"]), tuple(b["a"])) for b in c.get("ponts", []) or []]
    return Carte(
        largeur=float(c.get("largeur_mm") or 0), hauteur=float(c.get("hauteur_mm") or 0),
        pastilles=pastilles, pistes=pistes, ponts=ponts, regles=r,
        nets_secteur=set(geometrie.get("nets_secteur", [])), titre=projet.get("meta", {}).get("titre", "carte"),
        faces=2 if c.get("faces") == 2 else 1,
        trous=[Trou(float(t["x"]), float(t["y"]), float(t["diametre"])) for t in geometrie.get("trous_fixation") or []],
    )
