"""python -m eao_moteur : lance le moteur sur 127.0.0.1:8765 (le tunnel Cloudflare y mène)."""

import os

import uvicorn

if __name__ == "__main__":
    uvicorn.run("eao_moteur.serveur:app", host="127.0.0.1", port=int(os.environ.get("EAO_PORT", "8765")))
