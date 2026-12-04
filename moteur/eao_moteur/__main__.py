"""python -m eao_moteur : lance le moteur sur 127.0.0.1:8765 (le tunnel Cloudflare y mène).

Lancé par pythonw.exe (tâche planifiée, sans fenêtre), Python n'a ni sortie standard ni sortie
d'erreur : on les envoie alors dans moteur.log, à côté du paquet.
"""

import os
import sys
from pathlib import Path

import uvicorn

if __name__ == "__main__":
    if sys.stdout is None or sys.stderr is None:
        journal = open(Path(__file__).resolve().parent.parent / "moteur.log", "a", encoding="utf-8", buffering=1)  # noqa: SIM115
        sys.stdout = sys.stdout or journal
        sys.stderr = sys.stderr or journal
    uvicorn.run("eao_moteur.serveur:app", host="127.0.0.1", port=int(os.environ.get("EAO_PORT", "8765")))
