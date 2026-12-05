"""Schéma KiCad (.kicad_sch) et contrôle électrique (ERC) de KiCad, en complément du dessin de la page.

Choix de Florian (4.12.2026) : la page garde son dessin. Le PC de l'atelier ajoute le fichier KiCad
à télécharger et le contrôle de KiCad. Le placement automatique (SKiDL + schematizer) est juste
électriquement mais peu lisible : le fichier sert à reprendre le projet dans KiCad, pas à l'imprimer.

Symboles : bibliothèques officielles de KiCad 10 (dossier trouvé à côté de kicad-cli ou par la
variable KICAD10_SYMBOL_DIR). Une pièce sans symbole connu reçoit un connecteur générique numéroté
(Connector_Generic:Conn_01xNN), signalé dans les avertissements.
"""

from __future__ import annotations

import builtins
import contextlib
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from . import kicad

# (motif sur « désignation valeur », bibliothèque, symbole) : le premier qui correspond gagne
# Un symbole n'est gardé que si toutes les broches du projet y existent (par numéro ou par nom),
# sinon connecteur générique : une erreur de correspondance ne peut plus perdre de liaison.
SYMBOLES: list[tuple[str, str, str]] = [
    (r"\bLM ?358\b", "Amplifier_Operational", "LM358"),
    (r"\bLM ?3914", "Driver_LED", "LM3914N"),
    (r"barre de 10 LED|bargraph", "LED", "HLCP-J100"),
    (r"interrupteur", "Switch", "SW_SPST"),
    (r"\bBC ?337\b", "Transistor_BJT", "BC337"),
    (r"\bNTC\b|thermistance", "Device", "Thermistor_NTC"),
    (r"potentiom[eè]tre", "Device", "R_Potentiometer"),
    (r"\bNE ?555|\bLM ?555", "Timer", "NE555P"),
    (r"\bLED\b", "Device", "LED"),
    (r"\bpile|batterie|accu", "Device", "Battery"),
    (r"\bfusible", "Device", "Fuse"),
    (r"poussoir|bouton", "Switch", "SW_Push"),
]
PAR_PREFIXE: dict[str, tuple[str, str]] = {
    "R": ("Device", "R"),
    "D": ("Device", "D"),
    "BT": ("Device", "Battery"),
    "F": ("Device", "Fuse"),
    "SW": ("Switch", "SW_Push"),
}
# au-delà, le placement et routage automatiques échouent souvent et prennent plusieurs minutes
PIECES_MAX_ROUTAGE = 12
IGNORES_ERC = {"lib_symbol_mismatch", "lib_symbol_issues", "footprint_link_issues"}


def dossier_symboles() -> Path | None:
    """Dossier des bibliothèques de symboles de KiCad 10, ou None."""
    for var in ("KICAD10_SYMBOL_DIR", "KICAD9_SYMBOL_DIR", "KICAD_SYMBOL_DIR"):
        if os.environ.get(var) and Path(os.environ[var]).is_dir():
            return Path(os.environ[var])
    cli = kicad.chemin_kicad_cli()
    candidats = [Path(cli).resolve().parent.parent / "share" / "kicad" / "symbols"] if cli else []
    candidats += [Path("/usr/share/kicad/symbols"), Path("/Applications/KiCad/KiCad.app/Contents/SharedSupport/symbols")]
    return next((c for c in candidats if c.is_dir()), None)


def noms_symboles_alimentation(sym: Path) -> set[str]:
    """Noms des symboles d'alimentation de KiCad (GND, +5V…) : schematizer les dessine à la place
    d'une étiquette quand un net porte ce nom, et leur broche « entrée d'alimentation » doit être pilotée."""
    f = sym / "power.kicad_sym"
    if not f.is_file():
        return set()
    noms = re.findall(r'\(symbol "([^"]+)"', f.read_text(encoding="utf-8"))
    return {n for n in noms if not re.search(r"_\d+_\d+$", n)}  # sans les sous-unités « GND_0_1 »


def flag_necessaire(classe: str | None, nom: str, entree_alim: bool, noms_alim: set[str]) -> bool:
    """Drapeau PWR_FLAG sur un net d'alimentation ou de masse si une broche « entrée d'alimentation »
    attend d'être pilotée : celle d'une pièce, ou celle du symbole que schematizer pose pour GND, +5V…"""
    return classe in ("alimentation", "masse") and (entree_alim or nom in noms_alim)


def _condensateur(c: dict[str, Any]) -> tuple[str, str]:
    t = f'{c.get("designation", "")} {c.get("valeur", "")}'
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*[µu]F", t)
    polarise = re.search(r"chimique|[ée]lectrolytique|tantale", t, re.I) or (m and float(m.group(1).replace(",", ".")) >= 1)
    return ("Device", "C_Polarized" if polarise else "C")


def symbole(c: dict[str, Any]) -> tuple[str, str] | None:
    """Symbole KiCad (bibliothèque, nom) d'un composant de l'EAO, ou None si inconnu."""
    t = f'{c.get("designation", "")} {c.get("valeur", "")}'
    prefixe_u = re.match(r"(U|IC)\d", c.get("ref", ""))
    for motif, lib, nom in SYMBOLES:
        if nom == "HLCP-J100" and len(c.get("broches") or []) not in (0, 20):
            continue
        if nom == "LED" and (prefixe_u or len(c.get("broches") or []) > 2):
            continue  # pilote de LED (LM3914), barre de LED : pas une LED à 2 broches
        if re.search(motif, t, re.I):
            return (lib, nom)
    prefixe = re.match(r"[A-Z]+", c.get("ref", "")) and re.match(r"[A-Z]+", c["ref"]).group(0)
    if prefixe == "C":
        return _condensateur(c)
    if prefixe == "J" or re.search(r"bornier|connecteur", t, re.I):
        return ("Connector_Generic", f"Conn_01x{max(1, len(c.get('broches') or [])):02d}")
    return PAR_PREFIXE.get(prefixe or "")


def _broche(part: Any, numero: str, nom: str) -> Any:
    """Broche du symbole KiCad par numéro, sinon par nom (LED : A/K, pile : +/-)."""
    for cle in (numero, nom):
        with contextlib.suppress(Exception):
            p = part.get_pins(cle, silent=True)
            if p:
                return p[0] if isinstance(p, list) else p
    return None


def schema_kicad(projet: dict[str, Any], base: str) -> dict[str, Any]:
    """Construit le .kicad_sch du projet ; lance l'ERC de KiCad si kicad-cli est là."""
    sym = dossier_symboles()
    if not sym:
        raise RuntimeError("Bibliothèques de symboles KiCad introuvables sur le PC du moteur (ouvrir KiCad une fois, ou poser KICAD10_SYMBOL_DIR).")
    with kicad._VERROU_SKIDL, tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d, contextlib.chdir(d):
        try:
            avert, sch = _generer(projet, sym, Path(d))
            erc = _erc(sch)
            return {
                "moteur": "robuste",
                "fichiers": [{"nom": f"{base}.kicad_sch", "type": "autre", "contenu": sch.read_text(encoding="utf-8")}],
                "erc": erc,
                "avertissements": avert,
            }
        finally:
            kicad._fermer_journaux_skidl()


def _generer(projet: dict[str, Any], sym: Path, dossier: Path) -> tuple[list[str], Path]:
    os.environ.setdefault("KICAD10_SYMBOL_DIR", str(sym))
    from skidl import KICAD10, TEMPLATE, Net, Part, Pin, generate_schematic, lib_search_paths, reset, set_default_tool
    from skidl.errors import PlacementFailure, RoutingFailure

    reset()
    set_default_tool(KICAD10)
    lib_search_paths[KICAD10] = [str(sym)]
    avert: list[str] = []
    noms_alim = noms_symboles_alimentation(sym)
    cites: dict[str, list[str]] = {}
    for n in projet.get("netlist", {}).get("nets", []):
        for x in n.get("connexions", []):
            cites.setdefault(x["ref"], []).append(str(x["broche"]))

    pieces: dict[str, tuple[Any, dict[str, Any]]] = {}
    for c in projet.get("composants", []):
        if c["ref"] not in cites:
            continue  # pièce mécanique ou seconde moitié d'un raccord : pas dans le schéma
        broches = [(str(b["numero"]), str(b.get("nom") or b["numero"])) for b in c.get("broches") or []]
        for num in cites[c["ref"]]:
            if num not in {b[0] for b in broches}:
                broches.append((num, num))
        part, carte = None, {}
        choix = symbole(c)
        if choix:
            # Modèle hors circuit : on vérifie que chaque broche du projet existe sur le symbole avant de
            # l'ajouter. (Avant le 5.12.2026, part.rmv() échouait : un LM3914 restait une LED à 2 broches
            # et ses autres liaisons disparaissaient en silence.)
            modele = None
            with contextlib.suppress(Exception):
                modele = Part(choix[0], choix[1], dest=TEMPLATE)
            if modele is not None and all(_broche(modele, num, nom) is not None for num, nom in broches):
                part = modele(ref=c["ref"])
                carte = {num: _broche(part, num, nom) for num, nom in broches}
        if part is None:
            # connecteur générique : broches dans l'ordre du projet
            part = Part("Connector_Generic", f"Conn_01x{max(1, len(broches)):02d}", ref=c["ref"])
            carte = {num: part[i + 1] for i, (num, _nom) in enumerate(broches)}
            avert.append(f"{c['ref']} ({c.get('designation', '')}) : pas de symbole KiCad connu, connecteur générique à remplacer dans KiCad.")
        part.value = c.get("valeur") or c.get("designation", "")[:40]
        pieces[c["ref"]] = (part, carte)
        # broches volontairement libres (contact de coupure du jack, tachymètre du ventilateur…) : croix « non connecté »
        for b in c.get("broches") or []:
            num = str(b["numero"])
            if b.get("type") == "non_connectee" and num not in cites[c["ref"]] and carte.get(num) is not None:
                carte[num] += builtins.NC  # posé par skidl, refait à chaque reset()

    for n in projet.get("netlist", {}).get("nets", []):
        net = Net(n["nom"])
        for x in n.get("connexions", []):
            p = pieces.get(x["ref"])
            if p and p[1].get(str(x["broche"])) is not None:
                net += p[1][str(x["broche"])]
        # drapeau d'alimentation seulement si une broche « entrée d'alimentation » attend d'être pilotée
        # (sinon KiCad signale le drapeau lui-même comme non relié)
        entree = any(getattr(x, "func", None) == Pin.types.PWRIN for x in net.pins)
        if flag_necessaire(n.get("classe"), n["nom"], entree, noms_alim):
            net += Part("power", "PWR_FLAG")[1]

    titre = re.sub(r"[^\w .,'-]", "", projet.get("meta", {}).get("titre", "Projet"))[:60]
    sortie = str(dossier / "sortie")
    # Petit schéma : placé et routé (fils). Gros schéma, ou échec : mode « étiquettes » de schematizer,
    # chaque broche porte le nom de son net (liaisons exactes, pas de fils) : rapide et toujours possible.
    # Essai du 5.12.2026 : 27 composants = 4 échecs de placement en 6 à 8 minutes.
    dessine = False
    if len(pieces) <= PIECES_MAX_ROUTAGE:
        for _essai in range(2):
            try:
                generate_schematic(filepath=sortie, top_name="schema", title=titre, auto_stub=True)
                dessine = True
                break
            except (PlacementFailure, RoutingFailure):
                continue
    if not dessine:
        try:
            generate_schematic(filepath=sortie, top_name="schema", title=titre, mode="labels")
        except (PlacementFailure, RoutingFailure):
            raise RuntimeError("KiCad n'arrive pas à placer ce schéma : le dessin de la page reste la référence.") from None
        avert.append("Schéma KiCad en mode « étiquettes » : chaque broche porte le nom de son net, sans fils. Les liaisons sont exactes ; à réarranger dans KiCad si tu veux l'imprimer.")
    fichiers = sorted((dossier / "sortie").glob("*.kicad_sch"))
    if not fichiers:
        raise RuntimeError("KiCad n'a produit aucun schéma.")
    return avert, fichiers[0]


def _erc(sch: Path) -> list[dict[str, str]] | None:
    """Contrôle électrique de KiCad (kicad-cli sch erc) ; None si kicad-cli manque."""
    cli = kicad.chemin_kicad_cli()
    if not cli:
        return None
    sortie = sch.with_suffix(".erc.json")
    subprocess.run([cli, "sch", "erc", "--format", "json", "--severity-all", "-o", str(sortie), str(sch)], timeout=120, capture_output=True)
    if not sortie.exists():
        return None
    rapport = json.loads(sortie.read_text(encoding="utf-8"))
    points = []
    for feuille in rapport.get("sheets", []):
        for v in feuille.get("violations", []):
            if v.get("type") in IGNORES_ERC:
                continue
            elements = ", ".join(i.get("description", "") for i in v.get("items", []))
            points.append({
                "niveau": "erreur" if v.get("severity") == "error" else "avertissement",
                "message": f"{v.get('description', '')}{f' ({elements})' if elements else ''}",
            })
    return points
