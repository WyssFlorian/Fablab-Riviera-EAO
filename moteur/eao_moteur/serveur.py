"""Serveur HTTP du moteur robuste (FastAPI).

Lancement sur le PC de l'atelier : `python -m eao_moteur` (écoute 127.0.0.1:8765, jamais le réseau
local : seul le tunnel Cloudflare y accède). Le relais `eao-relais` transmet les demandes de la page
avec les en-têtes Cloudflare Access ; en plus, si `EAO_JETON` est défini, chaque demande doit porter
l'en-tête `x-eao-jeton` identique (défense en profondeur).

Routes :
  GET  /sante                 version, outils installés
  POST /drc                   { projet, geometrie } → points du contrôle (Shapely, netlist attendue)
  POST /fabrication           { projet, geometrie, reglages? } → Gerber, Excellon, G-code Wegstr
  POST /netlist               { projet } → netlist KiCad (SKiDL) et script SKiDL
  POST /schema                { projet } → schéma KiCad (.kicad_sch) et ERC de KiCad
  POST /routage               { dsn } → session Freerouting (.ses)
"""

from __future__ import annotations

import hmac
import inspect
import os
import re
import unicodedata
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from . import VERSION, drc, fabrication, kicad, schema_kicad
from .geometrie import lire_carte

TAILLE_MAX = 2_000_000  # octets de JSON par demande


def verifier_jeton(x_eao_jeton: str | None = Header(default=None)) -> None:
    attendu = os.environ.get("EAO_JETON")
    if attendu and not (x_eao_jeton and hmac.compare_digest(x_eao_jeton, attendu)):
        raise HTTPException(status_code=401, detail="Jeton du moteur manquant ou faux.")


class DemandeCarte(BaseModel):
    projet: dict[str, Any]
    geometrie: dict[str, Any] = Field(default_factory=dict)
    reglages: dict[str, Any] | None = None


class DemandeProjet(BaseModel):
    projet: dict[str, Any]


class DemandeRoutage(BaseModel):
    dsn: str = Field(max_length=TAILLE_MAX)


def nom_base(projet: dict[str, Any]) -> str:
    titre = projet.get("meta", {}).get("titre") or "carte"
    s = re.sub(r"[^A-Za-z0-9]+", "-", unicodedata.normalize("NFKD", titre).encode("ascii", "ignore").decode()).strip("-").lower() or "carte"
    return f"Fablab-Riviera-{s[:40]}"


def creer_app() -> FastAPI:
    app = FastAPI(title="Moteur robuste EAO Fablab-Riviera", version=VERSION)
    origines = [o for o in os.environ.get("EAO_ORIGINES", "https://eao.fablab-riviera.ch").split(",") if o]
    cors: dict[str, Any] = {"allow_origins": origines, "allow_methods": ["GET", "POST"], "allow_headers": ["content-type", "x-eao-jeton"]}
    # Page publique ouverte sur le PC de l'atelier qui appelle 127.0.0.1 : Chrome et Edge exigent
    # la réponse « Private Network Access » au contrôle préalable (Starlette récent la gère).
    if "allow_private_network" in inspect.signature(CORSMiddleware.__init__).parameters:
        cors["allow_private_network"] = True
    app.add_middleware(CORSMiddleware, **cors)

    @app.get("/sante")
    def sante() -> dict[str, Any]:
        return {"moteur": "eao", "version": VERSION, "outils": kicad.outils()}

    @app.post("/drc", dependencies=[Depends(verifier_jeton)])
    def route_drc(d: DemandeCarte) -> dict[str, Any]:
        carte = lire_carte(d.projet, d.geometrie)
        points = drc.controler(d.projet, carte)
        return {"moteur": "robuste", "points": [p.json() for p in points]}

    @app.post("/fabrication", dependencies=[Depends(verifier_jeton)])
    def route_fabrication(d: DemandeCarte) -> dict[str, Any]:
        carte = lire_carte(d.projet, d.geometrie)
        r = fabrication.Reglages(**{k: v for k, v in (d.reglages or {}).items() if k in fabrication.Reglages.__dataclass_fields__})
        erreurs = [p.json() for p in drc.controler(d.projet, carte) if p.niveau == "erreur"]
        fichiers = fabrication.fichiers(carte, nom_base(d.projet), r)
        controle = {f["nom"]: fabrication.verifier_wegstr(f["contenu"]) for f in fichiers if f["type"] == "gcode"}
        return {"moteur": "robuste", "erreurs_drc": erreurs, "fichiers": fichiers, "controle_wegstr": controle, "reglages": fabrication.reglages_json(r), "trous_fixation": len(carte.trous)}

    @app.post("/netlist", dependencies=[Depends(verifier_jeton)])
    def route_netlist(d: DemandeProjet) -> dict[str, Any]:
        base = nom_base(d.projet)
        return {
            "moteur": "robuste",
            "fichiers": [
                {"nom": f"{base}.net", "type": "autre", "contenu": kicad.netlist_kicad(d.projet)},
                {"nom": f"{base}-skidl.py", "type": "autre", "contenu": kicad.script_skidl(d.projet)},
            ],
        }

    @app.post("/schema", dependencies=[Depends(verifier_jeton)])
    def route_schema(d: DemandeProjet) -> dict[str, Any]:
        try:
            return schema_kicad.schema_kicad(d.projet, nom_base(d.projet))
        except RuntimeError as e:
            raise HTTPException(status_code=503, detail=str(e)) from e

    @app.post("/routage", dependencies=[Depends(verifier_jeton)])
    def route_routage(d: DemandeRoutage) -> dict[str, Any]:
        try:
            return {"moteur": "robuste", "ses": kicad.router_freerouting(d.dsn)}
        except RuntimeError as e:
            raise HTTPException(status_code=503, detail=str(e)) from e

    return app


app = creer_app()
