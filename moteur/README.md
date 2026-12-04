# Moteur robuste de l'EAO Fablab-Riviera

Le « mode robuste » de l'EAO : un petit serveur Python sur le PC de l'atelier (l'ASUS ROG Ally),
joint par Cloudflare Tunnel **derrière le relais** `eao-relais`. La page n'en dépend jamais : s'il ne
répond pas, elle garde son calcul « fonctionnel mais à vérifier » dans le navigateur.

## Ce qu'il fait

| Route | Bibliothèque | Rôle |
| --- | --- | --- |
| `GET /sante` | | version et outils trouvés (Shapely, SKiDL, KiCad, Java, Freerouting) |
| `POST /drc` | Shapely | écarts entre cuivres, bord, et **continuité contre la netlist du schéma** |
| `POST /fabrication` | Shapely | Gerber, Excellon et G-code pour la CNC Wegstr |
| `POST /netlist` | SKiDL | netlist KiCad (`.net`) et script SKiDL du projet |
| `POST /routage` | Freerouting | route un fichier Specctra `.dsn` et rend la session `.ses` (options à confirmer) |

La méthode de fabrication vient de la carte du canon à fausses flammes (décembre 2026), gravée avec
succès sur la Wegstr : isolation par contour du cuivre gonflé (2 passes, fraise V 0,20 mm,
Z −0,08 mm), un fichier par foret (serpentin par rangées de 2,54 mm), détourage par passes de 0,35 mm
avec 4 attaches, carte retournée (miroir gauche-droite), origine au coin bas gauche cuivre en haut,
Z0 à la surface du cuivre. Le logiciel Wegstr refuse les commentaires et `G21`, `G90`, `G17` :
chaque fichier est contrôlé (`controle_wegstr` dans la réponse).

Le contrôle de continuité part de la **netlist du schéma**, pas des nets des pastilles : une broche
du schéma sans pastille, ou une pastille sans piste vers son net, est une erreur (piège de la masse
de la Nano oubliée, que le contrôle du canon n'avait pas vu).

## Installation sur le PC de l'atelier (Windows)

Prérequis : Python 3.12, et si besoin KiCad 9 et Java 21 (pour Freerouting). Voir
`installer-ally.ps1`, qui installe le moteur dans `%USERPROFILE%\eao\moteur` et le lance au
démarrage de la session. Aucun mot de passe n'est demandé par le script.

```powershell
cd moteur
py -3.12 -m venv .venv
.venv\Scripts\pip install -e .
.venv\Scripts\python -m eao_moteur      # écoute 127.0.0.1:8765
```

Puis Cloudflare Tunnel (`cloudflared`) vers `http://127.0.0.1:8765`, protégé par Cloudflare Access
(jeton de service). Le relais reçoit l'adresse (`MOTEUR_URL`) et le jeton (`MOTEUR_ACCESS_ID`,
`MOTEUR_ACCESS_SECRET`, et facultativement `MOTEUR_JETON`, identique à `EAO_JETON` sur le PC).
**Le choix du nom (zone DNS) du tunnel reste à faire avec Florian.**

Variables d'environnement du moteur : `EAO_PORT` (8765), `EAO_JETON`, `EAO_ORIGINES`,
`EAO_KICAD_CLI`, `EAO_JAVA`, `EAO_FREEROUTING` (chemin du `.jar`).

## Tests

```bash
pip install -e ".[test]"
python -m pytest -q tests
```

La donnée de test `tests/donnees/exemple.json` est l'exemple de la page, placé et routé par la page :
`npx tsx scripts/fixture-moteur.ts > moteur/tests/donnees/exemple.json`.
