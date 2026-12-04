"""Moteur robuste du logiciel EAO Fablab-Riviera (mode « robuste », phase 4).

Tourne sur un PC de l'atelier (l'ASUS ROG Ally), joint par Cloudflare Tunnel derrière le relais.
Il reçoit le projet EAO (même format JSON que la page) et la géométrie de la carte calculée par la
page, et rend : contrôle DRC exact (Shapely), Gerber et Excellon, G-code pour la CNC Wegstr, netlist
KiCad (SKiDL) et, si KiCad et Freerouting sont installés, le routage automatique.

La page reste utilisable sans lui : chaque route a son équivalent « fonctionnel mais à vérifier »
dans le navigateur.
"""

VERSION = "0.1.0"
