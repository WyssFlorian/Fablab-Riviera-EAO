"""Pont vers les outils spécialisés : SKiDL (netlist KiCad), KiCad (kicad-cli) et Freerouting.

Chaque outil est facultatif : `outils()` dit ce qui est installé, et les routes du serveur répondent
« indisponible » proprement quand un outil manque (la page garde alors son mode navigateur).
"""

from __future__ import annotations

import contextlib
import glob
import os
import re
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path
from typing import Any

FOOTPRINTS = {
    # empreinte EAO (nom donné par la page) → empreinte KiCad la plus proche (à confirmer)
    "R": "Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal",
    "D": "Diode_THT:D_DO-41_SOD81_P10.16mm_Horizontal",
    "C": "Capacitor_THT:C_Disc_D5.0mm_W2.5mm_P5.00mm",
    "LED": "LED_THT:LED_D5.0mm",
}


def _ordre_version(chemin: str) -> list[int]:
    """Clé de tri « naturelle » : KiCad 10.0 passe avant 9.0, jre-25 avant jre-21."""
    return [int(n) for n in re.findall(r"\d+", chemin)]


def _premier(*chemins: str) -> str | None:
    """Premier fichier trouvé, en prenant la version la plus récente pour chaque motif."""
    for c in chemins:
        for x in sorted(glob.glob(c), key=_ordre_version, reverse=True):
            if os.path.isfile(x):
                return x
    return None


def chemin_kicad_cli() -> str | None:
    """kicad-cli de ce PC (sans importer SKiDL, qui écrit ses journaux dans le dossier courant)."""
    return os.environ.get("EAO_KICAD_CLI") or shutil.which("kicad-cli") or _premier(
        r"C:\Program Files\KiCad\*\bin\kicad-cli.exe",
        str(Path.home() / "AppData" / "Local" / "Programs" / "KiCad" / "*" / "bin" / "kicad-cli.exe"),
        "/usr/bin/kicad-cli", "/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli"
    )


def outils() -> dict[str, Any]:
    """Outils trouvés sur ce PC (chemins surchargeables par variables d'environnement)."""
    kicad = chemin_kicad_cli()
    # Freerouting 2.6 exige Java 25 : on préfère le Java Temurin le plus récent au premier « java » du PATH.
    java = os.environ.get("EAO_JAVA") or _premier(r"C:\Program Files\Eclipse Adoptium\*\bin\java.exe") or shutil.which("java")
    freerouting = os.environ.get("EAO_FREEROUTING") or _premier(str(Path.home() / "freerouting*.jar"), str(Path.home() / "eao" / "freerouting*.jar"))
    try:
        import skidl  # noqa: F401

        version_skidl = getattr(skidl, "__version__", "?")
    except Exception:  # pragma: no cover - dépend de l'installation
        version_skidl = None
    try:
        import shapely

        version_shapely = shapely.__version__
    except Exception:  # pragma: no cover
        version_shapely = None
    return {
        "shapely": version_shapely,
        "skidl": version_skidl,
        "kicad_cli": kicad,
        "java": java,
        "freerouting": freerouting if (freerouting and java) else None,
    }


_VERROU_SKIDL = threading.Lock()  # SKiDL garde un circuit global et écrit ses journaux dans le dossier courant


def netlist_kicad(projet: dict[str, Any]) -> str:
    """Netlist KiCad (.net) construite avec SKiDL, sans bibliothèque : chaque pièce garde ses broches du projet."""
    # Windows : SKiDL garde ses journaux (.erc) ouverts, le dossier temporaire ne peut pas toujours être effacé
    with _VERROU_SKIDL, tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d, contextlib.chdir(d):
        try:
            return _netlist_kicad(projet, Path(d))
        finally:
            _fermer_journaux_skidl()


def _fermer_journaux_skidl() -> None:
    """Ferme les fichiers de journal que SKiDL laisse ouverts (sinon Windows refuse de les effacer)."""
    import logging

    for nom in list(logging.root.manager.loggerDict) + [""]:
        journal = logging.getLogger(nom)
        for h in list(journal.handlers):
            if isinstance(h, logging.FileHandler):
                h.close()
                # SKiDL efface alors son journal ; dans un fil du serveur il s'appelle « threading.log »
                # et n'existe pas dans le dossier courant (WinError 2) : sans importance
                with contextlib.suppress(OSError):
                    journal.removeHandler(h)


def _netlist_kicad(projet: dict[str, Any], dossier: Path) -> str:
    from skidl import KICAD8, SKIDL, Net, Part, Pin, generate_netlist, reset, set_default_tool

    reset()
    set_default_tool(KICAD8)
    pieces: dict[str, Any] = {}
    cites: dict[str, set[str]] = {}
    for n in projet.get("netlist", {}).get("nets", []):
        for x in n.get("connexions", []):
            cites.setdefault(x["ref"], set()).add(str(x["broche"]))
    for c in projet.get("composants", []):
        broches = [(str(b["numero"]), str(b.get("nom") or b["numero"])) for b in c.get("broches", [])]
        for num in sorted(cites.get(c["ref"], set()) - {b[0] for b in broches}):
            broches.append((num, num))
        prefixe = "".join(ch for ch in c["ref"] if ch.isalpha()) or "U"
        part = Part(
            tool=SKIDL, name=(c.get("valeur") or c["designation"])[:40], ref_prefix=prefixe, ref=c["ref"],
            pins=[Pin(num=num, name=nom) for num, nom in broches],
        )
        part.value = c.get("valeur") or c["designation"]
        fp = c.get("empreinte_kicad") or FOOTPRINTS.get(prefixe)
        if fp:
            part.footprint = fp
        pieces[c["ref"]] = part
    for n in projet.get("netlist", {}).get("nets", []):
        net = Net(n["nom"])
        for x in n.get("connexions", []):
            p = pieces.get(x["ref"])
            if p is not None:
                net += p[str(x["broche"])]
    chemin = dossier / "netlist.net"
    generate_netlist(file_=str(chemin))
    return chemin.read_text(encoding="utf-8")


def script_skidl(projet: dict[str, Any]) -> str:
    """Script SKiDL lisible équivalent au projet, à reprendre dans KiCad avec les vraies bibliothèques."""
    l = [
        f"# {projet.get('meta', {}).get('titre', 'Projet')} : script SKiDL généré par l'EAO Fablab-Riviera (à vérifier)",
        "# Lancer avec : python ce_fichier.py  (crée la netlist KiCad à côté)",
        "from skidl import *",
        "",
    ]
    for c in projet.get("composants", []):
        pins = ", ".join(f'Pin(num="{b["numero"]}", name="{b.get("nom") or b["numero"]}")' for b in c.get("broches", []))
        l.append(f'{c["ref"].lower()} = Part(tool=SKIDL, name="{(c.get("valeur") or c["designation"])[:40]}", ref="{c["ref"]}", pins=[{pins}])')
    l.append("")
    for n in projet.get("netlist", {}).get("nets", []):
        membres = ", ".join(f'{x["ref"].lower()}["{x["broche"]}"]' for x in n.get("connexions", []))
        l.append(f'Net("{n["nom"]}").connect({membres})')
    l += ["", "generate_netlist()", ""]
    return "\n".join(l)


def router_freerouting(dsn: str, delai_s: int = 300) -> str:
    """Route un fichier Specctra DSN avec Freerouting (sans interface) et rend la session .ses."""
    o = outils()
    if not o["freerouting"]:
        raise RuntimeError("Freerouting ou Java n'est pas installé sur le PC du moteur.")
    with tempfile.TemporaryDirectory() as d:
        entree = Path(d) / "carte.dsn"
        sortie = Path(d) / "carte.ses"
        entree.write_text(dsn, encoding="utf-8")
        subprocess.run([o["java"], "-jar", o["freerouting"], "-de", str(entree), "-do", str(sortie), "-mp", "20", "--gui.enabled=false"], check=True, timeout=delai_s, capture_output=True)
        return sortie.read_text(encoding="utf-8")


def schema_pdf_kicad(fichier_sch: str) -> bytes:
    """Exporte un schéma KiCad (.kicad_sch) en PDF avec kicad-cli."""
    o = outils()
    if not o["kicad_cli"]:
        raise RuntimeError("KiCad (kicad-cli) n'est pas installé sur le PC du moteur.")
    with tempfile.TemporaryDirectory() as d:
        sch = Path(d) / "schema.kicad_sch"
        sch.write_text(fichier_sch, encoding="utf-8")
        pdf = Path(d) / "schema.pdf"
        subprocess.run([o["kicad_cli"], "sch", "export", "pdf", "-o", str(pdf), str(sch)], check=True, timeout=120, capture_output=True)
        return pdf.read_bytes()
